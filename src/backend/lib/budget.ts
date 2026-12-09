/**
 * Core cycle calculations (docs/SPEC-salary-mode.md §6). Pure, in cents.
 *
 *   income_received = Σ received income in the cycle, excluding windfalls
 *                     + windfall amounts released to spend in the cycle
 *   income_expected = Σ expected income + Σ upcoming incoming occurrences
 *   committed_out   = Σ outgoing occurrences (done + upcoming)
 *   committed_save  = Σ pot-transfer occurrences (done + upcoming)
 *                     + Σ one-off pot movements (contributions − withdrawals)
 *   safe_to_spend   = income_received − committed_out − committed_save − variable_spend
 *   per_day         = safe_to_spend / days_left, floored at 0
 *
 * A confirmed incoming occurrence is represented by its income row, so
 * incoming occurrences only ever contribute to income_expected. Transfers
 * between the user's own accounts are not passed in: they don't change what
 * can be spent.
 */

import type { Cents } from "./money";
import type { Deductions } from "./types/database.types";

export interface BudgetInputs {
  /** Income dated in the cycle. */
  incomes: { cents: Cents; status: "expected" | "received"; isWindfall: boolean }[];
  /** Windfall allocations released to spend, dated in the cycle. */
  windfallSpendCents: Cents[];
  /** Schedule occurrences due in the cycle. `cents` is the actual when done. */
  occurrences: { cents: Cents; direction: "in" | "out" | "transfer"; status: "upcoming" | "done" | "skipped" }[];
  /** Spending in the cycle not linked to an occurrence. */
  variableSpendCents: Cents;
  /**
   * One-off pot movements in the cycle (+ contribution, − withdrawal), not
   * linked to an occurrence or a bonus allocation. Optional.
   */
  potMovementsCents?: Cents[];
  daysLeft: number;
}

export interface CycleBudget {
  incomeReceived: Cents;
  incomeExpected: Cents;
  /** Received + expected, excluding expected bonuses: what the cycle's plan can be built on. */
  plannedIncome: Cents;
  committedOut: Cents;
  committedSave: Cents;
  variableSpend: Cents;
  safeToSpend: Cents;
  perDay: Cents;
}

export function computeCycleBudget(input: BudgetInputs): CycleBudget {
  let incomeReceived = 0;
  let incomeExpected = 0;
  let expectedWindfall = 0;
  for (const i of input.incomes) {
    if (i.status === "expected") {
      incomeExpected += i.cents;
      if (i.isWindfall) expectedWindfall += i.cents;
    } else if (!i.isWindfall) incomeReceived += i.cents;
  }
  for (const c of input.windfallSpendCents) incomeReceived += c;

  let committedOut = 0;
  let committedSave = 0;
  for (const o of input.occurrences) {
    if (o.status === "skipped") continue;
    if (o.direction === "out") committedOut += o.cents;
    else if (o.direction === "transfer") committedSave += o.cents; // into a pot
    else if (o.status === "upcoming") incomeExpected += o.cents;
  }

  // Withdrawals net off against contributions, so taking money out of a pot
  // raises Safe to Spend.
  for (const m of input.potMovementsCents ?? []) committedSave += m;

  const variableSpend = input.variableSpendCents;
  const safeToSpend = incomeReceived - committedOut - committedSave - variableSpend;
  const perDay = safeToSpend > 0 ? Math.floor(safeToSpend / Math.max(1, input.daysLeft)) : 0;

  const plannedIncome = incomeReceived + incomeExpected - expectedWindfall;

  return {
    incomeReceived,
    incomeExpected,
    plannedIncome,
    committedOut,
    committedSave,
    variableSpend,
    safeToSpend,
    perDay,
  };
}

// ─── Windfalls ────────────────────────────────────────────────

export type AllocationTarget = "spend" | "aside" | "pot";

/**
 * Checks a windfall split against what's left of the bonus. Returns an error
 * message, or null when every part is positive and the total fits.
 */
export function validateAllocation(
  windfallCents: Cents,
  alreadyAllocatedCents: Cents,
  splits: { target: AllocationTarget; cents: Cents }[]
): string | null {
  if (splits.length === 0) return "Add at least one amount.";
  if (splits.some((s) => !Number.isInteger(s.cents) || s.cents <= 0)) {
    return "Each amount must be greater than zero.";
  }
  const remaining = windfallCents - alreadyAllocatedCents;
  const total = splits.reduce((s, x) => s + x.cents, 0);
  if (total > remaining) return "That's more than is left of this bonus.";
  return null;
}

// ─── Payslips ─────────────────────────────────────────────────

export type { Deductions };

export const DEDUCTION_LABELS: Record<keyof Deductions, string> = {
  paye: "PAYE",
  uif: "UIF",
  retirement: "Retirement",
  medical: "Medical aid",
  other: "Other",
};

export function deductionsTotalCents(d: Deductions | null | undefined): Cents {
  if (!d) return 0;
  return Object.values(d).reduce((s: number, v) => s + Math.round((v ?? 0) * 100), 0);
}

/**
 * gross − deductions − net, in cents. Non-zero means the payslip lines don't
 * add up (often fine: there can be items the app doesn't track). Null when
 * there's no gross to compare.
 */
export function payslipDifferenceCents(
  grossCents: Cents | null,
  netCents: Cents,
  deductions: Deductions | null | undefined
): Cents | null {
  if (grossCents === null) return null;
  return grossCents - deductionsTotalCents(deductions) - netCents;
}

export interface PayslipInput {
  gross?: string | null;
  deductions?: Partial<Record<keyof Deductions, string>> | null;
}

/**
 * Parses optional payslip fields typed by the user. Blank fields are dropped.
 * Throws on anything that isn't a non-negative amount.
 */
export function parsePayslipInput(input: PayslipInput | null | undefined): {
  grossAmount: string | null;
  deductions: Deductions | null;
} {
  const parse = (label: string, raw: string | null | undefined): number | null => {
    if (raw === null || raw === undefined || raw.trim() === "") return null;
    const s = raw.replace(/[\s\u00a0]/g, "").replace(",", ".");
    if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid ${label} amount.`);
    return Math.round(Number(s) * 100) / 100;
  };

  const gross = parse("gross", input?.gross);
  const deductions: Deductions = {};
  for (const key of Object.keys(DEDUCTION_LABELS) as (keyof Deductions)[]) {
    const v = parse(DEDUCTION_LABELS[key], input?.deductions?.[key]);
    if (v !== null && v > 0) deductions[key] = v;
  }
  return {
    grossAmount: gross === null ? null : gross.toFixed(2),
    deductions: Object.keys(deductions).length > 0 ? deductions : null,
  };
}

// ─── Category budgets (envelopes) ─────────────────────────────

export interface BudgetPlan {
  /** Default amount per cycle. */
  baseCents: Cents;
  /** Start date of the first cycle the budget exists in. */
  startCycle: string;
  /** Start date of the cycle rollover was switched on in, or null when off. */
  rolloverFromCycle: string | null;
  /** One-off amounts keyed by cycle start date. */
  overrides: Record<string, Cents>;
}

export interface EnvelopeCycle {
  /** Effective budget: override or base, plus anything carried in. */
  budget: Cents;
  carriedIn: Cents;
  spent: Cents;
  /** budget − spent (negative when overspent). */
  left: Cents;
}

/**
 * Effective budget per cycle. `cycleStarts` must be consecutive and ascending.
 * With rollover on, a cycle's unspent amount (never an overspend) carries into
 * the next cycle, starting with the cycle rollover was switched on in.
 */
export function effectiveBudgets(
  plan: BudgetPlan,
  cycleStarts: string[],
  spentByCycle: Record<string, Cents>
): Record<string, EnvelopeCycle> {
  const out: Record<string, EnvelopeCycle> = {};
  let prev: { start: string; left: Cents } | null = null;

  for (const start of cycleStarts) {
    if (start < plan.startCycle) continue;
    const base = plan.overrides[start] ?? plan.baseCents;
    const carriedIn: Cents =
      prev && plan.rolloverFromCycle !== null && prev.start >= plan.rolloverFromCycle
        ? Math.max(0, prev.left)
        : 0;
    const spent = spentByCycle[start] ?? 0;
    const budget: Cents = base + carriedIn;
    out[start] = { budget, carriedIn, spent, left: budget - spent };
    prev = { start, left: budget - spent };
  }
  return out;
}

export type BudgetStatus = "ok" | "warn" | "over";

/** ok below 80% spent, warn from 80% to 100%, over above 100% (spec §6). */
export function budgetStatus(spentCents: Cents, budgetCents: Cents): BudgetStatus {
  if (budgetCents <= 0) return spentCents > 0 ? "over" : "ok";
  if (spentCents > budgetCents) return "over";
  if (spentCents * 100 >= budgetCents * 80) return "warn";
  return "ok";
}

/** Zero-based check: planned income − committed − Σ budgets ("not yet given a job"). */
export function unallocatedCents(
  plannedIncomeCents: Cents,
  committedCents: Cents,
  budgetCents: Cents[]
): Cents {
  return plannedIncomeCents - committedCents - budgetCents.reduce((s, b) => s + b, 0);
}

/**
 * Core cycle calculations (docs/SPEC-salary-mode.md §6). Pure, in cents.
 *
 *   income_received = Σ received income in the cycle, excluding windfalls
 *                     + windfall amounts released to spend in the cycle
 *   income_expected = Σ expected income + Σ upcoming incoming occurrences
 *   committed_out   = Σ outgoing occurrences (done + upcoming)
 *   committed_save  = Σ transfer occurrences (done + upcoming)
 *   safe_to_spend   = income_received − committed_out − committed_save − variable_spend
 *   per_day         = safe_to_spend / days_left, floored at 0
 *
 * A confirmed incoming occurrence is represented by its income row, so
 * incoming occurrences only ever contribute to income_expected.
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
  daysLeft: number;
}

export interface CycleBudget {
  incomeReceived: Cents;
  incomeExpected: Cents;
  committedOut: Cents;
  committedSave: Cents;
  variableSpend: Cents;
  safeToSpend: Cents;
  perDay: Cents;
}

export function computeCycleBudget(input: BudgetInputs): CycleBudget {
  let incomeReceived = 0;
  let incomeExpected = 0;
  for (const i of input.incomes) {
    if (i.status === "expected") incomeExpected += i.cents;
    else if (!i.isWindfall) incomeReceived += i.cents;
  }
  for (const c of input.windfallSpendCents) incomeReceived += c;

  let committedOut = 0;
  let committedSave = 0;
  for (const o of input.occurrences) {
    if (o.status === "skipped") continue;
    if (o.direction === "out") committedOut += o.cents;
    else if (o.direction === "transfer") committedSave += o.cents;
    else if (o.status === "upcoming") incomeExpected += o.cents;
  }

  const variableSpend = input.variableSpendCents;
  const safeToSpend = incomeReceived - committedOut - committedSave - variableSpend;
  const perDay = safeToSpend > 0 ? Math.floor(safeToSpend / Math.max(1, input.daysLeft)) : 0;

  return { incomeReceived, incomeExpected, committedOut, committedSave, variableSpend, safeToSpend, perDay };
}

// ─── Windfalls ────────────────────────────────────────────────

export type AllocationTarget = "spend" | "aside";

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

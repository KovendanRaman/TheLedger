/**
 * Cycle-based analytics (docs/SPEC-salary-mode.md §7.7). Pure, in cents.
 */

import type { ISODate } from "./cycle";
import type { Cents } from "./money";
import { computeCycleBudget } from "./budget";
import { potValue, type Dated } from "./pots";

export interface CycleRange {
  start: ISODate;
  /** Exclusive. */
  end: ISODate;
  label: string;
}

/** Index of the cycle containing `date` (cycles ascending and consecutive), or −1. */
export function cycleIndexOf(cycles: CycleRange[], date: ISODate): number {
  let lo = 0;
  let hi = cycles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (date < cycles[mid].start) hi = mid - 1;
    else if (date >= cycles[mid].end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** saved ÷ income received; null when nothing was received. */
export function savingsRate(savedCents: Cents, incomeCents: Cents): number | null {
  return incomeCents > 0 ? savedCents / incomeCents : null;
}

export interface SeriesInput {
  cycles: CycleRange[];
  incomes: { cents: Cents; status: "expected" | "received"; isWindfall: boolean; date: ISODate }[];
  /** Bonus money released to spend, by allocation date. */
  windfallSpend: Dated[];
  /** Schedule occurrences. Leave out transfers between the user's own accounts. */
  occurrences: { cents: Cents; direction: "in" | "out" | "transfer"; status: "upcoming" | "done" | "skipped"; dueDate: ISODate }[];
  transactions: { cents: Cents; date: ISODate; linkedToOccurrence: boolean }[];
  /** One-off pot movements (not from a schedule or a bonus), signed. */
  potMovements: Dated[];
}

export interface CyclePoint extends CycleRange {
  /** Income received (bonuses only once released to spend). */
  income: Cents;
  /** Scheduled payments (debit orders etc.). */
  fixed: Cents;
  /** Into pots, net of withdrawals. */
  saved: Cents;
  /** Everyday spending. */
  variable: Cents;
  /** income − fixed − saved − variable. */
  left: Cents;
  savingsRate: number | null;
}

/** One point per cycle, using the same rules as Safe to Spend (budget.ts). */
export function cycleSeries(input: SeriesInput): CyclePoint[] {
  const n = input.cycles.length;
  const buckets = input.cycles.map(() => ({
    incomes: [] as SeriesInput["incomes"],
    windfall: [] as Cents[],
    occurrences: [] as { cents: Cents; direction: "in" | "out" | "transfer"; status: "upcoming" | "done" | "skipped" }[],
    variable: 0,
    pot: [] as Cents[],
  }));
  const at = (date: ISODate) => {
    const i = cycleIndexOf(input.cycles, date);
    return i >= 0 && i < n ? buckets[i] : null;
  };

  for (const i of input.incomes) at(i.date)?.incomes.push(i);
  for (const w of input.windfallSpend) at(w.date)?.windfall.push(w.cents);
  for (const o of input.occurrences) at(o.dueDate)?.occurrences.push(o);
  for (const t of input.transactions) {
    const b = at(t.date);
    if (b && !t.linkedToOccurrence) b.variable += t.cents;
  }
  for (const m of input.potMovements) at(m.date)?.pot.push(m.cents);

  return input.cycles.map((c, i) => {
    const b = buckets[i];
    const r = computeCycleBudget({
      incomes: b.incomes,
      windfallSpendCents: b.windfall,
      occurrences: b.occurrences,
      variableSpendCents: b.variable,
      potMovementsCents: b.pot,
      daysLeft: 1,
    });
    return {
      ...c,
      income: r.incomeReceived,
      fixed: r.committedOut,
      saved: r.committedSave,
      variable: r.variableSpend,
      left: r.safeToSpend,
      savingsRate: savingsRate(r.committedSave, r.incomeReceived),
    };
  });
}

/** A pot's value at the end of `date` (inclusive), from its history. */
export function potValueAt(openingCents: Cents, movements: Dated[], valuations: Dated[], date: ISODate): Cents {
  return potValue(
    openingCents,
    movements.filter((m) => m.date <= date),
    valuations.filter((v) => v.date <= date)
  ).valueCents;
}

/** Σ pot values at each date. */
export function netWorthSeries(
  pots: { openingCents: Cents; movements: Dated[]; valuations: Dated[] }[],
  dates: ISODate[]
): Cents[] {
  return dates.map((d) => pots.reduce((s, p) => s + potValueAt(p.openingCents, p.movements, p.valuations, d), 0));
}

/**
 * Σ account balances at each date. Transfers between the user's own accounts
 * cancel out in the total, so only these matter: opening balances + income
 * received − spending − money moved into pots (withdrawals are negative).
 */
export function accountsTotalSeries(
  openingTotalCents: Cents,
  flows: { incomes: Dated[]; spending: Dated[]; potMovements: Dated[] },
  dates: ISODate[]
): Cents[] {
  const upTo = (rows: Dated[], d: ISODate) => rows.reduce((s, r) => (r.date <= d ? s + r.cents : s), 0);
  return dates.map(
    (d) => openingTotalCents + upTo(flows.incomes, d) - upTo(flows.spending, d) - upTo(flows.potMovements, d)
  );
}

/**
 * Savings & investment pots (docs/SPEC-salary-mode.md §5.1, §7.6). Pure, in cents.
 */

import { parseISODate, type ISODate } from "./cycle";
import type { Cents } from "./money";

export interface Dated {
  cents: Cents;
  date: ISODate;
}

export interface PotValue {
  /** Market value: latest valuation + movements after it, else the book balance. */
  valueCents: Cents;
  /** Opening balance + net contributions. */
  bookCents: Cents;
  /** Contributions minus withdrawals. */
  netContributionsCents: Cents;
  /** value − (opening + net contributions). */
  growthCents: Cents;
  valuedOn: ISODate | null;
}

export function potValue(openingCents: Cents, movements: Dated[], valuations: Dated[]): PotValue {
  const netContributionsCents = movements.reduce((s, m) => s + m.cents, 0);
  const bookCents = openingCents + netContributionsCents;

  let latest: Dated | null = null;
  for (const v of valuations) if (!latest || v.date >= latest.date) latest = v;

  const valueCents = latest
    ? latest.cents + movements.filter((m) => m.date > latest!.date).reduce((s, m) => s + m.cents, 0)
    : bookCents;

  return {
    valueCents,
    bookCents,
    netContributionsCents,
    growthCents: valueCents - bookCents,
    valuedOn: latest?.date ?? null,
  };
}

/** The South African tax year (1 March to the end of February) containing `date`. */
export function taxYearFor(date: ISODate): { start: ISODate; end: ISODate; label: string } {
  const { y, m } = parseISODate(date);
  const first = m >= 3 ? y : y - 1;
  return {
    start: `${first}-03-01`,
    end: `${first + 1}-03-01`,
    label: `${first}/${String((first + 1) % 100).padStart(2, "0")}`,
  };
}

/**
 * Gross contributions in the tax year containing `date`. Withdrawals are
 * ignored: for a TFSA they don't give back contribution room.
 */
export function taxYearContributions(movements: Dated[], date: ISODate): Cents {
  const { start, end } = taxYearFor(date);
  return movements
    .filter((m) => m.cents > 0 && m.date >= start && m.date < end)
    .reduce((s, m) => s + m.cents, 0);
}

export type CapStatus = "ok" | "warn" | "over";

/** null without a cap; warn from 80% of it; over above it. */
export function capStatus(contributedCents: Cents, capCents: Cents | null): CapStatus | null {
  if (capCents === null || capCents <= 0) return null;
  if (contributedCents > capCents) return "over";
  if (contributedCents * 100 >= capCents * 80) return "warn";
  return "ok";
}

export type GoalProgress =
  | { status: "no_target" }
  | { status: "reached" }
  | { status: "no_date"; remainingCents: Cents }
  | { status: "overdue"; remainingCents: Cents }
  | { status: "needed"; remainingCents: Cents; months: number; perMonthCents: Cents };

/** Months from `from` to `to`, counting a part month as a whole one (min 1). */
function monthsUntil(from: ISODate, to: ISODate): number {
  const a = parseISODate(from);
  const b = parseISODate(to);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  if (b.d > a.d) months += 1; // a part month left over
  return Math.max(1, months);
}

/** How far a pot is from its target, and what's needed per month to get there. */
export function goalProgress(
  currentCents: Cents,
  targetCents: Cents | null,
  today: ISODate,
  targetDate: ISODate | null
): GoalProgress {
  if (targetCents === null || targetCents <= 0) return { status: "no_target" };
  const remainingCents = targetCents - currentCents;
  if (remainingCents <= 0) return { status: "reached" };
  if (!targetDate) return { status: "no_date", remainingCents };
  if (targetDate <= today) return { status: "overdue", remainingCents };
  const months = monthsUntil(today, targetDate);
  return { status: "needed", remainingCents, months, perMonthCents: Math.ceil(remainingCents / months) };
}

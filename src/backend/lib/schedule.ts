/**
 * Schedule recurrence rules. Pure functions over `YYYY-MM-DD` dates.
 * See docs/SPEC-salary-mode.md §5.1 (schedules) and §2.5 (lazy generation).
 */

import {
  addDays,
  daysInMonth,
  formatISODate,
  parseISODate,
  paydayFor,
  shiftMonth,
  type CycleSettings,
  type ISODate,
} from "./cycle";

export type ScheduleFrequency = "monthly" | "annual" | "weekly" | "once";

export interface ScheduleRule {
  frequency: ScheduleFrequency;
  /** 1–31, clamped to the month's length. Ignored when onPayday is true. */
  dayOfMonth: number | null;
  /** Monthly/annual only: fall on the (adjusted) payday instead of a fixed day. */
  onPayday: boolean;
  /** Annual only: 1–12. */
  month: number | null;
  /** Weekly only: 0 = Sunday … 6 = Saturday. */
  weekday: number | null;
  /** First possible occurrence (inclusive). For "once", the occurrence date. */
  startDate: ISODate;
  /** Last possible occurrence (inclusive), or null for no end. */
  endDate: ISODate | null;
}

/** Returns an error message for an invalid rule, or null when it is valid. */
export function validateRule(rule: ScheduleRule): string | null {
  const validDay = (d: number | null) => d !== null && Number.isInteger(d) && d >= 1 && d <= 31;

  try {
    parseISODate(rule.startDate);
    if (rule.endDate) parseISODate(rule.endDate);
  } catch {
    return "Invalid start or end date.";
  }
  if (rule.endDate && rule.endDate < rule.startDate) {
    return "The end date must be on or after the start date.";
  }

  switch (rule.frequency) {
    case "monthly":
      if (!rule.onPayday && !validDay(rule.dayOfMonth)) return "Choose a day of the month (1–31).";
      return null;
    case "annual":
      if (rule.month === null || !Number.isInteger(rule.month) || rule.month < 1 || rule.month > 12) {
        return "Choose a month for a yearly schedule.";
      }
      if (!rule.onPayday && !validDay(rule.dayOfMonth)) return "Choose a day of the month (1–31).";
      return null;
    case "weekly":
      if (rule.weekday === null || !Number.isInteger(rule.weekday) || rule.weekday < 0 || rule.weekday > 6) {
        return "Choose a weekday for a weekly schedule.";
      }
      return null;
    case "once":
      return null;
    default:
      return "Unknown frequency.";
  }
}

function dateInMonth(y: number, m: number, rule: ScheduleRule, cycle: CycleSettings): ISODate {
  if (rule.onPayday) return paydayFor(y, m, cycle);
  return formatISODate(y, m, Math.min(rule.dayOfMonth!, daysInMonth(y, m)));
}

/**
 * All occurrence dates of `rule` with `from <= date < to`, also bounded by
 * the rule's own start and end dates. Sorted ascending, no duplicates.
 */
export function occurrenceDates(
  rule: ScheduleRule,
  from: ISODate,
  to: ISODate,
  cycle: CycleSettings
): ISODate[] {
  const error = validateRule(rule);
  if (error) throw new RangeError(error);

  const lo = rule.startDate > from ? rule.startDate : from;
  const inRange = (d: ISODate) => d >= lo && d < to && (!rule.endDate || d <= rule.endDate);
  if (lo >= to) return [];

  const out: ISODate[] = [];

  if (rule.frequency === "once") {
    return inRange(rule.startDate) ? [rule.startDate] : [];
  }

  if (rule.frequency === "weekly") {
    const { y, m, d } = parseISODate(lo);
    const startWeekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    let cursor = addDays(lo, (rule.weekday! - startWeekday + 7) % 7);
    while (inRange(cursor)) {
      out.push(cursor);
      cursor = addDays(cursor, 7);
    }
    return out;
  }

  // Monthly / annual: walk months from one before `lo` (an adjusted payday can
  // fall in the previous month) to one after `to`.
  const first = parseISODate(lo);
  const last = parseISODate(to);
  let ym = shiftMonth(first.y, first.m, -1);
  const stopIdx = last.y * 12 + last.m; // one month past `to`'s month

  while (ym.y * 12 + ym.m <= stopIdx) {
    if (rule.frequency === "monthly" || ym.m === rule.month) {
      const date = dateInMonth(ym.y, ym.m, rule, cycle);
      if (inRange(date)) out.push(date);
    }
    ym = shiftMonth(ym.y, ym.m, 1);
  }
  return out;
}

// ─── Display ──────────────────────────────────────────────────

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
}

/** Plain-English summary of a rule, e.g. "Monthly on the 1st". */
export function describeRule(rule: ScheduleRule): string {
  switch (rule.frequency) {
    case "monthly":
      return rule.onPayday ? "Monthly on payday" : `Monthly on the ${ordinal(rule.dayOfMonth ?? 1)}`;
    case "annual": {
      const month = MONTH_NAMES[(rule.month ?? 1) - 1];
      return rule.onPayday ? `Yearly on payday in ${month}` : `Yearly on ${rule.dayOfMonth} ${month}`;
    }
    case "weekly":
      return `Weekly on ${WEEKDAY_NAMES[rule.weekday ?? 0]}`;
    case "once": {
      const { y, m, d } = parseISODate(rule.startDate);
      return `Once on ${d} ${MONTH_NAMES[m - 1]} ${y}`;
    }
  }
}

/**
 * Rough amount per month, for planning (e.g. the setup wizard's "not yet
 * given a job" counter). Weekly ≈ 52/12 a month, yearly ≈ 1/12, once = 0.
 */
export function monthlyEquivalentCents(frequency: ScheduleFrequency, amountCents: number): number {
  switch (frequency) {
    case "monthly":
      return amountCents;
    case "weekly":
      return Math.round((amountCents * 52) / 12);
    case "annual":
      return Math.round(amountCents / 12);
    case "once":
      return 0;
  }
}

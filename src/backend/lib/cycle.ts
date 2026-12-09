/**
 * Pay-cycle maths. Pure functions over calendar dates.
 *
 * Rules (see docs/SPEC-salary-mode.md §2.3 and §4):
 * - Dates are plain `YYYY-MM-DD` strings. They never round-trip through
 *   `toISOString()`, which shifts local dates by the UTC offset.
 * - "Today" is computed in Africa/Johannesburg.
 * - A cycle runs from the payday of month N (inclusive) to the payday of
 *   month N+1 (exclusive).
 * - A payday beyond the month's length is clamped to its last day.
 * - With `prev_business_day`, a payday on a weekend or SA public holiday moves
 *   back to the previous business day (see holidays.ts).
 *
 * Internally a date is a UTC-midnight timestamp, used only for arithmetic.
 */

import { isBusinessDay } from "./holidays";

export type ISODate = string;
export type PaydayAdjust = "none" | "prev_business_day";

export interface CycleSettings {
  /** Day of month, 1–31. Clamped to the month's length. */
  paydayDay: number;
  paydayAdjust: PaydayAdjust;
}

export interface Cycle {
  /** First day of the cycle (inclusive). */
  start: ISODate;
  /** Next payday (exclusive). */
  end: ISODate;
  /** Human label for the inclusive range, e.g. "25 Nov – 24 Dec 2026". */
  label: string;
}

export const APP_TIME_ZONE = "Africa/Johannesburg";

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// ─── Primitive date helpers ───────────────────────────────────

/** Parses and validates a `YYYY-MM-DD` date. Throws RangeError if invalid. */
export function parseISODate(date: ISODate): { y: number; m: number; d: number } {
  const match = ISO_RE.exec(date);
  if (!match) throw new RangeError(`Invalid date "${date}" (expected YYYY-MM-DD).`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    throw new RangeError(`Invalid date "${date}".`);
  }
  return { y, m, d };
}

function toUTC(date: ISODate): number {
  const { y, m, d } = parseISODate(date);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms: number): ISODate {
  const dt = new Date(ms);
  return formatISODate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Formats (year, month 1–12, day) as `YYYY-MM-DD`. */
export function formatISODate(y: number, m: number, d: number): ISODate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Month arithmetic on (year, month 1–12). */
export function shiftMonth(y: number, m: number, n: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + n;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

export function addDays(date: ISODate, n: number): ISODate {
  return fromUTC(toUTC(date) + n * DAY_MS);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

/** Today's calendar date in the app's time zone. */
export function todayISO(now: Date = new Date(), timeZone: string = APP_TIME_ZONE): ISODate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// ─── Payday & cycles ──────────────────────────────────────────

function validate(settings: CycleSettings): void {
  const { paydayDay } = settings;
  if (!Number.isInteger(paydayDay) || paydayDay < 1 || paydayDay > 31) {
    throw new RangeError(`paydayDay must be an integer from 1 to 31 (got ${paydayDay}).`);
  }
}

/** The (possibly adjusted) payday for a given month (1–12). */
export function paydayFor(year: number, month: number, settings: CycleSettings): ISODate {
  validate(settings);
  const day = Math.min(settings.paydayDay, daysInMonth(year, month));
  let ms = Date.UTC(year, month - 1, day);

  if (settings.paydayAdjust === "prev_business_day") {
    // Step back over weekends and South African public holidays.
    while (!isBusinessDay(fromUTC(ms))) ms -= DAY_MS;
  }
  return fromUTC(ms);
}

function label(start: ISODate, endExclusive: ISODate): string {
  const a = parseISODate(start);
  const b = parseISODate(addDays(endExclusive, -1));
  const left = a.y === b.y ? `${a.d} ${MONTHS[a.m - 1]}` : `${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
  return `${left} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}

/** The pay cycle that contains `date`. */
export function getCycle(date: ISODate, settings: CycleSettings): Cycle {
  validate(settings);
  const { y, m } = parseISODate(date);

  // Start from this month's payday and walk until start <= date < end.
  // An adjusted payday can fall in the previous month (e.g. payday 1 on a
  // Saturday), so one step in either direction may be needed.
  let cursor = { y, m };
  let start = paydayFor(cursor.y, cursor.m, settings);
  while (date < start) {
    cursor = shiftMonth(cursor.y, cursor.m, -1);
    start = paydayFor(cursor.y, cursor.m, settings);
  }
  let next = shiftMonth(cursor.y, cursor.m, 1);
  let end = paydayFor(next.y, next.m, settings);
  while (date >= end) {
    cursor = next;
    start = end;
    next = shiftMonth(cursor.y, cursor.m, 1);
    end = paydayFor(next.y, next.m, settings);
  }

  return { start, end, label: label(start, end) };
}

/** The cycle `n` cycles away from the one containing `date` (0 = current). */
export function getCycleOffset(date: ISODate, settings: CycleSettings, n: number): Cycle {
  let cycle = getCycle(date, settings);
  for (let i = 0; i < n; i++) cycle = getCycle(cycle.end, settings);
  for (let i = 0; i > n; i--) cycle = getCycle(addDays(cycle.start, -1), settings);
  return cycle;
}

/** Days from `today` (inclusive) until the next payday (exclusive). */
export function daysLeft(today: ISODate, settings: CycleSettings): number {
  return diffDays(today, getCycle(today, settings).end);
}

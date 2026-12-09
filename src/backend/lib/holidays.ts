/**
 * South African public holidays (Public Holidays Act 36 of 1994), for the
 * "previous business day" payday rule (spec §4). Pure.
 *
 * Fixed dates plus Good Friday and Family Day (from Easter). When a holiday
 * falls on a Sunday, the next day that isn't already a holiday is one too.
 * One-off holidays the President declares (e.g. election days) go in
 * DECLARED_HOLIDAYS.
 */

// Self-contained date helpers: cycle.ts imports this module, so it mustn't import cycle.ts back.
type ISODate = string;
const DAY_MS = 86_400_000;

function toUTC(date: ISODate): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10); // UTC midnight → its own calendar date
}

function addDays(date: ISODate, n: number): ISODate {
  return fromUTC(toUTC(date) + n * DAY_MS);
}

function formatISODate(y: number, m: number, d: number): ISODate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const FIXED: [month: number, day: number][] = [
  [1, 1], // New Year's Day
  [3, 21], // Human Rights Day
  [4, 27], // Freedom Day
  [5, 1], // Workers' Day
  [6, 16], // Youth Day
  [8, 9], // National Women's Day
  [9, 24], // Heritage Day
  [12, 16], // Day of Reconciliation
  [12, 25], // Christmas Day
  [12, 26], // Day of Goodwill
];

/** Declared one-off public holidays. Add new ones as they're gazetted. */
export const DECLARED_HOLIDAYS: ISODate[] = [
  "2024-05-29", // General election
];

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easterSunday(year: number): ISODate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatISODate(year, month, day);
}

function weekday(date: ISODate): number {
  return new Date(toUTC(date)).getUTCDay();
}

const cache = new Map<number, ISODate[]>();

/** All public holidays in a year (including Sunday→Monday observances), sorted. */
export function publicHolidays(year: number): ISODate[] {
  const cached = cache.get(year);
  if (cached) return cached;

  const easter = easterSunday(year);
  const base = new Set<ISODate>([
    ...FIXED.map(([m, d]) => formatISODate(year, m, d)),
    addDays(easter, -2), // Good Friday
    addDays(easter, 1), // Family Day
    ...DECLARED_HOLIDAYS.filter((d) => d.startsWith(`${year}-`)),
  ]);

  const all = new Set(base);
  for (const day of [...base].sort()) {
    if (weekday(day) !== 0) continue;
    let observed = addDays(day, 1);
    while (all.has(observed)) observed = addDays(observed, 1);
    all.add(observed);
  }

  const sorted = [...all].sort();
  cache.set(year, sorted);
  return sorted;
}

export function isPublicHoliday(date: ISODate): boolean {
  const y = Number(date.slice(0, 4));
  return publicHolidays(y).includes(date) || publicHolidays(y - 1).includes(date);
}

/** Monday–Friday and not a public holiday. */
export function isBusinessDay(date: ISODate): boolean {
  const w = weekday(date);
  return w !== 0 && w !== 6 && !isPublicHoliday(date);
}

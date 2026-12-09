/**
 * Money helpers. Amounts are `numeric(12,2)` in the database (strings via
 * Drizzle) and integer cents in TypeScript arithmetic, so totals never drift.
 */

export type Cents = number;

/** Converts a DB numeric string or a number to integer cents. */
export function toCents(amount: string | number): Cents {
  return Math.round(Number(amount) * 100);
}

/** Formats cents as a `numeric(12,2)` string, e.g. 12345 → "123.45". */
export function fromCents(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function sumCents(amounts: Iterable<string | number>): Cents {
  let total = 0;
  for (const a of amounts) total += toCents(a);
  return total;
}

/**
 * Parses a user-typed positive amount into cents, or null if invalid.
 * Accepts "1250.50", "1 250,50" (en-ZA) and "1,250.50".
 */
export function parseAmountInput(input: FormDataEntryValue | string | null | undefined): Cents | null {
  if (typeof input !== "string") return null;
  let s = input.replace(/[\s ]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = toCents(s);
  return cents > 0 ? cents : null;
}

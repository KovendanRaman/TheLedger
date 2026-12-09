import { describe, it, expect } from "vitest";
import { easterSunday, isBusinessDay, isPublicHoliday, publicHolidays } from "./holidays";

describe("easterSunday", () => {
  it("matches known Easter dates", () => {
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    expect(easterSunday(2030)).toBe("2030-04-21");
  });
});

describe("publicHolidays (South Africa)", () => {
  it("lists 2026's holidays, with Good Friday and Family Day from Easter", () => {
    expect(publicHolidays(2026)).toEqual([
      "2026-01-01", // New Year's Day
      "2026-03-21", // Human Rights Day (Sat)
      "2026-04-03", // Good Friday
      "2026-04-06", // Family Day
      "2026-04-27", // Freedom Day
      "2026-05-01", // Workers' Day
      "2026-06-16", // Youth Day
      "2026-08-09", // National Women's Day (Sun)…
      "2026-08-10", // …observed Monday
      "2026-09-24", // Heritage Day
      "2026-12-16", // Day of Reconciliation
      "2026-12-25", // Christmas Day
      "2026-12-26", // Day of Goodwill (Sat)
    ]);
  });

  it("moves a Sunday holiday to the next day that isn't already a holiday", () => {
    // 2022: Christmas on Sunday; Monday 26th is already Day of Goodwill → Tuesday 27th.
    const h = publicHolidays(2022);
    expect(h).toContain("2022-12-26");
    expect(h).toContain("2022-12-27");
  });

  it("includes one-off declared holidays", () => {
    expect(isPublicHoliday("2024-05-29")).toBe(true); // 2024 general election
  });
});

describe("isBusinessDay", () => {
  it("is false on weekends and public holidays", () => {
    expect(isBusinessDay("2026-12-24")).toBe(true); // Thursday
    expect(isBusinessDay("2026-12-25")).toBe(false); // Christmas (Friday)
    expect(isBusinessDay("2026-12-26")).toBe(false); // Saturday
    expect(isBusinessDay("2026-08-10")).toBe(false); // observed Women's Day
  });
});

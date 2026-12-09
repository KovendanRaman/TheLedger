import { describe, it, expect } from "vitest";
import { describeRule, monthlyEquivalentCents, occurrenceDates, validateRule, type ScheduleRule } from "./schedule";
import { getCycleOffset, type CycleSettings } from "./cycle";

const SALARY: CycleSettings = { paydayDay: 25, paydayAdjust: "prev_business_day" };

function rule(partial: Partial<ScheduleRule>): ScheduleRule {
  return {
    frequency: "monthly",
    dayOfMonth: 1,
    onPayday: false,
    month: null,
    weekday: null,
    startDate: "2020-01-01",
    endDate: null,
    ...partial,
  };
}

describe("monthly", () => {
  it("a debit order on the 1st appears exactly once in every pay cycle", () => {
    const r = rule({ dayOfMonth: 1 });
    for (let n = -12; n <= 12; n++) {
      const c = getCycleOffset("2026-12-09", SALARY, n);
      expect(occurrenceDates(r, c.start, c.end, SALARY)).toHaveLength(1);
    }
  });

  it("clamps day 31 to the end of short months", () => {
    const r = rule({ dayOfMonth: 31 });
    expect(occurrenceDates(r, "2027-01-01", "2027-05-01", SALARY)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });

  it("on_payday follows the adjusted payday", () => {
    const r = rule({ dayOfMonth: null, onPayday: true });
    // 25 Apr 2026 is a Saturday → Fri 24 Apr
    expect(occurrenceDates(r, "2026-04-01", "2026-06-01", SALARY)).toEqual([
      "2026-04-24",
      "2026-05-25",
    ]);
  });

  it("on_payday includes a payday moved into the previous month", () => {
    const first: CycleSettings = { paydayDay: 1, paydayAdjust: "prev_business_day" };
    const r = rule({ dayOfMonth: null, onPayday: true });
    // May 2027's payday (1 May = Sat) is Fri 30 Apr
    expect(occurrenceDates(r, "2027-04-15", "2027-05-15", first)).toEqual(["2027-04-30"]);
  });
});

describe("annual", () => {
  it("falls on the given month and day", () => {
    const r = rule({ frequency: "annual", month: 3, dayOfMonth: 15 });
    expect(occurrenceDates(r, "2026-01-01", "2029-01-01", SALARY)).toEqual([
      "2026-03-15",
      "2027-03-15",
      "2028-03-15",
    ]);
  });

  it("moves 29 February to the 28th in non-leap years", () => {
    const r = rule({ frequency: "annual", month: 2, dayOfMonth: 29 });
    expect(occurrenceDates(r, "2027-01-01", "2029-01-01", SALARY)).toEqual([
      "2027-02-28",
      "2028-02-29",
    ]);
  });

  it("supports on_payday in the given month", () => {
    const r = rule({ frequency: "annual", month: 12, dayOfMonth: null, onPayday: true });
    // 25 Dec 2027 is a Saturday → Fri 24 Dec
    expect(occurrenceDates(r, "2026-01-01", "2028-01-01", SALARY)).toEqual([
      "2026-12-24", // Christmas Day → Thu 24 Dec
      "2027-12-24",
    ]);
  });
});

describe("weekly", () => {
  it("returns every matching weekday", () => {
    const r = rule({ frequency: "weekly", dayOfMonth: null, weekday: 1 }); // Monday
    expect(occurrenceDates(r, "2026-12-01", "2027-01-01", SALARY)).toEqual([
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
  });
});

describe("once", () => {
  it("returns only the start date", () => {
    const r = rule({ frequency: "once", dayOfMonth: null, startDate: "2027-01-15" });
    expect(occurrenceDates(r, "2027-01-01", "2027-02-01", SALARY)).toEqual(["2027-01-15"]);
    expect(occurrenceDates(r, "2027-02-01", "2027-03-01", SALARY)).toEqual([]);
  });
});

describe("bounds", () => {
  it("treats `from` as inclusive and `to` as exclusive", () => {
    const r = rule({ dayOfMonth: 25 });
    expect(occurrenceDates(r, "2026-11-25", "2026-12-25", SALARY)).toEqual(["2026-11-25"]);
  });

  it("respects start and end dates (both inclusive)", () => {
    const r = rule({ dayOfMonth: 10, startDate: "2027-02-10", endDate: "2027-04-10" });
    expect(occurrenceDates(r, "2027-01-01", "2027-12-31", SALARY)).toEqual([
      "2027-02-10",
      "2027-03-10",
      "2027-04-10",
    ]);
  });

  it("returns nothing for an empty or inverted range", () => {
    const r = rule({ dayOfMonth: 10 });
    expect(occurrenceDates(r, "2027-01-10", "2027-01-10", SALARY)).toEqual([]);
    expect(occurrenceDates(r, "2027-02-01", "2027-01-01", SALARY)).toEqual([]);
  });

  it("returns dates in order with no duplicates over a long range", () => {
    const r = rule({ dayOfMonth: 31 });
    const dates = occurrenceDates(r, "2026-01-01", "2031-01-01", SALARY);
    expect(dates).toHaveLength(60);
    expect([...new Set(dates)]).toEqual(dates);
    expect([...dates].sort()).toEqual(dates);
  });
});

describe("validateRule", () => {
  it("accepts well-formed rules", () => {
    expect(validateRule(rule({}))).toBeNull();
    expect(validateRule(rule({ dayOfMonth: null, onPayday: true }))).toBeNull();
  });

  it("rejects incomplete or inconsistent rules", () => {
    expect(validateRule(rule({ dayOfMonth: null }))).toMatch(/day of the month/i);
    expect(validateRule(rule({ dayOfMonth: 32 }))).toMatch(/day of the month/i);
    expect(validateRule(rule({ frequency: "annual", month: null }))).toMatch(/month/i);
    expect(validateRule(rule({ frequency: "weekly", weekday: null }))).toMatch(/weekday/i);
    expect(validateRule(rule({ startDate: "2027-05-01", endDate: "2027-04-01" }))).toMatch(
      /end date/i
    );
  });
});

describe("describeRule", () => {
  it("describes each frequency", () => {
    expect(describeRule(rule({ dayOfMonth: 1 }))).toBe("Monthly on the 1st");
    expect(describeRule(rule({ dayOfMonth: 22 }))).toBe("Monthly on the 22nd");
    expect(describeRule(rule({ dayOfMonth: 13 }))).toBe("Monthly on the 13th");
    expect(describeRule(rule({ dayOfMonth: null, onPayday: true }))).toBe("Monthly on payday");
    expect(describeRule(rule({ frequency: "annual", month: 3, dayOfMonth: 15 }))).toBe("Yearly on 15 Mar");
    expect(describeRule(rule({ frequency: "weekly", dayOfMonth: null, weekday: 1 }))).toBe("Weekly on Monday");
    expect(describeRule(rule({ frequency: "once", dayOfMonth: null, startDate: "2027-01-15" }))).toBe(
      "Once on 15 Jan 2027"
    );
  });
});

describe("monthlyEquivalentCents", () => {
  it("converts each frequency to a rough monthly amount", () => {
    expect(monthlyEquivalentCents("monthly", 50_000)).toBe(50_000);
    expect(monthlyEquivalentCents("weekly", 12_000)).toBe(52_000);
    expect(monthlyEquivalentCents("annual", 120_000)).toBe(10_000);
    expect(monthlyEquivalentCents("once", 99_999)).toBe(0);
  });
});

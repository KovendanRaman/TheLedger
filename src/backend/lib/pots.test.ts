import { describe, it, expect } from "vitest";
import { capStatus, goalProgress, potValue, taxYearContributions, taxYearFor } from "./pots";

describe("potValue", () => {
  it("uses opening balance + net movements when there are no valuations", () => {
    const v = potValue(100_000, [
      { cents: 50_000, date: "2026-11-01" },
      { cents: -20_000, date: "2026-11-15" },
    ], []);
    expect(v).toMatchObject({
      valueCents: 130_000,
      bookCents: 130_000,
      netContributionsCents: 30_000,
      growthCents: 0,
      valuedOn: null,
    });
  });

  it("growth = value − (opening + net contributions)", () => {
    const v = potValue(
      1_000_000,
      [{ cents: 300_000, date: "2026-10-01" }, { cents: 300_000, date: "2026-11-01" }],
      [{ cents: 1_750_000, date: "2026-11-30" }]
    );
    expect(v.valueCents).toBe(1_750_000);
    expect(v.bookCents).toBe(1_600_000);
    expect(v.growthCents).toBe(150_000);
    expect(v.valuedOn).toBe("2026-11-30");
  });

  it("adds movements made after the latest valuation", () => {
    const v = potValue(
      0,
      [{ cents: 100_000, date: "2026-10-01" }, { cents: 50_000, date: "2026-12-01" }],
      [{ cents: 90_000, date: "2026-11-01" }, { cents: 120_000, date: "2026-11-20" }]
    );
    // latest valuation 120k + the 50k contribution after it
    expect(v.valueCents).toBe(170_000);
    expect(v.growthCents).toBe(170_000 - 150_000);
  });

  it("counts a movement on the valuation date as already included", () => {
    const v = potValue(0, [{ cents: 100_000, date: "2026-11-20" }], [{ cents: 100_000, date: "2026-11-20" }]);
    expect(v.valueCents).toBe(100_000);
  });
});

describe("tax year (1 March – end February)", () => {
  it("finds the tax year a date falls in", () => {
    expect(taxYearFor("2026-12-09")).toEqual({ start: "2026-03-01", end: "2027-03-01", label: "2026/27" });
    expect(taxYearFor("2027-02-28")).toEqual({ start: "2026-03-01", end: "2027-03-01", label: "2026/27" });
    expect(taxYearFor("2027-03-01")).toEqual({ start: "2027-03-01", end: "2028-03-01", label: "2027/28" });
  });

  it("sums gross contributions only: withdrawals don't free up room", () => {
    const moves = [
      { cents: 1_000_000, date: "2026-02-15" }, // previous tax year
      { cents: 2_000_000, date: "2026-04-01" },
      { cents: -500_000, date: "2026-06-01" },
      { cents: 1_000_000, date: "2027-01-10" },
    ];
    expect(taxYearContributions(moves, "2026-12-09")).toBe(3_000_000);
  });
});

describe("capStatus", () => {
  it("is null without a cap, warns from 80%, over above the cap", () => {
    expect(capStatus(1_000_000, null)).toBeNull();
    expect(capStatus(2_879_999, 3_600_000)).toBe("ok");
    expect(capStatus(2_880_000, 3_600_000)).toBe("warn");
    expect(capStatus(3_600_000, 3_600_000)).toBe("warn");
    expect(capStatus(3_600_001, 3_600_000)).toBe("over");
  });
});

describe("goalProgress", () => {
  it("works out the monthly amount needed to hit the target by its date", () => {
    // R10 000 to go over 4 whole months → R2 500/month
    expect(goalProgress(500_000, 1_500_000, "2026-12-09", "2027-04-09")).toEqual({
      status: "needed",
      remainingCents: 1_000_000,
      months: 4,
      perMonthCents: 250_000,
    });
  });

  it("rounds the monthly amount up and treats a partial month as a month", () => {
    expect(goalProgress(0, 1_000_000, "2026-12-09", "2027-03-01")).toMatchObject({
      months: 3,
      perMonthCents: 333_334,
    });
    expect(goalProgress(0, 100_000, "2026-12-09", "2026-12-20")).toMatchObject({ months: 1, perMonthCents: 100_000 });
  });

  it("handles reached, no date, no target and overdue", () => {
    expect(goalProgress(2_000_000, 1_500_000, "2026-12-09", "2027-04-09").status).toBe("reached");
    expect(goalProgress(500_000, 1_500_000, "2026-12-09", null)).toEqual({ status: "no_date", remainingCents: 1_000_000 });
    expect(goalProgress(500_000, null, "2026-12-09", null)).toEqual({ status: "no_target" });
    expect(goalProgress(500_000, 1_500_000, "2026-12-09", "2026-12-01")).toEqual({ status: "overdue", remainingCents: 1_000_000 });
  });
});

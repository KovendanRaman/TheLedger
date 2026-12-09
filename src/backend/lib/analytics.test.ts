import { describe, it, expect } from "vitest";
import {
  accountsTotalSeries,
  cycleIndexOf,
  cycleSeries,
  netWorthSeries,
  potValueAt,
  savingsRate,
  type SeriesInput,
} from "./analytics";

const CYCLES = [
  { start: "2026-09-25", end: "2026-10-23", label: "Sep–Oct" },
  { start: "2026-10-23", end: "2026-11-25", label: "Oct–Nov" },
  { start: "2026-11-25", end: "2026-12-24", label: "Nov–Dec" },
];

function input(partial: Partial<SeriesInput>): SeriesInput {
  return { cycles: CYCLES, incomes: [], windfallSpend: [], occurrences: [], transactions: [], potMovements: [], ...partial };
}

describe("cycleIndexOf", () => {
  it("finds the cycle a date falls in, start inclusive and end exclusive", () => {
    expect(cycleIndexOf(CYCLES, "2026-09-25")).toBe(0);
    expect(cycleIndexOf(CYCLES, "2026-10-22")).toBe(0);
    expect(cycleIndexOf(CYCLES, "2026-10-23")).toBe(1);
    expect(cycleIndexOf(CYCLES, "2026-12-23")).toBe(2);
    expect(cycleIndexOf(CYCLES, "2026-12-24")).toBe(-1);
    expect(cycleIndexOf(CYCLES, "2026-09-24")).toBe(-1);
  });
});

describe("savingsRate", () => {
  it("is saved ÷ income received, or null with no income", () => {
    expect(savingsRate(300_000, 2_000_000)).toBeCloseTo(0.15);
    expect(savingsRate(-100_000, 2_000_000)).toBeCloseTo(-0.05);
    expect(savingsRate(100_000, 0)).toBeNull();
    expect(savingsRate(0, -5)).toBeNull();
  });
});

describe("cycleSeries", () => {
  it("splits each cycle into income, fixed, saved and variable", () => {
    const s = cycleSeries(
      input({
        incomes: [
          { cents: 2_000_000, status: "received", isWindfall: false, date: "2026-10-23" },
          { cents: 500_000, status: "received", isWindfall: true, date: "2026-11-01" }, // bonus, not counted
          { cents: 2_000_000, status: "received", isWindfall: false, date: "2026-11-25" },
          { cents: 99_999, status: "expected", isWindfall: false, date: "2026-12-01" },
        ],
        windfallSpend: [{ cents: 100_000, date: "2026-11-02" }],
        occurrences: [
          { cents: 450_000, direction: "out", status: "done", dueDate: "2026-11-01" },
          { cents: 300_000, direction: "transfer", status: "done", dueDate: "2026-10-23" },
          { cents: 450_000, direction: "out", status: "skipped", dueDate: "2026-12-01" },
          { cents: 2_000_000, direction: "in", status: "done", dueDate: "2026-11-25" }, // its income row counts
        ],
        transactions: [
          { cents: 120_000, date: "2026-10-30", linkedToOccurrence: false },
          { cents: 450_000, date: "2026-11-01", linkedToOccurrence: true }, // the debit order's actual
          { cents: 80_000, date: "2026-12-10", linkedToOccurrence: false },
        ],
        potMovements: [{ cents: -50_000, date: "2026-12-05" }],
      })
    );

    expect(s.map((c) => c.income)).toEqual([0, 2_100_000, 2_000_000]);
    expect(s.map((c) => c.fixed)).toEqual([0, 450_000, 0]);
    expect(s.map((c) => c.saved)).toEqual([0, 300_000, -50_000]);
    expect(s.map((c) => c.variable)).toEqual([0, 120_000, 80_000]);
    expect(s[1].left).toBe(2_100_000 - 450_000 - 300_000 - 120_000);
    expect(s[0].savingsRate).toBeNull();
    expect(s[1].savingsRate).toBeCloseTo(300_000 / 2_100_000);
  });

  it("never counts transfers as spending", () => {
    const s = cycleSeries(
      input({
        occurrences: [{ cents: 500_000, direction: "transfer", status: "done", dueDate: "2026-12-01" }],
        potMovements: [{ cents: 200_000, date: "2026-12-02" }],
      })
    );
    expect(s[2].variable).toBe(0);
    expect(s[2].fixed).toBe(0);
    expect(s[2].saved).toBe(700_000);
  });
});

describe("potValueAt", () => {
  const moves = [
    { cents: 100_000, date: "2026-10-01" },
    { cents: 100_000, date: "2026-11-01" },
    { cents: -50_000, date: "2026-12-01" },
  ];

  it("only counts what happened on or before the date", () => {
    expect(potValueAt(10_000, moves, [], "2026-09-30")).toBe(10_000);
    expect(potValueAt(10_000, moves, [], "2026-11-15")).toBe(210_000);
    expect(potValueAt(10_000, moves, [], "2026-12-31")).toBe(160_000);
  });

  it("uses the latest valuation on or before the date, plus later movements", () => {
    const vals = [{ cents: 250_000, date: "2026-11-10" }, { cents: 999_999, date: "2027-01-01" }];
    expect(potValueAt(10_000, moves, vals, "2026-11-15")).toBe(250_000);
    expect(potValueAt(10_000, moves, vals, "2026-12-15")).toBe(200_000); // 250k − 50k withdrawal
  });
});

describe("netWorthSeries", () => {
  it("adds every pot's value at each date", () => {
    const pots = [
      { openingCents: 100_000, movements: [{ cents: 50_000, date: "2026-11-01" }], valuations: [] },
      { openingCents: 0, movements: [], valuations: [{ cents: 300_000, date: "2026-12-01" }] },
    ];
    expect(netWorthSeries(pots, ["2026-10-31", "2026-11-30", "2026-12-31"])).toEqual([100_000, 150_000, 450_000]);
  });
});

describe("accountsTotalSeries", () => {
  it("is opening + income − spending − into pots, up to each date", () => {
    const flows = {
      incomes: [{ cents: 2_000_000, date: "2026-11-25" }],
      spending: [{ cents: 300_000, date: "2026-11-30" }, { cents: 100_000, date: "2026-12-10" }],
      potMovements: [{ cents: 500_000, date: "2026-11-26" }, { cents: -50_000, date: "2026-12-05" }],
    };
    expect(accountsTotalSeries(100_000, flows, ["2026-11-24", "2026-11-30", "2026-12-31"])).toEqual([
      100_000,
      100_000 + 2_000_000 - 300_000 - 500_000,
      100_000 + 2_000_000 - 400_000 - 450_000,
    ]);
  });
});

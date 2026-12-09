import { describe, it, expect } from "vitest";
import {
  computeCycleBudget,
  deductionsTotalCents,
  payslipDifferenceCents,
  parsePayslipInput,
  validateAllocation,
  type BudgetInputs,
} from "./budget";

function inputs(partial: Partial<BudgetInputs>): BudgetInputs {
  return {
    incomes: [],
    windfallSpendCents: [],
    occurrences: [],
    variableSpendCents: 0,
    daysLeft: 10,
    ...partial,
  };
}

describe("computeCycleBudget", () => {
  it("is income received minus committed minus variable spend", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 2_000_000, status: "received", isWindfall: false }],
        occurrences: [
          { cents: 450_000, direction: "out", status: "done" },
          { cents: 60_000, direction: "out", status: "upcoming" },
        ],
        variableSpendCents: 300_000,
      })
    );
    expect(b.incomeReceived).toBe(2_000_000);
    expect(b.committedOut).toBe(510_000);
    expect(b.variableSpend).toBe(300_000);
    expect(b.safeToSpend).toBe(1_190_000);
  });

  it("does not count expected income in Safe to Spend, but reports it", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [
          { cents: 100_000, status: "received", isWindfall: false },
          { cents: 50_000, status: "expected", isWindfall: false },
        ],
        // An unconfirmed salary occurrence
        occurrences: [{ cents: 2_500_000, direction: "in", status: "upcoming" }],
      })
    );
    expect(b.incomeReceived).toBe(100_000);
    expect(b.incomeExpected).toBe(2_550_000);
    expect(b.safeToSpend).toBe(100_000);
  });

  it("never counts a confirmed salary twice (its income row is the actual)", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 2_500_000, status: "received", isWindfall: false }],
        occurrences: [{ cents: 2_500_000, direction: "in", status: "done" }],
      })
    );
    expect(b.incomeReceived).toBe(2_500_000);
    expect(b.incomeExpected).toBe(0);
    expect(b.safeToSpend).toBe(2_500_000);
  });

  it("excludes bonuses until part is released to spend", () => {
    const unallocated = computeCycleBudget(
      inputs({ incomes: [{ cents: 1_000_000, status: "received", isWindfall: true }] })
    );
    expect(unallocated.incomeReceived).toBe(0);
    expect(unallocated.safeToSpend).toBe(0);

    const released = computeCycleBudget(
      inputs({
        incomes: [{ cents: 1_000_000, status: "received", isWindfall: true }],
        windfallSpendCents: [200_000],
      })
    );
    expect(released.incomeReceived).toBe(200_000);
    expect(released.safeToSpend).toBe(200_000);
  });

  it("ignores skipped occurrences", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 100_000, status: "received", isWindfall: false }],
        occurrences: [
          { cents: 40_000, direction: "out", status: "skipped" },
          { cents: 999_999, direction: "in", status: "skipped" },
        ],
      })
    );
    expect(b.committedOut).toBe(0);
    expect(b.incomeExpected).toBe(0);
    expect(b.safeToSpend).toBe(100_000);
  });

  it("subtracts savings transfers (committed_save)", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 1_000_000, status: "received", isWindfall: false }],
        occurrences: [{ cents: 150_000, direction: "transfer", status: "upcoming" }],
      })
    );
    expect(b.committedSave).toBe(150_000);
    expect(b.safeToSpend).toBe(850_000);
  });

  it("splits Safe to Spend per day left, floored at zero", () => {
    expect(
      computeCycleBudget(
        inputs({
          incomes: [{ cents: 100_000, status: "received", isWindfall: false }],
          daysLeft: 3,
        })
      ).perDay
    ).toBe(33_333);

    expect(
      computeCycleBudget(inputs({ variableSpendCents: 5_000, daysLeft: 3 })).perDay
    ).toBe(0);

    // daysLeft 0 is treated as 1 (payday is today)
    expect(
      computeCycleBudget(
        inputs({ incomes: [{ cents: 500, status: "received", isWindfall: false }], daysLeft: 0 })
      ).perDay
    ).toBe(500);
  });
});

describe("validateAllocation", () => {
  it("accepts splits that fit what's left", () => {
    expect(validateAllocation(100_000, 0, [{ target: "spend", cents: 100_000 }])).toBeNull();
    expect(
      validateAllocation(100_000, 40_000, [
        { target: "spend", cents: 30_000 },
        { target: "aside", cents: 30_000 },
      ])
    ).toBeNull();
  });

  it("rejects over-allocation, empty and non-positive splits", () => {
    expect(validateAllocation(100_000, 40_000, [{ target: "spend", cents: 60_001 }])).toMatch(/more than/);
    expect(validateAllocation(100_000, 0, [])).toMatch(/at least one/);
    expect(validateAllocation(100_000, 0, [{ target: "spend", cents: 0 }])).toMatch(/greater than zero/);
  });
});

describe("payslip helpers", () => {
  it("totals deductions in cents", () => {
    expect(deductionsTotalCents({ paye: 4512.33, uif: 177.12, retirement: 1500 })).toBe(618945);
    expect(deductionsTotalCents(null)).toBe(0);
  });

  it("reports how far gross − deductions is from net", () => {
    expect(payslipDifferenceCents(3_000_000, 2_381_055, { paye: 4512.33, uif: 177.12, retirement: 1500 })).toBe(0);
    expect(payslipDifferenceCents(3_000_000, 2_400_000, { paye: 5000 })).toBe(100_000);
    expect(payslipDifferenceCents(null, 2_400_000, { paye: 5000 })).toBeNull();
  });
});

describe("parsePayslipInput", () => {
  it("keeps filled fields and drops blanks and zeros", () => {
    expect(parsePayslipInput({ gross: "30 000,00", deductions: { paye: "4512.33", uif: "", medical: "0" } })).toEqual({
      grossAmount: "30000.00",
      deductions: { paye: 4512.33 },
    });
    expect(parsePayslipInput(null)).toEqual({ grossAmount: null, deductions: null });
  });

  it("rejects junk", () => {
    expect(() => parsePayslipInput({ gross: "abc" })).toThrow(/gross/);
    expect(() => parsePayslipInput({ deductions: { uif: "-5" } })).toThrow(/UIF/);
  });
});

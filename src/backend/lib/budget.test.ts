import { describe, it, expect } from "vitest";
import {
  budgetStatus,
  computeCycleBudget,
  effectiveBudgets,
  unallocatedCents,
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

describe("plannedIncome", () => {
  it("is received + expected income, leaving out expected bonuses", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [
          { cents: 100_000, status: "received", isWindfall: false },
          { cents: 50_000, status: "expected", isWindfall: false },
          { cents: 900_000, status: "expected", isWindfall: true },
        ],
        windfallSpendCents: [20_000],
        occurrences: [{ cents: 2_000_000, direction: "in", status: "upcoming" }],
      })
    );
    expect(b.plannedIncome).toBe(100_000 + 20_000 + 50_000 + 2_000_000);
  });
});

describe("effectiveBudgets", () => {
  const C = ["2026-10-23", "2026-11-25", "2026-12-25", "2027-01-25"]; // consecutive cycle starts

  it("uses the base amount every cycle from the budget's first cycle", () => {
    const r = effectiveBudgets(
      { baseCents: 200_000, startCycle: C[1], rolloverFromCycle: null, overrides: {} },
      C,
      { [C[1]]: 50_000 }
    );
    expect(r[C[0]]).toBeUndefined();
    expect(r[C[1]]).toEqual({ budget: 200_000, carriedIn: 0, spent: 50_000, left: 150_000 });
    expect(r[C[2]].budget).toBe(200_000);
  });

  it("applies an override to one cycle only", () => {
    const r = effectiveBudgets(
      { baseCents: 200_000, startCycle: C[0], rolloverFromCycle: null, overrides: { [C[1]]: 350_000 } },
      C,
      {}
    );
    expect([r[C[0]].budget, r[C[1]].budget, r[C[2]].budget]).toEqual([200_000, 350_000, 200_000]);
  });

  it("rolls unspent money into the next cycle", () => {
    const r = effectiveBudgets(
      { baseCents: 200_000, startCycle: C[0], rolloverFromCycle: C[0], overrides: {} },
      C,
      { [C[0]]: 150_000, [C[1]]: 100_000 }
    );
    expect(r[C[1]]).toEqual({ budget: 250_000, carriedIn: 50_000, spent: 100_000, left: 150_000 });
    expect(r[C[2]].carriedIn).toBe(150_000);
    expect(r[C[2]].budget).toBe(350_000);
  });

  it("does not carry an overspend", () => {
    const r = effectiveBudgets(
      { baseCents: 200_000, startCycle: C[0], rolloverFromCycle: C[0], overrides: {} },
      C,
      { [C[0]]: 260_000 }
    );
    expect(r[C[0]].left).toBe(-60_000);
    expect(r[C[1]]).toMatchObject({ budget: 200_000, carriedIn: 0 });
  });

  it("only carries from the cycle rollover was switched on", () => {
    const r = effectiveBudgets(
      { baseCents: 200_000, startCycle: C[0], rolloverFromCycle: C[2], overrides: {} },
      C,
      { [C[0]]: 0, [C[1]]: 0, [C[2]]: 50_000 }
    );
    expect(r[C[1]].carriedIn).toBe(0);
    expect(r[C[2]].carriedIn).toBe(0);
    expect(r[C[3]].carriedIn).toBe(150_000);
  });

  it("carries an override's leftover too", () => {
    const r = effectiveBudgets(
      { baseCents: 100_000, startCycle: C[0], rolloverFromCycle: C[0], overrides: { [C[0]]: 300_000 } },
      C,
      { [C[0]]: 100_000 }
    );
    expect(r[C[1]].budget).toBe(300_000); // 100k base + 200k carried
  });
});

describe("budgetStatus", () => {
  it("is ok below 80%, warn from 80% to 100%, over above 100%", () => {
    expect(budgetStatus(79_999, 100_000)).toBe("ok");
    expect(budgetStatus(80_000, 100_000)).toBe("warn");
    expect(budgetStatus(100_000, 100_000)).toBe("warn");
    expect(budgetStatus(100_001, 100_000)).toBe("over");
    expect(budgetStatus(0, 0)).toBe("ok");
    expect(budgetStatus(1, 0)).toBe("over");
  });
});

describe("unallocatedCents", () => {
  it("is planned income − committed − budgets", () => {
    expect(unallocatedCents(2_500_000, 900_000, [300_000, 200_000])).toBe(1_100_000);
    expect(unallocatedCents(1_000_000, 900_000, [300_000])).toBe(-200_000);
  });
});

describe("pot movements", () => {
  it("counts one-off contributions as saved, net of withdrawals", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 1_000_000, status: "received", isWindfall: false }],
        potMovementsCents: [200_000, -50_000],
      })
    );
    expect(b.committedSave).toBe(150_000);
    expect(b.safeToSpend).toBe(850_000);
  });

  it("lets a withdrawal raise Safe to Spend", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 100_000, status: "received", isWindfall: false }],
        potMovementsCents: [-200_000],
        variableSpendCents: 250_000,
      })
    );
    expect(b.safeToSpend).toBe(50_000);
  });

  it("keeps pot transfers out of variable spend", () => {
    const b = computeCycleBudget(
      inputs({
        incomes: [{ cents: 1_000_000, status: "received", isWindfall: false }],
        occurrences: [{ cents: 300_000, direction: "transfer", status: "done" }],
        potMovementsCents: [100_000],
        variableSpendCents: 50_000,
      })
    );
    expect(b.variableSpend).toBe(50_000);
    expect(b.committedOut).toBe(0);
    expect(b.committedSave).toBe(400_000);
  });
});

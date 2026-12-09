import { describe, it, expect } from "vitest";
import { toCents, fromCents, sumCents, parseAmountInput } from "./money";

describe("toCents", () => {
  it("converts numeric strings and numbers exactly", () => {
    expect(toCents("123.45")).toBe(12345);
    expect(toCents("0.10")).toBe(10);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents("-50.5")).toBe(-5050);
    expect(toCents("1000")).toBe(100000);
  });
});

describe("fromCents", () => {
  it("formats as a numeric(12,2) string", () => {
    expect(fromCents(12345)).toBe("123.45");
    expect(fromCents(5)).toBe("0.05");
    expect(fromCents(-5050)).toBe("-50.50");
    expect(fromCents(0)).toBe("0.00");
  });
});

describe("sumCents", () => {
  it("adds without floating-point drift", () => {
    expect(sumCents(["0.10", "0.20", "0.30"])).toBe(60);
    expect(fromCents(sumCents(Array(10).fill("0.10")))).toBe("1.00");
  });
});

describe("parseAmountInput", () => {
  it("parses positive amounts with up to 2 decimals", () => {
    expect(parseAmountInput("250")).toBe(25000);
    expect(parseAmountInput(" 1 250,50 ")).toBe(125050); // en-ZA style
    expect(parseAmountInput("99.9")).toBe(9990);
  });

  it("rejects zero, negatives, junk and extra decimals", () => {
    expect(parseAmountInput("0")).toBeNull();
    expect(parseAmountInput("-5")).toBeNull();
    expect(parseAmountInput("abc")).toBeNull();
    expect(parseAmountInput("1.234")).toBeNull();
    expect(parseAmountInput("")).toBeNull();
    expect(parseAmountInput(null)).toBeNull();
  });
});

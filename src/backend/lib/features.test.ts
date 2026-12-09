import { describe, it, expect } from "vitest";
import { featuresForMode, mobileNav, navItems, routeAllowed, type Features } from "./features";

const ALL_ON: Features = { budget: true, parentBilling: true, savings: true };
const BILLING_ONLY: Features = { budget: false, parentBilling: true, savings: false };

describe("featuresForMode (migration)", () => {
  it("gives Allowance users budget on and billing off", () => {
    expect(featuresForMode("ALLOWANCE")).toEqual({ budget: true, parentBilling: false, savings: true });
  });

  it("gives Invoice users budget and billing, so they keep Statements", () => {
    const f = featuresForMode("INVOICE");
    expect(f).toEqual({ budget: true, parentBilling: true, savings: true });
    expect(navItems(f).map((i) => i.id)).toContain("statements");
    expect(routeAllowed("/invoices", f)).toBe(true);
    expect(routeAllowed("/invoices/abc/pdf", f)).toBe(true);
  });
});

describe("navItems", () => {
  it("lists everything, in order, when all features are on", () => {
    expect(navItems(ALL_ON).map((i) => i.id)).toEqual([
      "dashboard", "activity", "schedule", "income", "budgets", "pots", "statements", "analytics", "settings",
    ]);
  });

  it("hides sections whose feature is off", () => {
    expect(navItems(BILLING_ONLY).map((i) => i.id)).toEqual([
      "dashboard", "activity", "statements", "analytics", "settings",
    ]);
  });
});

describe("mobileNav", () => {
  it("puts Budgets in the bar and the rest under More", () => {
    const { bar, more } = mobileNav(ALL_ON);
    expect(bar.map((i) => i.id)).toEqual(["dashboard", "activity", "budgets"]);
    expect(bar[0].label).toBe("Home");
    expect(more.map((i) => i.id)).toEqual(["schedule", "income", "pots", "statements", "analytics", "settings"]);
  });

  it("falls back to Statements when budgeting is off", () => {
    expect(mobileNav(BILLING_ONLY).bar.map((i) => i.id)).toEqual(["dashboard", "activity", "statements"]);
  });

  it("never loses an enabled section between bar and More", () => {
    for (const f of [ALL_ON, BILLING_ONLY, { budget: false, parentBilling: false, savings: true }]) {
      const { bar, more } = mobileNav(f);
      expect([...bar, ...more].map((i) => i.id).sort()).toEqual(navItems(f).map((i) => i.id).sort());
    }
  });
});

describe("routeAllowed", () => {
  it("blocks pages for features that are off, and only those", () => {
    expect(routeAllowed("/budgets", BILLING_ONLY)).toBe(false);
    expect(routeAllowed("/pots", BILLING_ONLY)).toBe(false);
    expect(routeAllowed("/invoices/new", { ...ALL_ON, parentBilling: false })).toBe(false);
    expect(routeAllowed("/dashboard", BILLING_ONLY)).toBe(true);
    expect(routeAllowed("/expenses/123/edit", BILLING_ONLY)).toBe(true);
    expect(routeAllowed("/schedules-archive", BILLING_ONLY)).toBe(true); // prefix must be a whole segment
  });
});

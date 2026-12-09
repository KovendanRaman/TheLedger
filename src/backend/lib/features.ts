/**
 * Feature switches that replace the old INVOICE / ALLOWANCE app modes
 * (docs/SPEC-salary-mode.md §3). Pure: no React, no DB.
 */

export interface Features {
  /** Pay cycle, Schedule, Income, Budgets, Safe to Spend. */
  budget: boolean;
  /** Billable toggle, Statements, parent share links. */
  parentBilling: boolean;
  /** Savings & investment pots. */
  savings: boolean;
}

export type LegacyAppMode = "INVOICE" | "ALLOWANCE";

/** Migration rule: Allowance users get budget on and billing off; Invoice users get both. */
export function featuresForMode(mode: LegacyAppMode): Features {
  return { budget: true, parentBilling: mode === "INVOICE", savings: true };
}

export type NavId =
  | "dashboard"
  | "activity"
  | "schedule"
  | "income"
  | "budgets"
  | "pots"
  | "statements"
  | "analytics"
  | "settings";

export interface NavItem {
  id: NavId;
  href: string;
  label: string;
}

const ALL: (NavItem & { needs?: keyof Features })[] = [
  { id: "dashboard", href: "/dashboard", label: "Dashboard" },
  { id: "activity", href: "/expenses", label: "Activity" },
  { id: "schedule", href: "/schedule", label: "Schedule", needs: "budget" },
  { id: "income", href: "/income", label: "Income", needs: "budget" },
  { id: "budgets", href: "/budgets", label: "Budgets", needs: "budget" },
  { id: "pots", href: "/pots", label: "Savings", needs: "savings" },
  { id: "statements", href: "/invoices", label: "Statements", needs: "parentBilling" },
  { id: "analytics", href: "/analytics", label: "Analytics" },
  { id: "settings", href: "/settings", label: "Settings" },
];

/** Sidebar items, in order, for the features that are on. */
export function navItems(f: Features): NavItem[] {
  return ALL.filter((i) => !i.needs || f[i.needs]).map(({ id, href, label }) => ({ id, href, label }));
}

/**
 * Phone navigation: four bar slots around the central Add button, and the
 * rest behind "More". The fourth slot is the most useful section that's on.
 */
export function mobileNav(f: Features): { bar: NavItem[]; more: NavItem[] } {
  const items = navItems(f);
  const pick = (id: NavId) => items.find((i) => i.id === id);
  const fourth = pick("budgets") ?? pick("statements") ?? pick("analytics")!;
  const bar = [pick("dashboard")!, pick("activity")!, fourth];
  const more = items.filter((i) => !bar.includes(i));
  return { bar: [{ ...bar[0], label: "Home" }, bar[1], bar[2]], more };
}

/** Pages that belong to a feature. Others are always available. */
const ROUTE_FEATURE: [prefix: string, feature: keyof Features][] = [
  ["/schedule", "budget"],
  ["/income", "budget"],
  ["/budgets", "budget"],
  ["/setup", "budget"],
  ["/pots", "savings"],
  ["/invoices", "parentBilling"],
];

/** Whether a page should be reachable with these features. */
export function routeAllowed(pathname: string, f: Features): boolean {
  const match = ROUTE_FEATURE.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return !match || f[match[1]];
}

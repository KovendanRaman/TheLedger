import type {
  Transaction,
  Invoice,
  Category,
  UserProfile,
  ParentalLink,
  ParentalViewRow,
  Account,
  Schedule,
  CycleView,
} from "@/backend/lib/types/database.types";
import { addDays, daysLeft, getCycleOffset, todayISO, type CycleSettings } from "@/backend/lib/cycle";
import { occurrenceDates } from "@/backend/lib/schedule";

export const IS_MOCK_MODE =
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

// ─── Mock Profile ─────────────────────────────────────────────
export const MOCK_PROFILE: UserProfile = {
  id: "mock-user-001",
  email: "thabo@myuniversity.ac.za",
  full_name: "Thabo Dlamini",
  is_sharing_enabled: true,
  theme: "light",
  // Mock mode shows everything, including parent billing.
  features: { budget: true, parentBilling: true, savings: true },
  onboardedAt: "2026-01-01T00:00:00.000Z",
  paydayDay: 25,
  paydayAdjust: "prev_business_day",
};

// ─── Mock Categories ─────────────────────────────────────────
export const MOCK_CATEGORIES: Category[] = [
  { id: "cat-1", user_id: null, name: "Fuel",          color: "#f59e0b", created_at: "" },
  { id: "cat-2", user_id: null, name: "Groceries",     color: "#10b981", created_at: "" },
  { id: "cat-3", user_id: null, name: "Fast Food",     color: "#ef4444", created_at: "" },
  { id: "cat-4", user_id: null, name: "Transport",     color: "#3b82f6", created_at: "" },
  { id: "cat-5", user_id: null, name: "Stationery",    color: "#8b5cf6", created_at: "" },
  { id: "cat-6", user_id: null, name: "Clothing",      color: "#ec4899", created_at: "" },
  { id: "cat-7", user_id: null, name: "Accommodation", color: "#14b8a6", created_at: "" },
  { id: "cat-8", user_id: null, name: "Entertainment", color: "#f97316", created_at: "" },
  { id: "cat-9", user_id: null, name: "Other",         color: "#6b7280", created_at: "" },
];

// ─── Mock Invoice ─────────────────────────────────────────────
export const MOCK_INVOICES: Invoice[] = [
  {
    id: "inv-001",
    user_id: "mock-user-001",
    month_label: "March 2026",
    total_amount: 1_450.00,
    status: "open",
    generated_at: "2026-03-10T09:00:00Z",
  },
  {
    id: "inv-002",
    user_id: "mock-user-001",
    month_label: "February 2026",
    total_amount: 2_120.50,
    status: "paid",
    generated_at: "2026-02-28T14:30:00Z",
  },
];

// ─── Mock Transactions ────────────────────────────────────────
export const MOCK_TRANSACTIONS: Transaction[] = [
  {
    id: "txn-001",
    user_id: "mock-user-001",
    amount: 580.00,
    description: "Checkers groceries",
    category_id: "cat-2",
    is_invoicable: true,
    status: "invoiced",
    invoice_id: "inv-001",
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-08",
    created_at: "2026-03-08T11:00:00Z",
    categories: { name: "Groceries", color: "#10b981" },
  },
  {
    id: "txn-002",
    user_id: "mock-user-001",
    amount: 320.00,
    description: "Uber ride to campus",
    category_id: "cat-4",
    is_invoicable: true,
    status: "invoiced",
    invoice_id: "inv-001",
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-07",
    created_at: "2026-03-07T08:30:00Z",
    categories: { name: "Transport", color: "#3b82f6" },
  },
  {
    id: "txn-003",
    user_id: "mock-user-001",
    amount: 550.00,
    description: "Textbooks & stationery",
    category_id: "cat-5",
    is_invoicable: true,
    status: "invoiced",
    invoice_id: "inv-001",
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-05",
    created_at: "2026-03-05T10:00:00Z",
    categories: { name: "Stationery", color: "#8b5cf6" },
  },
  {
    id: "txn-004",
    user_id: "mock-user-001",
    amount: 89.90,
    description: "Uber Eats — McDonald's",
    category_id: "cat-3",
    is_invoicable: false,
    status: "pending",
    invoice_id: null,
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-10",
    created_at: "2026-03-10T19:45:00Z",
    categories: { name: "Fast Food", color: "#ef4444" },
  },
  {
    id: "txn-005",
    user_id: "mock-user-001",
    amount: 450.00,
    description: "Res accommodation top-up",
    category_id: "cat-7",
    is_invoicable: true,
    status: "pending",
    invoice_id: null,
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-09",
    created_at: "2026-03-09T07:00:00Z",
    categories: { name: "Accommodation", color: "#14b8a6" },
  },
  {
    id: "txn-006",
    user_id: "mock-user-001",
    amount: 200.00,
    description: "Engen fuel",
    category_id: "cat-1",
    is_invoicable: true,
    status: "pending",
    invoice_id: null,
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-09",
    created_at: "2026-03-09T16:20:00Z",
    categories: { name: "Fuel", color: "#f59e0b" },
  },
  {
    id: "txn-007",
    user_id: "mock-user-001",
    amount: 65.00,
    description: "Vida e Caffè coffee",
    category_id: "cat-8",
    is_invoicable: false,
    status: "pending",
    invoice_id: null,
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-03-11",
    created_at: "2026-03-11T08:10:00Z",
    categories: { name: "Entertainment", color: "#f97316" },
  },
  // February — paid invoice transactions
  {
    id: "txn-008",
    user_id: "mock-user-001",
    amount: 780.00,
    description: "Monthly groceries — Pick n Pay",
    category_id: "cat-2",
    is_invoicable: true,
    status: "paid",
    invoice_id: "inv-002",
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-02-20",
    created_at: "2026-02-20T12:00:00Z",
    categories: { name: "Groceries", color: "#10b981" },
  },
  {
    id: "txn-009",
    user_id: "mock-user-001",
    amount: 1_340.50,
    description: "Lab coat & scrubs — Clicks",
    category_id: "cat-6",
    is_invoicable: true,
    status: "paid",
    invoice_id: "inv-002",
    account_id: "acc-001",
    occurrence_id: null,
    date: "2026-02-15",
    created_at: "2026-02-15T14:00:00Z",
    categories: { name: "Clothing", color: "#ec4899" },
  },
];

// ─── Mock Parental View ───────────────────────────────────────
export const MOCK_PARENTAL_ROWS: ParentalViewRow[] = MOCK_TRANSACTIONS
  .filter((t) => t.status === "invoiced" && t.is_invoicable)
  .map((t) => ({
    id: t.id,
    amount: t.amount,
    description: t.description,
    category_name: t.categories?.name ?? null,
    category_color: t.categories?.color ?? null,
    status: t.status,
    date: t.date,
    invoice_id: t.invoice_id,
    account_id: "acc-001",
    occurrence_id: null,
    month_label: "March 2026",
  }));

// ─── Derived stats (used in dashboard) ────────────────────────
export function getMockStats() {
  const totalSpend = MOCK_TRANSACTIONS.reduce((s, t) => s + t.amount, 0);
  const invoicableTotal = MOCK_TRANSACTIONS
    .filter((t) => t.is_invoicable && t.status !== "paid")
    .reduce((s, t) => s + t.amount, 0);
  const pendingCount = MOCK_TRANSACTIONS.filter((t) => t.status === "pending").length;
  return { totalSpend, invoicableTotal, pendingCount };
}

export function getMockTxnCountByInvoice(): Record<string, number> {
  const counts: Record<string, number> = {};
  MOCK_TRANSACTIONS.forEach((t) => {
    if (t.invoice_id) {
      counts[t.invoice_id] = (counts[t.invoice_id] ?? 0) + 1;
    }
  });
  return counts;
}

export const MOCK_PARENTAL_KEY = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

// ─── Mock Parental Links ──────────────────────────────────────
export const MOCK_PARENTAL_LINKS: ParentalLink[] = [
  {
    id: "plink-001",
    user_id: "mock-user-001",
    key: MOCK_PARENTAL_KEY,
    label: "Mom",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "plink-002",
    user_id: "mock-user-001",
    key: "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    label: "Dad",
    created_at: "2026-01-02T00:00:00Z",
  },
];

// ─── Mock Accounts ────────────────────────────────────────────
export const MOCK_ACCOUNTS: Account[] = [
  {
    id: "acc-001",
    name: "Current account",
    type: "current",
    opening_balance: 3000,
    credit_limit: null,
    is_default: true,
    is_archived: false,
    balance: 1840.5,
  },
  {
    id: "acc-002",
    name: "Credit card",
    type: "credit_card",
    opening_balance: 0,
    credit_limit: 10000,
    is_default: false,
    is_archived: false,
    balance: -1250,
  },
];

// ─── Mock Schedules ───────────────────────────────────────────
const MOCK_CYCLE: CycleSettings = { paydayDay: 25, paydayAdjust: "prev_business_day" };

export const MOCK_SCHEDULES: Schedule[] = [
  {
    id: "sch-001", name: "Rent", amount: 4500, direction: "out", kind: "debit_order",
    frequency: "monthly", day_of_month: 1, on_payday: false, month: null, weekday: null,
    start_date: "2026-01-01", end_date: null, is_active: true, category_id: "cat-7",
    account_id: "acc-001", pot_id: null, to_account_id: null, auto_confirm: true, amount_is_estimate: false,
  },
  {
    id: "sch-002", name: "Spotify", amount: 69.99, direction: "out", kind: "subscription",
    frequency: "monthly", day_of_month: 10, on_payday: false, month: null, weekday: null,
    start_date: "2026-01-01", end_date: null, is_active: true, category_id: "cat-8",
    account_id: "acc-002", pot_id: null, to_account_id: null, auto_confirm: true, amount_is_estimate: false,
  },
  {
    id: "sch-003", name: "Electricity", amount: 600, direction: "out", kind: "debit_order",
    frequency: "monthly", day_of_month: 15, on_payday: false, month: null, weekday: null,
    start_date: "2026-01-01", end_date: null, is_active: true, category_id: "cat-9",
    account_id: "acc-001", pot_id: null, to_account_id: null, auto_confirm: false, amount_is_estimate: true,
  },
];

/** Previous, current and next cycles with occurrences, for mock mode. */
export function getMockScheduleView(): { today: string; cycles: CycleView[]; schedules: Schedule[] } {
  const today = todayISO();
  const cycles = [-1, 0, 1].map((n) => {
    const c = getCycleOffset(today, MOCK_CYCLE, n);
    const occurrences = MOCK_SCHEDULES.flatMap((s) =>
      occurrenceDates(
        {
          frequency: s.frequency, dayOfMonth: s.day_of_month, onPayday: s.on_payday,
          month: s.month, weekday: s.weekday, startDate: s.start_date, endDate: s.end_date,
        },
        c.start,
        c.end,
        MOCK_CYCLE
      ).map((d) => {
        const past = d <= today;
        const status = past && s.auto_confirm ? ("done" as const) : ("upcoming" as const);
        return {
          id: `${s.id}-${d}`, schedule_id: s.id, name: s.name, kind: s.kind, direction: s.direction,
          scheduled_date: d, due_date: d, expected_amount: s.amount,
          actual_amount: status === "done" ? s.amount : null, status, is_override: false,
          auto_confirm: s.auto_confirm, amount_is_estimate: s.amount_is_estimate,
          transaction_id: null,
          income_id: null,
          categories: MOCK_CATEGORIES.find((cat) => cat.id === s.category_id) ?? null,
        };
      })
    ).sort((a, b) => a.due_date.localeCompare(b.due_date));
    return { ...c, occurrences };
  });
  return { today, cycles, schedules: MOCK_SCHEDULES };
}

// ─── Mock Income ──────────────────────────────────────────────

/** A small income history for mock mode: salary each cycle and one bonus. */
export function getMockIncomeView() {
  const today = todayISO();
  const ranges = [1, 0, -1, -2].map((n) => getCycleOffset(today, MOCK_CYCLE, n));
  const salary = (start: string, i: number) => ({
    id: `inc-sal-${i}`, user_id: "mock-user-001", amount: 23810.55, gross_amount: 30000,
    deductions: { paye: 4512.33, uif: 177.12, retirement: 1500 }, source: "Salary – Acme Ltd",
    type: "salary" as const, status: "received" as const, account_id: "acc-001",
    schedule_id: "sch-sal", occurrence_id: `occ-sal-${i}`, date: start, created_at: start,
  });
  const bonus = {
    id: "inc-bonus", user_id: "mock-user-001", amount: 15000, gross_amount: null, deductions: null,
    source: "Year-end bonus", type: "bonus" as const, status: "received" as const, account_id: "acc-001",
    schedule_id: null, occurrence_id: null, date: ranges[1].start, created_at: ranges[1].start,
  };
  const cycles = ranges.map((c, i) => {
    const incomes = i === 0 ? [] : i === 1 ? [salary(c.start, i), bonus] : [salary(c.start, i)];
    const expected =
      i === 0
        ? [{
            id: "occ-next", schedule_id: "sch-sal", name: "Salary – Acme Ltd", kind: "salary" as const,
            direction: "in" as const, scheduled_date: c.start, due_date: c.start, expected_amount: 23810.55,
            actual_amount: null, status: "upcoming" as const, is_override: false, auto_confirm: false,
            amount_is_estimate: false, transaction_id: null, income_id: null, categories: null,
          }]
        : [];
    const receivedTotal = incomes.reduce((s, x) => s + x.amount, 0);
    const expectedTotal = expected.reduce((s, x) => s + x.expected_amount, 0);
    return { ...c, incomes, expected, receivedTotal, expectedTotal };
  });
  return {
    today,
    cycles,
    windfalls: [
      {
        income: bonus,
        allocations: [{ id: "alloc-1", target: "aside" as const, amount: 5000, date: ranges[1].start }],
        allocated: 5000,
        remaining: 10000,
      },
    ],
  };
}

// ─── Mock Budgets ─────────────────────────────────────────────

/** Budgets for mock mode: a few envelopes with different statuses. */
export function getMockBudgetView(): import("@/backend/actions/budgets").BudgetView {
  const today = todayISO();
  const plan: Record<string, { base: number; spent: number; carried?: number; override?: number }> = {
    "cat-2": { base: 2500, spent: 1840.2 },
    "cat-3": { base: 800, spent: 760, carried: 0 },
    "cat-1": { base: 1200, spent: 1410 },
    "cat-8": { base: 600, spent: 120, carried: 150, override: 400 },
  };
  const categories = MOCK_CATEGORIES.map((c, i) => ({ ...c, kind: "expense" as const, is_archived: false, sort_order: i }));
  const cycles = [-1, 0, 1].map((n) => {
    const c = getCycleOffset(today, MOCK_CYCLE, n);
    const factor = n === 1 ? 0 : 1; // nothing spent next cycle yet
    const envelopes = categories.map((cat) => {
      const p = plan[cat.id];
      const spent = (p?.spent ?? (cat.id === "cat-4" ? 340 : 0)) * factor;
      const budget = p ? (p.override ?? p.base) + (p.carried ?? 0) : 0;
      const pct = budget > 0 ? spent / budget : spent > 0 ? 2 : 0;
      return {
        category: cat,
        budgetId: p ? `bud-${cat.id}` : null,
        inCycle: !!p,
        baseAmount: p?.base ?? null,
        overrideAmount: p?.override ?? null,
        rollover: p?.carried !== undefined,
        budget,
        carriedIn: p?.carried ?? 0,
        spent,
        left: budget - spent,
        status: (pct > 1 ? "over" : pct >= 0.8 ? "warn" : "ok") as "ok" | "warn" | "over",
      };
    });
    const budgeted = envelopes.reduce((s, e) => s + e.budget - e.carriedIn, 0);
    return {
      ...c,
      envelopes,
      uncategorisedSpent: 95 * factor,
      plannedIncome: 23810.55,
      committed: 5169.99,
      budgeted,
      unallocated: 23810.55 - 5169.99 - budgeted,
    };
  });
  return { today, cycles, categories };
}

// ─── Mock Pots ────────────────────────────────────────────────

export const MOCK_POT_OPTIONS = [
  { id: "pot-emergency", name: "Emergency fund", type: "emergency" as const },
  { id: "pot-tfsa", name: "TFSA – EasyEquities", type: "tfsa" as const },
];

/** Two pots for mock mode: an emergency fund with a goal and a TFSA near its cap. */
export function getMockPotsView(): import("@/backend/actions/pots").PotsView {
  const today = todayISO();
  const ty = { start: `${today.slice(0, 4)}-03-01`, end: `${Number(today.slice(0, 4)) + 1}-03-01`, label: "2026/27" };
  return {
    today,
    taxYear: ty,
    totalValue: 18500 + 41250,
    pots: [
      {
        id: "pot-emergency", name: "Emergency fund", type: "emergency", targetAmount: 30000,
        targetDate: `${Number(today.slice(0, 4)) + 1}-06-30`, openingBalance: 10000, annualCap: null,
        isArchived: false, value: 18500, book: 18500, netContributions: 8500, growth: 0, valuedOn: null,
        taxYearContributions: 9000, capStatus: null,
        goal: { status: "needed", remaining: 11500, months: 7, perMonth: 1642.86 },
        movements: [
          { id: "m1", amount: 1500, date: today, note: "Monthly saving", accountId: "acc-001", source: "schedule" },
          { id: "m2", amount: -500, date: today, note: "Car service", accountId: "acc-001", source: "manual" },
        ],
        valuations: [],
      },
      {
        id: "pot-tfsa", name: "TFSA – EasyEquities", type: "tfsa", targetAmount: null, targetDate: null,
        openingBalance: 5000, annualCap: 36000, isArchived: false, value: 41250, book: 35000,
        netContributions: 30000, growth: 6250, valuedOn: today, taxYearContributions: 30000, capStatus: "warn",
        goal: { status: "no_target" },
        movements: [{ id: "m3", amount: 5000, date: today, note: "Year-end bonus", accountId: "acc-001", source: "bonus" }],
        valuations: [{ id: "v1", value: 41250, date: today }],
      },
    ],
  };
}

// ─── Mock home dashboard ──────────────────────────────────────

export function getMockHomeData(): import("@/backend/lib/types/database.types").AllowanceDashboardData {
  const today = todayISO();
  const cycle = getCycleOffset(today, MOCK_CYCLE, 0);
  const view = getMockScheduleView();
  const occurrences = view.cycles[1].occurrences;
  const budgets = getMockBudgetView().cycles[1];
  return {
    safeToSpend: 9214.33,
    perDay: 541.43,
    baseline: 23810.55,
    incomeExpected: 0,
    unallocatedWindfall: 10000,
    incomeToConfirm: [],
    obligations: 5169.99,
    saved: 1500,
    variableSpend: 7926.23,
    cycleStart: cycle.start,
    cycleEnd: addDays(cycle.end, -1),
    daysLeft: daysLeft(today, MOCK_CYCLE),
    recentTxns: MOCK_TRANSACTIONS.slice(0, 5),
    upcoming: occurrences.filter((o) => o.status === "upcoming"),
    envelopes: budgets.envelopes
      .filter((e) => e.inCycle)
      .map((e) => ({
        categoryId: e.category.id, name: e.category.name, color: e.category.color,
        budget: e.budget, spent: e.spent, left: e.left, status: e.status,
      })),
    pots: getMockPotsView().pots.map((p) => ({
      id: p.id, name: p.name, value: p.value, targetAmount: p.targetAmount,
      goalPct: p.targetAmount ? Math.round((p.value / p.targetAmount) * 100) : null,
    })),
    billing: { pendingTotal: 1450, pendingCount: 4, openTotal: 1450, openCount: 3 },
  };
}

// ─── Mock cycle analytics ─────────────────────────────────────

export function getMockCycleAnalytics(period: 1 | 6 | 12 | "all"): import("@/backend/actions/analytics").CycleAnalytics {
  const today = todayISO();
  const count = period === "all" ? 9 : period;
  const cycles = Array.from({ length: count }, (_, i) => {
    const c = getCycleOffset(today, MOCK_CYCLE, i - (count - 1));
    const current = i === count - 1;
    const income = current ? 23810.55 : 23810.55 + (i % 3 === 0 ? 1200 : 0);
    const fixed = 5169.99;
    const variable = current ? 7926.23 : 9000 + ((i * 1370) % 4200);
    const saved = 1500 + (i % 4) * 250;
    return {
      start: c.start, end: c.end, label: c.label, income, fixed, variable, saved,
      left: income - fixed - variable - saved, savingsRate: saved / income, billable: 300 + (i % 3) * 200,
    };
  });
  const sum = (k: "income" | "fixed" | "saved" | "variable") => cycles.reduce((s, c) => s + c[k], 0);
  return {
    today,
    cycles,
    totals: { income: sum("income"), fixed: sum("fixed"), saved: sum("saved"), variable: sum("variable"), savingsRate: sum("saved") / sum("income") },
    categories: [
      { id: "cat-2", name: "Groceries", color: "#10b981", amount: 2200 * count },
      { id: "cat-3", name: "Fast Food", color: "#ef4444", amount: 950 * count },
      { id: "cat-1", name: "Fuel", color: "#f59e0b", amount: 1300 * count },
      { id: "cat-8", name: "Entertainment", color: "#f97316", amount: 400 * count },
      { id: null, name: "Uncategorised", color: "#9ca3af", amount: 120 * count },
    ].sort((a, b) => b.amount - a.amount),
    budgets: [
      { id: "cat-1", name: "Fuel", color: "#f59e0b", budget: 1200 * count, spent: 1300 * count },
      { id: "cat-3", name: "Fast Food", color: "#ef4444", budget: 800 * count, spent: 760 * count },
      { id: "cat-2", name: "Groceries", color: "#10b981", budget: 2500 * count, spent: 2200 * count },
    ],
    netWorth: cycles.map((c, i) => ({ date: c.end, pots: 30000 + i * 3100, withAccounts: 32500 + i * 3600 })),
  };
}

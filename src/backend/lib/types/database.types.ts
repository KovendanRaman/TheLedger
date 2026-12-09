// ─── Enums ────────────────────────────────────────────────────
export type TransactionStatus = "pending" | "invoiced" | "paid";
export type InvoiceStatus = "open" | "paid";
/** @deprecated Legacy signup choice; mapped to Features. */
export type AppMode = "INVOICE" | "ALLOWANCE";
export type { Features } from "../features";
import type { Features } from "../features";
export type PaydayAdjust = "none" | "prev_business_day";
export type AccountType = "current" | "savings" | "credit_card" | "cash" | "other";
export type ScheduleDirection = "in" | "out" | "transfer";
export type ScheduleKind =
  | "salary"
  | "debit_order"
  | "scheduled_payment"
  | "subscription"
  | "savings_contribution"
  | "investment_contribution"
  | "other";
export type ScheduleFrequency = "monthly" | "annual" | "weekly" | "once";
export type OccurrenceStatus = "upcoming" | "done" | "skipped";
export type IncomeType = "salary" | "bonus" | "side" | "interest" | "gift" | "refund" | "other";
export type IncomeStatus = "expected" | "received";
export type AllocationTarget = "spend" | "aside" | "pot";
export type PotType = "emergency" | "tfsa" | "retirement" | "brokerage" | "general";

/** One part of a saved bonus split. Percentages across a preset add up to 100. */
export interface PresetSplit {
  target: AllocationTarget;
  /** Required when target = "pot". */
  potId?: string | null;
  percent: number;
}

/** Payslip deductions, for display only. */
export interface Deductions {
  paye?: number;
  uif?: number;
  retirement?: number;
  medical?: number;
  other?: number;
}

// ─── Domain types (used throughout the app) ───────────────────
// These mirror the Drizzle schema but with JS-friendly types
// (numbers instead of numeric strings, etc.)

export type Theme = "light" | "dark";

export interface UserProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  is_sharing_enabled: boolean;
  theme: Theme;
  features: Features;
  /** ISO timestamp when setup was finished or skipped; null = not yet. */
  onboardedAt: string | null;
  paydayDay: number;
  paydayAdjust: PaydayAdjust;
}

export interface Category {
  id: string;
  /** null = built-in (read-only). */
  user_id: string | null;
  name: string;
  color: string;
  kind?: "expense" | "income";
  is_archived?: boolean;
  sort_order?: number;
  created_at: string;
}

export interface Invoice {
  id: string;
  user_id: string;
  month_label: string;
  total_amount: number;
  status: InvoiceStatus;
  generated_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  amount: number;
  description: string;
  category_id: string | null;
  is_invoicable: boolean;
  status: TransactionStatus;
  invoice_id: string | null;
  account_id: string | null;
  /** Set when this transaction is the actual for a schedule occurrence. */
  occurrence_id: string | null;
  date: string;
  created_at: string;
  // Joined fields
  categories?: Pick<Category, "name" | "color"> | null;
}

export interface ParentalLink {
  id: string;
  user_id: string;
  key: string;
  label: string;
  created_at: string;
}

export interface ParentalViewRow {
  id: string;
  amount: number;
  description: string;
  category_name: string | null;
  category_color: string | null;
  status: TransactionStatus;
  date: string;
  invoice_id: string | null;
  month_label: string | null;
}

export interface Income {
  id: string;
  user_id: string;
  /** Net amount received (or expected). */
  amount: number;
  gross_amount: number | null;
  deductions: Deductions | null;
  source: string;
  type: IncomeType;
  status: IncomeStatus;
  account_id: string | null;
  schedule_id: string | null;
  occurrence_id: string | null;
  date: string;
  created_at: string;
}

export interface IncomeAllocation {
  id: string;
  target: AllocationTarget;
  potId?: string | null;
  amount: number;
  date: string;
}

/** A received bonus and how it has been split so far. */
export interface Windfall {
  income: Income;
  allocations: IncomeAllocation[];
  allocated: number;
  remaining: number;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  opening_balance: number;
  credit_limit: number | null;
  is_default: boolean;
  is_archived: boolean;
  /** opening + income − spending − into pots + transfers in − transfers out. Negative on a credit card = owed. */
  balance: number;
}

export interface Schedule {
  id: string;
  name: string;
  amount: number;
  direction: ScheduleDirection;
  kind: ScheduleKind;
  frequency: ScheduleFrequency;
  day_of_month: number | null;
  on_payday: boolean;
  month: number | null;
  weekday: number | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  category_id: string | null;
  account_id: string | null;
  /** Transfers into a pot. */
  pot_id: string | null;
  /** Transfers to another account. */
  to_account_id: string | null;
  auto_confirm: boolean;
  amount_is_estimate: boolean;
}

export interface Occurrence {
  id: string;
  schedule_id: string;
  name: string;
  kind: ScheduleKind;
  direction: ScheduleDirection;
  scheduled_date: string;
  due_date: string;
  expected_amount: number;
  actual_amount: number | null;
  status: OccurrenceStatus;
  is_override: boolean;
  auto_confirm: boolean;
  amount_is_estimate: boolean;
  transaction_id: string | null;
  income_id: string | null;
  categories: Pick<Category, "name" | "color"> | null;
}

export interface CycleView {
  start: string;
  /** Exclusive: the next payday. */
  end: string;
  label: string;
  occurrences: Occurrence[];
}

export interface DashboardEnvelope {
  categoryId: string;
  name: string;
  color: string;
  budget: number;
  spent: number;
  left: number;
  status: "ok" | "warn" | "over";
}

export interface DashboardPot {
  id: string;
  name: string;
  value: number;
  targetAmount: number | null;
  /** 0–100 towards the target, or null without one. */
  goalPct: number | null;
}

export interface DashboardBilling {
  /** Billable, not yet on a statement. */
  pendingTotal: number;
  pendingCount: number;
  /** On statements sent but not yet paid. */
  openTotal: number;
  openCount: number;
}

export interface AllowanceDashboardData {
  safeToSpend: number;
  /** Safe to Spend divided by days left, floored at 0. */
  perDay: number;
  /** Income received this cycle (bonuses only once released to spend). */
  baseline: number;
  /** Expected but not yet received this cycle (e.g. salary not confirmed). */
  incomeExpected: number;
  /** Bonus money not yet given a job, across all cycles. */
  unallocatedWindfall: number;
  /** Incoming occurrences due today or earlier that still need confirming. */
  incomeToConfirm: Occurrence[];
  /** Debit orders etc. due this cycle (done + upcoming). */
  obligations: number;
  /** Moved into pots this cycle (scheduled + one-off, net of withdrawals). */
  saved: number;
  /** Spending not linked to a schedule. */
  variableSpend: number;
  cycleStart: string;
  /** Last day of the cycle, inclusive (YYYY-MM-DD). */
  cycleEnd: string;
  daysLeft: number;
  recentTxns: Transaction[];
  /** Outgoing and savings occurrences still to come this cycle. */
  upcoming: Occurrence[];
  /** The five fullest budget envelopes this cycle. */
  envelopes: DashboardEnvelope[];
  /** Open pots (null when savings is switched off). */
  pots: DashboardPot[] | null;
  /** Parent billing summary (null when billing is switched off). */
  billing: DashboardBilling | null;
}

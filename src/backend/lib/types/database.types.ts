// ─── Enums ────────────────────────────────────────────────────
export type TransactionStatus = "pending" | "invoiced" | "paid";
export type InvoiceStatus = "open" | "paid";
export type AppMode = "INVOICE" | "ALLOWANCE";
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
  appMode: AppMode;
  paydayDay: number;
  paydayAdjust: PaydayAdjust;
}

export interface Category {
  id: string;
  user_id: string | null;
  name: string;
  color: string;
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
  amount: number;
  source: string;
  is_recurring: boolean;
  account_id: string | null;
  date: string;
  created_at: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  opening_balance: number;
  credit_limit: number | null;
  is_default: boolean;
  is_archived: boolean;
  /** opening balance + income − spending. Negative on a credit card = owed. */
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
  auto_confirm: boolean;
  amount_is_estimate: boolean;
}

export interface Occurrence {
  id: string;
  schedule_id: string;
  name: string;
  kind: ScheduleKind;
  scheduled_date: string;
  due_date: string;
  expected_amount: number;
  actual_amount: number | null;
  status: OccurrenceStatus;
  is_override: boolean;
  auto_confirm: boolean;
  amount_is_estimate: boolean;
  transaction_id: string | null;
  categories: Pick<Category, "name" | "color"> | null;
}

export interface CycleView {
  start: string;
  /** Exclusive: the next payday. */
  end: string;
  label: string;
  occurrences: Occurrence[];
}

export interface AllowanceDashboardData {
  safeToSpend: number;
  baseline: number;
  /** Debit orders etc. due this cycle (done + upcoming). */
  obligations: number;
  /** Spending not linked to a schedule. */
  variableSpend: number;
  cycleStart: string;
  /** Last day of the cycle, inclusive (YYYY-MM-DD). */
  cycleEnd: string;
  daysLeft: number;
  recentTxns: Transaction[];
  /** Occurrences still to come this cycle. */
  upcoming: Occurrence[];
}

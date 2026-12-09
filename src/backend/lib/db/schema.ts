import { sql } from "drizzle-orm";
// Relative import: drizzle-kit loads this file without the tsconfig "@/" alias.
import type { Deductions, PresetSplit } from "../types/database.types";
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  numeric,
  integer,
  date,
  timestamp,
  jsonb,
  index,
  unique,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 12, scale: 2 });

// ─── Enums ────────────────────────────────────────────────────
export const transactionStatusEnum = pgEnum("transaction_status", [
  "pending",
  "invoiced",
  "paid",
]);

export const invoiceStatusEnum = pgEnum("invoice_status", ["open", "paid"]);

/** @deprecated Replaced by feature flags in Phase 5 (spec §3). */
export const appModeEnum = pgEnum("app_mode", ["INVOICE", "ALLOWANCE"]);

export const paydayAdjustEnum = pgEnum("payday_adjust", ["none", "prev_business_day"]);

export const accountTypeEnum = pgEnum("account_type", [
  "current",
  "savings",
  "credit_card",
  "cash",
  "other",
]);

export const scheduleDirectionEnum = pgEnum("schedule_direction", ["in", "out", "transfer"]);

export const scheduleKindEnum = pgEnum("schedule_kind", [
  "salary",
  "debit_order",
  "scheduled_payment",
  "subscription",
  "savings_contribution",
  "investment_contribution",
  "other",
]);

export const scheduleFrequencyEnum = pgEnum("schedule_frequency", [
  "monthly",
  "annual",
  "weekly",
  "once",
]);

export const occurrenceStatusEnum = pgEnum("occurrence_status", ["upcoming", "done", "skipped"]);

export const incomeTypeEnum = pgEnum("income_type", [
  "salary",
  "bonus",
  "side",
  "interest",
  "gift",
  "refund",
  "other",
]);

export const incomeStatusEnum = pgEnum("income_status", ["expected", "received"]);

export const categoryKindEnum = pgEnum("category_kind", ["expense", "income"]);

/** Where part of a windfall went. */
export const allocationTargetEnum = pgEnum("allocation_target", ["spend", "aside", "pot"]);

export const potTypeEnum = pgEnum("pot_type", [
  "emergency",
  "tfsa",
  "retirement",
  "brokerage",
  "general",
]);

// ─── Users (auth + profile combined) ─────────────────────────
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  fullName: text("full_name"),
  isSharingEnabled: boolean("is_sharing_enabled").notNull().default(true),
  theme: text("theme").notNull().default("light"),
  /** @deprecated No longer read; replaced by the feature_* columns. Drop in a later release. */
  appMode: appModeEnum("app_mode").notNull().default("INVOICE"),
  /** @deprecated Copied to payday_day in Phase 1; drop in a later phase. */
  allowanceResetDay: integer("allowance_reset_day").notNull().default(1),
  paydayDay: integer("payday_day").notNull().default(25),
  paydayAdjust: paydayAdjustEnum("payday_adjust").notNull().default("prev_business_day"),
  // Feature switches (spec §3), replacing app_mode.
  featureBudget: boolean("feature_budget").notNull().default(true),
  featureParentBilling: boolean("feature_parent_billing").notNull().default(false),
  featureSavings: boolean("feature_savings").notNull().default(true),
  /** When the setup wizard was finished or skipped; null = show it. */
  onboardedAt: timestamp("onboarded_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ─── Accounts ─────────────────────────────────────────────────
// Where money sits: current account, credit card, cash, etc.
// For a credit card, the balance is what you owe (shown as negative).
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: accountTypeEnum("type").notNull().default("current"),
    openingBalance: money("opening_balance").notNull().default("0"),
    creditLimit: money("credit_limit"),
    isDefault: boolean("is_default").notNull().default(false),
    isArchived: boolean("is_archived").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    // At most one default account per user.
    uniqueIndex("accounts_one_default_per_user")
      .on(t.userId)
      .where(sql`${t.isDefault} = true`),
  ]
);

// ─── Categories ───────────────────────────────────────────────
// user_id = null means it's a global/default category
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#6366f1"),
    kind: categoryKindEnum("kind").notNull().default("expense"),
    /** Hidden from pickers; kept on existing transactions. */
    isArchived: boolean("is_archived").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("categories_user_id_idx").on(t.userId)]
);

// ─── Budgets (envelopes) ──────────────────────────────────────
// A per-cycle amount for one category's variable spending (scheduled
// payments are already committed and don't count against it).
export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    /** First day the budget applies; its cycle is the first budgeted one. */
    startDate: date("start_date").notNull(),
    rollover: boolean("rollover").notNull().default(false),
    /** When rollover was last switched on: carrying starts from that cycle. */
    rolloverSince: date("rollover_since"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [unique("budgets_user_category").on(t.userId, t.categoryId)]
);

// A one-off amount for a single cycle (keyed by the cycle's start date).
export const budgetOverrides = pgTable(
  "budget_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budgets.id, { onDelete: "cascade" }),
    cycleStart: date("cycle_start").notNull(),
    amount: money("amount").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("budget_overrides_budget_cycle").on(t.budgetId, t.cycleStart),
    index("budget_overrides_user_idx").on(t.userId),
  ]
);

// ─── Invoices ─────────────────────────────────────────────────
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    monthLabel: text("month_label").notNull(),
    totalAmount: money("total_amount").notNull().default("0"),
    status: invoiceStatusEnum("status").notNull().default("open"),
    generatedAt: timestamp("generated_at").notNull().defaultNow(),
  },
  (t) => [index("invoices_user_id_idx").on(t.userId)]
);

// ─── Schedules ────────────────────────────────────────────────
// The plan: what should happen (debit orders, subscriptions, salary, …).
export const schedules = pgTable(
  "schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amount: money("amount").notNull(),
    direction: scheduleDirectionEnum("direction").notNull().default("out"),
    kind: scheduleKindEnum("kind").notNull().default("debit_order"),
    frequency: scheduleFrequencyEnum("frequency").notNull().default("monthly"),
    dayOfMonth: integer("day_of_month"),
    onPayday: boolean("on_payday").notNull().default(false),
    month: integer("month"),
    weekday: integer("weekday"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    isActive: boolean("is_active").notNull().default(true),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** Money out / transfers: the account it leaves. Money in: the account it lands in. */
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    /** Transfers into a pot. */
    potId: uuid("pot_id").references((): AnyPgColumn => pots.id, { onDelete: "set null" }),
    /** Transfers to another of the user's accounts (e.g. a card repayment). */
    toAccountId: uuid("to_account_id").references(() => accounts.id, { onDelete: "set null" }),
    autoConfirm: boolean("auto_confirm").notNull().default(true),
    amountIsEstimate: boolean("amount_is_estimate").notNull().default(false),
    /** Occurrences exist for every scheduled date up to and including this one. */
    generatedThrough: date("generated_through"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("schedules_user_id_idx").on(t.userId)]
);

// ─── Schedule occurrences ─────────────────────────────────────
// One instance of a schedule. `scheduled_date` is the slot the rule produced
// (the idempotency key); `due_date` is when it actually falls, which the user
// can move for a single occurrence.
export const scheduleOccurrences = pgTable(
  "schedule_occurrences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scheduleId: uuid("schedule_id")
      .notNull()
      .references(() => schedules.id, { onDelete: "cascade" }),
    scheduledDate: date("scheduled_date").notNull(),
    dueDate: date("due_date").notNull(),
    expectedAmount: money("expected_amount").notNull(),
    actualAmount: money("actual_amount"),
    status: occurrenceStatusEnum("status").notNull().default("upcoming"),
    /** Edited by hand: schedule edits leave it alone. */
    isOverride: boolean("is_override").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("schedule_occurrences_schedule_slot").on(t.scheduleId, t.scheduledDate),
    index("schedule_occurrences_user_due_idx").on(t.userId, t.dueDate),
  ]
);

// ─── Transactions ─────────────────────────────────────────────
export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    description: text("description").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    /** Set when this transaction is the actual for a schedule occurrence. Unique: one each. */
    occurrenceId: uuid("occurrence_id")
      .unique("transactions_occurrence_id_unique")
      .references((): AnyPgColumn => scheduleOccurrences.id, { onDelete: "set null" }),
    isInvoicable: boolean("is_invoicable").notNull().default(false),
    status: transactionStatusEnum("status").notNull().default("pending"),
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    date: date("date").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("transactions_user_date_idx").on(t.userId, t.date)]
);

// ─── Parental Links ───────────────────────────────────────────
export const parentalLinks = pgTable(
  "parental_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: uuid("key").notNull().unique().defaultRandom(),
    label: text("label").notNull().default("Parent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("parental_links_user_id_idx").on(t.userId)]
);

// ─── Incomes ──────────────────────────────────────────────────
export const incomes = pgTable(
  "incomes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Net pay / amount received. The DB column stays "amount" (spec calls it net_amount). */
    netAmount: money("amount").notNull(),
    grossAmount: money("gross_amount"),
    /** Payslip breakdown, for display only. */
    deductions: jsonb("deductions").$type<Deductions>(),
    source: text("source").notNull(),
    type: incomeTypeEnum("type").notNull().default("other"),
    status: incomeStatusEnum("status").notNull().default("received"),
    /** @deprecated Allowance-mode flag; recurring income is now a schedule. */
    isRecurring: boolean("is_recurring").notNull().default(false),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    scheduleId: uuid("schedule_id").references(() => schedules.id, { onDelete: "set null" }),
    /** Set when this income is the actual for a schedule occurrence. Unique: one each. */
    occurrenceId: uuid("occurrence_id")
      .unique("incomes_occurrence_id_unique")
      .references((): AnyPgColumn => scheduleOccurrences.id, { onDelete: "set null" }),
    date: date("date").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("incomes_user_date_idx").on(t.userId, t.date)]
);

// ─── Income allocations (windfalls) ───────────────────────────
// How a bonus is split. Only "spend" parts count towards Safe to Spend,
// in the cycle of the allocation's date.
export const incomeAllocations = pgTable(
  "income_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    incomeId: uuid("income_id")
      .notNull()
      .references(() => incomes.id, { onDelete: "cascade" }),
    target: allocationTargetEnum("target").notNull(),
    /** Set when target = "pot". */
    potId: uuid("pot_id").references((): AnyPgColumn => pots.id, { onDelete: "set null" }),
    amount: money("amount").notNull(),
    date: date("date").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("income_allocations_income_idx").on(t.incomeId),
    index("income_allocations_user_date_idx").on(t.userId, t.date),
  ]
);

// ─── Allocation presets ───────────────────────────────────────
// Saved bonus splits, e.g. 50% emergency / 30% invest / 20% spend.
export const allocationPresets = pgTable(
  "allocation_presets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    splits: jsonb("splits").$type<PresetSplit[]>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("allocation_presets_user_idx").on(t.userId)]
);

// ─── Pots (savings & investments) ─────────────────────────────
// Money set aside, kept apart from spending. Moving money in or out is a
// transfer (pot_movements), never an expense.
export const pots = pgTable(
  "pots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: potTypeEnum("type").notNull().default("general"),
    targetAmount: money("target_amount"),
    targetDate: date("target_date"),
    openingBalance: money("opening_balance").notNull().default("0"),
    /** User-entered yearly limit (e.g. TFSA); contributions are tracked per tax year. */
    annualContributionCap: money("annual_contribution_cap"),
    isArchived: boolean("is_archived").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("pots_user_idx").on(t.userId)]
);

export const potMovements = pgTable(
  "pot_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    potId: uuid("pot_id")
      .notNull()
      .references(() => pots.id, { onDelete: "cascade" }),
    /** + contribution, − withdrawal. */
    amount: money("amount").notNull(),
    /** The account the money left (contribution) or went back to (withdrawal). */
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    date: date("date").notNull(),
    note: text("note"),
    /** Set when this is the actual for a scheduled contribution. Unique: one each. */
    occurrenceId: uuid("occurrence_id")
      .unique("pot_movements_occurrence_id_unique")
      .references(() => scheduleOccurrences.id, { onDelete: "set null" }),
    /** Set when this came from splitting a bonus. Deleting the allocation deletes it. */
    allocationId: uuid("allocation_id")
      .unique("pot_movements_allocation_id_unique")
      .references(() => incomeAllocations.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("pot_movements_pot_idx").on(t.potId),
    index("pot_movements_user_date_idx").on(t.userId, t.date),
  ]
);

/** Manual market-value snapshots, for investments. */
export const potValuations = pgTable(
  "pot_valuations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    potId: uuid("pot_id")
      .notNull()
      .references(() => pots.id, { onDelete: "cascade" }),
    value: money("value").notNull(),
    date: date("date").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("pot_valuations_pot_idx").on(t.potId)]
);

// ─── Account transfers ────────────────────────────────────────
// Money moving between the user's own accounts (e.g. paying off a card).
// Never spending, never income.
export const accountTransfers = pgTable(
  "account_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromAccountId: uuid("from_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    toAccountId: uuid("to_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    date: date("date").notNull(),
    note: text("note"),
    /** Set when this is the actual for a scheduled transfer. Unique: one each. */
    occurrenceId: uuid("occurrence_id")
      .unique("account_transfers_occurrence_id_unique")
      .references(() => scheduleOccurrences.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("account_transfers_user_date_idx").on(t.userId, t.date)]
);

// ─── Recurring Expenses (Debit Orders) ───────────────────────
/**
 * @deprecated Copied into `schedules` (same ids) by scripts/phase-1-backfill.sql.
 * Kept so `db:push` doesn't drop it; remove once the backfill is confirmed.
 */
export const recurringExpenses = pgTable("recurring_expenses", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amount: money("amount").notNull(),
  billingDate: integer("billing_date").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ─── Type helpers ─────────────────────────────────────────────
export type User = typeof users.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type BudgetOverride = typeof budgetOverrides.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type Schedule = typeof schedules.$inferSelect;
export type ScheduleOccurrence = typeof scheduleOccurrences.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type ParentalLink = typeof parentalLinks.$inferSelect;
export type Income = typeof incomes.$inferSelect;
export type IncomeAllocation = typeof incomeAllocations.$inferSelect;
export type Pot = typeof pots.$inferSelect;
export type PotMovement = typeof potMovements.$inferSelect;
export type PotValuation = typeof potValuations.$inferSelect;
export type AccountTransfer = typeof accountTransfers.$inferSelect;
export type AllocationPreset = typeof allocationPresets.$inferSelect;

"use server";

// Read-side server actions. Every export here is a public endpoint, so each
// one derives the user from the session and never takes a user id argument.

import { eq, and, or, isNull, desc, gte, lt, sql } from "drizzle-orm";
import { db } from "@/backend/lib/db";
import {
  transactions,
  categories,
  invoices,
  users,
  parentalLinks,
  incomes,
  incomeAllocations,
  potMovements,
  pots,
  accountTransfers,
  accounts,
} from "@/backend/lib/db/schema";
import { auth } from "@/backend/lib/auth";
import type {
  Transaction,
  Category,
  Invoice,
  UserProfile,
  ParentalLink,
  AllowanceDashboardData,
  Occurrence,
} from "@/backend/lib/types/database.types";
import { addDays, daysLeft, getCycle, todayISO } from "@/backend/lib/cycle";
import { sumCents, toCents } from "@/backend/lib/money";
import { loadBudgetCycles } from "@/backend/lib/server/envelopes";
import { getPotsView } from "@/backend/actions/pots";
import { loadCycleBudget } from "@/backend/lib/server/cycle-budget";
import {
  ensureOccurrences,
  getCycleSettings,
  type OccurrenceRow,
} from "@/backend/lib/server/occurrences";

// ─── Helpers ──────────────────────────────────────────────────

async function getAuthUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

const txnColumns = {
  id: transactions.id,
  userId: transactions.userId,
  amount: transactions.amount,
  description: transactions.description,
  categoryId: transactions.categoryId,
  accountId: transactions.accountId,
  occurrenceId: transactions.occurrenceId,
  isInvoicable: transactions.isInvoicable,
  status: transactions.status,
  invoiceId: transactions.invoiceId,
  date: transactions.date,
  createdAt: transactions.createdAt,
  categoryName: categories.name,
  categoryColor: categories.color,
};

type TxnRow = {
  id: string;
  userId: string;
  amount: string;
  description: string;
  categoryId: string | null;
  accountId: string | null;
  occurrenceId: string | null;
  isInvoicable: boolean;
  status: Transaction["status"];
  invoiceId: string | null;
  date: string;
  createdAt: Date;
  categoryName: string | null;
  categoryColor: string | null;
};

function mapTxn(r: TxnRow): Transaction {
  return {
    id: r.id,
    user_id: r.userId,
    amount: Number(r.amount),
    description: r.description,
    category_id: r.categoryId,
    account_id: r.accountId,
    occurrence_id: r.occurrenceId,
    is_invoicable: r.isInvoicable,
    status: r.status,
    invoice_id: r.invoiceId,
    date: r.date,
    created_at: r.createdAt.toISOString(),
    categories: r.categoryName ? { name: r.categoryName, color: r.categoryColor! } : null,
  };
}

function txnQuery() {
  return db
    .select(txnColumns)
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id));
}

function mapOccurrence(o: OccurrenceRow): Occurrence {
  return {
    id: o.id,
    schedule_id: o.scheduleId,
    name: o.name,
    kind: o.kind,
    direction: o.direction,
    scheduled_date: o.scheduledDate,
    due_date: o.dueDate,
    expected_amount: Number(o.expectedAmount),
    actual_amount: o.actualAmount === null ? null : Number(o.actualAmount),
    status: o.status,
    is_override: o.isOverride,
    auto_confirm: o.autoConfirm,
    amount_is_estimate: o.amountIsEstimate,
    transaction_id: o.transactionId,
    income_id: o.incomeId,
    categories: o.categoryName ? { name: o.categoryName, color: o.categoryColor! } : null,
  };
}

// ─── Transactions ─────────────────────────────────────────────

export async function getUserTransactions(): Promise<Transaction[]> {
  const userId = await getAuthUserId();
  if (!userId) return [];

  const rows = await txnQuery()
    .where(eq(transactions.userId, userId))
    .orderBy(desc(transactions.createdAt));
  return rows.map(mapTxn);
}

// ─── Invoices ─────────────────────────────────────────────────

export async function getInvoicesData(): Promise<{
  invoices: Invoice[];
  txnCounts: Record<string, number>;
  hasPendingInvoicable: boolean;
}> {
  const userId = await getAuthUserId();
  if (!userId) return { invoices: [], txnCounts: {}, hasPendingInvoicable: false };

  const [invRows, txnRows] = await Promise.all([
    db
      .select()
      .from(invoices)
      .where(eq(invoices.userId, userId))
      .orderBy(desc(invoices.generatedAt)),
    db
      .select({
        id: transactions.id,
        invoiceId: transactions.invoiceId,
        isInvoicable: transactions.isInvoicable,
        status: transactions.status,
      })
      .from(transactions)
      .where(eq(transactions.userId, userId)),
  ]);

  const counts: Record<string, number> = {};
  let hasPendingInvoicable = false;

  for (const t of txnRows) {
    if (t.invoiceId) {
      counts[t.invoiceId] = (counts[t.invoiceId] ?? 0) + 1;
    }
    if (t.isInvoicable && t.status === "pending") {
      hasPendingInvoicable = true;
    }
  }

  return {
    invoices: invRows.map((i) => ({
      id: i.id,
      user_id: i.userId,
      month_label: i.monthLabel,
      total_amount: Number(i.totalAmount),
      status: i.status,
      generated_at: i.generatedAt.toISOString(),
    })),
    txnCounts: counts,
    hasPendingInvoicable,
  };
}

// ─── Pending invoicable transactions ──────────────────────────

export async function getPendingInvoicableTransactions(): Promise<Transaction[]> {
  const userId = await getAuthUserId();
  if (!userId) return [];

  const rows = await txnQuery()
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.isInvoicable, true),
        eq(transactions.status, "pending")
      )
    )
    .orderBy(desc(transactions.createdAt));
  return rows.map(mapTxn);
}

// ─── Single transaction ────────────────────────────────────────

export async function getTransactionById(id: string): Promise<Transaction | null> {
  const userId = await getAuthUserId();
  if (!userId) return null;

  const rows = await txnQuery()
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .limit(1);
  return rows[0] ? mapTxn(rows[0]) : null;
}

// ─── Categories ───────────────────────────────────────────────

export async function getCategories(): Promise<Category[]> {
  const userId = await getAuthUserId();

  const rows = await db
    .select()
    .from(categories)
    .where(
      userId ? or(isNull(categories.userId), eq(categories.userId, userId)) : isNull(categories.userId)
    )
    .orderBy(categories.sortOrder, categories.name);

  // Archived categories are included (old transactions still show them);
  // pickers filter them out with `is_archived`.
  return rows.map((c) => ({
    id: c.id,
    user_id: c.userId,
    name: c.name,
    color: c.color,
    kind: c.kind,
    is_archived: c.isArchived,
    sort_order: c.sortOrder,
    created_at: c.createdAt.toISOString(),
  }));
}

// ─── User profile ─────────────────────────────────────────────

export async function getUserProfile(): Promise<UserProfile | null> {
  const userId = await getAuthUserId();
  if (!userId) return null;

  const result = await db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      isSharingEnabled: users.isSharingEnabled,
      theme: users.theme,
      featureBudget: users.featureBudget,
      featureParentBilling: users.featureParentBilling,
      featureSavings: users.featureSavings,
      onboardedAt: users.onboardedAt,
      paydayDay: users.paydayDay,
      paydayAdjust: users.paydayAdjust,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const u = result[0];
  if (!u) return null;

  return {
    id: u.id,
    email: u.email,
    full_name: u.fullName,
    is_sharing_enabled: u.isSharingEnabled,
    theme: (u.theme === "dark" ? "dark" : "light") as "light" | "dark",
    features: {
      budget: u.featureBudget,
      parentBilling: u.featureParentBilling,
      savings: u.featureSavings,
    },
    onboardedAt: u.onboardedAt ? u.onboardedAt.toISOString() : null,
    paydayDay: u.paydayDay,
    paydayAdjust: u.paydayAdjust,
  };
}

// ─── Dashboard data ───────────────────────────────────────────

/** The signed-in user's 30 most recent transactions. */
export async function getDashboardData(): Promise<Transaction[]> {
  const userId = await getAuthUserId();
  if (!userId) return [];

  const rows = await txnQuery()
    .where(eq(transactions.userId, userId))
    .orderBy(desc(transactions.createdAt))
    .limit(30);
  return rows.map(mapTxn);
}

// ─── Allowance Dashboard data ─────────────────────────────────

/**
 * Safe to Spend for the current pay cycle (spec §6, see budget.ts):
 *   income received − committed (schedule occurrences) − variable spend
 * Expected income is reported but not counted; bonuses count only once
 * released to spend.
 */
export async function getAllowanceDashboardData(): Promise<AllowanceDashboardData | null> {
  const userId = await getAuthUserId();
  if (!userId) return null;

  const settings = await getCycleSettings(userId);
  const today = todayISO();
  await ensureOccurrences(userId, settings, today);

  const cycle = getCycle(today, settings);
  const left = daysLeft(today, settings);

  const [{ budget, occurrences: occurrenceRows }, recentRows, bonusTotals] = await Promise.all([
    loadCycleBudget(userId, cycle, left),
    txnQuery()
      .where(
        and(
          eq(transactions.userId, userId),
          gte(transactions.date, cycle.start),
          lt(transactions.date, cycle.end)
        )
      )
      .orderBy(desc(transactions.date), desc(transactions.createdAt))
      .limit(50),
    // All received bonuses vs everything allocated from them (any cycle).
    db
      .select({
        total: sql<string>`coalesce(sum(${incomes.netAmount}), 0)`,
        allocated: sql<string>`coalesce((select sum(${incomeAllocations.amount}) from ${incomeAllocations} where ${incomeAllocations.userId} = ${userId}), 0)`,
      })
      .from(incomes)
      .where(
        and(eq(incomes.userId, userId), eq(incomes.type, "bonus"), eq(incomes.status, "received"))
      ),
  ]);

  const unallocatedCents = Math.max(
    0,
    toCents(bonusTotals[0]?.total ?? "0") - toCents(bonusTotals[0]?.allocated ?? "0")
  );

  const [featureRow] = await db
    .select({ savings: users.featureSavings, billing: users.featureParentBilling })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const [envelopeData, potsView, billingRows] = await Promise.all([
    loadBudgetCycles(userId, settings, today, [0]),
    featureRow?.savings ? getPotsView() : Promise.resolve(null),
    featureRow?.billing
      ? db
          .select({ status: transactions.status, amount: transactions.amount })
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              eq(transactions.isInvoicable, true),
              or(eq(transactions.status, "pending"), eq(transactions.status, "invoiced"))
            )
          )
      : Promise.resolve(null),
  ]);

  const envelopes = envelopeData.cycles[0].envelopes
    .filter((e) => e.inCycle)
    .sort((a, b) => (b.budget > 0 ? b.spent / b.budget : 0) - (a.budget > 0 ? a.spent / a.budget : 0))
    .slice(0, 5)
    .map((e) => ({
      categoryId: e.category.id,
      name: e.category.name,
      color: e.category.color,
      budget: e.budget,
      spent: e.spent,
      left: e.left,
      status: e.status,
    }));

  const billing = billingRows
    ? {
        pendingTotal: sumCents(billingRows.filter((r) => r.status === "pending").map((r) => r.amount)) / 100,
        pendingCount: billingRows.filter((r) => r.status === "pending").length,
        openTotal: sumCents(billingRows.filter((r) => r.status === "invoiced").map((r) => r.amount)) / 100,
        openCount: billingRows.filter((r) => r.status === "invoiced").length,
      }
    : null;

  return {
    envelopes,
    billing,
    pots: potsView
      ? potsView.pots
          .filter((p) => !p.isArchived)
          .map((p) => ({
            id: p.id,
            name: p.name,
            value: p.value,
            targetAmount: p.targetAmount,
            goalPct: p.targetAmount ? Math.min(100, Math.round((p.value / p.targetAmount) * 100)) : null,
          }))
      : null,
    safeToSpend: budget.safeToSpend / 100,
    perDay: budget.perDay / 100,
    baseline: budget.incomeReceived / 100,
    incomeExpected: budget.incomeExpected / 100,
    unallocatedWindfall: unallocatedCents / 100,
    obligations: budget.committedOut / 100,
    saved: budget.committedSave / 100,
    variableSpend: budget.variableSpend / 100,
    cycleStart: cycle.start,
    cycleEnd: addDays(cycle.end, -1),
    daysLeft: left,
    recentTxns: recentRows.map(mapTxn),
    upcoming: occurrenceRows
      // Money going out or into savings; transfers between own accounts don't affect the budget.
      .filter((o) => (o.direction === "out" || (o.direction === "transfer" && o.potId)) && o.status === "upcoming")
      .map(mapOccurrence),
    incomeToConfirm: occurrenceRows
      .filter((o) => o.direction === "in" && o.status === "upcoming" && o.dueDate <= today)
      .map(mapOccurrence),
  };
}

// ─── Invoice with transactions (for PDF print view) ──────────

export async function getInvoiceWithTransactions(invoiceId: string): Promise<{
  invoice: Invoice;
  txns: Transaction[];
  profile: UserProfile | null;
} | null> {
  const userId = await getAuthUserId();
  if (!userId) return null;

  const [invRows, txnRows, profile] = await Promise.all([
    db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)))
      .limit(1),
    txnQuery()
      .where(and(eq(transactions.invoiceId, invoiceId), eq(transactions.userId, userId)))
      .orderBy(transactions.date),
    getUserProfile(),
  ]);

  const inv = invRows[0];
  if (!inv) return null;

  return {
    invoice: {
      id: inv.id,
      user_id: inv.userId,
      month_label: inv.monthLabel,
      total_amount: Number(inv.totalAmount),
      status: inv.status,
      generated_at: inv.generatedAt.toISOString(),
    },
    txns: txnRows.map(mapTxn),
    profile: profile ? { ...profile, theme: "light" } : null,
  };
}

// ─── Parental links ───────────────────────────────────────────

export async function getParentalLinksForUser(): Promise<ParentalLink[]> {
  const userId = await getAuthUserId();
  if (!userId) return [];

  const rows = await db
    .select()
    .from(parentalLinks)
    .where(eq(parentalLinks.userId, userId))
    .orderBy(parentalLinks.createdAt);

  return rows.map((r) => ({
    id: r.id,
    user_id: r.userId,
    key: r.key,
    label: r.label,
    created_at: r.createdAt.toISOString(),
  }));
}

// ─── Analytics Helpers ────────────────────────────────────────

/** Received income, oldest first, for analytics. */
export async function getUserIncomes() {
  const userId = await getAuthUserId();
  if (!userId) return [];

  const rows = await db
    .select()
    .from(incomes)
    .where(and(eq(incomes.userId, userId), eq(incomes.status, "received")))
    .orderBy(incomes.date);

  return rows.map((r) => ({
    id: r.id,
    amount: Number(r.netAmount),
    source: r.source,
    type: r.type,
    date: r.date,
  }));
}

// ─── Activity: income and transfers ───────────────────────────

export interface ActivityItem {
  id: string;
  kind: "income" | "into_pot" | "out_of_pot" | "transfer";
  date: string;
  /** Always positive; `kind` says which way it went. */
  amount: number;
  title: string;
  detail: string;
  status?: "expected" | "received";
  href: string;
}

/** Income, pot movements and account transfers, newest first (for the Activity page). */
export async function getMoneyMovements(limit = 200): Promise<ActivityItem[]> {
  const userId = await getAuthUserId();
  if (!userId) return [];
  const take = Math.min(Math.max(1, limit), 500);

  const [incomeRows, potRows, transferRows, accountRows] = await Promise.all([
    db
      .select({
        id: incomes.id,
        date: incomes.date,
        amount: incomes.netAmount,
        source: incomes.source,
        type: incomes.type,
        status: incomes.status,
      })
      .from(incomes)
      .where(eq(incomes.userId, userId))
      .orderBy(desc(incomes.date))
      .limit(take),
    db
      .select({
        id: potMovements.id,
        date: potMovements.date,
        amount: potMovements.amount,
        note: potMovements.note,
        potName: pots.name,
      })
      .from(potMovements)
      .innerJoin(pots, eq(potMovements.potId, pots.id))
      .where(eq(potMovements.userId, userId))
      .orderBy(desc(potMovements.date))
      .limit(take),
    db
      .select()
      .from(accountTransfers)
      .where(eq(accountTransfers.userId, userId))
      .orderBy(desc(accountTransfers.date))
      .limit(take),
    db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.userId, userId)),
  ]);

  const accountName = new Map(accountRows.map((a) => [a.id, a.name]));
  const TYPE: Record<string, string> = {
    salary: "Salary", bonus: "Bonus", side: "Side income", interest: "Interest",
    gift: "Gift", refund: "Refund", other: "Income",
  };

  const items: ActivityItem[] = [
    ...incomeRows.map((r) => ({
      id: `inc-${r.id}`,
      kind: "income" as const,
      date: r.date,
      amount: Number(r.amount),
      title: r.source,
      detail: TYPE[r.type] ?? "Income",
      status: r.status,
      href: "/income",
    })),
    ...potRows.map((r) => {
      const n = Number(r.amount);
      return {
        id: `pot-${r.id}`,
        kind: n >= 0 ? ("into_pot" as const) : ("out_of_pot" as const),
        date: r.date,
        amount: Math.abs(n),
        title: n >= 0 ? `Into ${r.potName}` : `Out of ${r.potName}`,
        detail: r.note ?? "Savings",
        href: "/pots",
      };
    }),
    ...transferRows.map((r) => ({
      id: `tr-${r.id}`,
      kind: "transfer" as const,
      date: r.date,
      amount: Number(r.amount),
      title: `${accountName.get(r.fromAccountId) ?? "Account"} → ${accountName.get(r.toAccountId) ?? "Account"}`,
      detail: r.note ?? "Transfer between accounts",
      href: "/settings",
    })),
  ];
  return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, take);
}

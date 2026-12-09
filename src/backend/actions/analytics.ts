"use server";

import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/backend/lib/db";
import {
  accounts,
  categories,
  incomeAllocations,
  incomes,
  potMovements,
  potValuations,
  pots,
  transactions,
} from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { ensureOccurrences, getCycleSettings, getOccurrencesBetween } from "@/backend/lib/server/occurrences";
import { loadBudgetCycles } from "@/backend/lib/server/envelopes";
import { addDays, getCycleOffset, todayISO, type ISODate } from "@/backend/lib/cycle";
import { toCents } from "@/backend/lib/money";
import { accountsTotalSeries, cycleSeries, netWorthSeries } from "@/backend/lib/analytics";

/** "all" goes back to the first activity, capped at this many cycles. */
const MAX_CYCLES = 36;

export type CyclePeriod = 1 | 6 | 12 | "all";

export interface CycleAnalytics {
  today: ISODate;
  /** Oldest first. Amounts in rands. */
  cycles: {
    start: ISODate;
    end: ISODate;
    label: string;
    income: number;
    fixed: number;
    saved: number;
    variable: number;
    left: number;
    savingsRate: number | null;
    /** Billable spending in the cycle (parent billing). */
    billable: number;
  }[];
  totals: { income: number; fixed: number; saved: number; variable: number; savingsRate: number | null };
  /** Everyday spending by category across the period, largest first. */
  categories: { id: string | null; name: string; color: string; amount: number }[];
  /** Budget vs actual across the period, for categories with a budget. */
  budgets: { id: string; name: string; color: string; budget: number; spent: number }[];
  /** Value at the end of each cycle. */
  netWorth: { date: ISODate; pots: number; withAccounts: number }[];
}

export async function getCycleAnalytics(period: CyclePeriod): Promise<CycleAnalytics> {
  const userId = await requireUserId();
  const settings = await getCycleSettings(userId);
  const today = todayISO();
  await ensureOccurrences(userId, settings, today);

  // Work out how many cycles to show.
  let count = period === "all" ? MAX_CYCLES : period;
  if (period === "all") {
    const [first] = await db
      .select({
        date: sql<string | null>`least(
          (select min(${transactions.date}) from ${transactions} where ${transactions.userId} = ${userId}),
          (select min(${incomes.date}) from ${incomes} where ${incomes.userId} = ${userId})
        )`,
      })
      .from(sql`(select 1) as one`);
    let n = 1;
    if (first?.date) {
      while (n < MAX_CYCLES && getCycleOffset(today, settings, -(n - 1)).start > first.date) n++;
    }
    count = n;
  }
  const offsets = Array.from({ length: count }, (_, i) => i - (count - 1)); // e.g. [-5 … 0]
  const ranges = offsets.map((o) => getCycleOffset(today, settings, o));
  const from = ranges[0].start;
  const to = ranges[ranges.length - 1].end;

  const [incomeRows, allocationRows, occurrenceRows, txnRows, potMoveRows, potRows, valuationRows, accountRows, categoryRows, budgetData] =
    await Promise.all([
      db
        .select({ amount: incomes.netAmount, status: incomes.status, type: incomes.type, date: incomes.date })
        .from(incomes)
        .where(eq(incomes.userId, userId)),
      db
        .select({ amount: incomeAllocations.amount, date: incomeAllocations.date })
        .from(incomeAllocations)
        .where(
          and(
            eq(incomeAllocations.userId, userId),
            eq(incomeAllocations.target, "spend"),
            gte(incomeAllocations.date, from),
            lt(incomeAllocations.date, to)
          )
        ),
      getOccurrencesBetween(userId, from, to),
      db
        .select({
          amount: transactions.amount,
          date: transactions.date,
          occurrenceId: transactions.occurrenceId,
          categoryId: transactions.categoryId,
          isInvoicable: transactions.isInvoicable,
        })
        .from(transactions)
        .where(eq(transactions.userId, userId)),
      db
        .select({
          potId: potMovements.potId,
          amount: potMovements.amount,
          date: potMovements.date,
          occurrenceId: potMovements.occurrenceId,
          allocationId: potMovements.allocationId,
        })
        .from(potMovements)
        .where(eq(potMovements.userId, userId)),
      db.select({ id: pots.id, opening: pots.openingBalance }).from(pots).where(eq(pots.userId, userId)),
      db
        .select({ potId: potValuations.potId, value: potValuations.value, date: potValuations.date })
        .from(potValuations)
        .where(eq(potValuations.userId, userId)),
      db.select({ opening: accounts.openingBalance }).from(accounts).where(eq(accounts.userId, userId)),
      db
        .select({ id: categories.id, name: categories.name, color: categories.color })
        .from(categories)
        .where(or(isNull(categories.userId), eq(categories.userId, userId))),
      loadBudgetCycles(userId, settings, today, offsets),
    ]);

  const inRange = (d: string) => d >= from && d < to;

  const series = cycleSeries({
    cycles: ranges,
    incomes: incomeRows
      .filter((i) => inRange(i.date))
      .map((i) => ({ cents: toCents(i.amount), status: i.status, isWindfall: i.type === "bonus", date: i.date })),
    windfallSpend: allocationRows.map((a) => ({ cents: toCents(a.amount), date: a.date })),
    occurrences: occurrenceRows
      .filter((o) => o.direction !== "transfer" || o.potId) // account-to-account moves don't count
      .map((o) => ({
        cents: toCents(o.status === "done" ? (o.actualAmount ?? o.expectedAmount) : o.expectedAmount),
        direction: o.direction,
        status: o.status,
        dueDate: o.dueDate,
      })),
    transactions: txnRows
      .filter((t) => inRange(t.date))
      .map((t) => ({ cents: toCents(t.amount), date: t.date, linkedToOccurrence: !!t.occurrenceId })),
    potMovements: potMoveRows
      .filter((m) => !m.occurrenceId && !m.allocationId && inRange(m.date))
      .map((m) => ({ cents: toCents(m.amount), date: m.date })),
  });

  // Billable per cycle.
  const billable = ranges.map((c) =>
    txnRows
      .filter((t) => t.isInvoicable && t.date >= c.start && t.date < c.end)
      .reduce((s, t) => s + toCents(t.amount), 0)
  );

  // Categories (everyday spending only).
  const catMeta = new Map(categoryRows.map((c) => [c.id, c]));
  const byCategory = new Map<string | null, number>();
  for (const t of txnRows) {
    if (t.occurrenceId || !inRange(t.date)) continue;
    byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + toCents(t.amount));
  }

  // Budget vs actual summed over the period.
  const budgetTotals = new Map<string, { name: string; color: string; budget: number; spent: number }>();
  for (const c of budgetData.cycles) {
    for (const e of c.envelopes) {
      if (!e.inCycle) continue;
      const cur = budgetTotals.get(e.category.id) ?? { name: e.category.name, color: e.category.color, budget: 0, spent: 0 };
      // Count each cycle's own budget, not money carried in from the cycle before.
      cur.budget += toCents(e.budget) - toCents(e.carriedIn);
      cur.spent += toCents(e.spent);
      budgetTotals.set(e.category.id, cur);
    }
  }

  // Net worth at the last day of each cycle.
  const dates = ranges.map((c) => addDays(c.end, -1));
  const potSeries = netWorthSeries(
    potRows.map((p) => ({
      openingCents: toCents(p.opening),
      movements: potMoveRows.filter((m) => m.potId === p.id).map((m) => ({ cents: toCents(m.amount), date: m.date })),
      valuations: valuationRows.filter((v) => v.potId === p.id).map((v) => ({ cents: toCents(v.value), date: v.date })),
    })),
    dates
  );
  const accountSeries = accountsTotalSeries(
    accountRows.reduce((s, a) => s + toCents(a.opening), 0),
    {
      incomes: incomeRows.filter((i) => i.status === "received").map((i) => ({ cents: toCents(i.amount), date: i.date })),
      spending: txnRows.map((t) => ({ cents: toCents(t.amount), date: t.date })),
      potMovements: potMoveRows.map((m) => ({ cents: toCents(m.amount), date: m.date })),
    },
    dates
  );

  const sum = (k: "income" | "fixed" | "saved" | "variable") => series.reduce((s, c) => s + c[k], 0);
  const r = (c: number) => c / 100;

  return {
    today,
    cycles: series.map((c, i) => ({
      start: c.start,
      end: c.end,
      label: c.label,
      income: r(c.income),
      fixed: r(c.fixed),
      saved: r(c.saved),
      variable: r(c.variable),
      left: r(c.left),
      savingsRate: c.savingsRate,
      billable: r(billable[i]),
    })),
    totals: {
      income: r(sum("income")),
      fixed: r(sum("fixed")),
      saved: r(sum("saved")),
      variable: r(sum("variable")),
      savingsRate: sum("income") > 0 ? sum("saved") / sum("income") : null,
    },
    categories: [...byCategory.entries()]
      .map(([id, cents]) => ({
        id,
        name: id ? (catMeta.get(id)?.name ?? "Other") : "Uncategorised",
        color: id ? (catMeta.get(id)?.color ?? "#9ca3af") : "#9ca3af",
        amount: r(cents),
      }))
      .sort((a, b) => b.amount - a.amount),
    budgets: [...budgetTotals.entries()]
      .map(([id, b]) => ({ id, name: b.name, color: b.color, budget: r(b.budget), spent: r(b.spent) }))
      .sort((a, b) => b.spent / (b.budget || 1) - a.spent / (a.budget || 1)),
    netWorth: dates.map((d, i) => ({ date: d, pots: r(potSeries[i]), withAccounts: r(potSeries[i] + accountSeries[i]) })),
  };
}

import { and, eq, gte, isNull, lt, or } from "drizzle-orm";
import { db } from "@/backend/lib/db";
import { budgetOverrides, budgets, categories, transactions } from "@/backend/lib/db/schema";
import { loadCycleBudget } from "@/backend/lib/server/cycle-budget";
import { daysLeft, getCycle, getCycleOffset, type CycleSettings, type ISODate } from "@/backend/lib/cycle";
import { toCents } from "@/backend/lib/money";
import { budgetStatus, effectiveBudgets, unallocatedCents, type BudgetStatus } from "@/backend/lib/budget";
import type { Category } from "@/backend/lib/types/database.types";

/** How far back rollover is worked out. Older cycles don't carry. */
const MAX_HISTORY_CYCLES = 36;

export interface Envelope {
  category: Category;
  budgetId: string | null;
  /** False for cycles before the budget started (or categories with none). */
  inCycle: boolean;
  /** Default per-cycle amount (null when the category has no budget). */
  baseAmount: number | null;
  /** This cycle's one-off amount, if set. */
  overrideAmount: number | null;
  rollover: boolean;
  /** Effective budget: override or base, plus carried in. */
  budget: number;
  carriedIn: number;
  spent: number;
  left: number;
  status: BudgetStatus;
}

export interface BudgetCycleView {
  start: ISODate;
  end: ISODate;
  label: string;
  envelopes: Envelope[];
  /** Variable spending with no category. */
  uncategorisedSpent: number;
  plannedIncome: number;
  /** Scheduled payments due this cycle (debit orders etc.). */
  committed: number;
  /** Σ this cycle's budgets, excluding money carried in. */
  budgeted: number;
  /** Planned income − committed − budgeted. */
  unallocated: number;
}

export interface BudgetView {
  today: ISODate;
  /** Last, this and next cycle. */
  cycles: BudgetCycleView[];
  /** All categories, archived included, for the manager. */
  categories: Category[];
}


/**
 * Budget envelopes for the cycles `offsets` away from today's (e.g. [-1, 0, 1]).
 * Rollover is worked out from each budget's start. Call ensureOccurrences first.
 */
export async function loadBudgetCycles(
  userId: string,
  settings: CycleSettings,
  today: ISODate,
  offsets: number[]
): Promise<{ cycles: BudgetCycleView[]; categories: Category[] }> {
  const shown = offsets.map((n) => getCycleOffset(today, settings, n));

  const [categoryRows, budgetRows, overrideRows] = await Promise.all([
    db
      .select()
      .from(categories)
      .where(or(isNull(categories.userId), eq(categories.userId, userId)))
      .orderBy(categories.sortOrder, categories.name),
    db.select().from(budgets).where(eq(budgets.userId, userId)),
    db.select().from(budgetOverrides).where(eq(budgetOverrides.userId, userId)),
  ]);

  // Consecutive cycles from the one containing the earliest budget's start
  // (capped) up to next cycle, so rollover can be worked out.
  const earliestStart = budgetRows.reduce<string | null>(
    (min, b) => (min === null || b.startDate < min ? b.startDate : min),
    null
  );
  const history: { start: ISODate; end: ISODate }[] = [shown[shown.length - 1]];
  while (
    history.length < MAX_HISTORY_CYCLES &&
    earliestStart !== null &&
    history[0].start > earliestStart
  ) {
    history.unshift(getCycleOffset(history[0].start, settings, -1));
  }
  const rangeStart = history[0].start < shown[0].start ? history[0].start : shown[0].start;
  const rangeEnd = shown[shown.length - 1].end;
  const cycleStarts = [...new Set([...history.map((c) => c.start), ...shown.map((c) => c.start)])].sort();

  // Variable spend (not linked to a schedule) bucketed by category and cycle.
  const spendRows = await db
    .select({ categoryId: transactions.categoryId, date: transactions.date, amount: transactions.amount })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        isNull(transactions.occurrenceId),
        gte(transactions.date, rangeStart),
        lt(transactions.date, rangeEnd)
      )
    );
  const spent: Record<string, Record<string, number>> = {}; // categoryId|"none" → cycleStart → cents
  for (const r of spendRows) {
    const key = r.categoryId ?? "none";
    const start = getCycle(r.date, settings).start;
    spent[key] ??= {};
    spent[key][start] = (spent[key][start] ?? 0) + toCents(r.amount);
  }

  const plans = new Map(
    budgetRows.map((b) => {
      const overrides: Record<string, number> = {};
      for (const o of overrideRows) if (o.budgetId === b.id) overrides[o.cycleStart] = toCents(o.amount);
      const perCycle = effectiveBudgets(
        {
          baseCents: toCents(b.amount),
          startCycle: getCycle(b.startDate, settings).start,
          rolloverFromCycle: b.rollover && b.rolloverSince ? getCycle(b.rolloverSince, settings).start : null,
          overrides,
        },
        cycleStarts,
        spent[b.categoryId] ?? {}
      );
      return [b.categoryId, { row: b, overrides, perCycle }] as const;
    })
  );

  const allCategories: Category[] = categoryRows.map((c) => ({
    id: c.id,
    user_id: c.userId,
    name: c.name,
    color: c.color,
    kind: c.kind,
    is_archived: c.isArchived,
    sort_order: c.sortOrder,
    created_at: c.createdAt.toISOString(),
  }));
  const expenseCategories = allCategories.filter((c) => c.kind !== "income");

  const cycles = await Promise.all(
    shown.map(async (c): Promise<BudgetCycleView> => {
      const { budget } = await loadCycleBudget(userId, c, daysLeft(c.start, settings));

      const envelopes: Envelope[] = [];
      let budgetedCents = 0;
      for (const cat of expenseCategories) {
        const plan = plans.get(cat.id);
        const spentCents = spent[cat.id]?.[c.start] ?? 0;
        const cycle = plan?.perCycle[c.start];
        // Archived categories only show while they still have a budget or spending.
        if (cat.is_archived && !plan && spentCents === 0) continue;

        if (plan && cycle) {
          budgetedCents += cycle.budget - cycle.carriedIn;
          envelopes.push({
            category: cat,
            budgetId: plan.row.id,
            inCycle: true,
            baseAmount: Number(plan.row.amount),
            overrideAmount: plan.overrides[c.start] !== undefined ? plan.overrides[c.start] / 100 : null,
            rollover: plan.row.rollover,
            budget: cycle.budget / 100,
            carriedIn: cycle.carriedIn / 100,
            spent: cycle.spent / 100,
            left: cycle.left / 100,
            status: budgetStatus(cycle.spent, cycle.budget),
          });
        } else {
          envelopes.push({
            category: cat,
            budgetId: plan?.row.id ?? null,
            inCycle: false,
            baseAmount: plan ? Number(plan.row.amount) : null,
            overrideAmount: null,
            rollover: plan?.row.rollover ?? false,
            budget: 0,
            carriedIn: 0,
            spent: spentCents / 100,
            left: -spentCents / 100,
            status: "ok",
          });
        }
      }

      const committed = budget.committedOut + budget.committedSave;
      return {
        ...c,
        envelopes,
        uncategorisedSpent: (spent.none?.[c.start] ?? 0) / 100,
        plannedIncome: budget.plannedIncome / 100,
        committed: committed / 100,
        budgeted: budgetedCents / 100,
        unallocated: unallocatedCents(budget.plannedIncome, committed, [budgetedCents]) / 100,
      };
    })
  );

  return { cycles, categories: allCategories };
}


"use server";

import { and, eq, gte, isNull, lt, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { budgetOverrides, budgets, categories, transactions } from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { ensureOccurrences, getCycleSettings } from "@/backend/lib/server/occurrences";
import { loadCycleBudget } from "@/backend/lib/server/cycle-budget";
import {
  daysLeft,
  getCycle,
  getCycleOffset,
  parseISODate,
  todayISO,
  type ISODate,
} from "@/backend/lib/cycle";
import { fromCents, parseAmountInput, toCents } from "@/backend/lib/money";
import {
  budgetStatus,
  effectiveBudgets,
  unallocatedCents,
  type BudgetStatus,
} from "@/backend/lib/budget";
import type { Category } from "@/backend/lib/types/database.types";

type Result = { error?: string };

/** How far back rollover is worked out. Older cycles don't carry. */
const MAX_HISTORY_CYCLES = 36;

function fail(err: unknown, fallback: string): Result {
  return { error: err instanceof Error ? err.message : fallback };
}

function revalidate() {
  revalidatePath("/budgets");
  revalidatePath("/dashboard");
}

// ─── Read ─────────────────────────────────────────────────────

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

export async function getBudgetView(): Promise<BudgetView> {
  const userId = await requireUserId();
  const settings = await getCycleSettings(userId);
  const today = todayISO();
  await ensureOccurrences(userId, settings, today);

  const shown = [-1, 0, 1].map((n) => getCycleOffset(today, settings, n));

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
  const history: { start: ISODate; end: ISODate }[] = [shown[2]];
  while (
    history.length < MAX_HISTORY_CYCLES &&
    earliestStart !== null &&
    history[0].start > earliestStart
  ) {
    history.unshift(getCycleOffset(history[0].start, settings, -1));
  }
  const rangeStart = history[0].start < shown[0].start ? history[0].start : shown[0].start;
  const rangeEnd = shown[2].end;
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

  return { today, cycles, categories: allCategories };
}

// ─── Writes ───────────────────────────────────────────────────

async function assertUsableCategory(userId: string, categoryId: string) {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.id, categoryId),
        or(isNull(categories.userId), eq(categories.userId, userId))
      )
    )
    .limit(1);
  if (!row) throw new Error("Category not found.");
}

async function getOwnedBudget(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(budgets)
    .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Budget not found.");
  return row;
}

/** Creates or changes a category's default per-cycle budget. New budgets start this cycle. */
export async function setBudget(categoryId: string, amount: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    await assertUsableCategory(userId, categoryId);
    const cents = parseAmountInput(amount);
    if (cents === null) throw new Error("Enter an amount greater than zero.");
    await db
      .insert(budgets)
      .values({ userId, categoryId, amount: fromCents(cents), startDate: todayISO() })
      .onConflictDoUpdate({
        target: [budgets.userId, budgets.categoryId],
        set: { amount: fromCents(cents) },
      });
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not save the budget.");
  }
}

/**
 * Sets a one-off amount for a single cycle, or clears it when `amount` is
 * null. `cycleStart` must be the first day of a pay cycle.
 */
export async function setBudgetOverride(
  budgetId: string,
  cycleStart: ISODate,
  amount: string | null
): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedBudget(userId, budgetId);
    parseISODate(cycleStart);
    const settings = await getCycleSettings(userId);
    if (getCycle(cycleStart, settings).start !== cycleStart) {
      throw new Error("That isn't the start of a pay cycle.");
    }

    if (amount === null) {
      await db
        .delete(budgetOverrides)
        .where(
          and(
            eq(budgetOverrides.budgetId, budgetId),
            eq(budgetOverrides.userId, userId),
            eq(budgetOverrides.cycleStart, cycleStart)
          )
        );
    } else {
      // Zero is allowed here: "nothing for this category this cycle".
      const trimmed = amount.trim();
      const cents = trimmed === "0" || trimmed === "0.00" ? 0 : parseAmountInput(trimmed);
      if (cents === null) throw new Error("Enter an amount (0 or more).");
      await db
        .insert(budgetOverrides)
        .values({ userId, budgetId, cycleStart, amount: fromCents(cents) })
        .onConflictDoUpdate({
          target: [budgetOverrides.budgetId, budgetOverrides.cycleStart],
          set: { amount: fromCents(cents) },
        });
    }
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not save the change.");
  }
}

/** Rollover carries unspent money forward, starting from the cycle it's switched on in. */
export async function setBudgetRollover(budgetId: string, on: boolean): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedBudget(userId, budgetId);
    if (existing.rollover === on) return {};
    await db
      .update(budgets)
      .set(on ? { rollover: true, rolloverSince: todayISO() } : { rollover: false })
      .where(and(eq(budgets.id, budgetId), eq(budgets.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not change rollover.");
  }
}

export async function deleteBudget(budgetId: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedBudget(userId, budgetId);
    await db.delete(budgets).where(and(eq(budgets.id, budgetId), eq(budgets.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not remove the budget.");
  }
}


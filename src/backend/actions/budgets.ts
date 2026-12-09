"use server";

import { and, eq, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { budgetOverrides, budgets, categories } from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { ensureOccurrences, getCycleSettings } from "@/backend/lib/server/occurrences";
import { getCycle, parseISODate, todayISO, type ISODate } from "@/backend/lib/cycle";
import { fromCents, parseAmountInput } from "@/backend/lib/money";

type Result = { error?: string };

function fail(err: unknown, fallback: string): Result {
  return { error: err instanceof Error ? err.message : fallback };
}

function revalidate() {
  revalidatePath("/budgets");
  revalidatePath("/dashboard");
}

// ─── Read ─────────────────────────────────────────────────────

export type { BudgetCycleView, BudgetView, Envelope } from "@/backend/lib/server/envelopes";
import { loadBudgetCycles, type BudgetView } from "@/backend/lib/server/envelopes";

export async function getBudgetView(): Promise<BudgetView> {
  const userId = await requireUserId();
  const settings = await getCycleSettings(userId);
  const today = todayISO();
  await ensureOccurrences(userId, settings, today);
  const { cycles, categories } = await loadBudgetCycles(userId, settings, today, [-1, 0, 1]);
  return { today, cycles, categories };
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


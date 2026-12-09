"use server";

import { eq, and, desc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { users, incomes } from "@/backend/lib/db/schema";
import { auth } from "@/backend/lib/auth";
import { todayISO } from "@/backend/lib/cycle";
import type { AppMode, Income, PaydayAdjust } from "@/backend/lib/types/database.types";
import { resolveAccountId } from "@/backend/lib/server/accounts";

// ─── Helpers ──────────────────────────────────────────────────

async function getAuthUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not authenticated.");
  return session.user.id;
}


// ─── App Mode ─────────────────────────────────────────────────

export async function updateAppMode(
  mode: AppMode
): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    await db.update(users).set({ appMode: mode }).where(eq(users.id, userId));
    revalidatePath("/dashboard");
    revalidatePath("/settings");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to update mode." };
  }
}

/**
 * Sets payday (1–31, clamped to short months) and whether a weekend payday
 * moves back to Friday. Pay cycles run from one payday to the next.
 */
export async function updatePaydaySettings(
  day: number,
  adjust: PaydayAdjust
): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw new Error("Payday must be a day from 1 to 31.");
    }
    if (adjust !== "none" && adjust !== "prev_business_day") throw new Error("Invalid option.");
    await db
      .update(users)
      .set({ paydayDay: day, paydayAdjust: adjust })
      .where(eq(users.id, userId));
    revalidatePath("/dashboard");
    revalidatePath("/settings");
    revalidatePath("/schedule");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to update payday." };
  }
}

// ─── Income Sources ───────────────────────────────────────────

export async function getIncomes(): Promise<Income[]> {
  const userId = await getAuthUserId();
  const rows = await db
    .select()
    .from(incomes)
    .where(eq(incomes.userId, userId))
    .orderBy(desc(incomes.createdAt));

  return rows.map((r) => ({
    id: r.id,
    user_id: r.userId,
    amount: Number(r.amount),
    source: r.source,
    is_recurring: r.isRecurring,
    account_id: r.accountId,
    date: r.date,
    created_at: r.createdAt.toISOString(),
  }));
}

export async function addIncome(formData: FormData): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    const amount = parseFloat(formData.get("amount") as string);
    const source = (formData.get("source") as string).trim();
    const isRecurring = formData.get("is_recurring") === "true";
    const date = (formData.get("date") as string) || todayISO();

    if (isNaN(amount) || amount <= 0) throw new Error("Invalid amount.");
    if (!source) throw new Error("Source is required.");

    const accountId = await resolveAccountId(userId, formData.get("account_id") as string | null);
    await db
      .insert(incomes)
      .values({ userId, amount: amount.toFixed(2), source, isRecurring, date, accountId });
    revalidatePath("/dashboard");
    revalidatePath("/settings");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to add income." };
  }
}

export async function updateIncome(
  id: string,
  formData: FormData
): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    const amount = parseFloat(formData.get("amount") as string);
    const source = (formData.get("source") as string).trim();
    const isRecurring = formData.get("is_recurring") === "true";
    const date = (formData.get("date") as string) || todayISO();

    if (isNaN(amount) || amount <= 0) throw new Error("Invalid amount.");
    if (!source) throw new Error("Source is required.");

    const updated = await db
      .update(incomes)
      .set({
        amount: amount.toFixed(2),
        source,
        isRecurring,
        date,
        // Forms that don't send an account keep the current one.
        ...(formData.has("account_id")
          ? { accountId: await resolveAccountId(userId, formData.get("account_id") as string | null) }
          : {}),
      })
      .where(and(eq(incomes.id, id), eq(incomes.userId, userId)))
      .returning({ id: incomes.id });

    if (!updated[0]) throw new Error("Income not found or not authorised.");
    revalidatePath("/dashboard");
    revalidatePath("/settings");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to update income." };
  }
}

export async function deleteIncome(id: string): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    const deleted = await db
      .delete(incomes)
      .where(and(eq(incomes.id, id), eq(incomes.userId, userId)))
      .returning({ id: incomes.id });

    if (!deleted[0]) throw new Error("Income not found or not authorised.");
    revalidatePath("/dashboard");
    revalidatePath("/settings");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to delete income." };
  }
}

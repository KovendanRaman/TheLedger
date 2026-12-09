"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { users } from "@/backend/lib/db/schema";
import { auth } from "@/backend/lib/auth";
import type { Features, PaydayAdjust } from "@/backend/lib/types/database.types";

// ─── Helpers ──────────────────────────────────────────────────

async function getAuthUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not authenticated.");
  return session.user.id;
}


// ─── App Mode ─────────────────────────────────────────────────

/** Switches features on or off (spec §3). Only the keys given are changed. */
export async function updateFeatures(changes: Partial<Features>): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    const set: Partial<typeof users.$inferInsert> = {};
    if (typeof changes.budget === "boolean") set.featureBudget = changes.budget;
    if (typeof changes.parentBilling === "boolean") set.featureParentBilling = changes.parentBilling;
    if (typeof changes.savings === "boolean") set.featureSavings = changes.savings;
    if (Object.keys(set).length === 0) return {};
    await db.update(users).set(set).where(eq(users.id, userId));
    revalidatePath("/", "layout");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to update features." };
  }
}

/** Records that the setup wizard was finished or skipped, so it isn't shown again. */
export async function markOnboarded(): Promise<{ error?: string }> {
  try {
    const userId = await getAuthUserId();
    await db.update(users).set({ onboardedAt: new Date() }).where(eq(users.id, userId));
    revalidatePath("/dashboard");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to save." };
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

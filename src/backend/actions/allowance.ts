"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { users } from "@/backend/lib/db/schema";
import { auth } from "@/backend/lib/auth";
import type { AppMode, PaydayAdjust } from "@/backend/lib/types/database.types";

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

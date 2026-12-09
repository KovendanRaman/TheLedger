"use server";

import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "@/backend/lib/db";
import { users, accounts } from "@/backend/lib/db/schema";
import { revalidatePath } from "next/cache";

export async function registerUser(
  fullName: string,
  email: string,
  password: string,
  appMode: "INVOICE" | "ALLOWANCE" = "INVOICE"
): Promise<{ error: string | null }> {
  if (!fullName.trim() || !email.trim() || password.length < 8) {
    return { error: "Please fill in all fields. Password must be at least 8 characters." };
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email.toLowerCase().trim()))
    .limit(1);

  if (existing.length > 0) {
    return { error: "An account with this email already exists." };
  }

  const passwordHash = await bcrypt.hash(password, 12);

  // Create the user and their default account together.
  const userId = crypto.randomUUID();
  await db.batch([
    db.insert(users).values({
      id: userId,
      email: email.toLowerCase().trim(),
      passwordHash,
      fullName: fullName.trim(),
      appMode,
      // The sign-up choice maps to feature switches (spec §3).
      featureBudget: true,
      featureParentBilling: appMode === "INVOICE",
      featureSavings: true,
    }),
    db.insert(accounts).values({
      userId,
      name: "Current account",
      type: "current",
      isDefault: true,
    }),
  ]);

  return { error: null };
}

import { auth } from "@/backend/lib/auth";

export async function updateSharingEnabled(
  enabled: boolean
): Promise<{ error: string | null }> {
  try {
    const session = await auth();
    if (!session?.user?.id) return { error: "Not authenticated." };

    await db
      .update(users)
      .set({ isSharingEnabled: enabled })
      .where(eq(users.id, session.user.id));
    revalidatePath("/settings");
    return { error: null };
  } catch {
    return { error: "Could not update sharing settings." };
  }
}

export async function updateTheme(
  theme: "light" | "dark"
): Promise<{ error: string | null }> {
  try {
    const session = await auth();
    if (!session?.user?.id) return { error: "Not authenticated." };

    await db
      .update(users)
      .set({ theme })
      .where(eq(users.id, session.user.id));
    return { error: null };
  } catch {
    return { error: "Could not update theme preference." };
  }
}

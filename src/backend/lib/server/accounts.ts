import { and, eq } from "drizzle-orm";
import { db } from "@/backend/lib/db";
import { accounts } from "@/backend/lib/db/schema";

/**
 * The user's default account id, creating "Current account" if the user has
 * none (new sign-ups, or rows the backfill hasn't reached).
 */
export async function getDefaultAccountId(userId: string): Promise<string> {
  const [existing] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.isDefault, true)))
    .limit(1);
  if (existing) return existing.id;

  // The partial unique index allows one default per user, so a concurrent
  // insert loses quietly and we read the winner.
  await db
    .insert(accounts)
    .values({ userId, name: "Current account", type: "current", isDefault: true })
    .onConflictDoNothing();

  const [created] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.isDefault, true)))
    .limit(1);
  return created.id;
}

/**
 * Returns `accountId` if it belongs to the user and isn't archived, otherwise
 * the default account. Use for every write that tags an account.
 */
export async function resolveAccountId(
  userId: string,
  accountId: string | null | undefined
): Promise<string> {
  if (accountId) {
    const [row] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(eq(accounts.id, accountId), eq(accounts.userId, userId), eq(accounts.isArchived, false))
      )
      .limit(1);
    if (row) return row.id;
  }
  return getDefaultAccountId(userId);
}

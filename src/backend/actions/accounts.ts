"use server";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { accountTransfers, accounts, incomes, potMovements, transactions } from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { getDefaultAccountId } from "@/backend/lib/server/accounts";
import { fromCents, toCents } from "@/backend/lib/money";
import type { Account, AccountType } from "@/backend/lib/types/database.types";

const ACCOUNT_TYPES: AccountType[] = ["current", "savings", "credit_card", "cash", "other"];

export interface AccountInput {
  name: string;
  type: AccountType;
  /** Plain number string, e.g. "1250.50". Negative allowed (e.g. a card already in debt). */
  openingBalance: string;
  creditLimit: string | null;
}

function parseInput(input: AccountInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Name is required.");
  if (name.length > 40) throw new Error("Name is too long (max 40 characters).");
  if (!ACCOUNT_TYPES.includes(input.type)) throw new Error("Unknown account type.");

  const opening = input.openingBalance.trim() === "" ? "0" : input.openingBalance.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(opening)) throw new Error("Invalid opening balance.");

  let creditLimit: string | null = null;
  if (input.type === "credit_card" && input.creditLimit && input.creditLimit.trim() !== "") {
    if (!/^\d+(\.\d{1,2})?$/.test(input.creditLimit.trim())) throw new Error("Invalid credit limit.");
    creditLimit = fromCents(toCents(input.creditLimit.trim()));
  }

  return { name, type: input.type, openingBalance: fromCents(toCents(opening)), creditLimit };
}

function revalidate() {
  revalidatePath("/settings");
  revalidatePath("/dashboard");
  revalidatePath("/add");
}

/** The user's accounts with balances. Creates the default account if missing. */
export async function getAccounts(): Promise<Account[]> {
  const userId = await requireUserId();
  await getDefaultAccountId(userId);

  const rows = await db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      openingBalance: accounts.openingBalance,
      creditLimit: accounts.creditLimit,
      isDefault: accounts.isDefault,
      isArchived: accounts.isArchived,
      // Only money that has actually arrived counts towards a balance.
      incomeTotal: sql<string>`coalesce((select sum(${incomes.netAmount}) from ${incomes} where ${incomes.accountId} = ${accounts.id} and ${incomes.status} = 'received'), 0)`,
      spendTotal: sql<string>`coalesce((select sum(${transactions.amount}) from ${transactions} where ${transactions.accountId} = ${accounts.id}), 0)`,
      // Contributions leave the account (+), withdrawals come back (−).
      potTotal: sql<string>`coalesce((select sum(${potMovements.amount}) from ${potMovements} where ${potMovements.accountId} = ${accounts.id}), 0)`,
      transfersIn: sql<string>`coalesce((select sum(${accountTransfers.amount}) from ${accountTransfers} where ${accountTransfers.toAccountId} = ${accounts.id}), 0)`,
      transfersOut: sql<string>`coalesce((select sum(${accountTransfers.amount}) from ${accountTransfers} where ${accountTransfers.fromAccountId} = ${accounts.id}), 0)`,
    })
    .from(accounts)
    .where(eq(accounts.userId, userId))
    .orderBy(desc(accounts.isDefault), asc(accounts.isArchived), asc(accounts.sortOrder), asc(accounts.createdAt));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    opening_balance: Number(r.openingBalance),
    credit_limit: r.creditLimit === null ? null : Number(r.creditLimit),
    is_default: r.isDefault,
    is_archived: r.isArchived,
    balance:
      (toCents(r.openingBalance) +
        toCents(r.incomeTotal) -
        toCents(r.spendTotal) -
        toCents(r.potTotal) +
        toCents(r.transfersIn) -
        toCents(r.transfersOut)) /
      100,
  }));
}

export async function createAccount(input: AccountInput): Promise<{ error?: string }> {
  try {
    const userId = await requireUserId();
    const values = parseInput(input);
    await db.insert(accounts).values({ userId, ...values });
    revalidate();
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not create account." };
  }
}

export async function updateAccount(id: string, input: AccountInput): Promise<{ error?: string }> {
  try {
    const userId = await requireUserId();
    const values = parseInput(input);
    const updated = await db
      .update(accounts)
      .set(values)
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
      .returning({ id: accounts.id });
    if (!updated[0]) throw new Error("Account not found.");
    revalidate();
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not update account." };
  }
}

export async function setDefaultAccount(id: string): Promise<{ error?: string }> {
  try {
    const userId = await requireUserId();
    const [target] = await db
      .select({ id: accounts.id, isArchived: accounts.isArchived })
      .from(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
      .limit(1);
    if (!target) throw new Error("Account not found.");
    if (target.isArchived) throw new Error("Unarchive the account before making it the default.");

    // Clear first, then set: the partial unique index allows one default per user.
    await db.batch([
      db.update(accounts).set({ isDefault: false }).where(eq(accounts.userId, userId)),
      db
        .update(accounts)
        .set({ isDefault: true })
        .where(and(eq(accounts.id, id), eq(accounts.userId, userId))),
    ]);
    revalidate();
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not change the default account." };
  }
}

export async function setAccountArchived(id: string, archived: boolean): Promise<{ error?: string }> {
  try {
    const userId = await requireUserId();
    const [target] = await db
      .select({ isDefault: accounts.isDefault })
      .from(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
      .limit(1);
    if (!target) throw new Error("Account not found.");
    if (archived && target.isDefault) {
      throw new Error("Choose another default account before archiving this one.");
    }
    await db
      .update(accounts)
      .set({ isArchived: archived })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not update account." };
  }
}

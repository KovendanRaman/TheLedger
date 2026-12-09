"use server";

import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { categories } from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";

type Result = { error?: string };

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function fail(err: unknown, fallback: string): Result {
  return { error: err instanceof Error ? err.message : fallback };
}

function revalidate() {
  revalidatePath("/budgets");
  revalidatePath("/expenses");
  revalidatePath("/add");
  revalidatePath("/analytics");
  revalidatePath("/schedule");
}

async function assertNameFree(userId: string, name: string, exceptId?: string) {
  const clash = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        or(isNull(categories.userId), eq(categories.userId, userId)),
        sql`lower(${categories.name}) = lower(${name})`
      )
    );
  if (clash.some((c) => c.id !== exceptId)) throw new Error(`You already have a "${name}" category.`);
}

function parse(name: string, color: string) {
  const n = name.trim();
  if (!n) throw new Error("Name is required.");
  if (n.length > 30) throw new Error("Name is too long (max 30 characters).");
  if (!COLOR_RE.test(color)) throw new Error("Pick a colour.");
  return { name: n, color: color.toLowerCase() };
}

/** Only the user's own categories can be changed; built-ins are read-only. */
async function getOwned(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Category not found (built-in categories can't be changed).");
  return row;
}

export async function createCategory(name: string, color: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const values = parse(name, color);
    await assertNameFree(userId, values.name);
    const [{ max }] = await db
      .select({ max: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
      .from(categories)
      .where(eq(categories.userId, userId));
    await db.insert(categories).values({ userId, ...values, kind: "expense", sortOrder: Number(max) + 1 });
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not create the category.");
  }
}

export async function updateCategory(id: string, name: string, color: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwned(userId, id);
    const values = parse(name, color);
    await assertNameFree(userId, values.name, id);
    await db
      .update(categories)
      .set(values)
      .where(and(eq(categories.id, id), eq(categories.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the category.");
  }
}

/** Archived categories leave the pickers but stay on existing transactions. */
export async function setCategoryArchived(id: string, archived: boolean): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwned(userId, id);
    await db
      .update(categories)
      .set({ isArchived: archived })
      .where(and(eq(categories.id, id), eq(categories.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the category.");
  }
}

/** Swaps a category with its neighbour among the user's own categories. */
export async function moveCategory(id: string, direction: "up" | "down"): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwned(userId, id);
    const own = await db
      .select({ id: categories.id, sortOrder: categories.sortOrder })
      .from(categories)
      .where(eq(categories.userId, userId))
      .orderBy(asc(categories.sortOrder), asc(categories.name));

    const i = own.findIndex((c) => c.id === id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= own.length) return {};

    // Renumber 1..n with the two swapped, so ties never block a move.
    const order = own.map((c) => c.id);
    [order[i], order[j]] = [order[j], order[i]];
    const [first, ...rest] = order.map((cid, n) =>
      db
        .update(categories)
        .set({ sortOrder: n + 1 })
        .where(and(eq(categories.id, cid), eq(categories.userId, userId)))
    );
    await db.batch([first, ...rest]);
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not reorder.");
  }
}

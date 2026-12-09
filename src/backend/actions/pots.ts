"use server";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import {
  accountTransfers,
  accounts,
  incomeAllocations,
  potMovements,
  potValuations,
  pots,
  scheduleOccurrences,
} from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { resolveAccountId } from "@/backend/lib/server/accounts";
import { requireOwnAccountId } from "@/backend/lib/server/occurrences";
import { parseISODate, todayISO, type ISODate } from "@/backend/lib/cycle";
import { fromCents, parseAmountInput, toCents } from "@/backend/lib/money";
import {
  capStatus,
  goalProgress,
  potValue,
  taxYearContributions,
  taxYearFor,
  type CapStatus,
} from "@/backend/lib/pots";
import type { PotType } from "@/backend/lib/types/database.types";

type Result = { error?: string };

const POT_TYPES: PotType[] = ["emergency", "tfsa", "retirement", "brokerage", "general"];

function fail(err: unknown, fallback: string): Result {
  return { error: err instanceof Error ? err.message : fallback };
}

function revalidate() {
  revalidatePath("/pots");
  revalidatePath("/dashboard");
  revalidatePath("/settings");
  revalidatePath("/schedule");
  revalidatePath("/income");
  revalidatePath("/budgets");
}

function assertDate(d: string, label = "date"): ISODate {
  try {
    parseISODate(d);
    return d;
  } catch {
    throw new Error(`Invalid ${label}.`);
  }
}

// ─── Read ─────────────────────────────────────────────────────

export interface PotMovementView {
  id: string;
  amount: number;
  date: ISODate;
  note: string | null;
  accountId: string | null;
  source: "manual" | "schedule" | "bonus";
}

export type GoalView =
  | { status: "no_target" }
  | { status: "reached" }
  | { status: "no_date"; remaining: number }
  | { status: "overdue"; remaining: number }
  | { status: "needed"; remaining: number; months: number; perMonth: number };

export interface PotSummary {
  id: string;
  name: string;
  type: PotType;
  targetAmount: number | null;
  targetDate: ISODate | null;
  openingBalance: number;
  annualCap: number | null;
  isArchived: boolean;
  value: number;
  /** Opening + net contributions. */
  book: number;
  netContributions: number;
  /** value − book. */
  growth: number;
  valuedOn: ISODate | null;
  taxYearContributions: number;
  capStatus: CapStatus | null;
  goal: GoalView;
  movements: PotMovementView[];
  valuations: { id: string; value: number; date: ISODate }[];
}

export interface PotsView {
  today: ISODate;
  taxYear: { start: ISODate; end: ISODate; label: string };
  pots: PotSummary[];
  /** Σ current value of open pots. */
  totalValue: number;
}

export async function getPotsView(): Promise<PotsView> {
  const userId = await requireUserId();
  const today = todayISO();

  const [potRows, movementRows, valuationRows] = await Promise.all([
    db.select().from(pots).where(eq(pots.userId, userId)).orderBy(asc(pots.isArchived), asc(pots.sortOrder), asc(pots.createdAt)),
    db
      .select()
      .from(potMovements)
      .where(eq(potMovements.userId, userId))
      .orderBy(desc(potMovements.date), desc(potMovements.createdAt)),
    db.select().from(potValuations).where(eq(potValuations.userId, userId)).orderBy(desc(potValuations.date)),
  ]);

  const summaries: PotSummary[] = potRows.map((p) => {
    const moves = movementRows.filter((m) => m.potId === p.id);
    const vals = valuationRows.filter((v) => v.potId === p.id);
    const dated = moves.map((m) => ({ cents: toCents(m.amount), date: m.date }));
    const value = potValue(
      toCents(p.openingBalance),
      dated,
      vals.map((v) => ({ cents: toCents(v.value), date: v.date }))
    );
    const contributed = taxYearContributions(dated, today);
    const cap = p.annualContributionCap === null ? null : toCents(p.annualContributionCap);
    const goal = goalProgress(
      value.valueCents,
      p.targetAmount === null ? null : toCents(p.targetAmount),
      today,
      p.targetDate
    );
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      targetAmount: p.targetAmount === null ? null : Number(p.targetAmount),
      targetDate: p.targetDate,
      openingBalance: Number(p.openingBalance),
      annualCap: cap === null ? null : cap / 100,
      isArchived: p.isArchived,
      value: value.valueCents / 100,
      book: value.bookCents / 100,
      netContributions: value.netContributionsCents / 100,
      growth: value.growthCents / 100,
      valuedOn: value.valuedOn,
      taxYearContributions: contributed / 100,
      capStatus: capStatus(contributed, cap),
      goal:
        goal.status === "needed"
          ? { status: "needed", remaining: goal.remainingCents / 100, months: goal.months, perMonth: goal.perMonthCents / 100 }
          : goal.status === "no_date" || goal.status === "overdue"
            ? { status: goal.status, remaining: goal.remainingCents / 100 }
            : goal,
      movements: moves.map((m) => ({
        id: m.id,
        amount: Number(m.amount),
        date: m.date,
        note: m.note,
        accountId: m.accountId,
        source: m.occurrenceId ? "schedule" : m.allocationId ? "bonus" : "manual",
      })),
      valuations: vals.map((v) => ({ id: v.id, value: Number(v.value), date: v.date })),
    };
  });

  return {
    today,
    taxYear: taxYearFor(today),
    pots: summaries,
    totalValue: summaries.filter((p) => !p.isArchived).reduce((s, p) => s + toCents(p.value), 0) / 100,
  };
}

/** Open pots for pickers (name, type and id only). */
export async function getPotOptions(): Promise<{ id: string; name: string; type: PotType }[]> {
  const userId = await requireUserId();
  return db
    .select({ id: pots.id, name: pots.name, type: pots.type })
    .from(pots)
    .where(and(eq(pots.userId, userId), eq(pots.isArchived, false)))
    .orderBy(asc(pots.sortOrder), asc(pots.createdAt));
}

// ─── Pot writes ───────────────────────────────────────────────

export interface PotInput {
  name: string;
  type: PotType;
  openingBalance: string;
  targetAmount: string | null;
  targetDate: ISODate | null;
  annualCap: string | null;
}

function optionalAmount(raw: string | null, label: string): string | null {
  if (raw === null || raw.trim() === "") return null;
  const cents = parseAmountInput(raw);
  if (cents === null) throw new Error(`Invalid ${label}.`);
  return fromCents(cents);
}

function parsePotInput(input: PotInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Name is required.");
  if (name.length > 40) throw new Error("Name is too long (max 40 characters).");
  if (!POT_TYPES.includes(input.type)) throw new Error("Unknown pot type.");
  const opening = input.openingBalance.trim() === "" ? "0" : input.openingBalance.trim();
  const openingCents = opening === "0" ? 0 : parseAmountInput(opening);
  if (openingCents === null) throw new Error("Invalid starting balance.");
  return {
    name,
    type: input.type,
    openingBalance: fromCents(openingCents),
    targetAmount: optionalAmount(input.targetAmount, "target"),
    targetDate: input.targetDate ? assertDate(input.targetDate, "target date") : null,
    annualContributionCap: optionalAmount(input.annualCap, "yearly limit"),
  };
}

async function getOwnedPot(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(pots)
    .where(and(eq(pots.id, id), eq(pots.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Pot not found.");
  return row;
}

/** Creates a pot. Returns its id (the setup wizard attaches a contribution to it). */
export async function createPot(input: PotInput): Promise<Result & { id?: string }> {
  try {
    const userId = await requireUserId();
    const values = parsePotInput(input);
    const [{ max }] = await db
      .select({ max: sql<number>`coalesce(max(${pots.sortOrder}), 0)` })
      .from(pots)
      .where(eq(pots.userId, userId));
    const [row] = await db
      .insert(pots)
      .values({ userId, ...values, sortOrder: Number(max) + 1 })
      .returning({ id: pots.id });
    revalidate();
    return { id: row.id };
  } catch (err) {
    return fail(err, "Could not create the pot.");
  }
}

export async function updatePot(id: string, input: PotInput): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedPot(userId, id);
    await db
      .update(pots)
      .set(parsePotInput(input))
      .where(and(eq(pots.id, id), eq(pots.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the pot.");
  }
}

export async function setPotArchived(id: string, archived: boolean): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedPot(userId, id);
    await db.update(pots).set({ isArchived: archived }).where(and(eq(pots.id, id), eq(pots.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the pot.");
  }
}

// ─── Movements & valuations ───────────────────────────────────

export interface PotMovementInput {
  direction: "in" | "out";
  amount: string;
  date: ISODate;
  /** The account the money comes from (in) or goes to (out). Omit for the default. */
  accountId?: string | null;
  note?: string | null;
}

/** Moves money into (contribution) or out of (withdrawal) a pot. */
export async function addPotMovement(potId: string, input: PotMovementInput): Promise<Result> {
  try {
    const userId = await requireUserId();
    const pot = await getOwnedPot(userId, potId);
    if (pot.isArchived) throw new Error("Unarchive the pot first.");
    const cents = parseAmountInput(input.amount);
    if (cents === null) throw new Error("Enter an amount greater than zero.");
    const date = assertDate(input.date);

    if (input.direction === "out") {
      const view = await getPotsView();
      const current = view.pots.find((p) => p.id === potId);
      if (current && toCents(current.value) < cents) {
        throw new Error(`That's more than is in ${pot.name} (R${fromCents(toCents(current.value))}).`);
      }
    }

    await db.insert(potMovements).values({
      userId,
      potId,
      amount: fromCents(input.direction === "in" ? cents : -cents),
      accountId: await resolveAccountId(userId, input.accountId),
      date,
      note: input.note?.trim() || null,
    });
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not save.");
  }
}

/**
 * Deletes a pot movement. A scheduled contribution's occurrence is marked
 * skipped; a bonus split is removed together with its allocation.
 */
export async function deletePotMovement(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const [row] = await db
      .select()
      .from(potMovements)
      .where(and(eq(potMovements.id, id), eq(potMovements.userId, userId)))
      .limit(1);
    if (!row) throw new Error("Not found.");

    if (row.allocationId) {
      // Cascades to the movement.
      await db
        .delete(incomeAllocations)
        .where(and(eq(incomeAllocations.id, row.allocationId), eq(incomeAllocations.userId, userId)));
    } else if (row.occurrenceId) {
      await db.batch([
        db.delete(potMovements).where(and(eq(potMovements.id, id), eq(potMovements.userId, userId))),
        db
          .update(scheduleOccurrences)
          .set({ status: "skipped", actualAmount: null })
          .where(and(eq(scheduleOccurrences.id, row.occurrenceId), eq(scheduleOccurrences.userId, userId))),
      ]);
    } else {
      await db.delete(potMovements).where(and(eq(potMovements.id, id), eq(potMovements.userId, userId)));
    }
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not delete.");
  }
}

/** Records what an investment is worth on a date (from your statement or app). */
export async function addPotValuation(potId: string, value: string, date: ISODate): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedPot(userId, potId);
    const trimmed = value.trim();
    const cents = trimmed === "0" ? 0 : parseAmountInput(trimmed);
    if (cents === null) throw new Error("Enter the value (0 or more).");
    await db.insert(potValuations).values({ userId, potId, value: fromCents(cents), date: assertDate(date) });
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not save the value.");
  }
}

export async function deletePotValuation(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const deleted = await db
      .delete(potValuations)
      .where(and(eq(potValuations.id, id), eq(potValuations.userId, userId)))
      .returning({ id: potValuations.id });
    if (!deleted[0]) throw new Error("Not found.");
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not delete.");
  }
}

// ─── Transfers between accounts ───────────────────────────────

export interface AccountTransferView {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  fromName: string;
  toName: string;
  amount: number;
  date: ISODate;
  note: string | null;
  scheduled: boolean;
}

export async function getRecentAccountTransfers(limit = 10): Promise<AccountTransferView[]> {
  const userId = await requireUserId();
  const rows = await db
    .select()
    .from(accountTransfers)
    .where(eq(accountTransfers.userId, userId))
    .orderBy(desc(accountTransfers.date), desc(accountTransfers.createdAt))
    .limit(Math.min(Math.max(1, limit), 50));
  const names = new Map(
    (await db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.userId, userId))).map(
      (a) => [a.id, a.name]
    )
  );
  return rows.map((r) => ({
    id: r.id,
    fromAccountId: r.fromAccountId,
    toAccountId: r.toAccountId,
    fromName: names.get(r.fromAccountId) ?? "Account",
    toName: names.get(r.toAccountId) ?? "Account",
    amount: Number(r.amount),
    date: r.date,
    note: r.note,
    scheduled: !!r.occurrenceId,
  }));
}

export async function createAccountTransfer(input: {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  date: ISODate;
  note?: string | null;
}): Promise<Result> {
  try {
    const userId = await requireUserId();
    const from = await requireOwnAccountId(userId, input.fromAccountId);
    const to = await requireOwnAccountId(userId, input.toAccountId);
    if (from === to) throw new Error("Choose two different accounts.");
    const cents = parseAmountInput(input.amount);
    if (cents === null) throw new Error("Enter an amount greater than zero.");
    await db.insert(accountTransfers).values({
      userId,
      fromAccountId: from,
      toAccountId: to,
      amount: fromCents(cents),
      date: assertDate(input.date),
      note: input.note?.trim() || null,
    });
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not save the transfer.");
  }
}

/** Deletes a transfer. A scheduled one's occurrence is marked skipped. */
export async function deleteAccountTransfer(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const [row] = await db
      .select()
      .from(accountTransfers)
      .where(and(eq(accountTransfers.id, id), eq(accountTransfers.userId, userId)))
      .limit(1);
    if (!row) throw new Error("Not found.");
    const writes: BatchItem<"pg">[] = [
      db.delete(accountTransfers).where(and(eq(accountTransfers.id, id), eq(accountTransfers.userId, userId))),
    ];
    if (row.occurrenceId) {
      writes.push(
        db
          .update(scheduleOccurrences)
          .set({ status: "skipped", actualAmount: null })
          .where(and(eq(scheduleOccurrences.id, row.occurrenceId), eq(scheduleOccurrences.userId, userId)))
      );
    }
    await db.batch(writes as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not delete the transfer.");
  }
}

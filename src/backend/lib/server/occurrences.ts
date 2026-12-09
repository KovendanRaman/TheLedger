/**
 * Lazy, idempotent occurrence generation (spec §2.5, §8).
 * Server-only helpers: called from server actions and server components.
 */

import { and, eq, gte, inArray, lte, lt, isNull, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@/backend/lib/db";
import {
  accountTransfers,
  accounts,
  categories,
  incomes,
  potMovements,
  pots,
  scheduleOccurrences,
  schedules,
  transactions,
  users,
  type Schedule,
} from "@/backend/lib/db/schema";
import {
  addDays,
  getCycle,
  getCycleOffset,
  todayISO,
  type CycleSettings,
  type ISODate,
} from "@/backend/lib/cycle";
import { occurrenceDates, type ScheduleRule } from "@/backend/lib/schedule";
import type { Deductions } from "@/backend/lib/budget";

export async function getCycleSettings(userId: string): Promise<CycleSettings> {
  const [row] = await db
    .select({ paydayDay: users.paydayDay, paydayAdjust: users.paydayAdjust })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return {
    paydayDay: row?.paydayDay ?? 25,
    paydayAdjust: row?.paydayAdjust ?? "prev_business_day",
  };
}

export function ruleOf(s: Schedule): ScheduleRule {
  return {
    frequency: s.frequency,
    dayOfMonth: s.dayOfMonth,
    onPayday: s.onPayday,
    month: s.month,
    weekday: s.weekday,
    startDate: s.startDate,
    endDate: s.endDate,
  };
}

/** A category id the user may use (global or their own), or null. */
export async function resolveCategoryId(
  userId: string,
  categoryId: string | null | undefined
): Promise<string | null> {
  if (!categoryId) return null;
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(eq(categories.id, categoryId), or(isNull(categories.userId), eq(categories.userId, userId)))
    )
    .limit(1);
  return row?.id ?? null;
}

/**
 * Creates any missing occurrences for the user's active schedules up to the
 * end of the next pay cycle, then confirms due auto-confirm items.
 *
 * - A schedule's first generation starts at the current cycle (or its start
 *   date, if later): we never backfill history the user may have logged by hand.
 * - After that, `generated_through` makes later calls fill any gap.
 * - Inserts use ON CONFLICT DO NOTHING on (schedule_id, scheduled_date), so
 *   concurrent or repeated calls create no duplicates.
 */
export async function ensureOccurrences(
  userId: string,
  settings: CycleSettings,
  today: ISODate = todayISO()
): Promise<void> {
  const current = getCycle(today, settings);
  const horizon = getCycleOffset(today, settings, 1).end; // exclusive
  const through = addDays(horizon, -1);

  const active = await db
    .select()
    .from(schedules)
    .where(
      and(
        eq(schedules.userId, userId),
        eq(schedules.isActive, true),
        inArray(schedules.direction, ["out", "in", "transfer"]),
        or(isNull(schedules.generatedThrough), lt(schedules.generatedThrough, through))
      )
    );

  const writes: BatchItem<"pg">[] = [];
  for (const s of active) {
    const from = s.generatedThrough
      ? addDays(s.generatedThrough, 1)
      : s.startDate > current.start
        ? s.startDate
        : current.start;

    const dates = from < horizon ? occurrenceDates(ruleOf(s), from, horizon, settings) : [];
    if (dates.length > 0) {
      writes.push(
        db
          .insert(scheduleOccurrences)
          .values(
            dates.map((d) => ({
              userId,
              scheduleId: s.id,
              scheduledDate: d,
              dueDate: d,
              expectedAmount: s.amount,
            }))
          )
          .onConflictDoNothing({
            target: [scheduleOccurrences.scheduleId, scheduleOccurrences.scheduledDate],
          })
      );
    }
    writes.push(
      db
        .update(schedules)
        .set({ generatedThrough: through })
        .where(and(eq(schedules.id, s.id), eq(schedules.userId, userId)))
    );
  }
  if (writes.length > 0) {
    await db.batch(writes as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
  }

  await autoConfirmDue(userId, today);
}

export interface ActualSource {
  occurrenceId: string;
  scheduleId: string;
  name: string;
  kind: Schedule["kind"];
  direction: Schedule["direction"];
  categoryId: string | null;
  accountId: string | null;
  potId: string | null;
  toAccountId: string | null;
}

/** A transfer schedule can only be confirmed if it still has somewhere to go. */
export function transferTargetError(o: Pick<ActualSource, "direction" | "potId" | "toAccountId" | "accountId">): string | null {
  if (o.direction !== "transfer") return null;
  if (o.potId) return null;
  if (o.toAccountId && o.accountId) return null;
  return "This transfer's pot or account no longer exists. Edit the schedule first.";
}

export interface PayslipDetails {
  grossAmount?: string | null;
  deductions?: Deductions | null;
}

/**
 * The insert that records what actually happened for an occurrence: a
 * transaction (money out), a received income (money in), a pot movement or an
 * account transfer (transfers). Each has a unique occurrence_id, so ON
 * CONFLICT DO NOTHING makes it happen at most once.
 */
export function actualInsert(
  userId: string,
  o: ActualSource,
  amount: string,
  date: ISODate,
  payslip: PayslipDetails = {}
) {
  if (o.direction === "transfer") {
    if (o.potId) {
      return db
        .insert(potMovements)
        .values({
          userId,
          potId: o.potId,
          amount,
          accountId: o.accountId,
          date,
          note: o.name,
          occurrenceId: o.occurrenceId,
        })
        .onConflictDoNothing({ target: potMovements.occurrenceId });
    }
    return db
      .insert(accountTransfers)
      .values({
        userId,
        fromAccountId: o.accountId!,
        toAccountId: o.toAccountId!,
        amount,
        date,
        note: o.name,
        occurrenceId: o.occurrenceId,
      })
      .onConflictDoNothing({ target: accountTransfers.occurrenceId });
  }
  if (o.direction === "in") {
    return db
      .insert(incomes)
      .values({
        userId,
        netAmount: amount,
        grossAmount: payslip.grossAmount ?? null,
        deductions: payslip.deductions ?? null,
        source: o.name,
        type: o.kind === "salary" ? "salary" : "other",
        status: "received",
        accountId: o.accountId,
        scheduleId: o.scheduleId,
        occurrenceId: o.occurrenceId,
        date,
      })
      .onConflictDoNothing({ target: incomes.occurrenceId });
  }
  return db
    .insert(transactions)
    .values({
      userId,
      amount,
      description: o.name,
      categoryId: o.categoryId,
      accountId: o.accountId,
      occurrenceId: o.occurrenceId,
      isInvoicable: false,
      status: "paid",
      date,
    })
    .onConflictDoNothing({ target: transactions.occurrenceId });
}

/** Deletes whatever actual row an occurrence has (transaction, income, pot movement or transfer). */
export function deleteActuals(userId: string, occurrenceId: string) {
  return [
    db
      .delete(potMovements)
      .where(and(eq(potMovements.occurrenceId, occurrenceId), eq(potMovements.userId, userId))),
    db
      .delete(accountTransfers)
      .where(and(eq(accountTransfers.occurrenceId, occurrenceId), eq(accountTransfers.userId, userId))),
    db
      .delete(transactions)
      .where(and(eq(transactions.occurrenceId, occurrenceId), eq(transactions.userId, userId))),
    db
      .delete(incomes)
      .where(and(eq(incomes.occurrenceId, occurrenceId), eq(incomes.userId, userId))),
  ] as const;
}

/** Turns due, auto-confirm occurrences into real transactions / income. */
async function autoConfirmDue(userId: string, today: ISODate): Promise<void> {
  const due = await db
    .select({
      occurrenceId: scheduleOccurrences.id,
      scheduleId: scheduleOccurrences.scheduleId,
      dueDate: scheduleOccurrences.dueDate,
      expectedAmount: scheduleOccurrences.expectedAmount,
      name: schedules.name,
      kind: schedules.kind,
      direction: schedules.direction,
      categoryId: schedules.categoryId,
      accountId: schedules.accountId,
      potId: schedules.potId,
      toAccountId: schedules.toAccountId,
    })
    .from(scheduleOccurrences)
    .innerJoin(schedules, eq(scheduleOccurrences.scheduleId, schedules.id))
    .where(
      and(
        eq(scheduleOccurrences.userId, userId),
        eq(scheduleOccurrences.status, "upcoming"),
        lte(scheduleOccurrences.dueDate, today),
        eq(schedules.autoConfirm, true)
      )
    );

  const writes: BatchItem<"pg">[] = [];
  for (const o of due) {
    // A transfer whose pot/account was removed waits for the user instead.
    if (transferTargetError(o)) continue;
    writes.push(
      actualInsert(userId, o, o.expectedAmount, o.dueDate),
      db
        .update(scheduleOccurrences)
        .set({ status: "done", actualAmount: o.expectedAmount })
        .where(
          and(
            eq(scheduleOccurrences.id, o.occurrenceId),
            eq(scheduleOccurrences.userId, userId),
            eq(scheduleOccurrences.status, "upcoming")
          )
        )
    );
  }
  if (writes.length === 0) return;
  await db.batch(writes as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
}

/** Occurrence rows (with their schedule) due in [from, to). */
export async function getOccurrencesBetween(userId: string, from: ISODate, to: ISODate) {
  return db
    .select({
      id: scheduleOccurrences.id,
      scheduleId: scheduleOccurrences.scheduleId,
      scheduledDate: scheduleOccurrences.scheduledDate,
      dueDate: scheduleOccurrences.dueDate,
      expectedAmount: scheduleOccurrences.expectedAmount,
      actualAmount: scheduleOccurrences.actualAmount,
      status: scheduleOccurrences.status,
      isOverride: scheduleOccurrences.isOverride,
      name: schedules.name,
      kind: schedules.kind,
      direction: schedules.direction,
      autoConfirm: schedules.autoConfirm,
      amountIsEstimate: schedules.amountIsEstimate,
      categoryId: schedules.categoryId,
      potId: schedules.potId,
      toAccountId: schedules.toAccountId,
      categoryName: categories.name,
      categoryColor: categories.color,
      transactionId: transactions.id,
      incomeId: incomes.id,
    })
    .from(scheduleOccurrences)
    .innerJoin(schedules, eq(scheduleOccurrences.scheduleId, schedules.id))
    .leftJoin(categories, eq(schedules.categoryId, categories.id))
    .leftJoin(transactions, eq(transactions.occurrenceId, scheduleOccurrences.id))
    .leftJoin(incomes, eq(incomes.occurrenceId, scheduleOccurrences.id))
    .where(
      and(
        eq(scheduleOccurrences.userId, userId),
        gte(scheduleOccurrences.dueDate, from),
        lt(scheduleOccurrences.dueDate, to)
      )
    )
    .orderBy(scheduleOccurrences.dueDate, schedules.name);
}

export type OccurrenceRow = Awaited<ReturnType<typeof getOccurrencesBetween>>[number];


/** A pot id the user owns and hasn't archived. Throws otherwise. */
export async function resolvePotId(userId: string, potId: string | null | undefined): Promise<string> {
  if (!potId) throw new Error("Choose a pot.");
  const [row] = await db
    .select({ id: pots.id })
    .from(pots)
    .where(and(eq(pots.id, potId), eq(pots.userId, userId), eq(pots.isArchived, false)))
    .limit(1);
  if (!row) throw new Error("Pot not found.");
  return row.id;
}

/** An account id the user owns and hasn't archived. Throws otherwise (no default fallback). */
export async function requireOwnAccountId(userId: string, accountId: string | null | undefined): Promise<string> {
  if (!accountId) throw new Error("Choose an account.");
  const [row] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId), eq(accounts.isArchived, false)))
    .limit(1);
  if (!row) throw new Error("Account not found.");
  return row.id;
}

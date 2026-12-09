/**
 * Lazy, idempotent occurrence generation (spec §2.5, §8).
 * Server-only helpers: called from server actions and server components.
 */

import { and, eq, gte, lte, lt, isNull, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@/backend/lib/db";
import {
  categories,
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
        eq(schedules.direction, "out"), // Phase 1: outgoing only (income: Phase 2, transfers: Phase 4)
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

/** Turns due, auto-confirm occurrences into real transactions. */
async function autoConfirmDue(userId: string, today: ISODate): Promise<void> {
  const due = await db
    .select({
      occurrenceId: scheduleOccurrences.id,
      dueDate: scheduleOccurrences.dueDate,
      expectedAmount: scheduleOccurrences.expectedAmount,
      name: schedules.name,
      categoryId: schedules.categoryId,
      accountId: schedules.accountId,
    })
    .from(scheduleOccurrences)
    .innerJoin(schedules, eq(scheduleOccurrences.scheduleId, schedules.id))
    .where(
      and(
        eq(scheduleOccurrences.userId, userId),
        eq(scheduleOccurrences.status, "upcoming"),
        lte(scheduleOccurrences.dueDate, today),
        eq(schedules.autoConfirm, true),
        eq(schedules.direction, "out")
      )
    );

  if (due.length === 0) return;

  await db.batch([
    db
      .insert(transactions)
      .values(
        due.map((o) => ({
          userId,
          amount: o.expectedAmount,
          description: o.name,
          categoryId: o.categoryId,
          accountId: o.accountId,
          occurrenceId: o.occurrenceId,
          isInvoicable: false,
          status: "paid" as const,
          date: o.dueDate,
        }))
      )
      .onConflictDoNothing({ target: transactions.occurrenceId }),
    ...due.map((o) =>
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
    ),
  ]);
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
      categoryName: categories.name,
      categoryColor: categories.color,
      transactionId: transactions.id,
    })
    .from(scheduleOccurrences)
    .innerJoin(schedules, eq(scheduleOccurrences.scheduleId, schedules.id))
    .leftJoin(categories, eq(schedules.categoryId, categories.id))
    .leftJoin(transactions, eq(transactions.occurrenceId, scheduleOccurrences.id))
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


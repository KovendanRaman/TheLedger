"use server";

import { and, asc, eq, gte, gt } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import {
  accountTransfers,
  incomes,
  potMovements,
  scheduleOccurrences,
  schedules,
  transactions,
} from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { resolveAccountId } from "@/backend/lib/server/accounts";
import {
  actualInsert,
  deleteActuals,
  ensureOccurrences,
  getCycleSettings,
  getOccurrencesBetween,
  requireOwnAccountId,
  resolveCategoryId,
  resolvePotId,
  transferTargetError,
  type OccurrenceRow,
} from "@/backend/lib/server/occurrences";
import { addDays, getCycleOffset, parseISODate, todayISO, type ISODate } from "@/backend/lib/cycle";
import { validateRule, type ScheduleRule } from "@/backend/lib/schedule";
import { fromCents, parseAmountInput } from "@/backend/lib/money";
import { parsePayslipInput, type PayslipInput } from "@/backend/lib/budget";
import type {
  CycleView,
  Occurrence,
  Schedule,
  ScheduleFrequency,
  ScheduleKind,
} from "@/backend/lib/types/database.types";

/** Kinds allowed per direction. */
const KINDS_BY_DIRECTION: Record<"in" | "out" | "transfer", ScheduleKind[]> = {
  out: ["debit_order", "scheduled_payment", "subscription", "other"],
  in: ["salary", "other"],
  // Into a pot (savings / investment contribution) or to another account (e.g. card repayment).
  transfer: ["savings_contribution", "investment_contribution", "debit_order", "scheduled_payment", "other"],
};

const POT_KINDS: ScheduleKind[] = ["savings_contribution", "investment_contribution"];

export interface ScheduleInput {
  direction: "in" | "out" | "transfer";
  name: string;
  amount: string;
  kind: ScheduleKind;
  frequency: ScheduleFrequency;
  dayOfMonth: number | null;
  onPayday: boolean;
  month: number | null;
  weekday: number | null;
  startDate: ISODate;
  endDate: ISODate | null;
  categoryId: string | null;
  accountId: string | null;
  /** Transfers: the pot it goes into… */
  potId?: string | null;
  /** …or the account it goes to. */
  toAccountId?: string | null;
  autoConfirm: boolean;
  amountIsEstimate: boolean;
}

type Result = { error?: string };

function fail(err: unknown, fallback: string): Result {
  return { error: err instanceof Error ? err.message : fallback };
}

function revalidate() {
  revalidatePath("/schedule");
  revalidatePath("/dashboard");
  revalidatePath("/expenses");
  revalidatePath("/analytics");
}

function assertDate(d: string, label: string): ISODate {
  try {
    parseISODate(d);
    return d;
  } catch {
    throw new Error(`Invalid ${label}.`);
  }
}

async function parseScheduleInput(userId: string, input: ScheduleInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Name is required.");
  if (name.length > 60) throw new Error("Name is too long (max 60 characters).");
  if (!["in", "out", "transfer"].includes(input.direction)) throw new Error("Invalid direction.");
  if (!KINDS_BY_DIRECTION[input.direction].includes(input.kind)) {
    throw new Error("That kind of schedule isn't supported yet.");
  }

  const cents = parseAmountInput(input.amount);
  if (cents === null) throw new Error("Enter an amount greater than zero.");

  const rule: ScheduleRule = {
    frequency: input.frequency,
    dayOfMonth: input.onPayday ? null : input.dayOfMonth,
    onPayday: input.frequency === "monthly" || input.frequency === "annual" ? input.onPayday : false,
    month: input.frequency === "annual" ? input.month : null,
    weekday: input.frequency === "weekly" ? input.weekday : null,
    startDate: assertDate(input.startDate, "start date"),
    endDate: input.endDate ? assertDate(input.endDate, "end date") : null,
  };
  if (rule.frequency === "weekly" || rule.frequency === "once") rule.dayOfMonth = null;
  const ruleError = validateRule(rule);
  if (ruleError) throw new Error(ruleError);

  const accountId = await resolveAccountId(userId, input.accountId);
  let potId: string | null = null;
  let toAccountId: string | null = null;
  if (input.direction === "transfer") {
    if (POT_KINDS.includes(input.kind) || input.potId) {
      potId = await resolvePotId(userId, input.potId);
    } else {
      toAccountId = await requireOwnAccountId(userId, input.toAccountId);
      if (toAccountId === accountId) throw new Error("Choose two different accounts.");
    }
  }

  return {
    name,
    amount: fromCents(cents),
    direction: input.direction,
    kind: input.kind,
    ...rule,
    // Transfers aren't spending, so they have no category.
    categoryId: input.direction === "transfer" ? null : await resolveCategoryId(userId, input.categoryId),
    accountId,
    potId,
    toAccountId,
    autoConfirm: input.autoConfirm,
    amountIsEstimate: input.amountIsEstimate,
  };
}

function mapSchedule(s: typeof schedules.$inferSelect): Schedule {
  return {
    id: s.id,
    name: s.name,
    amount: Number(s.amount),
    direction: s.direction,
    kind: s.kind,
    frequency: s.frequency,
    day_of_month: s.dayOfMonth,
    on_payday: s.onPayday,
    month: s.month,
    weekday: s.weekday,
    start_date: s.startDate,
    end_date: s.endDate,
    is_active: s.isActive,
    category_id: s.categoryId,
    account_id: s.accountId,
    pot_id: s.potId,
    to_account_id: s.toAccountId,
    auto_confirm: s.autoConfirm,
    amount_is_estimate: s.amountIsEstimate,
  };
}

function mapOccurrence(o: OccurrenceRow): Occurrence {
  return {
    id: o.id,
    schedule_id: o.scheduleId,
    name: o.name,
    kind: o.kind,
    direction: o.direction,
    scheduled_date: o.scheduledDate,
    due_date: o.dueDate,
    expected_amount: Number(o.expectedAmount),
    actual_amount: o.actualAmount === null ? null : Number(o.actualAmount),
    status: o.status,
    is_override: o.isOverride,
    auto_confirm: o.autoConfirm,
    amount_is_estimate: o.amountIsEstimate,
    transaction_id: o.transactionId,
    income_id: o.incomeId,
    categories: o.categoryName ? { name: o.categoryName, color: o.categoryColor! } : null,
  };
}

// ─── Reads ────────────────────────────────────────────────────

export interface ScheduleView {
  today: ISODate;
  /** Previous, current and next pay cycles. */
  cycles: CycleView[];
  schedules: Schedule[];
}

export async function getScheduleView(): Promise<ScheduleView> {
  const userId = await requireUserId();
  const settings = await getCycleSettings(userId);
  const today = todayISO();
  await ensureOccurrences(userId, settings, today);

  const ranges = [-1, 0, 1].map((n) => getCycleOffset(today, settings, n));
  const [occurrences, scheduleRows] = await Promise.all([
    getOccurrencesBetween(userId, ranges[0].start, ranges[2].end),
    db
      .select()
      .from(schedules)
      .where(eq(schedules.userId, userId))
      .orderBy(asc(schedules.name)),
  ]);

  return {
    today,
    cycles: ranges.map((c) => ({
      ...c,
      occurrences: occurrences
        .filter((o) => o.dueDate >= c.start && o.dueDate < c.end)
        .map(mapOccurrence),
    })),
    schedules: scheduleRows.map(mapSchedule),
  };
}

// ─── Schedule writes ──────────────────────────────────────────

export async function createSchedule(input: ScheduleInput): Promise<Result> {
  try {
    const userId = await requireUserId();
    const values = await parseScheduleInput(userId, input);
    await db.insert(schedules).values({ userId, ...values });
    await ensureOccurrences(userId, await getCycleSettings(userId));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not create the schedule.");
  }
}

async function getOwnedSchedule(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(schedules)
    .where(and(eq(schedules.id, id), eq(schedules.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Schedule not found.");
  return row;
}

/**
 * Changes a schedule from `fromDate` on (default: today). Upcoming occurrences
 * on or after that date are regenerated from the new rule; past, completed,
 * skipped and hand-edited occurrences are left alone.
 */
export async function updateSchedule(
  id: string,
  input: ScheduleInput,
  fromDate?: ISODate
): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedSchedule(userId, id);
    const values = await parseScheduleInput(userId, input);
    const from = fromDate ? assertDate(fromDate, "change date") : todayISO();

    const generatedThrough =
      existing.generatedThrough && existing.generatedThrough >= from
        ? addDays(from, -1)
        : existing.generatedThrough;

    await db.batch([
      db
        .update(schedules)
        .set({ ...values, generatedThrough })
        .where(and(eq(schedules.id, id), eq(schedules.userId, userId))),
      db
        .delete(scheduleOccurrences)
        .where(
          and(
            eq(scheduleOccurrences.scheduleId, id),
            eq(scheduleOccurrences.userId, userId),
            eq(scheduleOccurrences.status, "upcoming"),
            eq(scheduleOccurrences.isOverride, false),
            gte(scheduleOccurrences.scheduledDate, from)
          )
        ),
    ]);
    await ensureOccurrences(userId, await getCycleSettings(userId));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the schedule.");
  }
}

/**
 * Pause removes upcoming occurrences from today on. Resume starts again from
 * today, without backfilling the paused period.
 */
export async function setScheduleActive(id: string, active: boolean): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedSchedule(userId, id);
    if (existing.isActive === active) return {};
    const today = todayISO();

    if (active) {
      await db
        .update(schedules)
        .set({ isActive: true, generatedThrough: addDays(today, -1) })
        .where(and(eq(schedules.id, id), eq(schedules.userId, userId)));
      await ensureOccurrences(userId, await getCycleSettings(userId), today);
    } else {
      await db.batch([
        db
          .update(schedules)
          .set({ isActive: false })
          .where(and(eq(schedules.id, id), eq(schedules.userId, userId))),
        db
          .delete(scheduleOccurrences)
          .where(
            and(
              eq(scheduleOccurrences.scheduleId, id),
              eq(scheduleOccurrences.userId, userId),
              eq(scheduleOccurrences.status, "upcoming"),
              gte(scheduleOccurrences.scheduledDate, today)
            )
          ),
      ]);
    }
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the schedule.");
  }
}

/** Ends a schedule on `endDate` (inclusive), removing upcoming occurrences after it. */
export async function endSchedule(id: string, endDate: ISODate): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedSchedule(userId, id);
    const end = assertDate(endDate, "end date");
    if (end < existing.startDate) throw new Error("The end date must be on or after the start date.");

    await db.batch([
      db
        .update(schedules)
        .set({ endDate: end })
        .where(and(eq(schedules.id, id), eq(schedules.userId, userId))),
      db
        .delete(scheduleOccurrences)
        .where(
          and(
            eq(scheduleOccurrences.scheduleId, id),
            eq(scheduleOccurrences.userId, userId),
            eq(scheduleOccurrences.status, "upcoming"),
            gt(scheduleOccurrences.scheduledDate, end)
          )
        ),
    ]);
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not end the schedule.");
  }
}

/**
 * Deletes a schedule and its occurrences. Transactions it already created are
 * kept (the money was spent) and become ordinary transactions.
 */
export async function deleteSchedule(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedSchedule(userId, id);
    await db.delete(schedules).where(and(eq(schedules.id, id), eq(schedules.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not delete the schedule.");
  }
}

// ─── Occurrence writes ────────────────────────────────────────

async function getOwnedOccurrence(userId: string, id: string) {
  const [row] = await db
    .select({
      id: scheduleOccurrences.id,
      scheduleId: scheduleOccurrences.scheduleId,
      status: scheduleOccurrences.status,
      dueDate: scheduleOccurrences.dueDate,
      expectedAmount: scheduleOccurrences.expectedAmount,
      name: schedules.name,
      kind: schedules.kind,
      categoryId: schedules.categoryId,
      accountId: schedules.accountId,
      potId: schedules.potId,
      toAccountId: schedules.toAccountId,
      autoConfirm: schedules.autoConfirm,
      direction: schedules.direction,
    })
    .from(scheduleOccurrences)
    .innerJoin(schedules, eq(scheduleOccurrences.scheduleId, schedules.id))
    .where(and(eq(scheduleOccurrences.id, id), eq(scheduleOccurrences.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Payment not found.");
  return row;
}

/**
 * Marks an occurrence done and creates exactly one linked actual: a
 * transaction (money out) or a received income (money in, optionally with a
 * payslip breakdown). Unique occurrence_id + ON CONFLICT DO NOTHING.
 */
export async function completeOccurrence(
  id: string,
  actualAmount?: string,
  payslip?: PayslipInput
): Promise<Result> {
  try {
    const userId = await requireUserId();
    const occ = await getOwnedOccurrence(userId, id);
    if (occ.status === "done") {
      throw new Error(occ.direction === "in" ? "Already marked as received." : "Already marked as paid.");
    }

    let amount = occ.expectedAmount;
    if (actualAmount !== undefined && actualAmount.trim() !== "") {
      const cents = parseAmountInput(actualAmount);
      if (cents === null) throw new Error("Enter an amount greater than zero.");
      amount = fromCents(cents);
    }
    const today = todayISO();
    // Early → today; otherwise on its due date.
    const date = occ.dueDate <= today ? occ.dueDate : today;
    const details = occ.direction === "in" ? parsePayslipInput(payslip) : {};
    const targetError = transferTargetError(occ);
    if (targetError) throw new Error(targetError);

    await db.batch([
      actualInsert(
        userId,
        {
          occurrenceId: occ.id,
          scheduleId: occ.scheduleId,
          name: occ.name,
          kind: occ.kind,
          direction: occ.direction,
          categoryId: occ.categoryId,
          accountId: await resolveAccountId(userId, occ.accountId),
          potId: occ.potId,
          toAccountId: occ.toAccountId,
        },
        amount,
        date,
        details
      ),
      db
        .update(scheduleOccurrences)
        .set({ status: "done", actualAmount: amount })
        .where(and(eq(scheduleOccurrences.id, id), eq(scheduleOccurrences.userId, userId))),
    ]);
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not confirm.");
  }
}

/** Skips an occurrence. If it was already confirmed, its transaction / income is removed. */
export async function skipOccurrence(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    await getOwnedOccurrence(userId, id);
    await db.batch([
      ...deleteActuals(userId, id),
      db
        .update(scheduleOccurrences)
        .set({ status: "skipped", actualAmount: null })
        .where(and(eq(scheduleOccurrences.id, id), eq(scheduleOccurrences.userId, userId))),
    ]);
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not skip.");
  }
}

/** Puts a paid or skipped occurrence back to upcoming (removing its transaction). */
export async function reopenOccurrence(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const occ = await getOwnedOccurrence(userId, id);
    if (occ.status === "upcoming") return {};
    if (occ.autoConfirm && occ.dueDate <= todayISO()) {
      throw new Error(
        "This one is confirmed automatically on its due date. Change the amount or skip it instead."
      );
    }
    await db.batch([
      ...deleteActuals(userId, id),
      db
        .update(scheduleOccurrences)
        .set({ status: "upcoming", actualAmount: null })
        .where(and(eq(scheduleOccurrences.id, id), eq(scheduleOccurrences.userId, userId))),
    ]);
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not reopen.");
  }
}

/**
 * Changes this one occurrence only. Upcoming: its date and expected amount
 * (kept through later schedule edits). Paid: the actual amount and date,
 * applied to its transaction too.
 */
export async function editOccurrence(
  id: string,
  patch: { dueDate?: ISODate; amount?: string }
): Promise<Result> {
  try {
    const userId = await requireUserId();
    const occ = await getOwnedOccurrence(userId, id);

    let amount: string | undefined;
    if (patch.amount !== undefined) {
      const cents = parseAmountInput(patch.amount);
      if (cents === null) throw new Error("Enter an amount greater than zero.");
      amount = fromCents(cents);
    }
    const dueDate = patch.dueDate ? assertDate(patch.dueDate, "date") : undefined;

    if (occ.status === "skipped") throw new Error("Reopen it before editing.");

    if (occ.status === "upcoming") {
      await db
        .update(scheduleOccurrences)
        .set({
          ...(amount ? { expectedAmount: amount } : {}),
          ...(dueDate ? { dueDate } : {}),
          isOverride: true,
        })
        .where(and(eq(scheduleOccurrences.id, id), eq(scheduleOccurrences.userId, userId)));
    } else {
      await db.batch([
        db
          .update(scheduleOccurrences)
          .set({
            ...(amount ? { actualAmount: amount } : {}),
            ...(dueDate ? { dueDate } : {}),
            isOverride: true,
          })
          .where(and(eq(scheduleOccurrences.id, id), eq(scheduleOccurrences.userId, userId))),
        db
          .update(transactions)
          .set({ ...(amount ? { amount } : {}), ...(dueDate ? { date: dueDate } : {}) })
          .where(and(eq(transactions.occurrenceId, id), eq(transactions.userId, userId))),
        db
          .update(incomes)
          .set({ ...(amount ? { netAmount: amount } : {}), ...(dueDate ? { date: dueDate } : {}) })
          .where(and(eq(incomes.occurrenceId, id), eq(incomes.userId, userId))),
        db
          .update(potMovements)
          .set({ ...(amount ? { amount } : {}), ...(dueDate ? { date: dueDate } : {}) })
          .where(and(eq(potMovements.occurrenceId, id), eq(potMovements.userId, userId))),
        db
          .update(accountTransfers)
          .set({ ...(amount ? { amount } : {}), ...(dueDate ? { date: dueDate } : {}) })
          .where(and(eq(accountTransfers.occurrenceId, id), eq(accountTransfers.userId, userId))),
      ]);
    }
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update.");
  }
}

/**
 * Brings occurrences up to date (and auto-confirms due ones) for the signed-in
 * user. Cheap when nothing is due: one query. Call from pages that show money.
 */
export async function syncSchedules(): Promise<void> {
  const userId = await requireUserId();
  await ensureOccurrences(userId, await getCycleSettings(userId));
}

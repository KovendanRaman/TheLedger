"use server";

import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { incomeAllocations, incomes, scheduleOccurrences } from "@/backend/lib/db/schema";
import { requireUserId } from "@/backend/lib/server/session";
import { resolveAccountId } from "@/backend/lib/server/accounts";
import {
  ensureOccurrences,
  getCycleSettings,
  getOccurrencesBetween,
} from "@/backend/lib/server/occurrences";
import { getCycleOffset, parseISODate, todayISO, type ISODate } from "@/backend/lib/cycle";
import { fromCents, parseAmountInput, toCents } from "@/backend/lib/money";
import {
  parsePayslipInput,
  validateAllocation,
  type AllocationTarget,
  type PayslipInput,
} from "@/backend/lib/budget";
import type {
  Income,
  IncomeAllocation,
  IncomeStatus,
  IncomeType,
  Occurrence,
  Windfall,
} from "@/backend/lib/types/database.types";

const INCOME_TYPES: IncomeType[] = ["salary", "bonus", "side", "interest", "gift", "refund", "other"];

/** Income types held back from Safe to Spend until allocated (spec §6). */
const WINDFALL_TYPES: IncomeType[] = ["bonus"];

type Result = { error?: string };

function fail(err: unknown, fallback: string): Result {
  return { error: err instanceof Error ? err.message : fallback };
}

function revalidate() {
  revalidatePath("/income");
  revalidatePath("/dashboard");
  revalidatePath("/schedule");
  revalidatePath("/analytics");
  revalidatePath("/settings");
}

function mapIncome(r: typeof incomes.$inferSelect): Income {
  return {
    id: r.id,
    user_id: r.userId,
    amount: Number(r.netAmount),
    gross_amount: r.grossAmount === null ? null : Number(r.grossAmount),
    deductions: r.deductions ?? null,
    source: r.source,
    type: r.type,
    status: r.status,
    account_id: r.accountId,
    schedule_id: r.scheduleId,
    occurrence_id: r.occurrenceId,
    date: r.date,
    created_at: r.createdAt.toISOString(),
  };
}

// ─── Reads ────────────────────────────────────────────────────

export interface IncomeCycle {
  start: ISODate;
  end: ISODate;
  label: string;
  incomes: Income[];
  /** Incoming schedule occurrences still to confirm. */
  expected: Occurrence[];
  receivedTotal: number;
  expectedTotal: number;
}

export interface IncomeView {
  today: ISODate;
  /** Newest first: next cycle, this cycle, then the 5 before it. */
  cycles: IncomeCycle[];
  /** Received bonuses with money still to allocate, plus recent fully allocated ones. */
  windfalls: Windfall[];
}

export async function getIncomeView(): Promise<IncomeView> {
  const userId = await requireUserId();
  const settings = await getCycleSettings(userId);
  const today = todayISO();
  await ensureOccurrences(userId, settings, today);

  const ranges = [1, 0, -1, -2, -3, -4, -5].map((n) => getCycleOffset(today, settings, n));
  const from = ranges[ranges.length - 1].start;
  const to = ranges[0].end;

  const [incomeRows, occurrenceRows, bonusRows] = await Promise.all([
    db
      .select()
      .from(incomes)
      .where(and(eq(incomes.userId, userId), gte(incomes.date, from), lt(incomes.date, to)))
      .orderBy(desc(incomes.date), desc(incomes.createdAt)),
    getOccurrencesBetween(userId, from, to),
    db
      .select()
      .from(incomes)
      .where(
        and(
          eq(incomes.userId, userId),
          inArray(incomes.type, WINDFALL_TYPES),
          eq(incomes.status, "received")
        )
      )
      .orderBy(desc(incomes.date)),
  ]);

  const allocationRows =
    bonusRows.length === 0
      ? []
      : await db
          .select()
          .from(incomeAllocations)
          .where(
            and(
              eq(incomeAllocations.userId, userId),
              inArray(
                incomeAllocations.incomeId,
                bonusRows.map((b) => b.id)
              )
            )
          )
          .orderBy(asc(incomeAllocations.createdAt));

  const all = incomeRows.map(mapIncome);
  const expectedOccurrences = occurrenceRows.filter(
    (o) => o.direction === "in" && o.status === "upcoming"
  );

  const cycles: IncomeCycle[] = ranges.map((c) => {
    const inCycle = all.filter((i) => i.date >= c.start && i.date < c.end);
    const expected = expectedOccurrences
      .filter((o) => o.dueDate >= c.start && o.dueDate < c.end)
      .map(
        (o): Occurrence => ({
          id: o.id,
          schedule_id: o.scheduleId,
          name: o.name,
          kind: o.kind,
          direction: o.direction,
          scheduled_date: o.scheduledDate,
          due_date: o.dueDate,
          expected_amount: Number(o.expectedAmount),
          actual_amount: null,
          status: o.status,
          is_override: o.isOverride,
          auto_confirm: o.autoConfirm,
          amount_is_estimate: o.amountIsEstimate,
          transaction_id: null,
          income_id: null,
          categories: null,
        })
      );
    const receivedCents = inCycle
      .filter((i) => i.status === "received")
      .reduce((s, i) => s + toCents(i.amount), 0);
    const expectedCents =
      inCycle.filter((i) => i.status === "expected").reduce((s, i) => s + toCents(i.amount), 0) +
      expected.reduce((s, o) => s + toCents(o.expected_amount), 0);
    return {
      ...c,
      incomes: inCycle,
      expected,
      receivedTotal: receivedCents / 100,
      expectedTotal: expectedCents / 100,
    };
  });

  const windfalls: Windfall[] = bonusRows
    .map((b) => {
      const allocations: IncomeAllocation[] = allocationRows
        .filter((a) => a.incomeId === b.id)
        .map((a) => ({ id: a.id, target: a.target, amount: Number(a.amount), date: a.date }));
      const allocatedCents = allocations.reduce((s, a) => s + toCents(a.amount), 0);
      return {
        income: mapIncome(b),
        allocations,
        allocated: allocatedCents / 100,
        remaining: (toCents(b.netAmount) - allocatedCents) / 100,
      };
    })
    // Everything still to allocate, plus fully allocated ones from the shown cycles.
    .filter((w) => w.remaining > 0 || w.income.date >= from);

  return { today, cycles, windfalls };
}

// ─── Income writes ────────────────────────────────────────────

export interface IncomeInput {
  amount: string;
  source: string;
  type: IncomeType;
  status: IncomeStatus;
  date: ISODate;
  /** Omit to keep the current account on update (default account on create). */
  accountId?: string | null;
  payslip?: PayslipInput | null;
}

function parseIncomeInput(input: IncomeInput) {
  const cents = parseAmountInput(input.amount);
  if (cents === null) throw new Error("Enter an amount greater than zero.");
  const source = input.source.trim();
  if (!source) throw new Error("Add where the money comes from.");
  if (source.length > 80) throw new Error("Source is too long (max 80 characters).");
  if (!INCOME_TYPES.includes(input.type)) throw new Error("Unknown income type.");
  if (input.status !== "expected" && input.status !== "received") throw new Error("Invalid status.");
  try {
    parseISODate(input.date);
  } catch {
    throw new Error("Invalid date.");
  }
  const payslip = input.type === "salary" ? parsePayslipInput(input.payslip) : { grossAmount: null, deductions: null };
  return {
    netAmount: fromCents(cents),
    source,
    type: input.type,
    status: input.status,
    date: input.date,
    grossAmount: payslip.grossAmount,
    deductions: payslip.deductions,
  };
}

/** Logs income. Returns the new id so a bonus can go straight to allocation. */
export async function logIncome(input: IncomeInput): Promise<Result & { id?: string }> {
  try {
    const userId = await requireUserId();
    const values = parseIncomeInput(input);
    const [row] = await db
      .insert(incomes)
      .values({ userId, ...values, accountId: await resolveAccountId(userId, input.accountId) })
      .returning({ id: incomes.id });
    revalidate();
    return { id: row.id };
  } catch (err) {
    return fail(err, "Could not save the income.");
  }
}

async function getOwnedIncome(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(incomes)
    .where(and(eq(incomes.id, id), eq(incomes.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Income not found.");
  return row;
}

export async function updateIncome(id: string, input: IncomeInput): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedIncome(userId, id);
    const values = parseIncomeInput(input);
    if (existing.occurrenceId && values.status === "expected") {
      throw new Error("Scheduled income that has been confirmed can't go back to expected. Use Undo on the schedule.");
    }

    const allocatedCents = (
      await db
        .select({ amount: incomeAllocations.amount })
        .from(incomeAllocations)
        .where(and(eq(incomeAllocations.incomeId, id), eq(incomeAllocations.userId, userId)))
    ).reduce((s, a) => s + toCents(a.amount), 0);
    if (allocatedCents > toCents(values.netAmount)) {
      throw new Error("More than this has already been allocated. Remove some allocations first.");
    }
    if (allocatedCents > 0 && !WINDFALL_TYPES.includes(values.type)) {
      throw new Error("Remove this bonus's allocations before changing its type.");
    }

    const accountId =
      input.accountId === undefined ? existing.accountId : await resolveAccountId(userId, input.accountId);
    const update = db
      .update(incomes)
      .set({ ...values, accountId })
      .where(and(eq(incomes.id, id), eq(incomes.userId, userId)));

    if (existing.occurrenceId) {
      await db.batch([
        update,
        db
          .update(scheduleOccurrences)
          .set({ actualAmount: values.netAmount })
          .where(
            and(eq(scheduleOccurrences.id, existing.occurrenceId), eq(scheduleOccurrences.userId, userId))
          ),
      ]);
    } else {
      await update;
    }
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the income.");
  }
}

/** Marks expected income as received (today, unless a date is given). */
export async function markIncomeReceived(id: string, date?: ISODate): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedIncome(userId, id);
    if (existing.status === "received") return {};
    const on = date ?? todayISO();
    parseISODate(on);
    await db
      .update(incomes)
      .set({ status: "received", date: on })
      .where(and(eq(incomes.id, id), eq(incomes.userId, userId)));
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not update the income.");
  }
}

/**
 * Deletes income. If it was a confirmed scheduled payment (e.g. salary), the
 * occurrence is marked skipped so it isn't counted or re-created.
 */
export async function deleteIncome(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const existing = await getOwnedIncome(userId, id);
    const del = db.delete(incomes).where(and(eq(incomes.id, id), eq(incomes.userId, userId)));
    if (existing.occurrenceId) {
      await db.batch([
        del,
        db
          .update(scheduleOccurrences)
          .set({ status: "skipped", actualAmount: null })
          .where(
            and(eq(scheduleOccurrences.id, existing.occurrenceId), eq(scheduleOccurrences.userId, userId))
          ),
      ]);
    } else {
      await del;
    }
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not delete the income.");
  }
}

// ─── Windfalls ────────────────────────────────────────────────

/**
 * Splits a received bonus. "spend" parts count towards Safe to Spend in the
 * cycle of today's date; "aside" parts are kept out of it.
 */
export async function allocateWindfall(
  incomeId: string,
  splits: { target: AllocationTarget; amount: string }[]
): Promise<Result> {
  try {
    const userId = await requireUserId();
    const income = await getOwnedIncome(userId, incomeId);
    if (!WINDFALL_TYPES.includes(income.type)) throw new Error("Only bonuses are allocated.");
    if (income.status !== "received") throw new Error("Mark the bonus as received first.");

    const parsed = splits
      .filter((s) => s.amount.trim() !== "")
      .map((s) => {
        if (s.target !== "spend" && s.target !== "aside") throw new Error("Invalid allocation.");
        const cents = parseAmountInput(s.amount);
        if (cents === null) throw new Error("Each amount must be greater than zero.");
        return { target: s.target, cents };
      });

    const existing = await db
      .select({ amount: incomeAllocations.amount })
      .from(incomeAllocations)
      .where(and(eq(incomeAllocations.incomeId, incomeId), eq(incomeAllocations.userId, userId)));
    const already = existing.reduce((s, a) => s + toCents(a.amount), 0);

    const error = validateAllocation(toCents(income.netAmount), already, parsed);
    if (error) throw new Error(error);

    const date = todayISO();
    await db.insert(incomeAllocations).values(
      parsed.map((p) => ({ userId, incomeId, target: p.target, amount: fromCents(p.cents), date }))
    );
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not allocate.");
  }
}

export async function deleteAllocation(id: string): Promise<Result> {
  try {
    const userId = await requireUserId();
    const deleted = await db
      .delete(incomeAllocations)
      .where(and(eq(incomeAllocations.id, id), eq(incomeAllocations.userId, userId)))
      .returning({ id: incomeAllocations.id });
    if (!deleted[0]) throw new Error("Allocation not found.");
    revalidate();
    return {};
  } catch (err) {
    return fail(err, "Could not remove the allocation.");
  }
}

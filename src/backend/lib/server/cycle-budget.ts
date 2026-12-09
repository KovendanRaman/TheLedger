import { and, eq, gte, isNull, lt } from "drizzle-orm";
import { db } from "@/backend/lib/db";
import { incomeAllocations, incomes, transactions } from "@/backend/lib/db/schema";
import type { ISODate } from "@/backend/lib/cycle";
import { sumCents, toCents } from "@/backend/lib/money";
import { computeCycleBudget, type CycleBudget } from "@/backend/lib/budget";
import { getOccurrencesBetween, type OccurrenceRow } from "@/backend/lib/server/occurrences";

/**
 * Loads one cycle's income, schedule occurrences and variable spend and runs
 * them through computeCycleBudget. Call ensureOccurrences first.
 */
export async function loadCycleBudget(
  userId: string,
  cycle: { start: ISODate; end: ISODate },
  daysLeft: number
): Promise<{ budget: CycleBudget; occurrences: OccurrenceRow[] }> {
  const [incomeRows, spendAllocations, occurrences, variableRows] = await Promise.all([
    db
      .select({ amount: incomes.netAmount, status: incomes.status, type: incomes.type })
      .from(incomes)
      .where(and(eq(incomes.userId, userId), gte(incomes.date, cycle.start), lt(incomes.date, cycle.end))),
    db
      .select({ amount: incomeAllocations.amount })
      .from(incomeAllocations)
      .where(
        and(
          eq(incomeAllocations.userId, userId),
          eq(incomeAllocations.target, "spend"),
          gte(incomeAllocations.date, cycle.start),
          lt(incomeAllocations.date, cycle.end)
        )
      ),
    getOccurrencesBetween(userId, cycle.start, cycle.end),
    db
      .select({ amount: transactions.amount })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.occurrenceId),
          gte(transactions.date, cycle.start),
          lt(transactions.date, cycle.end)
        )
      ),
  ]);

  const budget = computeCycleBudget({
    incomes: incomeRows.map((i) => ({
      cents: toCents(i.amount),
      status: i.status,
      isWindfall: i.type === "bonus",
    })),
    windfallSpendCents: spendAllocations.map((a) => toCents(a.amount)),
    occurrences: occurrences.map((o) => ({
      cents: toCents(o.status === "done" ? (o.actualAmount ?? o.expectedAmount) : o.expectedAmount),
      direction: o.direction,
      status: o.status,
    })),
    variableSpendCents: sumCents(variableRows.map((r) => r.amount)),
    daysLeft,
  });

  return { budget, occurrences };
}

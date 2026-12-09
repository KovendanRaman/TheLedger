"use server";

import { eq, and, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/backend/lib/db";
import { transactions, invoices, scheduleOccurrences } from "@/backend/lib/db/schema";
import { auth } from "@/backend/lib/auth";
import { resolveAccountId } from "@/backend/lib/server/accounts";
import { resolveCategoryId } from "@/backend/lib/server/occurrences";
import { todayISO } from "@/backend/lib/cycle";
import { getMonthLabel } from "@/backend/lib/utils";

async function getAuthUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not authenticated.");
  return session.user.id;
}

// ─── Add transaction ──────────────────────────────────────────
export async function addTransaction(formData: FormData) {
  const userId = await getAuthUserId();

  const amount = parseFloat(formData.get("amount") as string);
  const description = (formData.get("description") as string).trim();
  const categoryId = await resolveCategoryId(userId, formData.get("category_id") as string | null);
  const accountId = await resolveAccountId(userId, formData.get("account_id") as string | null);
  const isInvoicable = formData.get("is_invoicable") === "true";
  const date = (formData.get("date") as string) || todayISO();

  if (isNaN(amount) || amount <= 0) throw new Error("Invalid amount.");
  if (!description) throw new Error("Description is required.");

  // Non-billable items skip the invoice queue entirely — mark them paid immediately.
  const status = isInvoicable ? "pending" : "paid";

  await db.insert(transactions).values({
    userId,
    amount: amount.toFixed(2),
    description,
    categoryId,
    accountId,
    isInvoicable,
    date,
    status,
  });

  revalidatePath("/dashboard");
  revalidatePath("/expenses");
}

// ─── Update transaction ───────────────────────────────────────
export async function updateTransaction(id: string, formData: FormData) {
  const userId = await getAuthUserId();

  const amount = parseFloat(formData.get("amount") as string);
  const description = (formData.get("description") as string).trim();
  const categoryId = await resolveCategoryId(userId, formData.get("category_id") as string | null);
  const isInvoicable = formData.get("is_invoicable") === "true";
  const date = (formData.get("date") as string) || todayISO();

  if (isNaN(amount) || amount <= 0) throw new Error("Invalid amount.");
  if (!description) throw new Error("Description is required.");

  // Recalculate status when invoicability changes:
  // - Toggled OFF → force "paid" (remove from invoice queue)
  // - Toggled ON  → if it was sitting as "paid" from personal, reset to "pending"
  // Fetch current record first so we can make the right decision.
  const [current] = await db
    .select({
      status: transactions.status,
      isInvoicable: transactions.isInvoicable,
      occurrenceId: transactions.occurrenceId,
      accountId: transactions.accountId,
    })
    .from(transactions)
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .limit(1);

  if (!current) throw new Error("Transaction not found or not authorised.");

  let newStatus: "pending" | "invoiced" | "paid" = current.status;
  if (!isInvoicable) {
    newStatus = "paid"; // personal — exits invoice queue
  } else if (isInvoicable && !current.isInvoicable) {
    // Was personal, now billable — reset to pending
    newStatus = "pending";
  }

  // Forms that don't send an account keep the current one.
  const accountId = formData.has("account_id")
    ? await resolveAccountId(userId, formData.get("account_id") as string | null)
    : current.accountId;

  const amountStr = amount.toFixed(2);
  const updateTxn = db
    .update(transactions)
    .set({ amount: amountStr, description, categoryId, accountId, isInvoicable, date, status: newStatus })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)));

  if (current.occurrenceId) {
    // Keep the schedule occurrence's actual amount in step with its transaction.
    await db.batch([
      updateTxn,
      db
        .update(scheduleOccurrences)
        .set({ actualAmount: amountStr })
        .where(
          and(
            eq(scheduleOccurrences.id, current.occurrenceId),
            eq(scheduleOccurrences.userId, userId)
          )
        ),
    ]);
  } else {
    await updateTxn;
  }

  revalidatePath("/dashboard");
  revalidatePath("/expenses");
  revalidatePath("/analytics");
  redirect("/expenses");
}

// ─── Delete transaction ───────────────────────────────────────
export async function deleteTransaction(id: string) {
  const userId = await getAuthUserId();

  const [current] = await db
    .select({ occurrenceId: transactions.occurrenceId })
    .from(transactions)
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .limit(1);

  if (!current) throw new Error("Transaction not found or not authorised.");

  const deleteTxn = db
    .delete(transactions)
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)));

  if (current.occurrenceId) {
    // Deleting a scheduled payment's transaction means it didn't happen: skip
    // the occurrence so it stops counting (and isn't auto-confirmed again).
    await db.batch([
      deleteTxn,
      db
        .update(scheduleOccurrences)
        .set({ status: "skipped", actualAmount: null })
        .where(
          and(
            eq(scheduleOccurrences.id, current.occurrenceId),
            eq(scheduleOccurrences.userId, userId)
          )
        ),
    ]);
  } else {
    await deleteTxn;
  }

  revalidatePath("/dashboard");
  revalidatePath("/expenses");
  revalidatePath("/analytics");
  revalidatePath("/schedule");
}

// ─── Generate invoice from selected transactions ─────────────
export async function generateInvoice(transactionIds?: string[]): Promise<string> {
  const userId = await getAuthUserId();

  const pendingTxns = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.isInvoicable, true),
        eq(transactions.status, "pending")
      )
    );

  if (pendingTxns.length === 0) {
    throw new Error("No pending billable transactions to invoice.");
  }

  const selected = transactionIds?.length
    ? pendingTxns.filter((t) => transactionIds.includes(t.id))
    : pendingTxns;

  if (selected.length === 0) {
    throw new Error("None of the selected transactions are eligible.");
  }

  // Sum in cents to avoid floating-point drift.
  const totalCents = selected.reduce((s, t) => s + Math.round(Number(t.amount) * 100), 0);
  const total = (totalCents / 100).toFixed(2);

  // The id is generated up front so the invoice insert and the transaction
  // update can run in a single atomic batch (neon-http batch = one transaction).
  const invoiceId = crypto.randomUUID();

  await db.batch([
    db.insert(invoices).values({
      id: invoiceId,
      userId,
      monthLabel: getMonthLabel(),
      totalAmount: total,
      status: "open",
    }),
    db
      .update(transactions)
      .set({ status: "invoiced", invoiceId })
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.status, "pending"),
          inArray(
            transactions.id,
            selected.map((t) => t.id)
          )
        )
      ),
  ]);

  revalidatePath("/dashboard");
  revalidatePath("/invoices");
  revalidatePath("/expenses");

  return invoiceId;
}

// ─── Revoke invoice ───────────────────────────────────────────
// Deletes the invoice and resets all linked transactions back to pending.
// Only allowed for invoices with status "open" (not yet paid).
export async function revokeInvoice(invoiceId: string) {
  const userId = await getAuthUserId();

  const [invoice] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)));

  if (!invoice) throw new Error("Invoice not found or not authorised.");
  if (invoice.status === "paid") throw new Error("Cannot revoke a paid invoice.");

  // Reset linked transactions to pending and delete the invoice, atomically.
  await db.batch([
    db
      .update(transactions)
      .set({ status: "pending", invoiceId: null })
      .where(
        and(eq(transactions.invoiceId, invoiceId), eq(transactions.userId, userId))
      ),
    db
      .delete(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId))),
  ]);

  revalidatePath("/dashboard");
  revalidatePath("/invoices");
  revalidatePath("/expenses");
}

// ─── Mark invoice paid ────────────────────────────────────────
export async function markInvoicePaid(invoiceId: string) {
  const userId = await getAuthUserId();

  // Verify ownership before touching any rows.
  const [invoice] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)))
    .limit(1);

  if (!invoice) throw new Error("Invoice not found or not authorised.");

  await db.batch([
    db
      .update(invoices)
      .set({ status: "paid" })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId))),
    db
      .update(transactions)
      .set({ status: "paid" })
      .where(
        and(eq(transactions.invoiceId, invoiceId), eq(transactions.userId, userId))
      ),
  ]);

  revalidatePath("/dashboard");
  revalidatePath("/invoices");
}

"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addTransaction } from "@/backend/actions/transactions";
import { getCategories } from "@/backend/actions/data";
import { logIncome } from "@/backend/actions/income";
import { EMPTY_PAYSLIP, PayslipFields, toPayslipInput, type PayslipValue } from "@/frontend/components/payslip-fields";
import { todayISO } from "@/backend/lib/cycle";
import { AccountSelect, useAccounts } from "@/frontend/components/account-select";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { Switch } from "@/frontend/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { BottomNav } from "@/frontend/components/bottom-nav";
import { PageTransition } from "@/frontend/components/page-transition";
import type { Category, IncomeType } from "@/backend/lib/types/database.types";
import { IS_MOCK_MODE, MOCK_CATEGORIES } from "@/backend/lib/mock-data";
import { ChevronLeft, Receipt, Loader2, PlusCircle, ArrowDownCircle, ArrowUpCircle, ArrowLeftRight } from "lucide-react";
import { TransferForm } from "@/frontend/components/transfer-form";
import Link from "next/link";
import { useFeatures } from "@/frontend/components/app-mode-provider";
import { cn } from "@/backend/lib/utils";

const INCOME_TYPE_OPTIONS: [IncomeType, string][] = [
  ["salary", "Salary"],
  ["bonus", "Bonus"],
  ["side", "Side income"],
  ["interest", "Interest"],
  ["gift", "Gift"],
  ["refund", "Refund"],
  ["other", "Other"],
];

export default function AddTransactionPage() {
  const router = useRouter();
  const { features } = useFeatures();
  const [isPending, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<"expense" | "income" | "transfer">("expense");

  // Expense State
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [isInvoicable, setIsInvoicable] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [categories, setCategories] = useState<Category[]>([]);
  const [accountId, setAccountId] = useState("");
  const accounts = useAccounts(accountId, setAccountId);

  // Income State
  const [incAmount, setIncAmount] = useState("");
  const [incSource, setIncSource] = useState("");
  const [incType, setIncType] = useState<IncomeType>("other");
  const [incReceived, setIncReceived] = useState(true);
  const [payslip, setPayslip] = useState<PayslipValue>(EMPTY_PAYSLIP);
  const [incDate, setIncDate] = useState(todayISO());

  useEffect(() => {
    if (IS_MOCK_MODE) {
      setCategories(MOCK_CATEGORIES);
    } else {
      getCategories().then((cats) => setCategories(cats));
    }
  }, []);

  async function handleExpenseSubmit(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.append("amount", amount);
    fd.append("description", description);
    fd.append("category_id", categoryId);
    fd.append("is_invoicable", String(isInvoicable));
    fd.append("date", date);
    if (accountId) fd.append("account_id", accountId);

    startTransition(async () => {
      try {
        const categoryColor = categories.find(c => c.id === categoryId)?.color ?? "#6366f1";
        const toastStyle = { borderLeft: `3px solid ${categoryColor}` };
        if (IS_MOCK_MODE) {
            toast.success("Expense logged", { description: `R${parseFloat(amount).toFixed(2)} · ${description}`, style: toastStyle });
            router.push("/dashboard");
            return;
        }
        await addTransaction(fd);
        toast.success("Expense logged", {
          description: `R${parseFloat(amount).toFixed(2)} · ${description}${isInvoicable ? " · Queued for invoice" : ""}`,
          style: toastStyle,
        });
        router.push("/dashboard");
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : "Something went wrong");
      }
    });
  }

  async function handleIncomeSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        const incomeStyle = { borderLeft: "3px solid #10b981" };
        if (IS_MOCK_MODE) {
            toast.success("Income recorded", { description: `R${parseFloat(incAmount).toFixed(2)} · ${incSource}`, style: incomeStyle });
            router.push("/dashboard");
            return;
        }
        const { error, id } = await logIncome({
          amount: incAmount,
          source: incSource,
          type: incType,
          status: incReceived ? "received" : "expected",
          date: incDate,
          accountId: accountId || null,
          payslip: incType === "salary" ? toPayslipInput(payslip) : null,
        });
        if (error) {
            toast.error(error);
            return;
        }
        toast.success(incReceived ? "Income recorded" : "Expected income added", {
          description: `R${parseFloat(incAmount).toFixed(2)} · ${incSource}`,
          style: incomeStyle,
        });
        // A received bonus goes straight to the allocation sheet.
        if (incType === "bonus" && incReceived && id) router.push(`/income?allocate=${id}`);
        else router.push("/dashboard");
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : "Something went wrong");
      }
    });
  }

  return (
    <PageTransition className="min-h-screen bg-background pb-32">
      <div className="flex items-center gap-3 px-5 pt-14 pb-6">
        <Link
          href="/dashboard"
          className="p-2.5 rounded-full bg-white dark:bg-[#1a1a2e] border border-border/50 dark:border-white/10 shadow-sm hover:bg-secondary dark:hover:bg-white/10 transition-colors"
        >
          <ChevronLeft className="h-5 w-5 text-foreground" />
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
           {features.budget ? "Log Activity" : "Add Expense"}
        </h1>
      </div>

      {(features.budget || features.savings) && (
        <div className="px-5 mb-6">
          <div className="flex p-1 bg-muted/40 dark:bg-white/5 rounded-[1.25rem] border border-border/40 dark:border-white/10">
            <button
              onClick={() => setActiveTab("expense")}
              type="button"
              className={cn(
                "flex-1 flex items-center justify-center gap-2 h-11 rounded-xl text-[14px] font-bold transition-all",
                activeTab === "expense"
                  ? "bg-white dark:bg-[#1a1a2e] text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <ArrowDownCircle className="h-4 w-4" />
              Expense
            </button>
            {features.budget && <button
              onClick={() => setActiveTab("income")}
              type="button"
              className={cn(
                "flex-1 flex items-center justify-center gap-2 h-11 rounded-xl text-[14px] font-bold transition-all",
                activeTab === "income"
                  ? "bg-white dark:bg-[#1a1a2e] text-emerald-600 dark:text-emerald-400 shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <ArrowUpCircle className="h-4 w-4" />
              Income
            </button>}
            <button
              onClick={() => setActiveTab("transfer")}
              type="button"
              className={cn(
                "flex-1 flex items-center justify-center gap-2 h-11 rounded-xl text-[14px] font-bold transition-all",
                activeTab === "transfer"
                  ? "bg-white dark:bg-[#1a1a2e] text-primary shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <ArrowLeftRight className="h-4 w-4" />
              Transfer
            </button>
          </div>
        </div>
      )}

      {activeTab === "expense" ? (
        <form onSubmit={handleExpenseSubmit} className="px-5 space-y-6">
          <div className="space-y-2">
            <Label htmlFor="amount" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Amount (ZAR)</Label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-xl">R</span>
              <Input
                id="amount"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="pl-9 font-mono text-2xl h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus-visible:ring-2 focus-visible:ring-primary/20 text-foreground font-bold"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="description" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Description</Label>
            <Input
              id="description"
              type="text"
              placeholder="e.g. Uber Eats, Checkers groceries"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus-visible:ring-2 focus-visible:ring-primary/20 px-4 text-[15px] font-medium"
              required
            />
          </div>

          <div className="space-y-2">
            <Label className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger id="category" className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus:ring-2 focus:ring-primary/20 px-4 font-medium text-[15px]">
                <SelectValue placeholder="Select a category" />
              </SelectTrigger>
              <SelectContent className="rounded-[1rem] shadow-xl border-border/50">
                {categories.filter((cat) => !cat.is_archived && cat.kind !== "income").map((cat) => (
                  <SelectItem key={cat.id} value={cat.id} className="py-2.5">
                    <span className="flex items-center gap-3">
                      <span className="h-3 w-3 rounded-full shadow-sm" style={{ backgroundColor: cat.color }} />
                      {cat.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <AccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />

          <div className="space-y-2">
            <Label htmlFor="date" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Date</Label>
            <Input
              id="date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus-visible:ring-2 focus-visible:ring-primary/20 px-4 text-[15px] font-medium"
            />
          </div>

          {features.parentBilling && (
            <>
              <label
                htmlFor="is_invoicable"
                className={cn(
                  "flex items-center justify-between p-4 mt-2 rounded-[1.25rem] border shadow-sm cursor-pointer select-none transition duration-200 active:scale-[0.99]",
                  isInvoicable
                    ? "border-primary/30 bg-primary/5 dark:bg-primary/10"
                    : "border-border/50 dark:border-white/10 bg-white dark:bg-[#1a1a2e]"
                )}
              >
                <div className="flex items-center gap-4">
                  <div className={cn(
                    "p-2.5 rounded-xl transition-colors duration-200",
                    isInvoicable ? "bg-primary/20" : "bg-primary/10"
                  )}>
                    <Receipt className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <p className={cn(
                      "text-[15px] font-bold transition-colors duration-200",
                      isInvoicable ? "text-primary" : "text-foreground"
                    )}>
                      Bill to Parent
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Include in the next parent invoice
                    </p>
                  </div>
                </div>
                <Switch
                  id="is_invoicable"
                  checked={isInvoicable}
                  onCheckedChange={setIsInvoicable}
                />
              </label>

              <div className={cn(
                "grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                isInvoicable ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              )}>
                <div className="overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-primary/5 border border-primary/20 text-[13px] text-primary font-medium">
                    <Receipt className="h-4 w-4 flex-shrink-0" />
                    This expense will appear on your next parent statement.
                  </div>
                </div>
              </div>
            </>
          )}

          <Button
            type="submit"
            className="w-full h-14 rounded-full text-base font-bold shadow-lg shadow-primary/25 hover:shadow-xl transition-all gradient-primary mt-2"
            disabled={isPending}
          >
            {isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : (
              <><PlusCircle className="mr-2 h-5 w-5" />Log Expense</>
            )}
          </Button>
        </form>
      ) : activeTab === "transfer" ? (
        <TransferForm allowPots={features.savings} />
      ) : (
        <form onSubmit={handleIncomeSubmit} className="px-5 space-y-6">
          <div className="space-y-2">
            <Label htmlFor="incAmount" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Amount (ZAR)</Label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-xl">R</span>
              <Input
                id="incAmount"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={incAmount}
                onChange={(e) => setIncAmount(e.target.value)}
                className="pl-9 font-mono text-2xl h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus-visible:ring-2 focus-visible:ring-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="incSource" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Source</Label>
            <Input
              id="incSource"
              type="text"
              placeholder="e.g. Bursary, Weekend job, Cash from Grandma"
              value={incSource}
              onChange={(e) => setIncSource(e.target.value)}
              className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus-visible:ring-2 focus-visible:ring-emerald-500/20 px-4 text-[15px] font-medium"
              required
            />
          </div>

          <AccountSelect id="incAccount" accounts={accounts} value={accountId} onChange={setAccountId} />

          <div className="space-y-2">
            <Label htmlFor="incDate" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Date</Label>
            <Input
              id="incDate"
              type="date"
              value={incDate}
              onChange={(e) => setIncDate(e.target.value)}
              className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus-visible:ring-2 focus-visible:ring-emerald-500/20 px-4 text-[15px] font-medium"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="incType" className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">Type</Label>
            <Select value={incType} onValueChange={(v) => setIncType(v as IncomeType)}>
              <SelectTrigger id="incType" className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus:ring-2 focus:ring-emerald-500/20 px-4 font-medium text-[15px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-[1rem] shadow-xl border-border/50">
                {INCOME_TYPE_OPTIONS.map(([value, label]) => (
                  <SelectItem key={value} value={value} className="py-2.5">{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {incType === "bonus" && (
              <p className="text-[12px] text-muted-foreground">
                Bonuses aren&apos;t counted in Safe to Spend until you decide what to do with them.
              </p>
            )}
          </div>

          <label
            htmlFor="incReceived"
            className="flex items-center justify-between p-4 rounded-[1.25rem] border border-border/50 dark:border-white/10 bg-white dark:bg-[#1a1a2e] shadow-sm cursor-pointer select-none"
          >
            <div className="flex items-center gap-4">
              <div className="p-2.5 rounded-xl bg-emerald-500/10">
                <ArrowUpCircle className="h-5 w-5 text-emerald-500" />
              </div>
              <div>
                <p className="text-[15px] font-bold text-foreground">Already received</p>
                <p className="text-xs text-muted-foreground mt-0.5">Off: it&apos;s expected and won&apos;t count until it lands</p>
              </div>
            </div>
            <Switch id="incReceived" checked={incReceived} onCheckedChange={setIncReceived} />
          </label>

          {incType === "salary" && (
            <details className="rounded-[1.25rem] border border-border/50 dark:border-white/10 bg-white dark:bg-[#1a1a2e] p-4">
              <summary className="text-[14px] font-bold cursor-pointer">Payslip details (optional)</summary>
              <div className="pt-4">
                <PayslipFields value={payslip} onChange={setPayslip} net={incAmount} />
              </div>
            </details>
          )}

          <p className="text-[12px] text-muted-foreground">
            Paid every month? <Link href="/schedule" className="font-semibold text-emerald-600 dark:text-emerald-400 underline-offset-2 hover:underline">Set it up as a schedule</Link> instead.
          </p>

          <Button
            type="submit"
            className="w-full h-14 rounded-full text-base font-bold shadow-lg shadow-emerald-500/25 hover:shadow-xl transition-all bg-emerald-500 hover:bg-emerald-600 text-white mt-2"
            disabled={isPending}
          >
            {isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : (
              <><PlusCircle className="mr-2 h-5 w-5" />Log Income</>
            )}
          </Button>
        </form>
      )}

      <BottomNav />
    </PageTransition>
  );
}

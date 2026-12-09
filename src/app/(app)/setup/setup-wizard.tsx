"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Loader2, Plus, Trash2 } from "lucide-react";
import { markOnboarded, updatePaydaySettings } from "@/backend/actions/allowance";
import { createSchedule, type ScheduleInput } from "@/backend/actions/schedules";
import { createPot } from "@/backend/actions/pots";
import { setBudget } from "@/backend/actions/budgets";
import type { Account, Category, PaydayAdjust, PotType, Schedule } from "@/backend/lib/types/database.types";
import { todayISO } from "@/backend/lib/cycle";
import { describeRule, monthlyEquivalentCents } from "@/backend/lib/schedule";
import { parseAmountInput } from "@/backend/lib/money";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";
import { Switch } from "@/frontend/components/ui/switch";

export interface SetupData {
  paydayDay: number;
  paydayAdjust: PaydayAdjust;
  schedules: Schedule[];
  pots: { id: string; name: string; type: string }[];
  categories: Category[];
  accounts: Account[];
  /** Existing per-cycle budgets by category id. */
  budgets: Record<string, number>;
  featureSavings: boolean;
}

type Result = { error?: string };

const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-3xl border border-border/40 dark:border-white/10 shadow-sm p-5 sm:p-6";
const inputClass =
  "w-full h-11 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20";
const labelClass = "text-[12px] font-semibold text-muted-foreground";

const cents = (v: string) => parseAmountInput(v) ?? 0;

function baseInput(today: string, accountId: string | null): Omit<ScheduleInput, "direction" | "name" | "amount" | "kind"> {
  return {
    frequency: "monthly",
    dayOfMonth: 1,
    onPayday: false,
    month: null,
    weekday: null,
    startDate: today,
    endDate: null,
    categoryId: null,
    accountId,
    autoConfirm: true,
    amountIsEstimate: false,
  };
}

/** Runs actions one after another, stopping at the first error. */
async function runAll(actions: (() => Promise<Result>)[]): Promise<string | null> {
  for (const a of actions) {
    const { error } = await a();
    if (error) return error;
  }
  return null;
}

export function SetupWizard({ data }: { data: SetupData }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const today = todayISO();
  const defaultAccount = data.accounts.find((a) => a.is_default)?.id ?? data.accounts[0]?.id ?? null;

  const steps = ["Payday", "Salary", "Debit orders", ...(data.featureSavings ? ["Savings"] : []), "Budgets"] as const;
  const [step, setStep] = useState(0);

  // Step 1
  const [paydayDay, setPaydayDay] = useState(String(data.paydayDay));
  const [paydayAdjust, setPaydayAdjust] = useState<PaydayAdjust>(data.paydayAdjust);

  // Step 2
  const existingSalary = data.schedules.filter((s) => s.direction === "in" && s.is_active);
  const [salaryName, setSalaryName] = useState("Salary");
  const [salaryAmount, setSalaryAmount] = useState("");
  const [salaryAuto, setSalaryAuto] = useState(false);

  // Step 3
  const existingOut = data.schedules.filter((s) => s.direction === "out" && s.is_active);
  const [debits, setDebits] = useState<{ name: string; amount: string; day: string }[]>([{ name: "", amount: "", day: "1" }]);

  // Step 4
  const existingSavings = data.schedules.filter((s) => s.direction === "transfer" && s.pot_id && s.is_active);
  const [newPots, setNewPots] = useState<{ name: string; type: PotType; monthly: string }[]>([
    { name: "Emergency fund", type: "emergency", monthly: "" },
  ]);

  // Step 5
  const [budgetInputs, setBudgetInputs] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(data.budgets).map(([k, v]) => [k, String(v)]))
  );

  // Live "not yet given a job" (per month, approximate).
  const plan = useMemo(() => {
    const income =
      existingSalary.reduce((s, x) => s + monthlyEquivalentCents(x.frequency, Math.round(x.amount * 100)), 0) +
      cents(salaryAmount);
    const committed =
      existingOut.reduce((s, x) => s + monthlyEquivalentCents(x.frequency, Math.round(x.amount * 100)), 0) +
      debits.reduce((s, d) => s + cents(d.amount), 0);
    const saving =
      existingSavings.reduce((s, x) => s + monthlyEquivalentCents(x.frequency, Math.round(x.amount * 100)), 0) +
      newPots.reduce((s, p) => s + cents(p.monthly), 0);
    const budgeted = Object.values(budgetInputs).reduce((s, v) => s + cents(v), 0);
    return { income, committed, saving, budgeted, unallocated: income - committed - saving - budgeted };
  }, [existingSalary, salaryAmount, existingOut, debits, existingSavings, newPots, budgetInputs]);

  const current = steps[step];
  const last = step === steps.length - 1;

  function finish() {
    if (IS_MOCK_MODE) {
      router.push("/dashboard");
      return;
    }
    startTransition(async () => {
      const { error } = await markOnboarded();
      if (error) toast.error(error);
      else router.push("/dashboard");
    });
  }

  /** Saves the current step, then moves on. */
  function next() {
    const actions: (() => Promise<Result>)[] = [];

    if (current === "Payday") {
      const day = parseInt(paydayDay, 10);
      actions.push(() => updatePaydaySettings(day, paydayAdjust));
    }
    if (current === "Salary" && salaryAmount.trim()) {
      actions.push(() =>
        createSchedule({
          ...baseInput(today, defaultAccount),
          direction: "in",
          kind: "salary",
          name: salaryName,
          amount: salaryAmount,
          onPayday: true,
          dayOfMonth: null,
          autoConfirm: salaryAuto,
        })
      );
    }
    if (current === "Debit orders") {
      for (const d of debits.filter((x) => x.name.trim() && x.amount.trim())) {
        actions.push(() =>
          createSchedule({
            ...baseInput(today, defaultAccount),
            direction: "out",
            kind: "debit_order",
            name: d.name,
            amount: d.amount,
            dayOfMonth: parseInt(d.day, 10) || 1,
          })
        );
      }
    }
    if (current === "Savings") {
      for (const p of newPots.filter((x) => x.name.trim())) {
        actions.push(async () => {
          const created = await createPot({
            name: p.name,
            type: p.type,
            openingBalance: "",
            targetAmount: null,
            targetDate: null,
            annualCap: null,
          });
          if (created.error || !created.id || !p.monthly.trim()) return created;
          return createSchedule({
            ...baseInput(today, defaultAccount),
            direction: "transfer",
            kind: ["tfsa", "retirement", "brokerage"].includes(p.type) ? "investment_contribution" : "savings_contribution",
            name: `${p.name} contribution`,
            amount: p.monthly,
            onPayday: true,
            dayOfMonth: null,
            potId: created.id,
          });
        });
      }
    }
    if (current === "Budgets") {
      for (const [categoryId, value] of Object.entries(budgetInputs)) {
        if (value.trim() && cents(value) > 0 && cents(value) !== Math.round((data.budgets[categoryId] ?? 0) * 100)) {
          actions.push(() => setBudget(categoryId, value));
        }
      }
    }

    if (IS_MOCK_MODE) {
      if (last) finish();
      else setStep((s) => s + 1);
      return;
    }

    startTransition(async () => {
      const error = await runAll(actions);
      if (error) {
        toast.error(error);
        return;
      }
      if (actions.length > 0) toast.success(`${current} saved.`);
      // Saved rows are now real schedules/pots; clear the drafts so going back won't duplicate them.
      if (current === "Salary") setSalaryAmount("");
      if (current === "Debit orders") setDebits([{ name: "", amount: "", day: "1" }]);
      if (current === "Savings") setNewPots([]);
      router.refresh();
      if (last) finish();
      else setStep((s) => s + 1);
    });
  }

  return (
    <div className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 text-foreground">
      <div className="max-w-2xl mx-auto px-5 pt-12 space-y-6">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-primary">Set up your pay cycle</p>
          <h1 className="text-[26px] font-bold tracking-tight mt-1">{current}</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            Step {step + 1} of {steps.length}. Everything can be changed later, and you can skip any step.
          </p>
          <ol className="flex gap-1.5 mt-4" aria-label="Progress">
            {steps.map((s, i) => (
              <li key={s} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted dark:bg-white/10")}>
                <span className="sr-only">{s}{i < step ? " (done)" : i === step ? " (current)" : ""}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className={cardClass}>
          {current === "Payday" && (
            <div className="space-y-4">
              <p className="text-[14px] text-muted-foreground">Your budget runs from one payday to the next.</p>
              <label className="space-y-1 block max-w-[160px]">
                <span className={labelClass}>Day of the month you&apos;re paid</span>
                <input type="number" min={1} max={31} className={inputClass} value={paydayDay} onChange={(e) => setPaydayDay(e.target.value)} />
              </label>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-medium">If payday falls on a weekend or public holiday, use the business day before</span>
                <Switch
                  checked={paydayAdjust === "prev_business_day"}
                  onCheckedChange={(on) => setPaydayAdjust(on ? "prev_business_day" : "none")}
                  aria-label="Move paydays off weekends and public holidays"
                />
              </div>
            </div>
          )}

          {current === "Salary" && (
            <div className="space-y-4">
              {existingSalary.length > 0 && (
                <ExistingList title="Already set up" items={existingSalary} />
              )}
              <p className="text-[14px] text-muted-foreground">
                {existingSalary.length > 0 ? "Add another income, or skip." : "What lands in your account on payday? Use your net (take-home) pay."}
                {" "}You can enter the full payslip each month when you confirm it.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className={labelClass}>Name</span>
                  <input className={inputClass} value={salaryName} onChange={(e) => setSalaryName(e.target.value)} maxLength={60} />
                </label>
                <label className="space-y-1">
                  <span className={labelClass}>Net pay per month</span>
                  <input className={cn(inputClass, "font-mono")} inputMode="decimal" placeholder="0.00" value={salaryAmount} onChange={(e) => setSalaryAmount(e.target.value)} />
                </label>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-medium">
                  Mark it as received automatically on payday
                  <span className="block text-[12px] text-muted-foreground font-normal">Off: you confirm it (and the payslip) when it lands</span>
                </span>
                <Switch checked={salaryAuto} onCheckedChange={setSalaryAuto} aria-label="Confirm salary automatically" />
              </div>
            </div>
          )}

          {current === "Debit orders" && (
            <div className="space-y-4">
              {existingOut.length > 0 && <ExistingList title="Already set up" items={existingOut} />}
              <p className="text-[14px] text-muted-foreground">Rent, insurance, phone contract, subscriptions: anything that goes off every month.</p>
              <div className="space-y-2">
                {debits.map((d, i) => (
                  <div key={i} className="grid grid-cols-[1fr_110px_70px_36px] gap-2 items-end">
                    <label className="space-y-1">
                      {i === 0 && <span className={labelClass}>Name</span>}
                      <input className={inputClass} value={d.name} placeholder="e.g. Rent" aria-label="Debit order name" onChange={(e) => setDebits((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    </label>
                    <label className="space-y-1">
                      {i === 0 && <span className={labelClass}>Amount</span>}
                      <input className={cn(inputClass, "font-mono")} inputMode="decimal" value={d.amount} placeholder="0.00" aria-label="Amount" onChange={(e) => setDebits((list) => list.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                    </label>
                    <label className="space-y-1">
                      {i === 0 && <span className={labelClass}>Day</span>}
                      <input type="number" min={1} max={31} className={inputClass} value={d.day} aria-label="Day of month" onChange={(e) => setDebits((list) => list.map((x, j) => (j === i ? { ...x, day: e.target.value } : x)))} />
                    </label>
                    <button type="button" aria-label="Remove row" className="h-11 flex items-center justify-center text-muted-foreground hover:text-rose-500" onClick={() => setDebits((list) => list.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="flex items-center gap-1.5 text-[13px] font-semibold text-primary" onClick={() => setDebits((list) => [...list, { name: "", amount: "", day: "1" }])}>
                <Plus className="h-4 w-4" /> Add another
              </button>
            </div>
          )}

          {current === "Savings" && (
            <div className="space-y-4">
              {data.pots.length > 0 && (
                <div className="text-[13px] text-muted-foreground">
                  Your pots: {data.pots.map((p) => p.name).join(", ")}.
                  {existingSavings.length > 0 && ` Monthly contributions set up: ${existingSavings.length}.`}
                </div>
              )}
              <p className="text-[14px] text-muted-foreground">
                Create pots for money you set aside, and how much goes in each payday. Savings are kept out of your spending.
              </p>
              <div className="space-y-2">
                {newPots.map((p, i) => (
                  <div key={i} className="grid grid-cols-[1fr_130px_110px_36px] gap-2 items-end">
                    <label className="space-y-1">
                      {i === 0 && <span className={labelClass}>Pot</span>}
                      <input className={inputClass} value={p.name} aria-label="Pot name" onChange={(e) => setNewPots((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    </label>
                    <label className="space-y-1">
                      {i === 0 && <span className={labelClass}>Type</span>}
                      <select className={inputClass} value={p.type} aria-label="Pot type" onChange={(e) => setNewPots((list) => list.map((x, j) => (j === i ? { ...x, type: e.target.value as PotType } : x)))}>
                        <option value="emergency">Emergency</option>
                        <option value="tfsa">TFSA</option>
                        <option value="retirement">Retirement</option>
                        <option value="brokerage">Investments</option>
                        <option value="general">Savings</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      {i === 0 && <span className={labelClass}>Each payday</span>}
                      <input className={cn(inputClass, "font-mono")} inputMode="decimal" placeholder="0.00" value={p.monthly} aria-label="Monthly contribution" onChange={(e) => setNewPots((list) => list.map((x, j) => (j === i ? { ...x, monthly: e.target.value } : x)))} />
                    </label>
                    <button type="button" aria-label="Remove row" className="h-11 flex items-center justify-center text-muted-foreground hover:text-rose-500" onClick={() => setNewPots((list) => list.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="flex items-center gap-1.5 text-[13px] font-semibold text-primary" onClick={() => setNewPots((list) => [...list, { name: "", type: "general", monthly: "" }])}>
                <Plus className="h-4 w-4" /> Add another
              </button>
            </div>
          )}

          {current === "Budgets" && (
            <div className="space-y-4">
              <p className="text-[14px] text-muted-foreground">
                How much for everyday spending per category each cycle? Debit orders and savings are already counted.
              </p>
              <ul className="divide-y divide-border/30 dark:divide-white/5">
                {data.categories
                  .filter((c) => !c.is_archived && c.kind !== "income")
                  .map((c) => (
                    <li key={c.id} className="flex items-center gap-3 py-2">
                      <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="flex-1 text-[14px]">{c.name}</span>
                      <input
                        className={cn(inputClass, "w-32 font-mono")}
                        inputMode="decimal"
                        placeholder="0.00"
                        aria-label={`${c.name} budget per cycle`}
                        value={budgetInputs[c.id] ?? ""}
                        onChange={(e) => setBudgetInputs((b) => ({ ...b, [c.id]: e.target.value }))}
                      />
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>

        {/* Live plan */}
        {step > 0 && (
          <div className={cn(cardClass, "py-4")}>
            <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-[13px]">
              <div><dt className="text-muted-foreground">Income</dt><dd className="font-mono font-bold">{formatCurrency(plan.income / 100)}</dd></div>
              <div><dt className="text-muted-foreground">Debit orders</dt><dd className="font-mono font-bold">−{formatCurrency(plan.committed / 100)}</dd></div>
              <div><dt className="text-muted-foreground">Savings</dt><dd className="font-mono font-bold">−{formatCurrency(plan.saving / 100)}</dd></div>
              <div><dt className="text-muted-foreground">Budgets</dt><dd className="font-mono font-bold">−{formatCurrency(plan.budgeted / 100)}</dd></div>
              <div className={cn("rounded-xl px-3 py-1 -my-1", plan.unallocated < 0 ? "bg-rose-500/10" : "bg-emerald-500/10")}>
                <dt className={plan.unallocated < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"}>
                  {plan.unallocated < 0 ? "Over by" : "Not yet given a job"}
                </dt>
                <dd className={cn("font-mono font-bold", plan.unallocated < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>
                  {formatCurrency(Math.abs(plan.unallocated) / 100)}
                </dd>
              </div>
            </dl>
            <p className="text-[11px] text-muted-foreground mt-2">Per month, roughly. Weekly and yearly items are averaged.</p>
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            className="flex items-center gap-1.5 h-11 px-4 rounded-xl text-[14px] font-semibold text-muted-foreground hover:bg-muted/50 disabled:opacity-40"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0 || pending}
          >
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          <div className="flex gap-2">
            <button type="button" className="h-11 px-4 rounded-xl text-[14px] font-semibold text-muted-foreground hover:bg-muted/50" onClick={finish} disabled={pending}>
              Skip setup
            </button>
            <button type="button" className="flex items-center gap-1.5 h-11 px-5 rounded-xl gradient-primary text-white text-[14px] font-bold disabled:opacity-50" onClick={next} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : last ? <Check className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
              {last ? "Finish" : "Save & next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ExistingList({ title, items }: { title: string; items: Schedule[] }) {
  return (
    <div className="rounded-2xl bg-muted/30 dark:bg-white/5 p-3">
      <p className="text-[12px] font-semibold text-muted-foreground mb-1">{title}</p>
      <ul className="space-y-1">
        {items.map((s) => (
          <li key={s.id} className="flex justify-between text-[13px]">
            <span>
              {s.name} <span className="text-muted-foreground">· {describeRule({ frequency: s.frequency, dayOfMonth: s.day_of_month, onPayday: s.on_payday, month: s.month, weekday: s.weekday, startDate: s.start_date, endDate: s.end_date })}</span>
            </span>
            <span className="font-mono font-semibold">{formatCurrency(s.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

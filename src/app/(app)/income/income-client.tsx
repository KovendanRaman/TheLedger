"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Check, ChevronDown, Gift, Loader2, Pencil, Plus, Trash2, Wallet, X } from "lucide-react";
import {
  allocateWindfall,
  deleteAllocation,
  deleteAllocationPreset,
  saveAllocationPreset,
  type AllocationPresetView,
  deleteIncome,
  markIncomeReceived,
  updateIncome,
  type IncomeCycle,
  type IncomeView,
} from "@/backend/actions/income";
import { completeOccurrence } from "@/backend/actions/schedules";
import type { Income, IncomeType, Occurrence, PresetSplit, Windfall } from "@/backend/lib/types/database.types";
import { DEDUCTION_LABELS, type Deductions } from "@/backend/lib/budget";
import { diffDays } from "@/backend/lib/cycle";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";
import { PageTransition } from "@/frontend/components/page-transition";
import { BottomNav } from "@/frontend/components/bottom-nav";
import {
  EMPTY_PAYSLIP,
  PayslipFields,
  toPayslipInput,
  type PayslipValue,
} from "@/frontend/components/payslip-fields";

type Result = { error?: string };
type Run = (action: () => Promise<Result>, success: string, after?: () => void) => void;

const TYPE_LABELS: Record<IncomeType, string> = {
  salary: "Salary",
  bonus: "Bonus",
  side: "Side income",
  interest: "Interest",
  gift: "Gift",
  refund: "Refund",
  other: "Other",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10 shadow-sm";
const inputClass =
  "w-full h-11 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/20";
const labelClass = "text-[12px] font-semibold text-muted-foreground";
const primaryButton =
  "flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[13px] font-bold disabled:opacity-50";
const ghostButton = "h-10 px-3 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50";

function payslipValueOf(i: Income): PayslipValue {
  const deductions: PayslipValue["deductions"] = {};
  for (const [k, v] of Object.entries(i.deductions ?? {})) {
    if (v) deductions[k as keyof Deductions] = String(v);
  }
  return { gross: i.gross_amount ? String(i.gross_amount) : "", deductions };
}

// ─── Page ─────────────────────────────────────────────────────

export function IncomeClient({
  view,
  allocateId,
  pots = [],
  presets = [],
}: {
  view: IncomeView;
  allocateId: string | null;
  pots?: PotOption[];
  presets?: AllocationPresetView[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const run: Run = (action, success, after) => {
    if (IS_MOCK_MODE) {
      toast.info("[Mock] Connect a database to change income.");
      return;
    }
    startTransition(async () => {
      const { error } = await action();
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(success);
      after?.();
      router.refresh();
    });
  };

  const toConfirm = view.cycles
    .flatMap((c) => c.expected)
    .filter((o) => o.due_date <= view.today)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const openWindfalls = view.windfalls.filter((w) => w.remaining > 0);

  return (
    <PageTransition className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 md:pb-12 text-foreground">
      <div className="flex items-end justify-between gap-4 px-5 md:px-10 pt-14 pb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight">Income</h1>
          <p className="text-[14px] text-muted-foreground mt-0.5">Payslips, bonuses and everything else coming in</p>
        </div>
        <Link
          href="/add"
          className="flex items-center gap-2 px-5 py-2.5 text-white rounded-full text-sm font-semibold bg-emerald-500 hover:bg-emerald-600 shadow-[0_4px_12px_rgba(16,185,129,0.3)] active:scale-[0.97] transition-[background-color,transform] duration-150 flex-shrink-0"
        >
          <Plus className="w-4 h-4" />
          Log income
        </Link>
      </div>

      <div className="px-5 md:px-10 space-y-6">
        {toConfirm.length > 0 && (
          <section className="space-y-2" aria-label="Income to confirm">
            <h2 className="text-[17px] font-bold px-1">To confirm</h2>
            {toConfirm.map((o) => (
              <ConfirmSalary key={o.id} occurrence={o} today={view.today} pending={pending} run={run} />
            ))}
          </section>
        )}

        {openWindfalls.length > 0 && (
          <section className="space-y-2" aria-label="Bonuses to allocate">
            <h2 className="text-[17px] font-bold px-1">Windfalls</h2>
            {openWindfalls.map((w) => (
              <WindfallCard
                key={w.income.id}
                windfall={w}
                defaultOpen={w.income.id === allocateId}
                pots={pots}
                presets={presets}
                pending={pending}
                run={run}
              />
            ))}
          </section>
        )}

        <section className="space-y-3" aria-label="Income by pay cycle">
          <h2 className="text-[17px] font-bold px-1">By pay cycle</h2>
          {view.cycles.map((c, i) => (
            <CycleCard
              key={c.start}
              cycle={c}
              title={i === 0 ? "Next cycle" : i === 1 ? "This cycle" : null}
              windfalls={view.windfalls}
              pending={pending}
              run={run}
            />
          ))}
          <p className="text-[12px] text-muted-foreground px-1">
            Showing the last six pay cycles. Salary that repeats is set up on the{" "}
            <Link href="/schedule" className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">Schedule</Link> page.
          </p>
        </section>
      </div>

      <BottomNav className="lg:hidden" />
    </PageTransition>
  );
}

// ─── Confirm a scheduled salary ───────────────────────────────

function ConfirmSalary({
  occurrence: o,
  today,
  pending,
  run,
}: {
  occurrence: Occurrence;
  today: string;
  pending: boolean;
  run: Run;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(o.expected_amount));
  const [payslip, setPayslip] = useState<PayslipValue>(EMPTY_PAYSLIP);
  const late = diffDays(o.due_date, today);

  return (
    <div className={cn(cardClass, "p-4 border-emerald-500/40")}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center flex-shrink-0">
          <Wallet className="h-5 w-5 text-emerald-500" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold truncate">{o.name}</p>
          <p className="text-[12px] text-muted-foreground">
            Expected {late === 0 ? "today" : `${shortDate(o.due_date)} (${late} day${late !== 1 ? "s" : ""} ago)`}
          </p>
        </div>
        <p className="text-[14px] font-bold font-mono text-emerald-600 dark:text-emerald-400">+{formatCurrency(o.expected_amount)}</p>
      </div>
      {!open ? (
        <div className="flex gap-2 mt-3 pl-[52px]">
          <button className={primaryButton} onClick={() => setOpen(true)} disabled={pending}>
            <Check className="h-4 w-4" /> It&apos;s in
          </button>
        </div>
      ) : (
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => completeOccurrence(o.id, amount, toPayslipInput(payslip)), `${o.name} received.`, () => setOpen(false));
          }}
        >
          <label className="space-y-1 block max-w-[220px]">
            <span className={labelClass}>Net amount received</span>
            <input className={cn(inputClass, "font-mono")} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </label>
          {o.kind === "salary" && (
            <details className="rounded-xl border border-border/50 dark:border-white/10 p-3">
              <summary className="text-[13px] font-bold cursor-pointer">Payslip details (optional)</summary>
              <div className="pt-3">
                <PayslipFields value={payslip} onChange={setPayslip} net={amount} idPrefix={`confirm-${o.id}`} />
              </div>
            </details>
          )}
          <div className="flex gap-2">
            <button type="submit" className={primaryButton} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Confirm
            </button>
            <button type="button" className={ghostButton} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

// ─── Windfall allocation sheet ────────────────────────────────

type PotOption = { id: string; name: string };

/** Splits `remaining` by percentages; the last part takes any rounding leftover. */
function splitByPercent(remaining: number, percents: number[]): number[] {
  const cents = Math.round(remaining * 100);
  const total = percents.reduce((s, p) => s + p, 0) || 1;
  const parts = percents.map((p) => Math.floor((cents * p) / total));
  const used = parts.reduce((s, x) => s + x, 0);
  if (parts.length > 0) parts[parts.length - 1] += cents - used;
  return parts.map((c) => c / 100);
}

function WindfallCard({
  windfall: w,
  defaultOpen,
  pots,
  presets,
  pending,
  run,
}: {
  windfall: Windfall;
  defaultOpen: boolean;
  pots: PotOption[];
  presets: AllocationPresetView[];
  pending: boolean;
  run: Run;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [spend, setSpend] = useState("");
  const [aside, setAside] = useState("");
  const [potAmounts, setPotAmounts] = useState<Record<string, string>>({});
  const [presetName, setPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const remaining = w.remaining;
  const potName = (id: string | null | undefined) => pots.find((p) => p.id === id)?.name ?? "a pot";

  const num = (v: string) => Number(v.replace(",", ".")) || 0;
  const entered = num(spend) + num(aside) + Object.values(potAmounts).reduce((s, v) => s + num(v), 0);
  const left = Math.round((remaining - entered) * 100) / 100;

  const reset = () => {
    setSpend("");
    setAside("");
    setPotAmounts({});
  };

  const applyPreset = (preset: AllocationPresetView) => {
    const usable = preset.splits.filter((s) => s.target !== "pot" || pots.some((p) => p.id === s.potId));
    const amounts = splitByPercent(remaining, usable.map((s) => s.percent));
    let sp = 0, as = 0;
    const pa: Record<string, number> = {};
    usable.forEach((s, i) => {
      if (s.target === "spend") sp += amounts[i];
      else if (s.target === "aside") as += amounts[i];
      else if (s.potId) pa[s.potId] = (pa[s.potId] ?? 0) + amounts[i];
    });
    const fmt = (n: number) => (n > 0 ? n.toFixed(2) : "");
    setSpend(fmt(sp));
    setAside(fmt(as));
    setPotAmounts(Object.fromEntries(Object.entries(pa).map(([k, v]) => [k, fmt(v)])));
  };

  const currentAsPreset = (): PresetSplit[] => {
    const parts: { target: PresetSplit["target"]; potId?: string; amount: number }[] = [
      { target: "spend" as const, amount: num(spend) },
      { target: "aside" as const, amount: num(aside) },
      ...Object.entries(potAmounts).map(([potId, v]) => ({ target: "pot" as const, potId, amount: num(v) })),
    ].filter((p) => p.amount > 0);
    const total = parts.reduce((s, p) => s + p.amount, 0);
    const percents = parts.map((p) => Math.round((p.amount / total) * 100));
    if (percents.length > 0) percents[percents.length - 1] += 100 - percents.reduce((s, x) => s + x, 0);
    return parts.map((p, i) => ({ target: p.target, potId: p.potId ?? null, percent: percents[i] }));
  };

  const amountInput = (value: string, onChange: (v: string) => void, label: string) => (
    <label className="space-y-1">
      <span className={labelClass}>{label}</span>
      <input className={cn(inputClass, "font-mono")} inputMode="decimal" placeholder="0.00" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

  return (
    <div className={cn(cardClass, "p-4", open && "ring-2 ring-amber-400/40")}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center flex-shrink-0">
          <Gift className="h-5 w-5 text-amber-500" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold truncate">{w.income.source}</p>
          <p className="text-[12px] text-muted-foreground">
            {formatCurrency(w.income.amount)} received {shortDate(w.income.date)} · {formatCurrency(remaining)} not yet given a job
          </p>
        </div>
        {!open && (
          <button className={primaryButton} onClick={() => setOpen(true)} disabled={pending}>Allocate</button>
        )}
      </div>

      {w.allocations.length > 0 && (
        <ul className="mt-3 pl-[52px] space-y-1">
          {w.allocations.map((a) => (
            <li key={a.id} className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <span className="font-mono font-semibold text-foreground">{formatCurrency(a.amount)}</span>
              <span>
                {a.target === "spend" ? "released to spend" : a.target === "aside" ? "kept aside" : `moved to ${potName(a.potId)}`} on {shortDate(a.date)}
              </span>
              <button
                className="p-1 rounded hover:text-rose-500"
                aria-label="Remove allocation"
                onClick={() => run(() => deleteAllocation(a.id), "Allocation removed.")}
                disabled={pending}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                allocateWindfall(w.income.id, [
                  { target: "spend", amount: spend },
                  { target: "aside", amount: aside },
                  ...Object.entries(potAmounts).map(([potId, amount]) => ({ target: "pot" as const, potId, amount })),
                ]),
              "Bonus allocated.",
              () => {
                setOpen(false);
                reset();
              }
            );
          }}
        >
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <span key={p.id} className="flex items-center rounded-full border border-amber-400/60 overflow-hidden">
                <button type="button" onClick={() => applyPreset(p)} className="h-8 pl-3 pr-2 text-[12px] font-semibold hover:bg-amber-400/10">
                  {p.name}
                </button>
                <button
                  type="button"
                  aria-label={`Delete preset ${p.name}`}
                  onClick={() => run(() => deleteAllocationPreset(p.id), "Preset deleted.")}
                  className="h-8 px-2 text-muted-foreground hover:text-rose-500"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button type="button" onClick={() => { reset(); setSpend(remaining.toFixed(2)); }} className="h-8 px-3 rounded-full text-[12px] font-semibold border border-border/60 dark:border-white/10 text-muted-foreground hover:text-foreground">
              All to spend
            </button>
            <button type="button" onClick={() => { reset(); setAside(remaining.toFixed(2)); }} className="h-8 px-3 rounded-full text-[12px] font-semibold border border-border/60 dark:border-white/10 text-muted-foreground hover:text-foreground">
              All aside
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {amountInput(spend, setSpend, "Spend this cycle")}
            {amountInput(aside, setAside, "Keep aside")}
            {pots.map((p) => (
              <div key={p.id}>
                {amountInput(potAmounts[p.id] ?? "", (v) => setPotAmounts((cur) => ({ ...cur, [p.id]: v })), `Into ${p.name}`)}
              </div>
            ))}
          </div>

          <p className={cn("text-[12px] font-semibold", left < 0 ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
            {left < 0 ? `${formatCurrency(-left)} more than is left` : `${formatCurrency(left)} still to allocate`}
          </p>
          <p className="text-[12px] text-muted-foreground">
            Only the &quot;spend&quot; part counts towards Safe to Spend. Pot amounts move into those pots now.
            {pots.length === 0 && " Create a pot on the Savings page to split into savings."}
          </p>

          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryButton} disabled={pending || left < 0 || entered === 0}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
            </button>
            <button type="button" className={ghostButton} onClick={() => { setOpen(false); reset(); }}>Cancel</button>
            {entered > 0 && !savingPreset && (
              <button type="button" className={ghostButton} onClick={() => setSavingPreset(true)}>Save split as preset</button>
            )}
          </div>

          {savingPreset && (
            <div className="flex flex-wrap items-end gap-2 rounded-xl bg-amber-400/10 p-3">
              <label className="space-y-1">
                <span className={labelClass}>Preset name</span>
                <input className={cn(inputClass, "w-48")} value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="e.g. 50/30/20" maxLength={40} />
              </label>
              <button
                type="button"
                className={primaryButton}
                disabled={pending}
                onClick={() =>
                  run(() => saveAllocationPreset(presetName, currentAsPreset()), "Preset saved.", () => {
                    setSavingPreset(false);
                    setPresetName("");
                  })
                }
              >
                Save preset
              </button>
              <span className="text-[12px] text-muted-foreground">Saved as percentages, so it works for any bonus.</span>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

// ─── One pay cycle ────────────────────────────────────────────

function CycleCard({
  cycle: c,
  title,
  windfalls,
  pending,
  run,
}: {
  cycle: IncomeCycle;
  title: string | null;
  windfalls: Windfall[];
  pending: boolean;
  run: Run;
}) {
  const empty = c.incomes.length === 0 && c.expected.length === 0;
  return (
    <div className={cn(cardClass, "p-4 sm:p-5")}>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <div>
          {title && <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">{title}</p>}
          <p className="text-[14px] font-bold">{c.label}</p>
        </div>
        <p className="text-[13px] text-muted-foreground text-right">
          <span className="font-mono font-bold text-foreground">{formatCurrency(c.receivedTotal)}</span> received
          {c.expectedTotal > 0 && (
            <>
              <br />
              <span className="font-mono">{formatCurrency(c.expectedTotal)}</span> expected
            </>
          )}
        </p>
      </div>
      {empty ? (
        <p className="text-[13px] text-muted-foreground">Nothing in this cycle.</p>
      ) : (
        <ul className="divide-y divide-border/30 dark:divide-white/5">
          {c.expected.map((o) => (
            <li key={o.id} className="flex items-center gap-3 py-2.5">
              <span className="text-[12px] font-semibold text-muted-foreground w-12 flex-shrink-0">{shortDate(o.due_date)}</span>
              <span className="flex-1 text-[14px] font-medium truncate">{o.name}</span>
              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-primary/10 text-primary">Expected</span>
              <span className="text-[14px] font-mono font-bold text-muted-foreground">{formatCurrency(o.expected_amount)}</span>
            </li>
          ))}
          {c.incomes.map((i) => (
            <IncomeRow
              key={i.id}
              income={i}
              windfall={windfalls.find((w) => w.income.id === i.id) ?? null}
              pending={pending}
              run={run}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function IncomeRow({
  income: i,
  windfall,
  pending,
  run,
}: {
  income: Income;
  windfall: Windfall | null;
  pending: boolean;
  run: Run;
}) {
  const [mode, setMode] = useState<null | "details" | "edit" | "delete">(null);
  const [amount, setAmount] = useState(String(i.amount));
  const [source, setSource] = useState(i.source);
  const [date, setDate] = useState(i.date);
  const [payslip, setPayslip] = useState<PayslipValue>(payslipValueOf(i));
  const hasPayslip = i.gross_amount !== null || !!i.deductions;
  const expected = i.status === "expected";

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <span className="text-[12px] font-semibold text-muted-foreground w-12 flex-shrink-0">{shortDate(i.date)}</span>
        <button
          className="flex-1 min-w-0 text-left flex items-center gap-1.5"
          onClick={() => setMode(mode === "details" ? null : "details")}
          aria-expanded={mode === "details"}
        >
          <span className="text-[14px] font-medium truncate">{i.source}</span>
          <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground flex-shrink-0 transition-transform", mode === "details" && "rotate-180")} />
        </button>
        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground hidden sm:inline">{TYPE_LABELS[i.type]}</span>
        {expected && <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-primary/10 text-primary">Expected</span>}
        {windfall && windfall.remaining > 0 && (
          <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400">To allocate</span>
        )}
        <span className={cn("text-[14px] font-mono font-bold", expected ? "text-muted-foreground" : "text-emerald-600 dark:text-emerald-400")}>
          {formatCurrency(i.amount)}
        </span>
      </div>

      {mode === "details" && (
        <div className="mt-2 ml-[60px] space-y-3">
          {hasPayslip && (
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1 text-[12px]">
              {i.gross_amount !== null && (
                <div><dt className="text-muted-foreground">Gross</dt><dd className="font-mono font-semibold">{formatCurrency(i.gross_amount)}</dd></div>
              )}
              {Object.entries(i.deductions ?? {}).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-muted-foreground">{DEDUCTION_LABELS[k as keyof Deductions]}</dt>
                  <dd className="font-mono font-semibold">−{formatCurrency(v ?? 0)}</dd>
                </div>
              ))}
              <div><dt className="text-muted-foreground">Net</dt><dd className="font-mono font-semibold">{formatCurrency(i.amount)}</dd></div>
            </dl>
          )}
          <div className="flex flex-wrap gap-1.5">
            {expected && (
              <button className={cn(primaryButton, "h-8")} onClick={() => run(() => markIncomeReceived(i.id), "Marked as received.")} disabled={pending}>
                <Check className="h-3.5 w-3.5" /> Mark received
              </button>
            )}
            <button className="flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border border-border/60 dark:border-white/10 text-muted-foreground hover:text-foreground" onClick={() => setMode("edit")} disabled={pending}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
            <button className="flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border border-border/60 dark:border-white/10 text-muted-foreground hover:text-rose-500" onClick={() => setMode("delete")} disabled={pending}>
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        </div>
      )}

      {mode === "edit" && (
        <form
          className="mt-3 ml-[60px] space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () =>
                updateIncome(i.id, {
                  amount,
                  source,
                  type: i.type,
                  status: i.status,
                  date,
                  payslip: i.type === "salary" ? toPayslipInput(payslip) : null,
                }),
              "Income updated.",
              () => setMode(null)
            );
          }}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className={labelClass}>Net amount</span>
              <input className={cn(inputClass, "font-mono")} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className={labelClass}>Source</span>
              <input className={inputClass} value={source} onChange={(e) => setSource(e.target.value)} maxLength={80} />
            </label>
            <label className="space-y-1">
              <span className={labelClass}>Date</span>
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          </div>
          {i.type === "salary" && <PayslipFields value={payslip} onChange={setPayslip} net={amount} idPrefix={`edit-${i.id}`} />}
          <div className="flex gap-2">
            <button type="submit" className={primaryButton} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
            </button>
            <button type="button" className={ghostButton} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}

      {mode === "delete" && (
        <div className="mt-3 ml-[60px] rounded-xl bg-rose-500/10 p-3 space-y-2">
          <p className="text-[13px]">
            Delete {i.source}?
            {i.occurrence_id ? " It came from a schedule, so that payday will be marked as skipped." : ""}
            {windfall && windfall.allocations.length > 0 ? " Its allocations are deleted too." : ""}
          </p>
          <div className="flex gap-2">
            <button className="h-9 px-4 rounded-xl bg-rose-500 text-white text-[13px] font-bold disabled:opacity-50" disabled={pending} onClick={() => run(() => deleteIncome(i.id), "Income deleted.", () => setMode(null))}>
              Delete
            </button>
            <button className={ghostButton} onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Archive, ArchiveRestore, ArrowDownLeft, ArrowUpRight, Check, ChevronDown, LineChart, Loader2,
  Pencil, PiggyBank, Plus, ShieldCheck, Trash2, X,
} from "lucide-react";
import {
  addPotMovement,
  addPotValuation,
  createPot,
  deletePotMovement,
  deletePotValuation,
  setPotArchived,
  updatePot,
  type PotInput,
  type PotSummary,
  type PotsView,
} from "@/backend/actions/pots";
import type { Account, PotType } from "@/backend/lib/types/database.types";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";
import { PageTransition } from "@/frontend/components/page-transition";
import { BottomNav } from "@/frontend/components/bottom-nav";

type Result = { error?: string };
type Run = (action: () => Promise<Result>, success: string, after?: () => void) => void;

export const POT_TYPE_LABELS: Record<PotType, string> = {
  emergency: "Emergency fund",
  tfsa: "Tax-free savings (TFSA)",
  retirement: "Retirement annuity",
  brokerage: "Investments",
  general: "Savings",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10 shadow-sm";
const inputClass =
  "w-full h-10 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20";
const labelClass = "text-[12px] font-semibold text-muted-foreground";
const primaryButton =
  "flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl gradient-primary text-white text-[13px] font-bold disabled:opacity-50";
const ghostButton = "h-10 px-3 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50";
const chipButton =
  "flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border border-border/60 dark:border-white/10 text-muted-foreground hover:text-foreground hover:border-primary/40 disabled:opacity-50";

const isInvestment = (t: PotType) => t === "tfsa" || t === "retirement" || t === "brokerage";

// ─── Page ─────────────────────────────────────────────────────

export function PotsClient({ view, accounts }: { view: PotsView; accounts: Account[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const run: Run = (action, success, after) => {
    if (IS_MOCK_MODE) {
      toast.info("[Mock] Connect a database to change pots.");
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

  const open = view.pots.filter((p) => !p.isArchived);
  const archived = view.pots.filter((p) => p.isArchived);
  const openAccounts = accounts.filter((a) => !a.is_archived);

  return (
    <PageTransition className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 md:pb-12 text-foreground">
      <div className="flex items-end justify-between gap-4 px-5 md:px-10 pt-14 pb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight">Savings &amp; investments</h1>
          <p className="text-[14px] text-muted-foreground mt-0.5">
            Money set aside, kept separate from spending. Tax year {view.taxYear.label}.
          </p>
        </div>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            className="flex items-center gap-2 px-5 py-2.5 text-white rounded-full text-sm font-semibold shadow-[0_4px_12px_rgba(99,102,241,0.3)] hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-150 flex-shrink-0"
            style={{ backgroundColor: "#6366f1" }}
          >
            <Plus className="w-4 h-4" /> New pot
          </button>
        )}
      </div>

      <div className="px-5 md:px-10 space-y-4">
        <div className={cn(cardClass, "p-5 flex items-center gap-4")}>
          <div className="w-11 h-11 rounded-2xl bg-primary/10 flex items-center justify-center">
            <PiggyBank className="h-5 w-5 text-primary" />
          </div>
          <div>
            <p className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">Total set aside</p>
            <p className="text-[26px] font-bold font-mono tracking-tight leading-tight">{formatCurrency(view.totalValue)}</p>
          </div>
        </div>

        {creating && (
          <PotForm
            pending={pending}
            onCancel={() => setCreating(false)}
            onSubmit={(input) => run(() => createPot(input), `${input.name} created.`, () => setCreating(false))}
          />
        )}

        {open.length === 0 && !creating && (
          <div className={cn(cardClass, "p-8 text-center")}>
            <PiggyBank className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
            <p className="text-[14px] font-semibold">No pots yet</p>
            <p className="text-[13px] text-muted-foreground mt-1">Create one for your emergency fund, TFSA or anything you&apos;re saving towards.</p>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {open.map((p) => (
            <PotCard key={p.id} pot={p} today={view.today} taxYearLabel={view.taxYear.label} accounts={openAccounts} pending={pending} run={run} />
          ))}
        </div>

        {archived.length > 0 && (
          <div>
            <button className="text-[13px] font-semibold text-muted-foreground hover:text-foreground" onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? "Hide archived" : `Show archived (${archived.length})`}
            </button>
            {showArchived && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-3">
                {archived.map((p) => (
                  <PotCard key={p.id} pot={p} today={view.today} taxYearLabel={view.taxYear.label} accounts={openAccounts} pending={pending} run={run} />
                ))}
              </div>
            )}
          </div>
        )}

        <p className="text-[12px] text-muted-foreground">
          Moving money into a pot is a transfer, not spending: it never shows up in your spending totals. Set up
          monthly contributions on the Schedule page (choose “Save / move”).
        </p>
      </div>

      <BottomNav className="lg:hidden" />
    </PageTransition>
  );
}

// ─── Create / edit ────────────────────────────────────────────

function PotForm({
  initial,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: PotSummary;
  pending: boolean;
  onSubmit: (input: PotInput) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<PotType>(initial?.type ?? "emergency");
  const [opening, setOpening] = useState(initial ? String(initial.openingBalance) : "");
  const [target, setTarget] = useState(initial?.targetAmount ? String(initial.targetAmount) : "");
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? "");
  const [cap, setCap] = useState(initial?.annualCap ? String(initial.annualCap) : "");

  return (
    <form
      className={cn(cardClass, "p-4 sm:p-5 space-y-4 border-primary/30")}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          name,
          type,
          openingBalance: opening,
          targetAmount: target || null,
          targetDate: targetDate || null,
          annualCap: cap || null,
        });
      }}
    >
      <p className="text-[16px] font-bold">{initial ? `Edit ${initial.name}` : "New pot"}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className={labelClass}>Name</span>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency fund" maxLength={40} required autoFocus />
        </label>
        <label className="space-y-1">
          <span className={labelClass}>Type</span>
          <select className={inputClass} value={type} onChange={(e) => setType(e.target.value as PotType)}>
            {Object.entries(POT_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className={labelClass}>Already in it (starting balance)</span>
          <input className={cn(inputClass, "font-mono")} inputMode="decimal" placeholder="0.00" value={opening} onChange={(e) => setOpening(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className={labelClass}>Yearly contribution limit (optional)</span>
          <input className={cn(inputClass, "font-mono")} inputMode="decimal" placeholder={type === "tfsa" ? "e.g. your TFSA annual limit" : "None"} value={cap} onChange={(e) => setCap(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className={labelClass}>Target (optional)</span>
          <input className={cn(inputClass, "font-mono")} inputMode="decimal" placeholder="0.00" value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className={labelClass}>Reach it by (optional)</span>
          <input type="date" className={inputClass} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
        </label>
      </div>
      {type === "tfsa" && (
        <p className="text-[12px] text-muted-foreground">
          Enter the current SARS annual TFSA limit. Contributions are counted per tax year (1 March – end February),
          and withdrawals don&apos;t give back room.
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className={primaryButton} disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {initial ? "Save" : "Create pot"}
        </button>
        <button type="button" className={ghostButton} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// ─── One pot ──────────────────────────────────────────────────

function PotCard({
  pot: p,
  today,
  taxYearLabel,
  accounts,
  pending,
  run,
}: {
  pot: PotSummary;
  today: string;
  taxYearLabel: string;
  accounts: Account[];
  pending: boolean;
  run: Run;
}) {
  const [mode, setMode] = useState<null | "in" | "out" | "value" | "edit" | "history">(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(accounts.find((a) => a.is_default)?.id ?? accounts[0]?.id ?? "");
  const [note, setNote] = useState("");
  const investment = isInvestment(p.type);
  const goalPct = p.targetAmount ? Math.min(100, (p.value / p.targetAmount) * 100) : 0;
  const capPct = p.annualCap ? Math.min(100, (p.taxYearContributions / p.annualCap) * 100) : 0;

  const reset = () => {
    setMode(null);
    setAmount("");
    setNote("");
    setDate(today);
  };

  if (mode === "edit") {
    return (
      <PotForm
        initial={p}
        pending={pending}
        onCancel={() => setMode(null)}
        onSubmit={(input) => run(() => updatePot(p.id, input), "Pot updated.", () => setMode(null))}
      />
    );
  }

  return (
    <div className={cn(cardClass, "p-4 sm:p-5 space-y-4", p.isArchived && "opacity-70")}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
          {investment ? <LineChart className="h-5 w-5 text-primary" /> : p.type === "emergency" ? <ShieldCheck className="h-5 w-5 text-primary" /> : <PiggyBank className="h-5 w-5 text-primary" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-bold truncate">{p.name}</p>
          <p className="text-[12px] text-muted-foreground">{POT_TYPE_LABELS[p.type]}{p.isArchived ? " · archived" : ""}</p>
        </div>
        <div className="text-right">
          <p className="text-[18px] font-bold font-mono leading-tight">{formatCurrency(p.value)}</p>
          {(investment || p.growth !== 0) && (
            <p className={cn("text-[12px] font-semibold", p.growth >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
              {p.growth >= 0 ? "+" : "−"}{formatCurrency(Math.abs(p.growth))} growth
            </p>
          )}
        </div>
      </div>

      {/* Goal */}
      {p.goal.status !== "no_target" && p.targetAmount && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-[12px]">
            <span className="font-semibold text-muted-foreground">Goal {formatCurrency(p.targetAmount)}{p.targetDate ? ` by ${shortDate(p.targetDate)}` : ""}</span>
            <span className="font-semibold">{Math.round(goalPct)}%</span>
          </div>
          <div className="h-2 rounded-full bg-muted dark:bg-white/10 overflow-hidden" role="progressbar" aria-label={`${p.name} goal progress`} aria-valuenow={Math.round(goalPct)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-primary" style={{ width: `${goalPct}%` }} />
          </div>
          <p className="text-[12px] text-muted-foreground">
            {p.goal.status === "reached" && "Target reached 🎉"}
            {p.goal.status === "needed" && `${formatCurrency(p.goal.perMonth)} a month for ${p.goal.months} month${p.goal.months !== 1 ? "s" : ""} gets you there.`}
            {p.goal.status === "no_date" && `${formatCurrency(p.goal.remaining)} to go. Add a date to see a monthly amount.`}
            {p.goal.status === "overdue" && `The target date has passed with ${formatCurrency(p.goal.remaining)} to go.`}
          </p>
        </div>
      )}

      {/* Yearly limit */}
      {p.annualCap && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-[12px]">
            <span className="font-semibold text-muted-foreground">Contributed in {taxYearLabel}</span>
            <span className="font-semibold font-mono">{formatCurrency(p.taxYearContributions)} of {formatCurrency(p.annualCap)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted dark:bg-white/10 overflow-hidden" role="progressbar" aria-label={`${p.name} yearly limit used`} aria-valuenow={Math.round(capPct)} aria-valuemin={0} aria-valuemax={100}>
            <div className={cn("h-full rounded-full", p.capStatus === "over" ? "bg-rose-500" : p.capStatus === "warn" ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${capPct}%` }} />
          </div>
          {p.capStatus === "warn" && (
            <p className="text-[12px] font-semibold text-amber-600 dark:text-amber-400">
              {formatCurrency(Math.max(0, p.annualCap - p.taxYearContributions))} of room left this tax year.
            </p>
          )}
          {p.capStatus === "over" && (
            <p className="text-[12px] font-semibold text-rose-600 dark:text-rose-400">
              Over the yearly limit by {formatCurrency(p.taxYearContributions - p.annualCap)}. For a TFSA, SARS charges tax on the excess.
            </p>
          )}
        </div>
      )}

      {investment && (
        <p className="text-[12px] text-muted-foreground">
          {formatCurrency(p.book)} put in ({formatCurrency(p.openingBalance)} starting + {formatCurrency(p.netContributions)} since).{" "}
          {p.valuedOn ? `Value as of ${shortDate(p.valuedOn)}, plus anything added since.` : "Add its current value to track growth."}
        </p>
      )}

      {/* Actions */}
      {mode === null && !p.isArchived && (
        <div className="flex flex-wrap gap-1.5">
          <button className={chipButton} disabled={pending} onClick={() => setMode("in")}><ArrowDownLeft className="h-3.5 w-3.5" /> Add money</button>
          <button className={chipButton} disabled={pending} onClick={() => setMode("out")}><ArrowUpRight className="h-3.5 w-3.5" /> Take out</button>
          {investment && <button className={chipButton} disabled={pending} onClick={() => { setAmount(String(p.value)); setMode("value"); }}><LineChart className="h-3.5 w-3.5" /> Update value</button>}
          <button className={chipButton} disabled={pending} onClick={() => setMode("edit")}><Pencil className="h-3.5 w-3.5" /> Edit</button>
          <button className={chipButton} disabled={pending} onClick={() => run(() => setPotArchived(p.id, true), `${p.name} archived.`)}><Archive className="h-3.5 w-3.5" /> Archive</button>
        </div>
      )}
      {p.isArchived && (
        <button className={chipButton} disabled={pending} onClick={() => run(() => setPotArchived(p.id, false), `${p.name} restored.`)}>
          <ArchiveRestore className="h-3.5 w-3.5" /> Restore
        </button>
      )}

      {(mode === "in" || mode === "out") && (
        <form
          className="space-y-3 rounded-xl bg-muted/30 dark:bg-white/5 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addPotMovement(p.id, { direction: mode, amount, date, accountId, note }),
              mode === "in" ? `Added to ${p.name}.` : `Taken out of ${p.name}.`,
              reset
            );
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className={labelClass}>Amount</span>
              <input className={cn(inputClass, "font-mono")} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
            </label>
            <label className="space-y-1">
              <span className={labelClass}>Date</span>
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            {accounts.length > 1 && (
              <label className="space-y-1">
                <span className={labelClass}>{mode === "in" ? "From account" : "Into account"}</span>
                <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            )}
            <label className="space-y-1">
              <span className={labelClass}>Note (optional)</span>
              <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
            </label>
          </div>
          <div className="flex gap-2">
            <button type="submit" className={primaryButton} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {mode === "in" ? "Add" : "Take out"}
            </button>
            <button type="button" className={ghostButton} onClick={reset}>Cancel</button>
          </div>
        </form>
      )}

      {mode === "value" && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/30 dark:bg-white/5 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addPotValuation(p.id, amount, date), "Value saved.", reset);
          }}
        >
          <label className="space-y-1">
            <span className={labelClass}>Worth</span>
            <input className={cn(inputClass, "font-mono w-36")} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>On</span>
            <input type="date" className={cn(inputClass, "w-40")} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button type="submit" className={primaryButton} disabled={pending}>Save</button>
          <button type="button" className={ghostButton} onClick={reset}>Cancel</button>
        </form>
      )}

      {/* History */}
      {(p.movements.length > 0 || p.valuations.length > 0) && (
        <div>
          <button
            className="flex items-center gap-1 text-[12px] font-semibold text-muted-foreground hover:text-foreground"
            onClick={() => setMode(mode === "history" ? null : "history")}
            aria-expanded={mode === "history"}
          >
            History <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", mode === "history" && "rotate-180")} />
          </button>
          {mode === "history" && (
            <ul className="mt-2 divide-y divide-border/30 dark:divide-white/5">
              {p.movements.map((m) => (
                <li key={m.id} className="flex items-center gap-2 py-2 text-[13px]">
                  <span className="text-muted-foreground w-24 flex-shrink-0">{shortDate(m.date)}</span>
                  <span className="flex-1 truncate">
                    {m.note ?? (m.amount >= 0 ? "Added" : "Taken out")}
                    {m.source !== "manual" && <span className="text-muted-foreground"> · {m.source === "schedule" ? "scheduled" : "from bonus"}</span>}
                  </span>
                  <span className={cn("font-mono font-semibold", m.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                    {m.amount >= 0 ? "+" : "−"}{formatCurrency(Math.abs(m.amount))}
                  </span>
                  <button aria-label="Delete" className="p-1 text-muted-foreground hover:text-rose-500" disabled={pending} onClick={() => run(() => deletePotMovement(m.id), m.source === "bonus" ? "Removed, and the bonus money is back to allocate." : "Deleted.")}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
              {p.valuations.map((v) => (
                <li key={v.id} className="flex items-center gap-2 py-2 text-[13px]">
                  <span className="text-muted-foreground w-24 flex-shrink-0">{shortDate(v.date)}</span>
                  <span className="flex-1 truncate text-muted-foreground">Value updated</span>
                  <span className="font-mono font-semibold">{formatCurrency(v.value)}</span>
                  <button aria-label="Delete value" className="p-1 text-muted-foreground hover:text-rose-500" disabled={pending} onClick={() => run(() => deletePotValuation(v.id), "Deleted.")}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

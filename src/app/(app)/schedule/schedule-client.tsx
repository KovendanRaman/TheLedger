"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarClock, Check, CircleSlash, Loader2, Pause, Pencil, Play, Plus,
  RotateCcw, Square, Trash2, X, Zap,
} from "lucide-react";
import {
  completeOccurrence,
  createSchedule,
  deleteSchedule,
  editOccurrence,
  endSchedule,
  reopenOccurrence,
  setScheduleActive,
  skipOccurrence,
  updateSchedule,
  type ScheduleInput,
  type ScheduleView,
} from "@/backend/actions/schedules";
import type {
  Account,
  Category,
  Occurrence,
  Schedule,
  ScheduleFrequency,
  ScheduleKind,
} from "@/backend/lib/types/database.types";
import { describeRule } from "@/backend/lib/schedule";
import { diffDays } from "@/backend/lib/cycle";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";
import { CategoryIcon } from "@/frontend/components/category-icon";
import { PageTransition } from "@/frontend/components/page-transition";
import { BottomNav } from "@/frontend/components/bottom-nav";
import { Switch } from "@/frontend/components/ui/switch";

type Result = { error?: string };

const OUT_KIND_LABELS: Partial<Record<ScheduleKind, string>> = {
  debit_order: "Debit order",
  subscription: "Subscription",
  scheduled_payment: "Scheduled payment",
  other: "Other",
};

const IN_KIND_LABELS: Partial<Record<ScheduleKind, string>> = {
  salary: "Salary",
  other: "Other income",
};

const TRANSFER_KIND_LABELS: Partial<Record<ScheduleKind, string>> = {
  savings_contribution: "Savings",
  investment_contribution: "Investment",
  scheduled_payment: "Card repayment / transfer",
};

function kindLabel(s: { kind: ScheduleKind; direction: string }) {
  const labels = s.direction === "in" ? IN_KIND_LABELS : s.direction === "transfer" ? TRANSFER_KIND_LABELS : OUT_KIND_LABELS;
  return labels[s.kind] ?? s.kind;
}

type PotOption = { id: string; name: string; type: string };
const INVESTMENT_POT_TYPES = ["tfsa", "retirement", "brokerage"];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const inputClass =
  "w-full h-11 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50";
const labelClass = "text-[12px] font-semibold text-muted-foreground";
const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10 shadow-sm";

function shortDate(iso: string) {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

function ruleOf(s: Schedule) {
  return {
    frequency: s.frequency,
    dayOfMonth: s.day_of_month,
    onPayday: s.on_payday,
    month: s.month,
    weekday: s.weekday,
    startDate: s.start_date,
    endDate: s.end_date,
  };
}

// ─── Page ─────────────────────────────────────────────────────

export function ScheduleClient({
  view,
  categories,
  accounts,
  pots,
}: {
  view: ScheduleView;
  categories: Category[];
  accounts: Account[];
  pots: PotOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [cycleIndex, setCycleIndex] = useState(1); // 0 = previous, 1 = current, 2 = next
  const [form, setForm] = useState<{ mode: "new" } | { mode: "edit"; schedule: Schedule } | null>(null);

  function run(action: () => Promise<Result>, success: string, after?: () => void) {
    if (IS_MOCK_MODE) {
      toast.info("[Mock] Connect a database to change schedules.");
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
  }

  const cycle = view.cycles[cycleIndex];
  const totals = useMemo(() => {
    let paid = 0;
    let due = 0;
    for (const o of cycle.occurrences) {
      if (o.direction !== "out") continue;
      if (o.status === "done") paid += o.actual_amount ?? o.expected_amount;
      if (o.status === "upcoming") due += o.expected_amount;
    }
    return { paid, due };
  }, [cycle]);

  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? null;
  const targetName = (s: Schedule) =>
    s.direction !== "transfer"
      ? null
      : s.pot_id
        ? `into ${pots.find((p) => p.id === s.pot_id)?.name ?? "a pot"}`
        : `to ${accountName(s.to_account_id) ?? "an account"}`;
  const activeSchedules = view.schedules.filter((s) => s.is_active && (!s.end_date || s.end_date >= view.today));
  const inactiveSchedules = view.schedules.filter((s) => !activeSchedules.includes(s));

  return (
    <PageTransition className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 md:pb-12 text-foreground">
      {/* Header */}
      <div className="flex items-end justify-between gap-4 px-5 md:px-10 pt-14 pb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight">Schedule</h1>
          <p className="text-[14px] text-muted-foreground mt-0.5">Salary, debit orders and other planned money in and out</p>
        </div>
        <button
          onClick={() => setForm({ mode: "new" })}
          className="flex items-center gap-2 px-5 py-2.5 text-white rounded-full text-sm font-semibold shadow-[0_4px_12px_rgba(99,102,241,0.3)] hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-150 flex-shrink-0"
          style={{ backgroundColor: "#6366f1" }}
        >
          <Plus className="w-4 h-4" />
          New
        </button>
      </div>

      <div className="px-5 md:px-10 grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* ── Occurrences by cycle ── */}
        <section className="lg:col-span-3 space-y-4" aria-label="Payments by pay cycle">
          <div className="flex p-1 bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10" role="tablist">
            {["Last cycle", "This cycle", "Next cycle"].map((label, i) => (
              <button
                key={label}
                role="tab"
                aria-selected={cycleIndex === i}
                onClick={() => setCycleIndex(i)}
                className={cn(
                  "flex-1 h-9 rounded-xl text-[13px] font-semibold transition-colors",
                  cycleIndex === i ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-baseline justify-between gap-3 px-1">
            <p className="text-[13px] font-semibold text-muted-foreground">{cycle.label}</p>
            <p className="text-[13px] text-muted-foreground">
              <span className="font-bold text-foreground font-mono">{formatCurrency(totals.paid)}</span> paid ·{" "}
              <span className="font-bold text-foreground font-mono">{formatCurrency(totals.due)}</span> still due
            </p>
          </div>

          {cycle.occurrences.length === 0 ? (
            <div className={cn(cardClass, "p-8 text-center")}>
              <CalendarClock className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
              <p className="text-[14px] font-semibold">Nothing scheduled in this cycle</p>
              <p className="text-[13px] text-muted-foreground mt-1">Add a debit order or subscription to see it here.</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {cycle.occurrences.map((o) => (
                <OccurrenceItem key={o.id} occurrence={o} today={view.today} pending={pending} run={run} />
              ))}
            </ul>
          )}
        </section>

        {/* ── Schedules ── */}
        <section className="lg:col-span-2 space-y-3" aria-label="Your schedules">
          <h2 className="text-[17px] font-bold px-1">Your schedules</h2>
          {view.schedules.length === 0 && (
            <p className="text-[13px] text-muted-foreground px-1">None yet. Use “New” to add one.</p>
          )}
          {[...activeSchedules, ...inactiveSchedules].map((s) => (
            <ScheduleItem
              key={s.id}
              schedule={s}
              today={view.today}
              accountName={[accountName(s.account_id), targetName(s)].filter(Boolean).join(" ") || null}
              category={categories.find((c) => c.id === s.category_id) ?? null}
              pending={pending}
              run={run}
              onEdit={() => setForm({ mode: "edit", schedule: s })}
            />
          ))}
        </section>
      </div>

      {form && (
        <ScheduleForm
          key={form.mode === "edit" ? form.schedule.id : "new"}
          initial={form.mode === "edit" ? form.schedule : undefined}
          today={view.today}
          categories={categories}
          accounts={accounts}
          pots={pots}
          pending={pending}
          onCancel={() => setForm(null)}
          onSubmit={(input, fromDate) =>
            form.mode === "edit"
              ? run(() => updateSchedule(form.schedule.id, input, fromDate), "Schedule updated.", () => setForm(null))
              : run(() => createSchedule(input), "Schedule added.", () => setForm(null))
          }
        />
      )}

      <BottomNav className="lg:hidden" />
    </PageTransition>
  );
}

// ─── One occurrence ───────────────────────────────────────────

function OccurrenceItem({
  occurrence: o,
  today,
  pending,
  run,
}: {
  occurrence: Occurrence;
  today: string;
  pending: boolean;
  run: (action: () => Promise<Result>, success: string, after?: () => void) => void;
}) {
  const [editing, setEditing] = useState<null | "pay" | "edit">(null);
  const [amount, setAmount] = useState(String(o.actual_amount ?? o.expected_amount));
  const [dueDate, setDueDate] = useState(o.due_date);

  const days = diffDays(today, o.due_date);
  const amountShown = o.status === "done" ? (o.actual_amount ?? o.expected_amount) : o.expected_amount;

  let status: { label: string; className: string };
  const incoming = o.direction === "in";
  const moving = o.direction === "transfer";
  if (o.status === "done") status = { label: incoming ? "Received" : moving ? "Moved" : "Paid", className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" };
  else if (o.status === "skipped") status = { label: "Skipped", className: "bg-muted text-muted-foreground" };
  else if (days < 0) status = { label: `${-days}d overdue`, className: "bg-rose-500/10 text-rose-600 dark:text-rose-400" };
  else if (days === 0) status = { label: "Due today", className: "bg-amber-500/10 text-amber-600 dark:text-amber-400" };
  else status = { label: o.auto_confirm ? `Auto in ${days}d` : `Due in ${days}d`, className: "bg-primary/10 text-primary" };

  return (
    <li className={cn(cardClass, "p-3 sm:p-4", o.status === "skipped" && "opacity-60")}>
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-violet-500/10 flex flex-col items-center justify-center flex-shrink-0">
          <span className="text-violet-600 dark:text-violet-400 text-[14px] font-black leading-none">{Number(o.due_date.slice(8))}</span>
          <span className="text-violet-600/70 dark:text-violet-400/70 text-[9px] font-bold uppercase">{shortDate(o.due_date).split(" ")[1]}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold truncate flex items-center gap-1.5">
            {o.name}
            {o.auto_confirm && <Zap className="h-3 w-3 text-amber-500 flex-shrink-0" aria-label="Paid automatically" />}
          </p>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            <span className={cn("text-[11px] font-bold px-1.5 py-0.5 rounded-md", status.className)}>{status.label}</span>
            {o.categories && <span className="text-[11px] text-muted-foreground">{o.categories.name}</span>}
            {o.is_override && <span className="text-[11px] text-muted-foreground">· edited</span>}
            {o.due_date !== o.scheduled_date && <span className="text-[11px] text-muted-foreground">· moved from {shortDate(o.scheduled_date)}</span>}
          </div>
        </div>
        <p className={cn("text-[14px] font-bold font-mono flex-shrink-0", o.status === "skipped" && "line-through", incoming && "text-emerald-600 dark:text-emerald-400")}>
          {incoming ? "+" : ""}
          {o.amount_is_estimate && o.status !== "done" ? "~" : ""}
          {formatCurrency(amountShown)}
        </p>
      </div>

      {/* Actions */}
      {editing === null && (
        <div className="flex flex-wrap gap-1.5 mt-3 pl-14">
          {o.status === "upcoming" && (
            <>
              <ActionButton icon={Check} label={incoming ? "Mark received" : moving ? "Mark moved" : "Mark paid"} onClick={() => setEditing("pay")} disabled={pending} primary />
              <ActionButton icon={Pencil} label="Change this one" onClick={() => setEditing("edit")} disabled={pending} />
              <ActionButton icon={CircleSlash} label="Skip" onClick={() => run(() => skipOccurrence(o.id), `${o.name} skipped.`)} disabled={pending} />
            </>
          )}
          {o.status === "done" && (
            <>
              <ActionButton icon={Pencil} label="Edit amount" onClick={() => setEditing("edit")} disabled={pending} />
              {!(o.auto_confirm && o.due_date <= today) && (
                <ActionButton icon={RotateCcw} label="Undo" onClick={() => run(() => reopenOccurrence(o.id), incoming ? "Marked as not received." : "Marked as not paid.")} disabled={pending} />
              )}
              <ActionButton icon={CircleSlash} label="Didn't happen" onClick={() => run(() => skipOccurrence(o.id), `${o.name} skipped and its ${incoming ? "income" : moving ? "transfer" : "transaction"} removed.`)} disabled={pending} />
            </>
          )}
          {o.status === "skipped" && !(o.auto_confirm && o.due_date <= today) && (
            <ActionButton icon={RotateCcw} label="Undo skip" onClick={() => run(() => reopenOccurrence(o.id), "Back on the schedule.")} disabled={pending} />
          )}
        </div>
      )}

      {editing !== null && (
        <form
          className="mt-3 pl-14 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (editing === "pay") {
              run(() => completeOccurrence(o.id, amount), `${o.name} marked as ${incoming ? "received" : moving ? "moved" : "paid"}.`, () => setEditing(null));
            } else {
              const patch = o.status === "done" ? { amount } : { amount, dueDate };
              run(() => editOccurrence(o.id, patch), "Updated.", () => setEditing(null));
            }
          }}
        >
          <label className="space-y-1">
            <span className={labelClass}>{editing === "pay" ? (incoming ? "Amount received (net)" : "Amount paid") : "Amount"}</span>
            <input className={cn(inputClass, "w-32")} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </label>
          {editing === "edit" && o.status === "upcoming" && (
            <label className="space-y-1">
              <span className={labelClass}>Date</span>
              <input type="date" className={cn(inputClass, "w-40")} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </label>
          )}
          <button type="submit" disabled={pending} className="flex items-center gap-1.5 h-11 px-4 rounded-xl gradient-primary text-white text-[13px] font-bold disabled:opacity-50">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save
          </button>
          <button type="button" onClick={() => setEditing(null)} className="h-11 px-3 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50">
            Cancel
          </button>
        </form>
      )}
    </li>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  primary,
}: {
  icon: typeof Check;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border transition-colors disabled:opacity-50",
        primary
          ? "border-primary bg-primary text-white hover:opacity-90"
          : "border-border/60 dark:border-white/10 text-muted-foreground hover:text-foreground hover:border-primary/40"
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

// ─── One schedule ─────────────────────────────────────────────

function ScheduleItem({
  schedule: s,
  today,
  accountName,
  category,
  pending,
  run,
  onEdit,
}: {
  schedule: Schedule;
  today: string;
  accountName: string | null;
  category: Category | null;
  pending: boolean;
  run: (action: () => Promise<Result>, success: string, after?: () => void) => void;
  onEdit: () => void;
}) {
  const [mode, setMode] = useState<null | "end" | "delete">(null);
  const [endDate, setEndDate] = useState(today);
  const ended = !!s.end_date && s.end_date < today;
  const state = ended ? `Ended ${shortDate(s.end_date!)}` : !s.is_active ? "Paused" : s.end_date ? `Ends ${shortDate(s.end_date)}` : null;

  return (
    <div className={cn(cardClass, "p-4", (!s.is_active || ended) && "opacity-70")}>
      <div className="flex items-start gap-3">
        <CategoryIcon name={category?.name} color={category?.color ?? "#8b5cf6"} size="md" />
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold truncate">{s.name}</p>
          <p className="text-[12px] text-muted-foreground">
            {describeRule(ruleOf(s))} · {kindLabel(s)}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {[accountName, s.auto_confirm ? "confirms automatically" : "tick off by hand", s.amount_is_estimate ? "estimate" : null, state]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <p className={cn("text-[14px] font-bold font-mono flex-shrink-0", s.direction === "in" && "text-emerald-600 dark:text-emerald-400")}>
          {s.direction === "in" ? "+" : ""}
          {s.amount_is_estimate ? "~" : ""}
          {formatCurrency(s.amount)}
        </p>
      </div>

      {mode === null && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          <ActionButton icon={Pencil} label="Edit" onClick={onEdit} disabled={pending} />
          {!ended &&
            (s.is_active ? (
              <ActionButton icon={Pause} label="Pause" onClick={() => run(() => setScheduleActive(s.id, false), `${s.name} paused.`)} disabled={pending} />
            ) : (
              <ActionButton icon={Play} label="Resume" onClick={() => run(() => setScheduleActive(s.id, true), `${s.name} resumed.`)} disabled={pending} />
            ))}
          {!ended && <ActionButton icon={Square} label="End" onClick={() => setMode("end")} disabled={pending} />}
          <ActionButton icon={Trash2} label="Delete" onClick={() => setMode("delete")} disabled={pending} />
        </div>
      )}

      {mode === "end" && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => endSchedule(s.id, endDate), `${s.name} will end on ${shortDate(endDate)}.`, () => setMode(null));
          }}
        >
          <label className="space-y-1">
            <span className={labelClass}>Last payment on or before</span>
            <input type="date" className={cn(inputClass, "w-44")} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <button type="submit" disabled={pending} className="h-11 px-4 rounded-xl gradient-primary text-white text-[13px] font-bold disabled:opacity-50">End</button>
          <button type="button" onClick={() => setMode(null)} className="h-11 px-3 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50">Cancel</button>
        </form>
      )}

      {mode === "delete" && (
        <div className="mt-3 rounded-xl bg-rose-500/10 p-3 space-y-2">
          <p className="text-[13px] font-medium text-foreground">
            Delete {s.name}? Upcoming entries are removed. Ones already confirmed stay as normal {s.direction === "in" ? "income" : "transactions"}.
            To keep its history in the schedule, use End instead.
          </p>
          <div className="flex gap-2">
            <button onClick={() => run(() => deleteSchedule(s.id), `${s.name} deleted.`, () => setMode(null))} disabled={pending} className="h-9 px-4 rounded-xl bg-rose-500 text-white text-[13px] font-bold disabled:opacity-50">Delete</button>
            <button onClick={() => setMode(null)} className="h-9 px-3 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-white/50">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Create / edit form ───────────────────────────────────────

function ScheduleForm({
  initial,
  today,
  categories,
  accounts,
  pots,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: Schedule;
  today: string;
  categories: Category[];
  accounts: Account[];
  pots: PotOption[];
  pending: boolean;
  onSubmit: (input: ScheduleInput, fromDate: string) => void;
  onCancel: () => void;
}) {
  const openAccounts = accounts.filter((a) => !a.is_archived || a.id === initial?.account_id);
  const [direction, setDirection] = useState<"in" | "out" | "transfer">(initial?.direction ?? "out");
  const [target, setTarget] = useState<"pot" | "account">(initial?.direction === "transfer" && !initial.pot_id ? "account" : "pot");
  const [potId, setPotId] = useState(initial?.pot_id ?? pots[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(initial?.to_account_id ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [kind, setKind] = useState<ScheduleKind>(initial?.kind ?? "debit_order");
  const [frequency, setFrequency] = useState<ScheduleFrequency>(initial?.frequency ?? "monthly");
  const [dayOfMonth, setDayOfMonth] = useState(String(initial?.day_of_month ?? 1));
  const [onPayday, setOnPayday] = useState(initial?.on_payday ?? false);
  const [month, setMonth] = useState(String(initial?.month ?? 1));
  const [weekday, setWeekday] = useState(String(initial?.weekday ?? 1));
  const [startDate, setStartDate] = useState(initial?.start_date ?? today);
  const [endDate, setEndDate] = useState(initial?.end_date ?? "");
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  const [accountId, setAccountId] = useState(
    initial?.account_id ?? openAccounts.find((a) => a.is_default)?.id ?? ""
  );
  const [autoConfirm, setAutoConfirm] = useState(initial?.auto_confirm ?? true);
  const [estimate, setEstimate] = useState(initial?.amount_is_estimate ?? false);
  const [fromDate, setFromDate] = useState(today);

  const usesDay = (frequency === "monthly" || frequency === "annual") && !onPayday;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="schedule-form-title">
      <form
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#1a1a2e] rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(
            {
              direction,
              name,
              amount,
              // Transfers: the kind follows the target (pot type, or a repayment between accounts).
              kind:
                direction === "transfer"
                  ? target === "account"
                    ? "scheduled_payment"
                    : INVESTMENT_POT_TYPES.includes(pots.find((p) => p.id === potId)?.type ?? "")
                      ? "investment_contribution"
                      : "savings_contribution"
                  : kind,
              potId: direction === "transfer" && target === "pot" ? potId || null : null,
              toAccountId: direction === "transfer" && target === "account" ? toAccountId || null : null,
              frequency,
              dayOfMonth: usesDay ? Number(dayOfMonth) : null,
              onPayday: frequency === "monthly" || frequency === "annual" ? onPayday : false,
              month: frequency === "annual" ? Number(month) : null,
              weekday: frequency === "weekly" ? Number(weekday) : null,
              startDate,
              endDate: endDate || null,
              categoryId: categoryId || null,
              accountId: accountId || null,
              autoConfirm,
              amountIsEstimate: estimate,
            },
            fromDate
          );
        }}
      >
        <div className="flex items-center justify-between">
          <h2 id="schedule-form-title" className="text-[18px] font-bold">{initial ? `Edit ${initial.name}` : "New schedule"}</h2>
          <button type="button" onClick={onCancel} aria-label="Close" className="p-2 rounded-full hover:bg-muted/50">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {!initial && (
            <div className="col-span-2 flex p-1 bg-muted/40 dark:bg-white/5 rounded-xl" role="radiogroup" aria-label="Direction">
              {(["out", "in", "transfer"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={direction === d}
                  onClick={() => {
                    setDirection(d);
                    if (d === "in") {
                      setKind("salary");
                      setOnPayday(true);
                      setAutoConfirm(false);
                    } else if (d === "transfer") {
                      setOnPayday(false);
                      setAutoConfirm(true);
                    } else {
                      setKind("debit_order");
                      setOnPayday(false);
                      setAutoConfirm(true);
                    }
                  }}
                  className={cn(
                    "flex-1 h-9 rounded-lg text-[13px] font-semibold transition-colors",
                    direction === d ? "bg-white dark:bg-[#1a1a2e] shadow-sm text-foreground" : "text-muted-foreground"
                  )}
                >
                  {d === "out" ? "Money out" : d === "in" ? "Money in" : "Save / move"}
                </button>
              ))}
            </div>
          )}
          <label className="space-y-1 col-span-2">
            <span className={labelClass}>Name</span>
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder={direction === "in" ? "e.g. Salary – Acme Ltd" : direction === "transfer" ? "e.g. Monthly TFSA top-up, Credit card repayment" : "e.g. Rent, Netflix, Vodacom contract"} maxLength={60} required autoFocus />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>{direction === "in" ? "Net amount (ZAR)" : "Amount (ZAR)"}</span>
            <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" required />
          </label>
          {direction === "transfer" ? (
            <label className="space-y-1">
              <span className={labelClass}>Where to</span>
              <select className={inputClass} value={target} onChange={(e) => setTarget(e.target.value as "pot" | "account")}>
                <option value="pot">Into a savings / investment pot</option>
                <option value="account">To another account (e.g. card)</option>
              </select>
            </label>
          ) : (
            <label className="space-y-1">
              <span className={labelClass}>Type</span>
              <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as ScheduleKind)}>
                {Object.entries(direction === "in" ? IN_KIND_LABELS : OUT_KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
          {direction === "transfer" && target === "pot" && (
            <label className="space-y-1 col-span-2">
              <span className={labelClass}>Pot</span>
              {pots.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">Create a pot on the Savings page first.</p>
              ) : (
                <select className={inputClass} value={potId} onChange={(e) => setPotId(e.target.value)}>
                  {pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
            </label>
          )}
          {direction === "transfer" && target === "account" && (
            <label className="space-y-1 col-span-2">
              <span className={labelClass}>To account</span>
              <select className={inputClass} value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                <option value="" disabled>Choose an account</option>
                {openAccounts.filter((a) => a.id !== accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}

          <label className="space-y-1">
            <span className={labelClass}>Repeats</span>
            <select className={inputClass} value={frequency} onChange={(e) => setFrequency(e.target.value as ScheduleFrequency)}>
              <option value="monthly">Monthly</option>
              <option value="annual">Yearly</option>
              <option value="weekly">Weekly</option>
              <option value="once">Once</option>
            </select>
          </label>

          {frequency === "annual" && (
            <label className="space-y-1">
              <span className={labelClass}>Month</span>
              <select className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
          )}
          {frequency === "weekly" && (
            <label className="space-y-1">
              <span className={labelClass}>Day</span>
              <select className={inputClass} value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            </label>
          )}
          {(frequency === "monthly" || frequency === "annual") && (
            <label className="space-y-1">
              <span className={labelClass}>Day of month</span>
              <input type="number" min={1} max={31} className={inputClass} value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} disabled={onPayday} />
            </label>
          )}
          {(frequency === "monthly" || frequency === "annual") && (
            <div className="col-span-2 flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium">Goes off on payday instead</span>
              <Switch checked={onPayday} onCheckedChange={setOnPayday} aria-label="Goes off on payday" />
            </div>
          )}

          <label className="space-y-1">
            <span className={labelClass}>{frequency === "once" ? "Date" : "Starts"}</span>
            <input type="date" className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </label>
          {frequency !== "once" && (
            <label className="space-y-1">
              <span className={labelClass}>Ends (optional)</span>
              <input type="date" className={inputClass} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          )}

          {direction !== "transfer" && <label className="space-y-1">
            <span className={labelClass}>Category</span>
            <select className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">None</option>
              {categories
                .filter((c) => (!c.is_archived && c.kind !== "income") || c.id === initial?.category_id)
                .map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>}
          <label className="space-y-1">
            <span className={labelClass}>{direction === "in" ? "Paid into" : direction === "transfer" ? "From account" : "Paid from"}</span>
            <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {openAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>

          <div className="col-span-2 flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium">
              {direction === "in" ? "Mark as received automatically on the date" : direction === "transfer" ? "Mark as moved automatically on the date" : "Mark as paid automatically on the due date"}
              <span className="block text-[12px] text-muted-foreground font-normal">
                {direction === "in" ? "Off: you confirm it (and can enter the payslip) when it lands" : "Off: it waits for you to tick it off"}
              </span>
            </span>
            <Switch checked={autoConfirm} onCheckedChange={setAutoConfirm} aria-label="Mark as paid automatically" />
          </div>
          <div className="col-span-2 flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium">
              The amount varies (an estimate)
              <span className="block text-[12px] text-muted-foreground font-normal">e.g. electricity. You can enter the real amount when it&apos;s paid.</span>
            </span>
            <Switch checked={estimate} onCheckedChange={setEstimate} aria-label="Amount is an estimate" />
          </div>

          {initial && (
            <label className="space-y-1 col-span-2 rounded-xl bg-primary/5 border border-primary/20 p-3">
              <span className={labelClass}>Apply the change to payments from</span>
              <input type="date" className={inputClass} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <span className="block text-[12px] text-muted-foreground">
                Earlier, paid, skipped and individually changed payments are left as they are.
              </span>
            </label>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="h-11 px-4 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50">Cancel</button>
          <button type="submit" disabled={pending} className="flex items-center gap-2 h-11 px-5 rounded-xl gradient-primary text-white text-[13px] font-bold disabled:opacity-50">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {initial ? "Save changes" : "Add schedule"}
          </button>
        </div>
      </form>
    </div>
  );
}

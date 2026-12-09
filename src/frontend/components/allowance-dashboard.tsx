"use client";

import { format, parseISO } from "date-fns";
import { formatCurrency } from "@/backend/lib/utils";
import { CategoryBadge } from "@/frontend/components/category-badge";
import { CategoryIcon } from "@/frontend/components/category-icon";
import { AnimatedCounter } from "@/frontend/components/animated-counter";
import type { AllowanceDashboardData, Occurrence } from "@/backend/lib/types/database.types";
import { CalendarDays, TrendingDown, ShieldCheck, Wallet, ArrowRight, Gift, BadgeCheck, PiggyBank, Check, CircleSlash, Loader2 } from "lucide-react";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { completeOccurrence, skipOccurrence } from "@/backend/actions/schedules";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import Link from "next/link";
import { cn } from "@/backend/lib/utils";
import { diffDays, todayISO } from "@/backend/lib/cycle";

interface Props {
  data: AllowanceDashboardData;
}

/** The main dashboard when budgeting is on (spec §7.2). */
export function HomeDashboard({ data }: Props) {
  const {
    safeToSpend,
    perDay,
    incomeExpected,
    unallocatedWindfall,
    incomeToConfirm,
    baseline,
    obligations,
    saved,
    variableSpend,
    cycleStart,
    cycleEnd,
    daysLeft,
    recentTxns,
    upcoming,
    envelopes,
    pots,
    billing,
  } = data;

  // Runway percentage: how much of spendable budget has been used
  const spendable = Math.max(baseline - obligations - saved, 0);
  const spendPct = spendable > 0 ? Math.min((variableSpend / spendable) * 100, 100) : 100;
  const isNegative = safeToSpend < 0;

  // Color coding for the runway bar
  const runwayColor =
    spendPct >= 85
      ? "from-rose-500 to-red-600"
      : spendPct >= 60
      ? "from-amber-400 to-orange-500"
      : "from-emerald-400 to-green-500";

  const today = todayISO();
  const cycleEndDate = parseISO(cycleEnd);
  const cycleStartDate = parseISO(cycleStart);

  const cycleLabel = `${format(cycleStartDate, "dd MMM")} → ${format(cycleEndDate, "dd MMM")}`;

  return (
    <div className="px-4 sm:px-6 md:px-10 space-y-5">
      
      {/* Cycle label */}
      <div className="flex items-center gap-2 text-muted-foreground text-[13px] font-semibold">
        <CalendarDays className="w-4 h-4" />
        <span>
          Pay cycle: {cycleLabel} · {daysLeft} day{daysLeft !== 1 ? "s" : ""} to payday
        </span>
      </div>

      {/* ── Hero: Safe to Spend ─────────────────────────────── */}
      <div
        className={cn(
          "relative overflow-hidden rounded-[2rem] p-6 sm:p-8 shadow-lg",
          isNegative
            ? "bg-gradient-to-br from-rose-500 to-red-600"
            : "bg-gradient-to-br from-emerald-500 to-green-600"
        )}
      >
        {/* Decorative blobs */}
        <div className="absolute top-0 right-0 w-40 h-40 rounded-full opacity-10 bg-white translate-x-10 -translate-y-10" />
        <div className="absolute bottom-0 left-0 w-28 h-28 rounded-full opacity-10 bg-white -translate-x-8 translate-y-8" />

        <p className="text-white/70 text-[13px] font-semibold mb-2">
          Safe to spend
        </p>
        <p className="text-white text-[42px] sm:text-[52px] font-black tracking-tight leading-none">
          <AnimatedCounter
            value={Math.abs(safeToSpend)}
            prefix={isNegative ? "-R" : "R"}
            prefixClassName="text-[24px] text-white/80 font-bold pr-1"
          />
        </p>
        <p className="text-white/60 text-[13px] font-medium mt-1">
          {isNegative
            ? "You've exceeded your budget this cycle"
            : `about ${formatCurrency(perDay)} a day for ${daysLeft} day${daysLeft !== 1 ? "s" : ""}`}
        </p>
        {incomeExpected > 0 && (
          <p className="text-white/70 text-[12px] font-semibold mt-2">
            + {formatCurrency(incomeExpected)} expected, not counted until it lands
          </p>
        )}

        {/* Runway bar */}
        <div className="mt-5">
          <div className="flex justify-between text-white/60 text-[11px] font-semibold mb-1.5">
            <span>Spent {spendPct.toFixed(0)}%</span>
            <span>{formatCurrency(variableSpend)} of {formatCurrency(spendable)}</span>
          </div>
          <div className="h-2 rounded-full bg-white/20 overflow-hidden">
            <div
              className={cn("h-full rounded-full bg-gradient-to-r transition-[width] duration-700 ease-[cubic-bezier(0.23,1,0.32,1)]", runwayColor)}
              style={{ width: `${spendPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* ── Prompts ─────────────────────────────────────────── */}
      {incomeToConfirm.length > 0 && (
        <Link
          href="/income"
          className="flex items-center gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 hover:bg-emerald-500/15 transition-colors"
        >
          <BadgeCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-foreground truncate">
              {incomeToConfirm.length === 1 ? `${incomeToConfirm[0].name} is due` : `${incomeToConfirm.length} payments due in`}
            </p>
            <p className="text-[12px] text-muted-foreground">Confirm it to count it in Safe to Spend</p>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
        </Link>
      )}
      {unallocatedWindfall > 0 && (
        <Link
          href="/income"
          className="flex items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 hover:bg-amber-400/15 transition-colors"
        >
          <Gift className="h-5 w-5 text-amber-500 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-foreground">{formatCurrency(unallocatedWindfall)} bonus not yet given a job</p>
            <p className="text-[12px] text-muted-foreground">Decide how much to spend and how much to keep aside</p>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
        </Link>
      )}

      {/* ── Stats Row ───────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Income", value: baseline, icon: TrendingDown, colorClass: "text-emerald-500", bgClass: "bg-emerald-500/10" },
          { label: "Fixed Costs", value: obligations, icon: ShieldCheck, colorClass: "text-violet-500", bgClass: "bg-violet-500/10" },
          { label: "Saved", value: saved, icon: PiggyBank, colorClass: "text-sky-500", bgClass: "bg-sky-500/10" },
          { label: "Variable", value: variableSpend, icon: Wallet, colorClass: "text-amber-500", bgClass: "bg-amber-500/10" },
        ].map(({ label, value, icon: Icon, colorClass, bgClass }) => (
          <div key={label} className="bg-white dark:bg-[#1a1a2e] p-3 sm:p-4 rounded-2xl border border-border/40 dark:border-white/10 shadow-sm">
            <div className={cn("w-8 h-8 rounded-xl flex items-center justify-center mb-2", bgClass)}>
              <Icon className={cn("w-4 h-4", colorClass)} />
            </div>
            <p className="text-muted-foreground text-[10px] font-medium mb-1">{label}</p>
            <p className="text-foreground text-[15px] sm:text-[18px] font-bold leading-none font-mono">
              R{(value / 1000).toFixed(1)}k
            </p>
          </div>
        ))}
      </div>

      {/* ── Complex grid ─────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

        {/* Due before payday */}
        <div className="lg:col-span-1 bg-white dark:bg-[#1a1a2e] rounded-[2rem] p-5 border border-border/40 dark:border-white/10 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-[15px] font-bold">Due before payday</h2>
            <Link href="/schedule" className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/30 dark:bg-white/10 rounded-full text-[12px] font-semibold hover:bg-muted/50 transition-[background-color,transform] duration-150 active:scale-[0.97]">
              Schedule <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <p className="text-muted-foreground text-[13px] py-2">Nothing else due this cycle.</p>
          ) : (
            <div className="space-y-3">
              {upcoming.map((occ) => (
                <DueItem key={occ.id} occurrence={occ} today={today} />
              ))}
            </div>
          )}
        </div>

        {/* Recent Transactions */}
        <div className="lg:col-span-2 bg-white dark:bg-[#1a1a2e] px-4 sm:px-6 py-5 rounded-[2rem] border border-border/40 dark:border-white/10 shadow-sm">
          <div className="flex justify-between items-center mb-5">
            <h2 className="text-[15px] font-bold">Recent transactions</h2>
            <Link href="/expenses" className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/30 dark:bg-white/10 rounded-full text-sm font-semibold hover:bg-muted/50 transition-[background-color,transform] duration-150 active:scale-[0.97]">
              See all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {recentTxns.length === 0 ? (
            <p className="text-muted-foreground text-[13px] text-center py-6">No transactions this cycle yet.</p>
          ) : (
            <div className="space-y-1">
              {recentTxns.slice(0, 7).map((txn) => {
                const category = txn.categories;
                const dateLabel = format(parseISO(txn.date.split("T")[0]), "dd MMM");
                return (
                  <div key={txn.id} className="flex items-center gap-3 py-3 border-b border-border/20 dark:border-white/5 last:border-0">
                    <CategoryIcon name={category?.name} color={category?.color} size="md" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-bold text-foreground truncate">{txn.description}</p>
                      {category && <CategoryBadge name={category.name} color={category.color} size="sm" variant="soft" className="shadow-none mt-0.5" />}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-[14px] font-bold font-mono">R {txn.amount.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{dateLabel}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── Budgets · Savings · Parent billing ─────────────── */}
      {(envelopes.length > 0 || pots || billing) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className={cardClass}>
            <CardHeader title="Budgets" href="/budgets" />
            {envelopes.length === 0 ? (
              <p className="text-muted-foreground text-[13px]">
                No budgets yet. <Link href="/budgets" className="font-semibold text-primary hover:underline">Set some</Link> to see how each category is going.
              </p>
            ) : (
              <ul className="space-y-3">
                {envelopes.map((e) => {
                  const pct = e.budget > 0 ? Math.min(100, (e.spent / e.budget) * 100) : 100;
                  return (
                    <li key={e.categoryId}>
                      <div className="flex justify-between text-[13px] mb-1">
                        <span className="font-semibold truncate">{e.name}</span>
                        <span className={cn("font-mono font-semibold", STATUS_TEXT[e.status])}>
                          {e.left >= 0 ? `${formatCurrency(e.left)} left` : `${formatCurrency(-e.left)} over`}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden" role="progressbar" aria-label={`${e.name}: ${Math.round(pct)}% of budget spent`} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
                        <div className={cn("h-full rounded-full", STATUS_BAR[e.status])} style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {pots && (
            <div className={cardClass}>
              <CardHeader title="Savings" href="/pots" />
              <p className="text-[12px] text-muted-foreground mb-3">
                {saved >= 0 ? `${formatCurrency(saved)} set aside this cycle` : `${formatCurrency(-saved)} taken out this cycle`}
              </p>
              {pots.length === 0 ? (
                <p className="text-muted-foreground text-[13px]">
                  No pots yet. <Link href="/pots" className="font-semibold text-primary hover:underline">Create one</Link>.
                </p>
              ) : (
                <ul className="space-y-3">
                  {pots.slice(0, 4).map((p) => (
                    <li key={p.id}>
                      <div className="flex justify-between text-[13px] mb-1">
                        <span className="font-semibold truncate">{p.name}</span>
                        <span className="font-mono font-semibold">{formatCurrency(p.value)}</span>
                      </div>
                      {p.goalPct !== null && (
                        <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden" role="progressbar" aria-label={`${p.name}: ${p.goalPct}% of goal`} aria-valuenow={p.goalPct} aria-valuemin={0} aria-valuemax={100}>
                          <div className="h-full rounded-full bg-sky-500" style={{ width: `${p.goalPct}%` }} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {billing && (
            <div className={cardClass}>
              <CardHeader title="Parent billing" href="/invoices" />
              <dl className="space-y-3">
                <div>
                  <dt className="text-[12px] text-muted-foreground">Billable, not on a statement yet</dt>
                  <dd className="text-[18px] font-bold font-mono">{formatCurrency(billing.pendingTotal)}</dd>
                  <dd className="text-[12px] text-muted-foreground">{billing.pendingCount} expense{billing.pendingCount !== 1 ? "s" : ""}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-muted-foreground">On statements, waiting to be paid</dt>
                  <dd className="text-[18px] font-bold font-mono">{formatCurrency(billing.openTotal)}</dd>
                  <dd className="text-[12px] text-muted-foreground">{billing.openCount} expense{billing.openCount !== 1 ? "s" : ""}</dd>
                </div>
              </dl>
              {billing.pendingCount > 0 && (
                <Link href="/invoices/new" className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">
                  Create a statement <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-[2rem] p-5 border border-border/40 dark:border-white/10 shadow-sm";
const STATUS_TEXT = {
  ok: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  over: "text-rose-600 dark:text-rose-400",
} as const;
const STATUS_BAR = { ok: "bg-emerald-500", warn: "bg-amber-500", over: "bg-rose-500" } as const;

function CardHeader({ title, href }: { title: string; href: string }) {
  return (
    <div className="flex justify-between items-center mb-4">
      <h2 className="text-[15px] font-bold">{title}</h2>
      <Link href={href} className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/30 dark:bg-white/10 rounded-full text-[12px] font-semibold hover:bg-muted/50 transition-[background-color,transform] duration-150 active:scale-[0.97]">
        Open <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}

/** One payment due before payday, with tick-off buttons. */
function DueItem({ occurrence: occ, today }: { occurrence: Occurrence; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const daysUntil = diffDays(today, occ.due_date);
  const when =
    daysUntil < 0 ? `${-daysUntil} day${daysUntil !== -1 ? "s" : ""} overdue`
    : daysUntil === 0 ? "today"
    : `in ${daysUntil} day${daysUntil !== 1 ? "s" : ""}`;
  const moving = occ.direction === "transfer";

  const act = (action: () => Promise<{ error?: string }>, success: string) => {
    if (IS_MOCK_MODE) {
      toast.info("[Mock] Connect a database to tick things off.");
      return;
    }
    startTransition(async () => {
      const { error } = await action();
      if (error) toast.error(error);
      else {
        toast.success(success);
        router.refresh();
      }
    });
  };

  return (
    <div className="flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex flex-col items-center justify-center flex-shrink-0">
        <span className="text-violet-600 dark:text-violet-400 text-[12px] font-black leading-none">
          {Number(occ.due_date.slice(8, 10))}
        </span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-bold text-foreground truncate">{occ.name}</p>
        <p className={cn("text-[11px]", daysUntil < 0 ? "text-rose-500 font-semibold" : "text-muted-foreground")}>
          {when}{occ.auto_confirm && daysUntil > 0 ? " · automatic" : ""}
        </p>
      </div>
      <span className="text-[13px] font-bold font-mono text-foreground flex-shrink-0">
        {occ.amount_is_estimate ? "~" : ""}{formatCurrency(occ.expected_amount)}
      </span>
      <div className="flex gap-1 flex-shrink-0">
        <button
          aria-label={`Mark ${occ.name} as ${moving ? "moved" : "paid"}`}
          title={moving ? "Mark moved" : "Mark paid"}
          disabled={pending}
          onClick={() => act(() => completeOccurrence(occ.id), `${occ.name} ${moving ? "moved" : "paid"}.`)}
          className="w-8 h-8 rounded-full border border-border/60 dark:border-white/10 flex items-center justify-center text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/50 disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
        </button>
        <button
          aria-label={`Skip ${occ.name}`}
          title="Skip this one"
          disabled={pending}
          onClick={() => act(() => skipOccurrence(occ.id), `${occ.name} skipped.`)}
          className="w-8 h-8 rounded-full border border-border/60 dark:border-white/10 flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:border-rose-500/50 disabled:opacity-50"
        >
          <CircleSlash className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

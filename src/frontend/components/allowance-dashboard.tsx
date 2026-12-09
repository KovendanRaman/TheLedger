"use client";

import { format, parseISO } from "date-fns";
import { formatCurrency } from "@/backend/lib/utils";
import { CategoryBadge } from "@/frontend/components/category-badge";
import { CategoryIcon } from "@/frontend/components/category-icon";
import { AnimatedCounter } from "@/frontend/components/animated-counter";
import type { AllowanceDashboardData } from "@/backend/lib/types/database.types";
import { CalendarDays, TrendingDown, ShieldCheck, Wallet, ArrowRight, Gift, BadgeCheck, PiggyBank } from "lucide-react";
import Link from "next/link";
import { cn } from "@/backend/lib/utils";
import { diffDays, todayISO } from "@/backend/lib/cycle";

interface Props {
  data: AllowanceDashboardData;
}

export function AllowanceDashboard({ data }: Props) {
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
              {upcoming.map((occ) => {
                const daysUntil = diffDays(today, occ.due_date);
                const when =
                  daysUntil < 0 ? `${-daysUntil} day${daysUntil !== -1 ? "s" : ""} overdue`
                  : daysUntil === 0 ? "today"
                  : `in ${daysUntil} day${daysUntil !== 1 ? "s" : ""}`;
                return (
                  <div key={occ.id} className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex flex-col items-center justify-center flex-shrink-0">
                      <span className="text-violet-600 dark:text-violet-400 text-[12px] font-black leading-none">
                        {Number(occ.due_date.slice(8, 10))}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-bold text-foreground truncate">{occ.name}</p>
                      <p className={cn("text-[11px]", daysUntil < 0 ? "text-rose-500 font-semibold" : "text-muted-foreground")}>{when}</p>
                    </div>
                    <span className="text-[13px] font-bold font-mono text-foreground flex-shrink-0">
                      {occ.amount_is_estimate ? "~" : ""}{formatCurrency(occ.expected_amount)}
                    </span>
                  </div>
                );
              })}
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
    </div>
  );
}

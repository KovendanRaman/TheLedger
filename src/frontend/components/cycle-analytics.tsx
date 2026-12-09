"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { FileDown, Loader2, Table2, BarChart3 } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getCycleAnalytics, type CycleAnalytics, type CyclePeriod } from "@/backend/actions/analytics";
import { getPotsView } from "@/backend/actions/pots";
import { IS_MOCK_MODE, getMockCycleAnalytics, getMockPotsView } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";
import { PageTransition } from "@/frontend/components/page-transition";
import { BottomNav } from "@/frontend/components/bottom-nav";
import { Switch } from "@/frontend/components/ui/switch";
import { useFeatures } from "@/frontend/components/app-mode-provider";
import type { ChartTooltipProps } from "@/frontend/components/chart-tooltip-types";

// Colour roles (dataviz reference palette, slots 1–3; validated light on #fff and
// dark on #1a1a2e). Light-mode orange/aqua are under 3:1, so there is always a
// legend and a table view.
const VIZ_STYLE = `
.viz-root {
  --viz-fixed: #257de0;
  --viz-variable: #f47230;
  --viz-saved: #00b894;
  --viz-line: #191919;
  --viz-grid: #e5e7eb;
  --viz-axis: #6b7280;
  --viz-surface: #ffffff;
}
.dark .viz-root {
  --viz-fixed: #338ced;
  --viz-variable: #e76624;
  --viz-saved: #00a888;
  --viz-line: #efefef;
  --viz-grid: rgba(255,255,255,0.08);
  --viz-axis: #9c9c9c;
  --viz-surface: #1a1a2e;
}`;

const PERIODS: { value: CyclePeriod; label: string }[] = [
  { value: 1, label: "This cycle" },
  { value: 6, label: "6 cycles" },
  { value: 12, label: "12 cycles" },
  { value: "all", label: "All" },
];

const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-3xl border border-border/40 dark:border-white/10 shadow-sm p-5";
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const shortLabel = (start: string) => {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(start.slice(8, 10))} ${months[Number(start.slice(5, 7)) - 1]}`;
};
const rands = (v: number) => (Math.abs(v) >= 1000 ? `R${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `R${Math.round(v)}`);

/** Legend in stack order (bottom → top, then the line). Text stays in text colours. */
function FlowLegend() {
  const items: [string, string, "bar" | "line"][] = [
    ["Fixed", "var(--viz-fixed)", "bar"],
    ["Everyday", "var(--viz-variable)", "bar"],
    ["Saved", "var(--viz-saved)", "bar"],
    ["Income", "var(--viz-line)", "line"],
  ];
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 pt-2 text-[12px] text-muted-foreground">
      {items.map(([label, color, kind]) => (
        <li key={label} className="flex items-center gap-1.5">
          {kind === "bar" ? (
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} />
          ) : (
            <span className="w-4 h-0.5 rounded-full" style={{ backgroundColor: color }} />
          )}
          {label}
        </li>
      ))}
    </ul>
  );
}

function FlowTooltip({ active, payload, label }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white dark:bg-[#1a1a2e] px-4 py-3 rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.12)] border border-border/40 dark:border-white/10 text-[13px]">
      <p className="font-bold text-muted-foreground mb-1.5">Cycle from {label}</p>
      {payload.map((e) => (
        <div key={e.name} className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: e.color }} />
          <span className="flex-1 pr-4 text-foreground">{e.name}</span>
          <span className="font-mono font-bold text-foreground">{formatCurrency(e.value ?? 0)}</span>
        </div>
      ))}
    </div>
  );
}

function SingleTooltip({ active, payload, label, format }: ChartTooltipProps & { format: (v: number) => string }) {
  if (!active || !payload?.length || payload[0].value === undefined || payload[0].value === null) return null;
  return (
    <div className="bg-white dark:bg-[#1a1a2e] px-3 py-2 rounded-xl shadow-lg border border-border/40 dark:border-white/10 text-[13px]">
      <p className="text-muted-foreground">{label}</p>
      <p className="font-mono font-bold text-foreground">{format(payload[0].value)}</p>
    </div>
  );
}

export function CycleAnalytics() {
  const { features } = useFeatures();
  const [period, setPeriod] = useState<CyclePeriod>(6);
  const [data, setData] = useState<CycleAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [asTable, setAsTable] = useState(false);
  const [withAccounts, setWithAccounts] = useState(false);
  const [pdfPending, startPdf] = useTransition();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (IS_MOCK_MODE ? Promise.resolve(getMockCycleAnalytics(period)) : getCycleAnalytics(period))
      .then((d) => !cancelled && setData(d))
      .catch(() => toast.error("Could not load analytics."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [period]);

  const chartRows = (data?.cycles ?? []).map((c) => ({
    label: shortLabel(c.start),
    Fixed: c.fixed,
    Variable: c.variable,
    Saved: Math.max(0, c.saved),
    Income: c.income,
    rate: c.savingsRate === null ? null : Math.round(c.savingsRate * 1000) / 10,
  }));
  const worthRows = (data?.netWorth ?? []).map((n) => ({
    label: shortLabel(n.date),
    value: withAccounts ? n.withAccounts : n.pots,
  }));

  function downloadReport() {
    if (!data) return;
    startPdf(async () => {
      try {
        const potsView = IS_MOCK_MODE ? getMockPotsView() : await getPotsView();
        const { downloadCycleReportPDF } = await import("@/frontend/lib/generate-cycle-pdf");
        await downloadCycleReportPDF(data, potsView.pots.filter((p) => !p.isArchived));
      } catch (err) {
        console.error(err);
        toast.error("Could not create the report.");
      }
    });
  }

  return (
    <PageTransition className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 md:pb-12 text-foreground viz-root">
      <style>{VIZ_STYLE}</style>

      <div className="flex flex-wrap items-end justify-between gap-4 px-5 md:px-10 pt-14 pb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight">Analytics</h1>
          <p className="text-[14px] text-muted-foreground mt-0.5">By pay cycle: where your money went and how much you kept.</p>
        </div>
        <button
          onClick={downloadReport}
          disabled={!data || pdfPending}
          className="flex items-center gap-2 h-10 px-4 rounded-full border border-border/60 dark:border-white/10 bg-white dark:bg-[#1a1a2e] text-[13px] font-semibold hover:border-primary/40 disabled:opacity-50"
        >
          {pdfPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Cycle report (PDF)
        </button>
      </div>

      <div className="px-5 md:px-10 space-y-5">
        {/* Filters: one row above the charts */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex p-1 bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10" role="tablist" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={String(p.value)}
                role="tab"
                aria-selected={period === p.value}
                onClick={() => setPeriod(p.value)}
                className={cn(
                  "h-9 px-4 rounded-xl text-[13px] font-semibold transition-colors",
                  period === p.value ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setAsTable((v) => !v)}
            aria-pressed={asTable}
            className="flex items-center gap-1.5 h-11 px-4 rounded-2xl bg-white dark:bg-[#1a1a2e] border border-border/40 dark:border-white/10 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
          >
            {asTable ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
            {asTable ? "Show charts" : "Show as table"}
          </button>
        </div>

        {loading && !data ? (
          <div className={cn(cardClass, "h-64 flex items-center justify-center")}>
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : data ? (
          <div className={cn("space-y-5 transition-opacity", loading && "opacity-60")}>
            {/* Headline numbers */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                ["Income", formatCurrency(data.totals.income)],
                ["Fixed", formatCurrency(data.totals.fixed)],
                ["Everyday", formatCurrency(data.totals.variable)],
                ["Saved", formatCurrency(data.totals.saved)],
                ["Savings rate", pct(data.totals.savingsRate)],
              ].map(([label, value]) => (
                <div key={label} className={cn(cardClass, "p-4")}>
                  <p className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</p>
                  <p className="text-[18px] sm:text-[20px] font-bold font-mono mt-1">{value}</p>
                </div>
              ))}
            </div>

            {asTable ? (
              <div className={cn(cardClass, "overflow-x-auto")}>
                <table className="w-full text-[13px]">
                  <caption className="text-left text-[15px] font-bold mb-3">Per pay cycle</caption>
                  <thead>
                    <tr className="text-muted-foreground text-left">
                      <th className="py-2 pr-4 font-semibold">Cycle</th>
                      <th className="py-2 pr-4 font-semibold text-right">Income</th>
                      <th className="py-2 pr-4 font-semibold text-right">Fixed</th>
                      <th className="py-2 pr-4 font-semibold text-right">Everyday</th>
                      <th className="py-2 pr-4 font-semibold text-right">Saved</th>
                      <th className="py-2 pr-4 font-semibold text-right">Left</th>
                      <th className="py-2 pr-4 font-semibold text-right">Savings rate</th>
                      <th className="py-2 font-semibold text-right">{withAccounts ? "Net worth" : "Savings value"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/30 dark:divide-white/5 font-mono">
                    {data.cycles.map((c, i) => (
                      <tr key={c.start}>
                        <td className="py-2 pr-4 font-sans">{c.label}</td>
                        <td className="py-2 pr-4 text-right">{formatCurrency(c.income)}</td>
                        <td className="py-2 pr-4 text-right">{formatCurrency(c.fixed)}</td>
                        <td className="py-2 pr-4 text-right">{formatCurrency(c.variable)}</td>
                        <td className="py-2 pr-4 text-right">{formatCurrency(c.saved)}</td>
                        <td className="py-2 pr-4 text-right">{formatCurrency(c.left)}</td>
                        <td className="py-2 pr-4 text-right">{pct(c.savingsRate)}</td>
                        <td className="py-2 text-right">{formatCurrency(withAccounts ? data.netWorth[i].withAccounts : data.netWorth[i].pots)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {/* Money flow */}
                <div className={cn(cardClass, "xl:col-span-2")}>
                  <h2 className="text-[15px] font-bold">Where each cycle&apos;s money went</h2>
                  <p className="text-[12px] text-muted-foreground mb-4">Bars: fixed, everyday and saved. Line: income received.</p>
                  <div className="h-[280px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
                        <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
                        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--viz-axis)", fontSize: 12 }} />
                        <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--viz-axis)", fontSize: 12 }} tickFormatter={rands} width={56} />
                        <Tooltip content={<FlowTooltip />} cursor={{ fill: "var(--viz-grid)" }} />
                        <Legend content={() => <FlowLegend />} />
                        <Bar dataKey="Fixed" stackId="spend" fill="var(--viz-fixed)" stroke="var(--viz-surface)" strokeWidth={2} isAnimationActive={false} />
                        <Bar dataKey="Variable" name="Everyday" stackId="spend" fill="var(--viz-variable)" stroke="var(--viz-surface)" strokeWidth={2} isAnimationActive={false} />
                        <Bar dataKey="Saved" stackId="spend" fill="var(--viz-saved)" stroke="var(--viz-surface)" strokeWidth={2} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                        <Line dataKey="Income" type="monotone" stroke="var(--viz-line)" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "var(--viz-surface)" }} activeDot={{ r: 5 }} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Savings rate */}
                <div className={cardClass}>
                  <h2 className="text-[15px] font-bold">Savings rate</h2>
                  <p className="text-[12px] text-muted-foreground mb-4">Saved ÷ income received. Gaps are cycles with no income yet.</p>
                  <div className="h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
                        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--viz-axis)", fontSize: 12 }} />
                        <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--viz-axis)", fontSize: 12 }} tickFormatter={(v) => `${v}%`} width={44} />
                        <Tooltip content={<SingleTooltip format={(v) => `${v}%`} />} />
                        <Line dataKey="rate" type="monotone" stroke="var(--viz-saved)" strokeWidth={2} connectNulls={false} dot={{ r: 4, strokeWidth: 2, fill: "var(--viz-surface)" }} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Net worth */}
                {features.savings && (
                  <div className={cardClass}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="text-[15px] font-bold">{withAccounts ? "Net worth" : "Savings & investments"}</h2>
                        <p className="text-[12px] text-muted-foreground mb-4">Value at the end of each cycle.</p>
                      </div>
                      <label className="flex items-center gap-2 text-[12px] font-semibold text-muted-foreground">
                        Include accounts
                        <Switch checked={withAccounts} onCheckedChange={setWithAccounts} aria-label="Include account balances" />
                      </label>
                    </div>
                    <div className="h-[200px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={worthRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
                          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--viz-axis)", fontSize: 12 }} />
                          <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--viz-axis)", fontSize: 12 }} tickFormatter={rands} width={56} />
                          <Tooltip content={<SingleTooltip format={(v) => formatCurrency(v)} />} />
                          <Line dataKey="value" type="monotone" stroke="var(--viz-fixed)" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "var(--viz-surface)" }} isAnimationActive={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    {withAccounts && (
                      <p className="text-[11px] text-muted-foreground mt-2">Account balances are only as accurate as the opening balances you entered.</p>
                    )}
                  </div>
                )}

                {/* Categories */}
                <div className={cardClass}>
                  <h2 className="text-[15px] font-bold mb-4">Everyday spending by category</h2>
                  {data.categories.length === 0 ? (
                    <p className="text-[13px] text-muted-foreground">No everyday spending in this period.</p>
                  ) : (
                    <ul className="space-y-3">
                      {data.categories.slice(0, 8).map((c) => {
                        const max = data.categories[0].amount || 1;
                        return (
                          <li key={c.id ?? "none"}>
                            <div className="flex justify-between text-[13px] mb-1">
                              <span className="flex items-center gap-2 font-semibold">
                                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: c.color }} />
                                {c.name}
                              </span>
                              <span className="font-mono">{formatCurrency(c.amount)}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden">
                              <div className="h-full rounded-full" style={{ width: `${(c.amount / max) * 100}%`, backgroundColor: c.color }} />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Budget vs actual */}
                <div className={cardClass}>
                  <h2 className="text-[15px] font-bold mb-4">Budget vs actual</h2>
                  {data.budgets.length === 0 ? (
                    <p className="text-[13px] text-muted-foreground">No budgets in this period.</p>
                  ) : (
                    <ul className="space-y-3">
                      {data.budgets.map((b) => {
                        const ratio = b.budget > 0 ? b.spent / b.budget : 1;
                        return (
                          <li key={b.id} className="text-[13px]">
                            <div className="flex justify-between mb-1">
                              <span className="font-semibold">{b.name}</span>
                              <span className="font-mono">
                                {formatCurrency(b.spent)} <span className="text-muted-foreground">of {formatCurrency(b.budget)}</span>
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden" role="progressbar" aria-label={`${b.name}: ${Math.round(ratio * 100)}% of budget`} aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
                              <div
                                className={cn("h-full rounded-full", ratio > 1 ? "bg-rose-500" : ratio >= 0.8 ? "bg-amber-500" : "bg-emerald-500")}
                                style={{ width: `${Math.min(100, ratio * 100)}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Parent billing */}
                {features.parentBilling && (
                  <div className={cardClass}>
                    <h2 className="text-[15px] font-bold mb-1">Billable per cycle</h2>
                    <p className="text-[12px] text-muted-foreground mb-3">Spending marked to bill to your parents.</p>
                    <ul className="divide-y divide-border/30 dark:divide-white/5 text-[13px]">
                      {data.cycles.map((c) => (
                        <li key={c.start} className="flex justify-between py-2">
                          <span>{c.label}</span>
                          <span className="font-mono font-semibold">{formatCurrency(c.billable)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <BottomNav className="lg:hidden" />
    </PageTransition>
  );
}

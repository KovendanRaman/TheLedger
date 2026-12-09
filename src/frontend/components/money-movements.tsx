"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Loader2, Wallet } from "lucide-react";
import { getMoneyMovements, type ActivityItem } from "@/backend/actions/data";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";

const KIND_FILTERS: { value: "all" | ActivityItem["kind"]; label: string }[] = [
  { value: "all", label: "All" },
  { value: "income", label: "Income" },
  { value: "into_pot", label: "Into pots" },
  { value: "out_of_pot", label: "Out of pots" },
  { value: "transfer", label: "Between accounts" },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const MOCK: ActivityItem[] = [
  { id: "m1", kind: "income", date: "2026-11-25", amount: 23810.55, title: "Salary – Acme Ltd", detail: "Salary", status: "received", href: "/income" },
  { id: "m2", kind: "into_pot", date: "2026-11-25", amount: 1500, title: "Into Emergency fund", detail: "Monthly saving", href: "/pots" },
  { id: "m3", kind: "transfer", date: "2026-11-27", amount: 1250, title: "Current account → Credit card", detail: "Card repayment", href: "/settings" },
  { id: "m4", kind: "out_of_pot", date: "2026-12-02", amount: 500, title: "Out of Emergency fund", detail: "Car service", href: "/pots" },
];

/** Income, pot movements and transfers between accounts: never spending. */
export function MoneyMovements() {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [filter, setFilter] = useState<"all" | ActivityItem["kind"]>("all");

  useEffect(() => {
    (IS_MOCK_MODE ? Promise.resolve(MOCK) : getMoneyMovements()).then(setItems).catch(() => setItems([]));
  }, []);

  if (items === null) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const shown = items.filter((i) => filter === "all" || i.kind === filter);
  const byDay = new Map<string, ActivityItem[]>();
  for (const i of shown) byDay.set(i.date, [...(byDay.get(i.date) ?? []), i]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Show">
        {KIND_FILTERS.map((f) => (
          <button
            key={f.value}
            role="radio"
            aria-checked={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={cn(
              "h-9 px-4 rounded-full text-[13px] font-semibold border transition-colors",
              filter === f.value
                ? "bg-primary text-white border-primary"
                : "bg-white dark:bg-[#1a1a2e] border-border/40 dark:border-white/10 text-muted-foreground hover:text-foreground"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="text-[14px] text-muted-foreground text-center py-12">Nothing here yet.</p>
      ) : (
        [...byDay.entries()].map(([day, list]) => (
          <section key={day}>
            <h2 className="text-[12px] font-bold uppercase tracking-wider text-muted-foreground mb-2 px-1">{dayLabel(day)}</h2>
            <ul className="bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10 divide-y divide-border/30 dark:divide-white/5">
              {list.map((i) => {
                const Icon = i.kind === "income" ? Wallet : i.kind === "into_pot" ? ArrowDownLeft : i.kind === "out_of_pot" ? ArrowUpRight : ArrowLeftRight;
                return (
                  <li key={i.id}>
                    <Link href={i.href} className="flex items-center gap-3 p-4 hover:bg-muted/30 dark:hover:bg-white/5 transition-colors">
                      <span
                        className={cn(
                          "w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0",
                          i.kind === "income" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-sky-500/10 text-sky-600 dark:text-sky-400"
                        )}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-bold truncate">{i.title}</span>
                        <span className="block text-[12px] text-muted-foreground truncate">
                          {i.detail}
                          {i.status === "expected" ? " · expected" : ""}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "text-[14px] font-mono font-bold flex-shrink-0",
                          i.kind === "income" && i.status !== "expected" ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"
                        )}
                      >
                        {i.kind === "income" ? "+" : ""}
                        {formatCurrency(i.amount)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      <p className="text-[12px] text-muted-foreground px-1">Transfers and money moved into savings are never counted as spending.</p>
    </div>
  );
}

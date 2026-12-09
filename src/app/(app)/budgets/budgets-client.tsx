"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, Repeat, Trash2, X,
} from "lucide-react";
import {
  deleteBudget,
  setBudget,
  setBudgetOverride,
  setBudgetRollover,
  type BudgetCycleView,
  type BudgetView,
  type Envelope,
} from "@/backend/actions/budgets";
import {
  createCategory,
  moveCategory,
  setCategoryArchived,
  updateCategory,
} from "@/backend/actions/categories";
import type { Category } from "@/backend/lib/types/database.types";
import { IS_MOCK_MODE } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";
import { CategoryIcon } from "@/frontend/components/category-icon";
import { PageTransition } from "@/frontend/components/page-transition";
import { BottomNav } from "@/frontend/components/bottom-nav";
import { Switch } from "@/frontend/components/ui/switch";

type Result = { error?: string };
type Run = (action: () => Promise<Result>, success: string, after?: () => void) => void;

const cardClass = "bg-white dark:bg-[#1a1a2e] rounded-2xl border border-border/40 dark:border-white/10 shadow-sm";
const inputClass =
  "h-10 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20";
const primaryButton =
  "flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl gradient-primary text-white text-[13px] font-bold disabled:opacity-50";
const ghostButton = "h-10 px-3 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50";
const chipButton =
  "flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border border-border/60 dark:border-white/10 text-muted-foreground hover:text-foreground hover:border-primary/40 disabled:opacity-50";

const STATUS_STYLES = {
  ok: { bar: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400" },
  warn: { bar: "bg-amber-500", text: "text-amber-600 dark:text-amber-400" },
  over: { bar: "bg-rose-500", text: "text-rose-600 dark:text-rose-400" },
} as const;

const PRESET_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ef4444", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#6b7280"];

// ─── Page ─────────────────────────────────────────────────────

export function BudgetsClient({ view }: { view: BudgetView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [cycleIndex, setCycleIndex] = useState(1);

  const run: Run = (action, success, after) => {
    if (IS_MOCK_MODE) {
      toast.info("[Mock] Connect a database to change budgets.");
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

  const cycle = view.cycles[cycleIndex];
  const budgeted = cycle.envelopes.filter((e) => e.inCycle);
  const unbudgeted = cycle.envelopes.filter((e) => !e.inCycle);

  return (
    <PageTransition className="min-h-screen bg-[#F4F5FB] dark:bg-[#0f0f14] pb-32 md:pb-12 text-foreground">
      <div className="px-5 md:px-10 pt-14 pb-6">
        <h1 className="text-[28px] font-bold tracking-tight">Budgets</h1>
        <p className="text-[14px] text-muted-foreground mt-0.5">
          How much you plan to spend per category each pay cycle. Debit orders and other scheduled payments
          are already counted, so budgets are for everyday spending.
        </p>
      </div>

      <div className="px-5 md:px-10 grid grid-cols-1 lg:grid-cols-5 gap-6">
        <section className="lg:col-span-3 space-y-4" aria-label="Budgets for the selected cycle">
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

          <Summary cycle={cycle} />

          <ul className="space-y-2">
            {budgeted.map((e) => (
              <EnvelopeItem key={e.category.id} envelope={e} cycleStart={cycle.start} pending={pending} run={run} />
            ))}
          </ul>

          {(unbudgeted.length > 0 || cycle.uncategorisedSpent > 0) && (
            <div className={cn(cardClass, "p-4 space-y-1")}>
              <p className="text-[13px] font-bold mb-2">No budget yet</p>
              {unbudgeted.map((e) => (
                <UnbudgetedRow key={e.category.id} envelope={e} pending={pending} run={run} />
              ))}
              {cycle.uncategorisedSpent > 0 && (
                <div className="flex items-center gap-3 py-2">
                  <CategoryIcon name={null} color="#9ca3af" size="sm" />
                  <span className="flex-1 text-[14px] text-muted-foreground">Uncategorised</span>
                  <span className="text-[13px] font-mono">{formatCurrency(cycle.uncategorisedSpent)} spent</span>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="lg:col-span-2" aria-label="Categories">
          <CategoryManager categories={view.categories} pending={pending} run={run} />
        </section>
      </div>

      <BottomNav className="lg:hidden" />
    </PageTransition>
  );
}

// ─── Unallocated summary ──────────────────────────────────────

function Summary({ cycle }: { cycle: BudgetCycleView }) {
  const over = cycle.unallocated < 0;
  return (
    <div className={cn(cardClass, "p-4 sm:p-5")}>
      <p className="text-[13px] font-semibold text-muted-foreground mb-3">{cycle.label}</p>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
        <div>
          <dt className="text-muted-foreground">Planned income</dt>
          <dd className="font-mono font-bold">{formatCurrency(cycle.plannedIncome)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Scheduled payments</dt>
          <dd className="font-mono font-bold">−{formatCurrency(cycle.committed)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Budgeted</dt>
          <dd className="font-mono font-bold">−{formatCurrency(cycle.budgeted)}</dd>
        </div>
        <div className={cn("rounded-xl px-3 py-2 -my-2", over ? "bg-rose-500/10" : "bg-emerald-500/10")}>
          <dt className={over ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"}>
            {over ? "Over-planned by" : "Not yet given a job"}
          </dt>
          <dd className={cn("font-mono font-bold text-[15px]", over ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>
            {formatCurrency(Math.abs(cycle.unallocated))}
          </dd>
        </div>
      </dl>
      {cycle.plannedIncome === 0 && (
        <p className="text-[12px] text-muted-foreground mt-3">
          No income planned for this cycle yet. Add your salary on the Schedule page to see what&apos;s left to budget.
        </p>
      )}
    </div>
  );
}

// ─── One envelope ─────────────────────────────────────────────

function EnvelopeItem({
  envelope: e,
  cycleStart,
  pending,
  run,
}: {
  envelope: Envelope;
  cycleStart: string;
  pending: boolean;
  run: Run;
}) {
  const [mode, setMode] = useState<null | "base" | "override" | "remove">(null);
  const [value, setValue] = useState("");
  const style = STATUS_STYLES[e.status];
  const pct = e.budget > 0 ? Math.min(100, (e.spent / e.budget) * 100) : e.spent > 0 ? 100 : 0;
  const name = e.category.name;

  return (
    <li className={cn(cardClass, "p-4")}>
      <div className="flex items-center gap-3">
        <CategoryIcon name={name} color={e.category.color} size="md" />
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-bold truncate flex items-center gap-1.5">
            {name}
            {e.category.is_archived && <span className="text-[10px] font-bold uppercase text-muted-foreground">archived</span>}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {formatCurrency(e.spent)} of {formatCurrency(e.budget)}
            {e.overrideAmount !== null && " · changed for this cycle"}
            {e.carriedIn > 0 && ` · includes ${formatCurrency(e.carriedIn)} rolled over`}
          </p>
        </div>
        <p className={cn("text-[14px] font-bold font-mono text-right flex-shrink-0", style.text)}>
          {e.left >= 0 ? formatCurrency(e.left) : `−${formatCurrency(-e.left)}`}
          <span className="block text-[11px] font-semibold text-muted-foreground">{e.left >= 0 ? "left" : "over"}</span>
        </p>
      </div>

      <div
        className="mt-3 h-2 rounded-full bg-muted dark:bg-white/10 overflow-hidden"
        role="progressbar"
        aria-label={`${name}: ${Math.round(pct)}% of budget spent`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={cn("h-full rounded-full transition-[width] duration-500", style.bar)} style={{ width: `${pct}%` }} />
      </div>

      {mode === null && (
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          <button className={chipButton} disabled={pending} onClick={() => { setValue(String(e.baseAmount ?? "")); setMode("base"); }}>
            <Pencil className="h-3.5 w-3.5" /> Every cycle: {formatCurrency(e.baseAmount ?? 0)}
          </button>
          <button className={chipButton} disabled={pending} onClick={() => { setValue(String(e.overrideAmount ?? e.baseAmount ?? "")); setMode("override"); }}>
            This cycle only
          </button>
          {e.overrideAmount !== null && (
            <button
              className={chipButton}
              disabled={pending}
              onClick={() => run(() => setBudgetOverride(e.budgetId!, cycleStart, null), `${name} is back to its usual amount this cycle.`)}
            >
              <X className="h-3.5 w-3.5" /> Undo this-cycle change
            </button>
          )}
          <label className="flex items-center gap-2 h-8 px-3 rounded-full border border-border/60 dark:border-white/10 text-[12px] font-semibold text-muted-foreground">
            <Repeat className="h-3.5 w-3.5" /> Roll over unspent
            <Switch
              checked={e.rollover}
              disabled={pending}
              onCheckedChange={(on) =>
                run(() => setBudgetRollover(e.budgetId!, on), on ? `Unspent ${name} money will roll over.` : `${name} no longer rolls over.`)
              }
              aria-label={`Roll over unspent ${name} budget`}
            />
          </label>
          <button className={cn(chipButton, "hover:text-rose-500")} disabled={pending} onClick={() => setMode("remove")}>
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
        </div>
      )}

      {(mode === "base" || mode === "override") && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (mode === "base") run(() => setBudget(e.category.id, value), `${name} budget saved.`, () => setMode(null));
            else run(() => setBudgetOverride(e.budgetId!, cycleStart, value), `${name} changed for this cycle.`, () => setMode(null));
          }}
        >
          <label className="space-y-1">
            <span className="text-[12px] font-semibold text-muted-foreground">
              {mode === "base" ? "Amount every cycle" : "Amount for this cycle only"}
            </span>
            <input className={cn(inputClass, "w-36 font-mono block")} inputMode="decimal" value={value} onChange={(ev) => setValue(ev.target.value)} autoFocus />
          </label>
          <button type="submit" className={primaryButton} disabled={pending}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
          </button>
          <button type="button" className={ghostButton} onClick={() => setMode(null)}>Cancel</button>
        </form>
      )}

      {mode === "remove" && (
        <div className="mt-3 rounded-xl bg-rose-500/10 p-3 flex flex-wrap items-center gap-2">
          <p className="text-[13px] flex-1">Remove the {name} budget? Your spending isn&apos;t affected.</p>
          <button className="h-9 px-4 rounded-xl bg-rose-500 text-white text-[13px] font-bold disabled:opacity-50" disabled={pending} onClick={() => run(() => deleteBudget(e.budgetId!), `${name} budget removed.`, () => setMode(null))}>
            Remove
          </button>
          <button className={ghostButton} onClick={() => setMode(null)}>Cancel</button>
        </div>
      )}
    </li>
  );
}

function UnbudgetedRow({ envelope: e, pending, run }: { envelope: Envelope; pending: boolean; run: Run }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  return (
    <div className="py-2">
      <div className="flex items-center gap-3">
        <CategoryIcon name={e.category.name} color={e.category.color} size="sm" />
        <span className="flex-1 text-[14px] truncate">{e.category.name}</span>
        {e.spent > 0 && <span className="text-[12px] font-mono text-muted-foreground">{formatCurrency(e.spent)} spent</span>}
        {e.budgetId && <span className="text-[12px] text-muted-foreground">budget starts later</span>}
        {!open && !e.budgetId && (
          <button className={chipButton} onClick={() => setOpen(true)} disabled={pending}>
            <Plus className="h-3.5 w-3.5" /> Budget
          </button>
        )}
      </div>
      {open && (
        <form
          className="mt-2 ml-9 flex flex-wrap items-center gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            run(() => setBudget(e.category.id, value), `${e.category.name} budget saved.`, () => setOpen(false));
          }}
        >
          <input
            className={cn(inputClass, "w-36 font-mono")}
            inputMode="decimal"
            placeholder="Per cycle"
            aria-label={`${e.category.name} budget per cycle`}
            value={value}
            onChange={(ev) => setValue(ev.target.value)}
            autoFocus
          />
          <button type="submit" className={primaryButton} disabled={pending}>Save</button>
          <button type="button" className={ghostButton} onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
    </div>
  );
}

// ─── Categories ───────────────────────────────────────────────

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
      {PRESET_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn("w-7 h-7 rounded-full border-2 transition-transform", value === c ? "border-foreground scale-110" : "border-transparent")}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

function CategoryForm({
  initial,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: Category;
  pending: boolean;
  onSubmit: (name: string, color: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? PRESET_COLORS[0]);
  return (
    <form
      className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(name, color);
      }}
    >
      <input className={cn(inputClass, "w-full")} placeholder="Category name" aria-label="Category name" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoFocus />
      <ColorPicker value={color} onChange={setColor} />
      <div className="flex gap-2">
        <button type="submit" className={primaryButton} disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
        </button>
        <button type="button" className={ghostButton} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function CategoryManager({ categories, pending, run }: { categories: Category[]; pending: boolean; run: Run }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const own = categories.filter((c) => c.user_id && c.kind !== "income");
  const builtIn = categories.filter((c) => !c.user_id && c.kind !== "income");
  const visibleOwn = own.filter((c) => showArchived || !c.is_archived);
  const archivedCount = own.filter((c) => c.is_archived).length;
  const active = own.filter((c) => !c.is_archived);

  return (
    <div className={cn(cardClass, "p-4 sm:p-5 space-y-4")}>
      <div className="flex items-center justify-between">
        <h2 className="text-[17px] font-bold">Categories</h2>
        {editing !== "new" && (
          <button className={chipButton} onClick={() => setEditing("new")}>
            <Plus className="h-3.5 w-3.5" /> New
          </button>
        )}
      </div>

      {editing === "new" && (
        <CategoryForm
          pending={pending}
          onCancel={() => setEditing(null)}
          onSubmit={(name, color) => run(() => createCategory(name, color), `${name} added.`, () => setEditing(null))}
        />
      )}

      <div className="space-y-1">
        <p className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">Yours</p>
        {own.length === 0 && <p className="text-[13px] text-muted-foreground py-1">None yet.</p>}
        {visibleOwn.map((c) =>
          editing === c.id ? (
            <CategoryForm
              key={c.id}
              initial={c}
              pending={pending}
              onCancel={() => setEditing(null)}
              onSubmit={(name, color) => run(() => updateCategory(c.id, name, color), "Category updated.", () => setEditing(null))}
            />
          ) : (
            <div key={c.id} className={cn("flex items-center gap-2 py-1.5", c.is_archived && "opacity-60")}>
              <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: c.color }} />
              <span className="flex-1 text-[14px] truncate">{c.name}</span>
              {!c.is_archived && (
                <>
                  <button aria-label={`Move ${c.name} up`} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={pending || active[0]?.id === c.id} onClick={() => run(() => moveCategory(c.id, "up"), "Moved.")}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button aria-label={`Move ${c.name} down`} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={pending || active[active.length - 1]?.id === c.id} onClick={() => run(() => moveCategory(c.id, "down"), "Moved.")}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button aria-label={`Edit ${c.name}`} className="p-1.5 rounded-lg text-muted-foreground hover:text-primary" onClick={() => setEditing(c.id)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                aria-label={`${c.is_archived ? "Restore" : "Archive"} ${c.name}`}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-primary"
                disabled={pending}
                onClick={() => run(() => setCategoryArchived(c.id, !c.is_archived), c.is_archived ? `${c.name} restored.` : `${c.name} archived.`)}
              >
                {c.is_archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
              </button>
            </div>
          )
        )}
        {archivedCount > 0 && (
          <button className="text-[12px] font-semibold text-muted-foreground hover:text-foreground pt-1" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
          </button>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">Built in</p>
        <div className="flex flex-wrap gap-1.5">
          {builtIn.map((c) => (
            <span key={c.id} className="flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-muted/60 dark:bg-white/5 text-[12px] font-medium">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.color }} />
              {c.name}
            </span>
          ))}
        </div>
        <p className="text-[12px] text-muted-foreground">Built-in categories can&apos;t be changed. Archived ones stay on old transactions but leave the pickers.</p>
      </div>
    </div>
  );
}

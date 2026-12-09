"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Check, CreditCard, Landmark, Loader2, Pencil, Plus, Star, Wallet, X } from "lucide-react";
import {
  createAccount,
  getAccounts,
  setAccountArchived,
  setDefaultAccount,
  updateAccount,
  type AccountInput,
} from "@/backend/actions/accounts";
import {
  deleteAccountTransfer,
  getRecentAccountTransfers,
  type AccountTransferView,
} from "@/backend/actions/pots";
import Link from "next/link";
import type { Account, AccountType } from "@/backend/lib/types/database.types";
import { IS_MOCK_MODE, MOCK_ACCOUNTS } from "@/backend/lib/mock-data";
import { cn, formatCurrency } from "@/backend/lib/utils";

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  current: "Current account",
  savings: "Savings account",
  credit_card: "Credit card",
  cash: "Cash",
  other: "Other",
};

function AccountIcon({ type }: { type: AccountType }) {
  const Icon = type === "credit_card" ? CreditCard : type === "cash" ? Wallet : Landmark;
  return (
    <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
      <Icon className="h-4 w-4 text-primary" />
    </div>
  );
}

const inputClass =
  "w-full h-11 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20";

function AccountForm({
  initial,
  onSubmit,
  onCancel,
  pending,
}: {
  initial?: Account;
  onSubmit: (input: AccountInput) => void;
  onCancel: () => void;
  pending: boolean;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<AccountType>(initial?.type ?? "current");
  const [opening, setOpening] = useState(initial ? String(initial.opening_balance) : "0");
  const [limit, setLimit] = useState(initial?.credit_limit ? String(initial.credit_limit) : "");

  return (
    <form
      className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ name, type, openingBalance: opening, creditLimit: type === "credit_card" ? limit : null });
      }}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-[12px] font-semibold text-muted-foreground">Name</span>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. FNB Cheque" maxLength={40} autoFocus />
        </label>
        <label className="space-y-1">
          <span className="text-[12px] font-semibold text-muted-foreground">Type</span>
          <select className={inputClass} value={type} onChange={(e) => setType(e.target.value as AccountType)}>
            {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[12px] font-semibold text-muted-foreground">
            {type === "credit_card" ? "Opening balance (negative if you owe)" : "Opening balance"}
          </span>
          <input className={inputClass} inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
        </label>
        {type === "credit_card" && (
          <label className="space-y-1">
            <span className="text-[12px] font-semibold text-muted-foreground">Credit limit (optional)</span>
            <input className={inputClass} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
          </label>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-10 px-4 rounded-xl text-[13px] font-semibold text-muted-foreground hover:bg-muted/50">
          Cancel
        </button>
        <button type="submit" disabled={pending} className="flex items-center gap-2 h-10 px-4 rounded-xl gradient-primary text-white text-[13px] font-bold disabled:opacity-50">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Save
        </button>
      </div>
    </form>
  );
}

export function AccountsSettings() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [pending, startTransition] = useTransition();

  const [transfers, setTransfers] = useState<AccountTransferView[]>([]);

  async function reload() {
    if (IS_MOCK_MODE) {
      setAccounts(MOCK_ACCOUNTS);
      return;
    }
    const [list, recent] = await Promise.all([getAccounts(), getRecentAccountTransfers(5)]);
    setAccounts(list);
    setTransfers(recent);
  }

  useEffect(() => {
    reload().catch(() => toast.error("Could not load accounts."));
  }, []);

  function run(action: () => Promise<{ error?: string }>, success: string, after?: () => void) {
    if (IS_MOCK_MODE) {
      toast.info("[Mock] Connect a database to manage accounts.");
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
      await reload();
    });
  }

  const visible = (accounts ?? []).filter((a) => showArchived || !a.is_archived);
  const archivedCount = (accounts ?? []).filter((a) => a.is_archived).length;

  return (
    <div className="rounded-[1.5rem] bg-white dark:bg-[#1a1a2e] border border-border/50 dark:border-white/10 shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-5 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-primary/10">
            <Landmark className="h-6 w-6 text-primary" />
          </div>
          <div>
            <p className="text-[15px] font-bold text-foreground">Accounts</p>
            <p className="text-[13px] font-medium text-muted-foreground mt-0.5">Where your money sits</p>
          </div>
        </div>
        {editingId !== "new" && (
          <button
            onClick={() => setEditingId("new")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold border border-border/60 bg-white dark:bg-[#0f0f14] hover:border-primary/40 hover:text-primary transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        )}
      </div>

      {accounts === null ? (
        <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="space-y-2">
          {editingId === "new" && (
            <AccountForm
              pending={pending}
              onCancel={() => setEditingId(null)}
              onSubmit={(input) => run(() => createAccount(input), "Account added.", () => setEditingId(null))}
            />
          )}
          {visible.map((a) =>
            editingId === a.id ? (
              <AccountForm
                key={a.id}
                initial={a}
                pending={pending}
                onCancel={() => setEditingId(null)}
                onSubmit={(input) => run(() => updateAccount(a.id, input), "Account updated.", () => setEditingId(null))}
              />
            ) : (
              <div key={a.id} className={cn("flex items-center gap-3 rounded-2xl border border-border/40 dark:border-white/10 p-3", a.is_archived && "opacity-60")}>
                <AccountIcon type={a.type} />
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-bold text-foreground truncate flex items-center gap-1.5">
                    {a.name}
                    {a.is_default && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-1.5 py-0.5 rounded-md">Default</span>
                    )}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    {ACCOUNT_TYPE_LABELS[a.type]}
                    {a.type === "credit_card" && a.credit_limit ? ` · limit ${formatCurrency(a.credit_limit)}` : ""}
                  </p>
                </div>
                <p className={cn("text-[14px] font-bold font-mono flex-shrink-0", a.balance < 0 ? "text-rose-500" : "text-foreground")}>
                  {formatCurrency(a.balance)}
                </p>
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  {!a.is_default && !a.is_archived && (
                    <button title="Make default" aria-label={`Make ${a.name} the default account`} onClick={() => run(() => setDefaultAccount(a.id), `${a.name} is now the default.`)} className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10">
                      <Star className="h-4 w-4" />
                    </button>
                  )}
                  <button title="Edit" aria-label={`Edit ${a.name}`} onClick={() => setEditingId(a.id)} className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10">
                    <Pencil className="h-4 w-4" />
                  </button>
                  {!a.is_default && (
                    <button
                      title={a.is_archived ? "Unarchive" : "Archive"}
                      aria-label={`${a.is_archived ? "Unarchive" : "Archive"} ${a.name}`}
                      onClick={() => run(() => setAccountArchived(a.id, !a.is_archived), a.is_archived ? "Account restored." : "Account archived.")}
                      className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10"
                    >
                      {a.is_archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                    </button>
                  )}
                </div>
              </div>
            )
          )}
          {archivedCount > 0 && (
            <button onClick={() => setShowArchived((v) => !v)} className="flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground hover:text-foreground">
              {showArchived ? <X className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
              {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
            </button>
          )}
          {transfers.length > 0 && (
            <div className="pt-2">
              <p className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">Recent transfers</p>
              <ul className="divide-y divide-border/30 dark:divide-white/5">
                {transfers.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-2 text-[13px]">
                    <span className="text-muted-foreground w-14 flex-shrink-0">{t.date.slice(8, 10)}/{t.date.slice(5, 7)}</span>
                    <span className="flex-1 truncate">
                      {t.fromName} → {t.toName}
                      {t.scheduled && <span className="text-muted-foreground"> · scheduled</span>}
                    </span>
                    <span className="font-mono font-semibold">{formatCurrency(t.amount)}</span>
                    <button
                      aria-label="Delete transfer"
                      className="p-1 text-muted-foreground hover:text-rose-500"
                      disabled={pending}
                      onClick={() => run(() => deleteAccountTransfer(t.id), "Transfer deleted.")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[12px] text-muted-foreground pt-1">
            Balance = opening balance + income − spending − money moved into pots ± transfers.
            Paying off a card? Use{" "}
            <Link href="/add" className="font-semibold text-primary hover:underline">Add → Transfer</Link>, not an
            expense: the card spending was already counted when you made it.
          </p>
        </div>
      )}
    </div>
  );
}

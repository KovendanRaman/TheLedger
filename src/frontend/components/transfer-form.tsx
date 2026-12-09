"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeftRight, Loader2 } from "lucide-react";
import { addPotMovement, createAccountTransfer, getPotOptions } from "@/backend/actions/pots";
import type { Account } from "@/backend/lib/types/database.types";
import { todayISO } from "@/backend/lib/cycle";
import { IS_MOCK_MODE, MOCK_POT_OPTIONS } from "@/backend/lib/mock-data";
import { cn } from "@/backend/lib/utils";
import { useAccounts } from "@/frontend/components/account-select";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";

type Mode = "into_pot" | "out_of_pot" | "between_accounts";

const MODES: { value: Mode; label: string }[] = [
  { value: "into_pot", label: "Into a pot" },
  { value: "out_of_pot", label: "Out of a pot" },
  { value: "between_accounts", label: "Between accounts" },
];

const fieldClass =
  "h-14 w-full bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus:outline-none focus:ring-2 focus:ring-primary/20 px-4 text-[15px] font-medium";
const labelClass = "text-muted-foreground font-semibold uppercase text-xs tracking-wider";

/**
 * Moves money without it counting as spending or income: into or out of a
 * savings pot, or between the user's own accounts (e.g. paying off a card).
 */
export function TransferForm({ allowPots = true }: { allowPots?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>(allowPots ? "into_pot" : "between_accounts");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [pots, setPots] = useState<{ id: string; name: string }[]>([]);
  const [potId, setPotId] = useState("");
  const [fromAccountId, setFromAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const accounts: Account[] = useAccounts(fromAccountId, setFromAccountId);

  useEffect(() => {
    (IS_MOCK_MODE ? Promise.resolve(MOCK_POT_OPTIONS) : getPotOptions())
      .then((list) => {
        setPots(list);
        if (list[0]) setPotId((cur) => cur || list[0].id);
      })
      .catch(() => {});
  }, []);

  const needsPot = mode !== "between_accounts";
  const otherAccounts = accounts.filter((a) => a.id !== fromAccountId);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (IS_MOCK_MODE) {
      toast.success("[Mock] Transfer saved.");
      router.push("/dashboard");
      return;
    }
    startTransition(async () => {
      const result =
        mode === "between_accounts"
          ? await createAccountTransfer({ fromAccountId, toAccountId, amount, date, note })
          : await addPotMovement(potId, {
              direction: mode === "into_pot" ? "in" : "out",
              amount,
              date,
              accountId: fromAccountId || null,
              note,
            });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Transfer saved", { description: "Transfers don't count as spending." });
      router.push(mode === "between_accounts" ? "/dashboard" : "/pots");
    });
  }

  return (
    <form onSubmit={submit} className="px-5 space-y-6">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Transfer type">
        {MODES.filter((m) => allowPots || m.value === "between_accounts").map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            onClick={() => setMode(m.value)}
            className={cn(
              "h-10 px-4 rounded-full text-[13px] font-semibold border transition-colors",
              mode === m.value
                ? "bg-primary text-white border-primary"
                : "bg-white dark:bg-[#1a1a2e] border-border/60 dark:border-white/10 text-muted-foreground"
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <Label htmlFor="transferAmount" className={labelClass}>Amount (ZAR)</Label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-xl">R</span>
          <Input
            id="transferAmount"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="pl-9 font-mono text-2xl h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] font-bold"
            required
          />
        </div>
      </div>

      {needsPot && (
        <div className="space-y-2">
          <Label htmlFor="transferPot" className={labelClass}>Pot</Label>
          {pots.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">
              No pots yet. <Link href="/pots" className="font-semibold text-primary hover:underline">Create one</Link> first.
            </p>
          ) : (
            <select id="transferPot" className={fieldClass} value={potId} onChange={(e) => setPotId(e.target.value)}>
              {pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
      )}

      {(accounts.length > 1 || mode === "between_accounts") && (
        <div className="space-y-2">
          <Label htmlFor="transferFrom" className={labelClass}>
            {mode === "out_of_pot" ? "Into account" : "From account"}
          </Label>
          <select id="transferFrom" className={fieldClass} value={fromAccountId} onChange={(e) => setFromAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      )}

      {mode === "between_accounts" && (
        <div className="space-y-2">
          <Label htmlFor="transferTo" className={labelClass}>To account</Label>
          {otherAccounts.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">
              You need a second account. Add one (e.g. your credit card) in{" "}
              <Link href="/settings" className="font-semibold text-primary hover:underline">Settings</Link>.
            </p>
          ) : (
            <select id="transferTo" className={fieldClass} value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
              <option value="" disabled>Choose an account</option>
              {otherAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="transferDate" className={labelClass}>Date</Label>
          <Input id="transferDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldClass} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="transferNote" className={labelClass}>Note</Label>
          <Input id="transferNote" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={80} className={fieldClass} />
        </div>
      </div>

      <p className="text-[12px] text-muted-foreground">
        Transfers move your own money around. They never count as spending or income.
      </p>

      <Button type="submit" className="w-full h-14 rounded-full text-base font-bold shadow-lg shadow-primary/25 text-white" disabled={pending || (needsPot && !potId)}>
        {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <><ArrowLeftRight className="mr-2 h-5 w-5" />Save transfer</>}
      </Button>
    </form>
  );
}

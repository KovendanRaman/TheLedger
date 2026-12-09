"use client";

import { useEffect, useState } from "react";
import { getAccounts } from "@/backend/actions/accounts";
import type { Account } from "@/backend/lib/types/database.types";
import { IS_MOCK_MODE, MOCK_ACCOUNTS } from "@/backend/lib/mock-data";
import { Label } from "@/frontend/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";

/**
 * Loads the user's open accounts. When `value` is empty it is set to the
 * default account (or `keepId`, an archived account the record already uses).
 */
export function useAccounts(
  value: string,
  onChange: (id: string) => void,
  keepId?: string | null
): Account[] {
  const [accounts, setAccounts] = useState<Account[]>([]);

  useEffect(() => {
    let cancelled = false;
    (IS_MOCK_MODE ? Promise.resolve(MOCK_ACCOUNTS) : getAccounts())
      .then((all) => {
        if (cancelled) return;
        setAccounts(all.filter((a) => !a.is_archived || a.id === keepId));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [keepId]);

  useEffect(() => {
    if (!value && accounts.length > 0) {
      onChange(accounts.find((a) => a.is_default)?.id ?? accounts[0].id);
    }
  }, [accounts, value, onChange]);

  return accounts;
}

/** Account picker. Hidden when the user has only one account. */
export function AccountSelect({
  accounts,
  value,
  onChange,
  id = "account",
}: {
  accounts: Account[];
  value: string;
  onChange: (id: string) => void;
  id?: string;
}) {
  if (accounts.length < 2) return null;
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-muted-foreground font-semibold uppercase text-xs tracking-wider">
        Account
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-14 bg-white dark:bg-[#1a1a2e] border-none shadow-[0_2px_10px_rgb(0,0,0,0.03)] rounded-[1rem] focus:ring-2 focus:ring-primary/20 px-4 font-medium text-[15px]">
          <SelectValue placeholder="Select an account" />
        </SelectTrigger>
        <SelectContent className="rounded-[1rem] shadow-xl border-border/50">
          {accounts.map((a) => (
            <SelectItem key={a.id} value={a.id} className="py-2.5">
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

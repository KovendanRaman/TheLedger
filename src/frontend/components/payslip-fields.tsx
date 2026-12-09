"use client";

import { DEDUCTION_LABELS, type Deductions, type PayslipInput } from "@/backend/lib/budget";
import { formatCurrency } from "@/backend/lib/utils";

export type PayslipValue = {
  gross: string;
  deductions: Partial<Record<keyof Deductions, string>>;
};

export const EMPTY_PAYSLIP: PayslipValue = { gross: "", deductions: {} };

export function toPayslipInput(v: PayslipValue): PayslipInput {
  return { gross: v.gross, deductions: v.deductions };
}

const inputClass =
  "w-full h-11 px-3 rounded-xl bg-background border border-border/60 dark:border-white/10 text-[14px] font-medium font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/20";

function num(s: string | undefined): number {
  const n = Number((s ?? "").replace(/[\s\u00a0]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Optional payslip breakdown: gross pay and deductions. For display only;
 * shows whether gross − deductions matches the net amount entered.
 */
export function PayslipFields({
  value,
  onChange,
  net,
  idPrefix = "payslip",
}: {
  value: PayslipValue;
  onChange: (v: PayslipValue) => void;
  net: string;
  idPrefix?: string;
}) {
  const gross = num(value.gross);
  const deductions = Object.values(value.deductions).reduce((s, d) => s + num(d), 0);
  const difference = gross > 0 ? Math.round((gross - deductions - num(net)) * 100) / 100 : null;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <label className="space-y-1 col-span-2 sm:col-span-1">
          <span className="text-[12px] font-semibold text-muted-foreground">Gross pay</span>
          <input
            id={`${idPrefix}-gross`}
            className={inputClass}
            inputMode="decimal"
            placeholder="0.00"
            value={value.gross}
            onChange={(e) => onChange({ ...value, gross: e.target.value })}
          />
        </label>
        {(Object.keys(DEDUCTION_LABELS) as (keyof Deductions)[]).map((key) => (
          <label key={key} className="space-y-1">
            <span className="text-[12px] font-semibold text-muted-foreground">{DEDUCTION_LABELS[key]}</span>
            <input
              id={`${idPrefix}-${key}`}
              className={inputClass}
              inputMode="decimal"
              placeholder="0.00"
              value={value.deductions[key] ?? ""}
              onChange={(e) => onChange({ ...value, deductions: { ...value.deductions, [key]: e.target.value } })}
            />
          </label>
        ))}
      </div>
      {difference !== null && (
        <p className={difference === 0 ? "text-[12px] text-emerald-600 dark:text-emerald-400" : "text-[12px] text-muted-foreground"}>
          {difference === 0
            ? "Gross minus deductions matches your net pay."
            : `Gross minus deductions is ${formatCurrency(difference)} ${difference > 0 ? "more" : "less"} than net pay. That's fine if your payslip has other lines.`}
        </p>
      )}
    </div>
  );
}

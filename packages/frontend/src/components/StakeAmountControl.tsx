"use client";
import { useId } from "react";
import { formatTick } from "../lib/format";

/** Shared amount, presets, balance and selection treatment for every stake form. */
export function StakeAmountControl({ value, onChange, minimum, balance, disabled = false }: { value: string; onChange: (value: string) => void; minimum: number; balance: bigint | null; disabled?: boolean }) {
  const fieldId = useId();
  const amounts = [...new Set([minimum,25,100,250].filter((n) => n >= minimum))];
  return <div className="mt-4 space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><label htmlFor={fieldId} className="text-sm font-semibold">Amount (TICK)</label><span className="text-sm tabular-nums text-zinc-500">Balance: {balance === null ? "—" : formatTick(balance)}</span></div>
    <div className="relative"><input id={fieldId} aria-label="Stake amount in TICK" aria-describedby={`${fieldId}-minimum`} type="text" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={String(minimum)} className="min-h-14 w-full rounded-xl bg-black/[.04] py-3 pl-4 pr-16 font-display text-xl font-bold tabular-nums outline-none focus:ring-2 focus:ring-[#2E7CF6] dark:bg-white/[.06]" /><span aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-zinc-500">TICK</span></div>
    <div className="flex flex-wrap gap-2">{amounts.map((amount) => <button key={amount} type="button" disabled={disabled} aria-pressed={Number(value) === amount} onClick={() => onChange(String(amount))} className={`btn-secondary min-w-14 flex-1 ${Number(value) === amount ? "!bg-[#2E7CF6] !text-white" : ""}`}>{amount}</button>)}<button type="button" disabled={disabled || balance === null || balance <= 0n} aria-pressed={balance !== null && value === (balance / 10n ** 18n).toString()} onClick={() => balance !== null && onChange((balance / 10n ** 18n).toString())} className="btn-secondary min-w-14 flex-1 disabled:opacity-40">Max</button></div>
    <p id={`${fieldId}-minimum`} className="text-sm text-zinc-500">Minimum {minimum} TICK</p>
  </div>;
}

"use client";

import { useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useTickr } from "../../hooks/useTickr";
import { spendingRequest } from "../../lib/spendingControls";
import { formatTick } from "../../lib/format";
import { formatUtcDateTime } from "../../lib/utcTime";
import { ErrorState, LoadingState } from "../../components/States";

export default function SettingsPage() {
  const { playerAddress, authenticated, login } = useTickr();
  const { getAccessToken } = usePrivy();
  const [daily, setDaily] = useState("");
  const [weekly, setWeekly] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const query = useQuery({ queryKey: ["spending-controls", playerAddress], enabled: Boolean(playerAddress), refetchInterval: 30_000,
    queryFn: async () => { const token = await getAccessToken(); if (!token || !playerAddress) throw new Error("Sign in to manage spending controls."); return spendingRequest(token, playerAddress); },
  });
  const controls = query.data;
  const activePause = controls?.coolingUntil && Date.parse(controls.coolingUntil) > Date.now();
  const current = (value: string | null | undefined) => value ? `${formatTick(BigInt(value))} TICK` : "No limit";
  const asInput = (value: string | null | undefined) => value ? (BigInt(value) / 10n ** 18n).toString() : "";
  async function save(pauseHours = 0) {
    if (!playerAddress || !controls) return;
    setBusy(true); setFeedback("");
    try {
      const parse = (value: string) => { if (!value.trim()) return null; if (!/^[1-9]\d{0,11}$/.test(value)) throw new Error("Limits must be positive whole TICK amounts."); return (BigInt(value) * 10n ** 18n).toString(); };
      const token = await getAccessToken(); if (!token) throw new Error("Sign in again to save your controls.");
      await spendingRequest(token, playerAddress, { action: "configure", dailyLimit: editing && pauseHours === 0 ? parse(daily) : controls.dailyLimit, weeklyLimit: editing && pauseHours === 0 ? parse(weekly) : controls.weeklyLimit, pauseHours });
      await query.refetch(); setEditing(false); setFeedback(pauseHours ? "Cooling-off period started. Claims remain available." : "Spending limits saved.");
    } catch (error) { setFeedback(error instanceof Error ? error.message : "Could not save controls."); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-3xl space-y-6 pb-16">
    <div><ShieldCheck className="h-7 w-7 text-[#2E7CF6]" /><h1 className="mt-4 font-display text-3xl font-black">Your play, your limits</h1><p className="mt-3 text-base leading-7 text-zinc-500">Manage staking across all your linked wallets. Your limits carry across devices and apply to every stake placed through TICKR.</p></div>
    {!authenticated ? <button onClick={login} className="gradient-cta rounded-xl px-5 py-3 font-bold">Sign in to manage limits</button> : query.isError ? <ErrorState message={query.error.message} onRetry={() => void query.refetch()} /> : !controls ? <LoadingState label="Loading spending controls…" /> : <>
      {activePause && <p role="status" className="rounded-2xl bg-amber-500/10 p-5 font-semibold text-amber-700 dark:text-amber-300">Cooling off until {formatUtcDateTime(controls.coolingUntil!)}. New stakes are blocked; you can still claim payouts and refunds.</p>}
      <section className="surface-card p-6"><h2 className="font-display text-xl font-bold">Spending limits</h2><p className="mt-2 text-sm text-zinc-500">Gross stakes over the last 24 hours and 7 days. Winnings do not replenish your budget. Pending submissions count until their outcome is confirmed.</p>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2"><div className="rounded-xl bg-[#2E7CF6]/[.06] p-4"><dt className="text-sm text-zinc-500">Last 24 hours</dt><dd className="mt-2 text-lg font-bold tabular-nums">{formatTick(BigInt(controls.dailyUsed))} / {current(controls.dailyLimit)}</dd></div><div className="rounded-xl bg-[#2E7CF6]/[.06] p-4"><dt className="text-sm text-zinc-500">Last 7 days</dt><dd className="mt-2 text-lg font-bold tabular-nums">{formatTick(BigInt(controls.weeklyUsed))} / {current(controls.weeklyLimit)}</dd></div></dl>
        {controls.changeAt && <p className="mt-4 text-sm text-amber-700 dark:text-amber-300">Requested limits of {current(controls.nextDailyLimit)} daily and {current(controls.nextWeeklyLimit)} weekly become available {formatUtcDateTime(controls.changeAt)}.</p>}
        {editing ? <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-2 text-sm font-semibold"><span>24-hour limit (TICK)</span><input aria-label="24-hour limit in TICK" type="number" min="1" step="1" inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value)} placeholder="No limit" className="block min-h-12 w-full rounded-xl bg-black/5 px-4 text-base dark:bg-white/5" /></label><label className="space-y-2 text-sm font-semibold"><span>7-day limit (TICK)</span><input aria-label="7-day limit in TICK" type="number" min="1" step="1" inputMode="numeric" value={weekly} onChange={(e) => setWeekly(e.target.value)} placeholder="No limit" className="block min-h-12 w-full rounded-xl bg-black/5 px-4 text-base dark:bg-white/5" /></label></div><p className="text-sm text-zinc-500">Leave a field empty for no limit. Lower limits apply immediately. Increases and removals take 24 hours.</p><div className="flex gap-3"><button disabled={busy} className="gradient-cta rounded-xl px-5 py-3 font-bold">{busy ? "Saving…" : "Save limits"}</button><button type="button" className="btn-secondary" onClick={() => setEditing(false)}>Cancel</button></div></form> : <button className="btn-secondary mt-5" onClick={() => { setDaily(asInput(controls.dailyLimit)); setWeekly(asInput(controls.weeklyLimit)); setEditing(true); }}>Set spending limits</button>}
      </section>
      <section className="surface-card p-6"><h2 className="font-display text-xl font-bold">Take a break</h2><p className="mt-2 text-sm text-zinc-500">Start a cooling-off period. It cannot be shortened or cancelled once active.</p><div className="mt-5 flex flex-wrap gap-3">{[[24,"24 hours"],[168,"7 days"],[720,"30 days"]].map(([hours,label]) => <button key={hours} type="button" disabled={busy || Boolean(activePause && Date.parse(controls.coolingUntil!) >= Date.now() + Number(hours) * 3_600_000)} onClick={() => void save(Number(hours))} className="btn-secondary disabled:opacity-40">Pause for {label}</button>)}</div></section>
      <p className="text-sm text-zinc-500">These controls cover TICKR app submissions. Direct contract transactions and activity before controls were enabled are outside this spending history.</p>
    </>}
    {feedback && <p role="status" className="rounded-xl bg-[#2E7CF6]/10 p-4 text-sm">{feedback}</p>}
  </div>;
}

"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Target } from "lucide-react";
import { formatTick } from "../lib/format";
import { formatUtcDateTime } from "../lib/utcTime";
import { priceTargetOutcomes } from "../lib/priceTargetOutcomes";
import { formatMarketOdds } from "../lib/marketOdds";
import { QuickStakeSheet, type QuickStakeOutcome } from "./QuickStake";
import { InfoDisclosure } from "./InfoDisclosure";
import { TargetPriceContext } from "./TargetPriceContext";
import { WatchButton } from "./WatchButton";
import { ShareButtons } from "./ShareButtons";

export interface PriceTargetModel {
  id: bigint;
  marketKey: string;
  factoryAddress: `0x${string}`;
  question: string;
  symbol: string;
  target: number;
  above: boolean;
  name: string;
  bettingCloseTime: number;
  endTime: number;
  totalStaked: bigint;
  seedAmount: bigint;
  outcomeTotals: bigint[];
  state: number;
  winnerBitmap: bigint;
  payoutPerShare: bigint;
  league: "crypto" | "stocks";
}

/** The stock and crypto detail pages deliberately share every layout and stake control. */
export function PriceTargetDetail({ market, asset, feesBps, stakes, claimed, positionError, busy, onClaim, rules, children, settlementActions }: {
  market: PriceTargetModel; asset: ReactNode; feesBps: readonly [number, number, number] | null;
  stakes: bigint[] | null; claimed: boolean; positionError?: boolean; busy: boolean;
  onClaim: () => void; rules: ReactNode; children?: ReactNode; settlementActions?: ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [selection, setSelection] = useState<QuickStakeOutcome | null>(null);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const open = market.state === 0 && market.bettingCloseTime * 1000 > now;
  const outcomes: QuickStakeOutcome[] = priceTargetOutcomes(market, open, feesBps);
  const myTotal = stakes?.reduce((sum, value) => sum + value, 0n) ?? 0n;
  const payout = market.state === 2 ? myTotal : stakes?.reduce((sum, value, index) => sum + ((market.winnerBitmap & (1n << BigInt(index))) !== 0n ? value * market.payoutPerShare / 10n ** 18n : 0n), 0n) ?? 0n;
  const canClaim = market.state !== 0 && !claimed && payout > 0n;
  const stateLabel = market.state === 2 ? "Voided" : market.state === 1 ? "Resolved" : open ? "Open" : "Awaiting settlement";

  return <div className="mx-auto max-w-5xl space-y-5 pb-16">
    <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/markets" className="btn-secondary"><ArrowLeft className="h-4 w-4" />All markets</Link><div className="flex items-center gap-2"><WatchButton marketId={market.marketKey} /><ShareButtons path={`/markets/${market.marketKey}`} text={market.question} compact /></div></div>
    <section className="surface-card overflow-hidden p-6 sm:p-9">
      <div className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-sm font-bold text-[#2E7CF6]"><Target className="h-5 w-5" /> Price target</span><span className="rounded-full bg-[#2E7CF6]/10 px-3 py-1.5 text-sm font-semibold">{stateLabel}</span></div>
      <h1 className="mt-5 max-w-3xl font-display text-3xl font-black leading-tight text-zinc-950 dark:text-white sm:text-4xl">{market.question}</h1>
      <div className="mt-5 flex items-center gap-3">{asset}<div><p className="font-bold">{market.symbol}</p><p className="text-sm text-zinc-500">{market.name} · {market.league === "stocks" ? "Stock" : "Crypto"}</p></div></div>
      <dl className="mt-7 grid gap-4 rounded-2xl bg-black/[.025] p-4 dark:bg-white/[.035] sm:grid-cols-3">
        <div><dt className="text-sm text-zinc-500">Total pool</dt><dd className="mt-1 text-xl font-black tabular-nums">{formatTick(market.totalStaked + market.seedAmount)} TICK</dd></div>
        <div><dt className="text-sm text-zinc-500">Target deadline</dt><dd className="mt-1 text-sm font-bold">{formatUtcDateTime(market.endTime * 1000)}</dd></div>
        <div><dt className="text-sm text-zinc-500">Betting closes</dt><dd className="mt-1 text-sm font-bold">{formatUtcDateTime(market.bettingCloseTime * 1000)}</dd></div>
      </dl>
    </section>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section className="stake-panel surface-card" aria-label="Choose your outcome">
        <h2 className="font-display text-xl font-bold">{open ? "Make your pick" : "Market outcomes"}</h2>
        <div className="mt-4 space-y-3">{outcomes.map((outcome) => {
          const winner = market.state === 1 && (market.winnerBitmap & (1n << BigInt(outcome.index))) !== 0n;
          return <button key={outcome.index} type="button" disabled={!open} aria-pressed={selection?.index === outcome.index} onClick={() => setSelection(outcome)} className={`w-full rounded-2xl p-4 text-left transition hover:shadow-md disabled:cursor-default ${winner ? "bg-emerald-500/10 ring-2 ring-emerald-500" : "bg-[#2E7CF6]/[.06] hover:bg-[#2E7CF6]/[.12] dark:bg-white/[.05]"}`}>
            <div className="flex items-center justify-between gap-4"><span className="flex items-center gap-2 text-lg font-extrabold">{outcome.label}{winner && <Check aria-label="Winning outcome" className="h-5 w-5 text-emerald-600" />}</span><span className="text-2xl font-black tabular-nums">{formatMarketOdds(outcome.odds ?? null)}</span></div>
            <div className="my-3 h-1.5 overflow-hidden rounded-full bg-black/5 dark:bg-white/10"><div className="h-full rounded-full bg-[#2E7CF6]" style={{ width: `${outcome.share}%` }} /></div>
            <div className="flex flex-wrap justify-between gap-2 text-sm text-zinc-500"><span>{formatTick(outcome.total)} TICK · {outcome.share}% staked</span><span>Your stake: {stakes ? `${formatTick(stakes[outcome.index] ?? 0n)} TICK` : "—"}</span></div>
          </button>;
        })}</div>
        <p className="mt-3 text-sm text-zinc-500">{open ? "Projected payout for 10 TICK, including seed and fees. Final odds can change." : market.state === 2 ? "Full stakes are refundable. Claim your refund below." : market.state === 1 ? "Final payout odds shown for the winning outcome." : "Betting has closed. The final result is pending."}</p>
        {positionError && <p role="status" className="mt-3 text-sm text-amber-600">Your position is temporarily unavailable. It will retry automatically.</p>}
      </section>
      <aside className="surface-card space-y-4 p-5 lg:sticky lg:top-56">
        <h2 className="font-display text-lg font-bold">Your position</h2><p className="text-2xl font-black tabular-nums">{stakes === null ? "\u2014" : formatTick(myTotal)} <span className="text-sm text-zinc-500">TICK</span></p>
        {canClaim ? <button onClick={onClaim} disabled={busy} className="gradient-cta min-h-12 w-full rounded-xl px-4 py-3 font-bold disabled:opacity-50">{busy ? "Claiming…" : `Claim ${formatTick(payout)} TICK`}</button> : claimed ? <p className="text-sm font-semibold text-emerald-600">Payout claimed</p> : open ? <p className="text-sm text-zinc-500">Select Yes or No to enter your stake.</p> : <p className="text-sm text-zinc-500">{stakes === null ? "Loading your position..." : myTotal === 0n ? "You have no stake in this market." : market.state === 0 ? "Claims open after settlement." : "No payout for this position."}</p>}
        <Link href="/settings" className="block text-sm font-semibold text-[#2E7CF6]">Spending limits & cooling off</Link>
      </aside>
    </div>
    <TargetPriceContext league={market.league} symbol={market.symbol} target={market.target} above={market.above} active={market.state === 0} />
    {children}
    <InfoDisclosure title="Settlement rules & verification"><div className="space-y-3">{rules}<p>Pool shares show stakes, not probabilities. If nobody backs the winning outcome, the entire pool goes to the treasury. Voided markets return stakes in full without fees.</p><a href={`https://sepolia.basescan.org/address/${market.factoryAddress}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#2E7CF6]">Inspect the market contract</a>{settlementActions}</div></InfoDisclosure>
    <QuickStakeSheet key={`${market.marketKey}:${selection?.index ?? "none"}`} marketId={market.id} marketKey={market.marketKey} factoryAddress={market.factoryAddress} question={market.question} outcome={selection} outcomeTotals={market.outcomeTotals} totalStaked={market.totalStaked} seedAmount={market.seedAmount} feesBps={feesBps} variant={market.league === "stocks" ? "stock-target" : "factory"} onClose={() => setSelection(null)} />
  </div>;
}

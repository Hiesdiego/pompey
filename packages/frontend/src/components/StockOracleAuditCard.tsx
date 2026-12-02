"use client";
import { InfoDisclosure } from "./InfoDisclosure";

import { useState } from "react";
import Link from "next/link";
import { Copy, ExternalLink, ShieldCheck } from "lucide-react";
import { formatUnits } from "viem";
import {
  STOCK_ACTIVE_CHAIN,
  STOCK_CONTRACTS,
  STOCK_PRICE_DECIMALS,
  STOCK_SEASON_ID,
  type StockApiFixture,
} from "../lib/stockContracts";
import { formatSignedPctStock } from "../lib/stockFormat";
import type { StockFullSnapshot } from "./StockPostMatchPanel";

/**
 * StockOracleAuditCard, full-time audit for stock fixtures.
 *
 * Target location in the repo:
 *   packages/frontend/src/components/StockOracleAuditCard.tsx
 *
 * This is the stock mirror of the crypto OracleAuditCard in
 * ./OracleAuditCard.tsx: same layout, same copy-or-explorer address
 * box, same kickoff and full-time rows with the % change. Only the
 * data source differs: the stock price oracle address, the stock
 * season id, NAV prices at 1e8, and the stock scoring line
 * (the banded goal scale). The last-NAV rule is stated plainly, with its
 * limit: it covers a healthy but quiet feed, it does not fix a team
 * with no NAV at all.
 *
 * No settlement transaction link is rendered here. There is no
 * NEXT_PUBLIC_STOCK_PRICE_ORACLE_DEPLOY_BLOCK env var in this build,
 * so no event-log read backs the settled scoreline; the scoreline
 * shown comes from the backend fixture record, and the card says so.
 * Add the link when a stock deploy-block env var and an event read
 * land, following useSettledScoreline on the crypto side.
 */

function priceChange(start: bigint, end: bigint): number | null {
  if (start <= 0n || end <= 0n) return null;
  return ((Number(end) - Number(start)) / Number(start)) * 100;
}

export function StockOracleAuditCard({
  fixture, snapshot, scoreline,
}: {
  fixture: StockApiFixture;
  snapshot: StockFullSnapshot | null;
  scoreline: { homeGoals: number; awayGoals: number } | null;
}) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const oracle = STOCK_CONTRACTS.priceOracle;
  const explorer = STOCK_ACTIVE_CHAIN.blockExplorers?.default.url;
  const settled = snapshot?.endSubmitted === true;
  const rows = snapshot ? [
    { name: fixture.home?.name ?? "Home", start: snapshot.homeStart, end: snapshot.homeEnd },
    { name: fixture.away?.name ?? "Away", start: snapshot.awayStart, end: snapshot.awayEnd },
  ] : [];

  const copyAddress = async () => {
    if (!oracle) return;
    try {
      await navigator.clipboard.writeText(oracle);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  };

  return <InfoDisclosure title="Oracle inputs & settlement evidence" className="mb-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[.18em] text-[#1D4ED8] dark:text-[#7db3ff]"><ShieldCheck className="h-4 w-4" /> Full-time audit</p>
        <h2 id="stock-oracle-audit-title" className="mt-1 font-display text-lg font-extrabold">Check the oracle result yourself</h2>
      </div>
      <span className="rounded-full bg-[#2E7CF6]/10 px-3 py-1 text-xs font-bold text-[#1D4ED8] dark:text-[#7db3ff]">{STOCK_ACTIVE_CHAIN.name} · Season {STOCK_SEASON_ID.toString()} · Fixture {fixture.fixtureId}</span>
    </div>

    <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">
      {fixture.forfeit ? "A forfeit is recorded through the StockResultEngine because usable performance data was missing. It awards the opponent a 3–0 win without a normal price-based score calculation. " : "The full-time score is calculated by the StockPriceOracle contract from its recorded kickoff and final NAV snapshots. "}
      These snapshots are submitted by TICKR&apos;s authorized backend signer; the on-chain record makes the inputs and scoring calculation auditable, but does not independently prove the external NAV values were correct.
      When the feed is healthy but quiet, the last NAV within the 24h heartbeat counts as the end price. That rule does not fix a team with no NAV at all.
    </p>

    {fixture.forfeit ? <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">A complete final-price snapshot is not required for a forfeit. Inspect the result engine&apos;s events and the pool settlement to verify this result.</p> : settled ? <div className="mt-4 grid gap-2 sm:grid-cols-2">
      {rows.map((row) => {
        const change = priceChange(row.start, row.end);
        return <div key={row.name} className="rounded-2xl border border-black/[.07] bg-black/[.025] p-4 dark:border-white/[.08] dark:bg-white/[.025]">
          <p className="mb-2 text-sm font-bold">{row.name}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-zinc-500">Kickoff</dt><dd className="text-right font-mono tabular-nums">${formatUnits(row.start, STOCK_PRICE_DECIMALS)}</dd>
            <dt className="text-zinc-500">Full time</dt><dd className="text-right font-mono tabular-nums">${formatUnits(row.end, STOCK_PRICE_DECIMALS)}</dd>
            <dt className="text-zinc-500">Change</dt><dd className="text-right font-bold tabular-nums">{change === null ? "–" : formatSignedPctStock(change)}</dd>
          </dl>
        </div>;
      })}
    </div> : <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">The oracle snapshot could not be loaded here. Open the contract below to inspect this fixture directly.</p>}

    {fixture.forfeit && scoreline ? <p className="mt-3 text-sm">Recorded forfeit score: <strong>{scoreline.homeGoals}–{scoreline.awayGoals}</strong>. This score comes from the fixture service; verify the result engine and pool events on the explorer.</p> : scoreline ? <p className="mt-3 text-sm">Settled scoreline <strong className="font-display tabular-nums">{scoreline.homeGoals}–{scoreline.awayGoals}</strong>. Goals follow the band table: under 0.10% scores 0, then 0.10%, 0.25%, 0.75%, 1.50%, 3.00% and 6.00% score 1 to 6 goals, and each full extra 3.00% past 6.00% adds one more, with no cap; negative goals are transferred to the other side.{fixture.forfeit ? " This result was decided by forfeit, 3-0 to the opponent of the side with no performance." : ""} The scoreline comes from the backend fixture record; check the contract&apos;s events for this fixture on the explorer to verify it on-chain.</p> : <p className="mt-3 text-xs text-zinc-500">The settled scoreline is unavailable in this view. Check the contract&apos;s events for this fixture on the explorer.</p>}

    <div className="mt-4 rounded-2xl border border-black/[.07] bg-black/[.025] p-4 dark:border-white/[.08] dark:bg-white/[.025]">
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">StockPriceOracle contract address</p>
      {oracle ? <div className="mt-1 flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all text-xs font-semibold">{oracle}</code>
        <button type="button" onClick={() => void copyAddress()} className="inline-flex items-center gap-1 rounded-lg border border-black/10 px-2 py-1 text-xs font-semibold hover:text-[#1D4ED8] dark:border-white/10" aria-label="Copy oracle contract address"><Copy className="h-3.5 w-3.5" /> {copyStatus === "copied" ? "Copied" : "Copy"}</button>
      </div> : <p className="mt-1 text-xs text-zinc-500">Oracle address is not configured for this deployment.</p>}
      {copyStatus === "failed" && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Could not copy. Select the address above to copy it manually.</p>}
    </div>
    <div className="mt-4 flex flex-wrap gap-3 text-xs font-bold">
      {oracle && explorer && <a href={`${explorer}/address/${oracle}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline dark:text-[#7db3ff]">View oracle contract <ExternalLink className="h-3.5 w-3.5" /></a>}
      {fixture.forfeit && STOCK_CONTRACTS.resultEngine && explorer && <a href={`${explorer}/address/${STOCK_CONTRACTS.resultEngine}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline dark:text-[#7db3ff]">View forfeit result engine <ExternalLink className="h-3.5 w-3.5" /></a>}
      <Link href="/about#audit" className="text-[#1D4ED8] hover:underline dark:text-[#7db3ff]">How the result is calculated</Link>
    </div>
  </InfoDisclosure>;
}

"use client";

import { InfoDisclosure } from "./InfoDisclosure";
import { ExternalLink, Flag, ShieldCheck } from "lucide-react";
import { formatUtcDateTime } from "../lib/utcTime";
import type { SettlementLeague } from "./ExceptionalOutcomeRules";

interface SettlementTransparencyProps {
  league: SettlementLeague;
  fixtureId: string;
  seasonId?: string;
  chainName: string;
  status: string;
  endMs: number | null;
  now: number;
  evidenceUrl?: string;
  settlementUrl?: string;
  startSubmitted?: boolean;
  endSubmitted?: boolean;
  poolSettled?: boolean;
  forfeit?: boolean;
  forfeitingTeam?: string;
  nobodyBackedWinner?: boolean;
}

export function SettlementTransparency({
  league, fixtureId, seasonId, chainName, status, endMs, now, evidenceUrl, settlementUrl,
  startSubmitted, endSubmitted, poolSettled, forfeit, forfeitingTeam, nobodyBackedWinner,
}: SettlementTransparencyProps) {
  const awaiting = status === "awaiting";
  const voided = status === "voided";
  const final = status === "settled" || status === "forfeit" || voided;
  const elapsed = endMs !== null && Number.isFinite(endMs) ? Math.max(0, Math.floor((now - endMs) / 60_000)) : null;
  const elapsedLabel = elapsed === null ? null : elapsed < 1 ? "less than a minute" : elapsed < 60 ? `${elapsed} min` : `${Math.floor(elapsed / 60)}h ${elapsed % 60}m`;
  const title = awaiting ? "Settlement pending" : voided ? "Voided · refund available" : forfeit ? "Settled by forfeit" : final ? "Settlement evidence" : "Settlement & oracle evidence";
  const stage = startSubmitted === false ? "Kickoff snapshot not yet recorded in this view."
    : endSubmitted === false ? "Final snapshot not yet recorded in this view."
      : endSubmitted === true && poolSettled === false ? "Final snapshot recorded; pool settlement is not yet reflected in this view."
        : "The final result is not yet available in this view.";
  const context = [
    `League: ${league}`, `Chain: ${chainName}`, ...(seasonId ? [`Season: ${seasonId}`] : []),
    `${league === "memes" ? "Clash" : "Fixture"}: ${fixtureId}`, `Status shown: ${status}`,
    ...(endMs !== null && Number.isFinite(endMs) ? [`Window end: ${new Date(endMs).toISOString()}`] : []),
    ...(evidenceUrl ? [`Contract evidence: ${evidenceUrl}`] : []),
    ...(settlementUrl ? [`Settlement contract: ${settlementUrl}`] : []),
  ].join("\n");
  const reportHref = `mailto:contact@tickrbase.top?subject=${encodeURIComponent(`Settlement issue: ${league} ${fixtureId}`)}&body=${encodeURIComponent(`${context}\n\nWhat looks wrong?\n\nTransaction hash or other evidence (optional):\n`)}`;

  return <InfoDisclosure title={awaiting && elapsedLabel ? `${title} - ${elapsedLabel}` : title} open={voided || Boolean(forfeit) || Boolean(nobodyBackedWinner)} className="mb-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold"><ShieldCheck className="h-5 w-5 shrink-0 text-[#2E7CF6]" />{title}</h2>
      <span className="text-sm text-zinc-500 dark:text-zinc-400">{chainName} · {seasonId ? `Season ${seasonId} · ` : ""}{league === "memes" ? "Clash" : "Fixture"} {fixtureId}</span>
    </div>
    <div className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-300">
      {awaiting ? <>
        <p className="font-semibold text-amber-700 dark:text-amber-300">{elapsedLabel ? `Awaiting settlement for ${elapsedLabel} after the match window ended.` : "The match window has ended; settlement is pending."}</p>
        {endMs !== null && Number.isFinite(endMs) && <p>Window ended <time dateTime={new Date(endMs).toISOString()}>{formatUtcDateTime(new Date(endMs).toISOString())}</time>.</p>}
        <p>{stage} The service has not published a specific delay reason or completion estimate.</p>
        <p>Possible causes include unavailable or rejected price data, verification checks, or a pending on-chain transaction. These are possible causes, not a confirmed diagnosis. Claims open after pool settlement; a pending result does not itself mean a void or refund.</p>
      </> : voided ? <p>{league === "stocks" ? "This fixture is marked void because neither side had usable performance data." : league === "memes" ? "This clash is marked void. Missing prices or the circuit breaker can cause a void; the specific reason is not supplied in this view." : "This fixture is marked void. The specific reason is not supplied in this view."} Reclaim your full stake through the refund action below; refunds require a claim.</p>
        : forfeit ? <p>{forfeitingTeam ? `${forfeitingTeam} forfeited` : "One side forfeited"} because usable performance data was missing. The opponent wins 3–0. This settles the pool as a result; losing picks are not refunded.</p>
          : final ? <p>The result shown comes from the fixture service. Inspect the recorded inputs and contract events below to verify settlement and payouts.</p>
            : <p>Live scores are provisional. The recorded kickoff and final snapshots determine the result; claims open after on-chain pool settlement.</p>}
      {nobodyBackedWinner && !voided && <p className="rounded-xl bg-amber-500/10 p-3 font-semibold text-amber-800 dark:text-amber-200">Nobody backed this winning outcome. Under the settlement rule, the entire pool goes to the treasury; losing picks have no payout or refund.</p>}
    </div>
    <div className="mt-4 flex flex-wrap gap-4 text-sm font-bold text-[#1D4ED8] dark:text-[#7db3ff]">
      {evidenceUrl && <a href={evidenceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">Inspect on-chain evidence <ExternalLink className="h-4 w-4" /></a>}
      {settlementUrl && <a href={settlementUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">Inspect settlement &amp; refunds <ExternalLink className="h-4 w-4" /></a>}
      <a href={reportHref} className="inline-flex items-center gap-1 hover:underline"><Flag className="h-4 w-4" />Report a settlement issue</a>
    </div>
    <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Opens an email to contact@tickrbase.top with this match context. Include what looks wrong and any transaction hash. A report does not pause or reverse settlement.</p>
  </InfoDisclosure>;
}

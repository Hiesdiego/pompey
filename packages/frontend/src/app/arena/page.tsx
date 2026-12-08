"use client";

/**
 * Arena data page: Weekly Meme Cup bracket, past cups and rankings.
 *
 * Target location in the repo:
 *   packages/frontend/src/app/arena/page.tsx
 *
 * Same surface-card styling as the rest of the app. Three sections:
 *   1. The current cup bracket. Rounds render as stacked sections,
 *      ties show seeds, logos, the linked clash and the winner. Every
 *      tie has two memes: the field is cut to the largest power of
 *      two at or below the qualifier count, so there are no byes.
 *   2. Past cups: week, champion and runner-up with logos.
 *   3. Rankings: rank, logo, name, points, wins, losses and titles,
 *      up to 140 rows. Rankings come from cup matches only. They
 *      never affect qualification or seeding, and the table says so.
 */

import Link from "next/link";
import { Check, Trophy } from "lucide-react";
import { useArenaCups, useArenaRankings, useCurrentCup } from "../../lib/query/useArena";
import type { CupTie, RankingSide } from "../../lib/arenaContracts";
import { arenaDisplaySymbol } from "../../lib/arenaContracts";
import { cupBracketRoundLabel } from "../../lib/arenaCupRounds";
import { formatUtcDate } from "../../lib/utcTime";
import { MemeLogo } from "../../components/MemeLogo";
import { SectionTitle, EmptyState, ErrorState, SkeletonCards } from "../../components/States";
import { cn } from "../../lib/cn";

function SideRow({ side, seed, isWinner }: { side: RankingSide | null; seed: number | null; isWinner: boolean }) {
  if (!side) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-black/[.03] px-3 py-2 text-sm text-zinc-500 dark:bg-white/[.04]">
        <span className="text-xs font-bold tabular-nums">{seed !== null ? `#${seed}` : ""}</span>
        <span>To be decided</span>
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-sm",
        isWinner ? "bg-emerald-500/[.08] font-bold" : "bg-black/[.03] dark:bg-white/[.04]"
      )}
    >
      <span className="w-6 shrink-0 text-xs font-bold tabular-nums text-zinc-500">{seed !== null ? `#${seed}` : ""}</span>
      <MemeLogo symbol={side.symbol} logoUrl={side.logoUrl} imageUrl={side.imageUrl} size={28} />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-semibold">{side.name}</span>
        <span className="block break-words text-xs text-zinc-500">{arenaDisplaySymbol(side.symbol)}</span>
      </span>
      {isWinner && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400" aria-label="Winner"><Check className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Winner</span></span>}
    </div>
  );
}

function TieCard({ tie }: { tie: CupTie }) {
  const stakingOpen = tie.clashId !== null && !tie.winner && tie.scheduledKickoff !== undefined && Date.now() / 1000 < tie.scheduledKickoff;
  const winnerIsA = tie.winner !== null && tie.memeA !== null && tie.winner.toLowerCase() === tie.memeA.address.toLowerCase();
  const winnerIsB = tie.winner !== null && tie.memeB !== null && tie.winner.toLowerCase() === tie.memeB.address.toLowerCase();
  const body = (
    <div className="space-y-2">
      <SideRow side={tie.memeA} seed={tie.seedA} isWinner={winnerIsA} />
      <SideRow side={tie.memeB} seed={tie.seedB} isWinner={winnerIsB} />
      <p className="text-xs text-zinc-500">
        {stakingOpen ? "Staking open" : tie.memeB === null && tie.memeA !== null
          ? "Waiting for the opponent to be decided."
          : tie.status === "settled"
            ? tie.advancementReason ? "Higher seed advances, no valid match result" : "Settled"
            : tie.status === "inplay"
              ? "In play"
              : tie.status === "voided"
                ? "Voided"
                : "Upcoming"}
        {tie.clashId !== null ? ` · Clash #${tie.clashId}` : ""}
      </p>
      {tie.scheduledKickoff && !tie.winner && (
        <p className="text-xs text-zinc-500">Kickoff: {new Date(tie.scheduledKickoff * 1000).toLocaleString("en-GB", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} UTC</p>
      )}
    </div>
  );
  if (tie.clashId !== null) {
    return (
      <Link href={`/arena/clash/${tie.clashId}`} className="surface-card block min-w-0 rounded-2xl p-3 transition hover:border-[#2E7CF6]/40 sm:p-4">
        {body}
      </Link>
    );
  }
  return <div className="surface-card min-w-0 rounded-2xl p-3 sm:p-4">{body}</div>;
}

function CupSide({ label, side }: { label: string; side: RankingSide | null }) {
  return (
    <div className="grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
      <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">{label}</span>
      <span className="flex min-w-0 items-center gap-2">{side ? (
        <>
          <MemeLogo symbol={side.symbol} logoUrl={side.logoUrl} imageUrl={side.imageUrl} size={24} />
          <span className="min-w-0 break-words text-sm font-semibold">{side.name}<span className="block text-xs font-normal text-zinc-500">{arenaDisplaySymbol(side.symbol)}</span></span>
        </>
      ) : (
        <span className="text-zinc-500">To be decided</span>
      )}</span>
    </div>
  );
}

export default function ArenaPage() {
  const currentCupQuery = useCurrentCup();
  const cupsQuery = useArenaCups();
  const rankingsQuery = useArenaRankings();

  const cup = currentCupQuery.data?.cup ?? null;
  const cups = (cupsQuery.data?.cups ?? []).filter((cup) => cup.status === "completed");
  const rankings = (rankingsQuery.data?.rankings ?? []).slice(0, 140);
  const symbolCounts = new Map<string, number>();
  for (const row of rankings) {
    const key = arenaDisplaySymbol(row.symbol).toUpperCase();
    symbolCounts.set(key, (symbolCounts.get(key) ?? 0) + 1);
  }
  const rankingSymbol = (row: typeof rankings[number]) => {
    const symbol = arenaDisplaySymbol(row.symbol);
    return (symbolCounts.get(symbol.toUpperCase()) ?? 0) > 1
      ? `${symbol} (${row.address.slice(0, 8)}...${row.address.slice(-6)})` : symbol;
  };
  const loading = currentCupQuery.isLoading || cupsQuery.isLoading || rankingsQuery.isLoading;
  const error = currentCupQuery.error ?? cupsQuery.error ?? rankingsQuery.error;

  if (loading) {
    return (
      <div className="py-10">
        <SectionTitle title="Meme Arena" />
        <SkeletonCards cards={6} />
      </div>
    );
  }
  if (error && !cup && cups.length === 0 && rankings.length === 0) {
    return (
      <div className="py-10">
        <SectionTitle title="Meme Arena" />
        <ErrorState message={error instanceof Error ? error.message : "Could not load arena data."} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  return (
    <div className="min-w-0 pb-14">
      <div className="mb-5 rounded-2xl border border-pink-500/20 bg-gradient-to-br from-pink-500/15 via-fuchsia-500/5 to-transparent p-4 sm:mb-6 sm:rounded-3xl sm:p-6"><p className="mb-2 text-xs font-bold uppercase tracking-widest text-pink-600 dark:text-pink-400 sm:text-sm">The Weekly Meme Cup</p><h1 className="font-display text-2xl font-black sm:text-3xl">Meme Arena</h1><p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">Follow the bracket, celebrate the champions, and track the memes climbing the rankings.</p></div>
      <p className="mb-8 max-w-2xl text-sm leading-6 text-zinc-500 dark:text-zinc-400">
        The Weekly Meme Cup and the cup rankings. Memes qualify on age, liquidity and trailing 7 day volume. Rankings come from cup matches only and never affect qualification or seeding.
      </p>

      <section className="mb-10">
        <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold text-zinc-950 dark:text-white">
          <Trophy className="h-5 w-5 text-amber-500" /> Current cup
        </h2>
        {currentCupQuery.isError ? <ErrorState message="Could not load the current cup." onRetry={() => void currentCupQuery.refetch()} /> : !cup ? (
          <EmptyState title="No cup running right now" message="The next cup is seeded on Monday at 00:00 UTC. Past cups and rankings are below." />
        ) : (
          <div className="space-y-8">
            <p className="text-sm text-zinc-500">
              Week of {formatUtcDate(cup.weekStart)} · Status: {cup.status}
            </p>
            {cup.rulesVersion === 2 && <p className="text-sm text-zinc-500">12-hour matches. One 5-hour replay if time allows. Staking opens when each pairing is registered and closes at kickoff. If no valid result is available by the round deadline, the original higher seed advances and earns a rankings win. Voided stakes remain refundable.</p>}
            {cup.rounds.map((round) => (
              <div key={round.round}>
                <h3 className="mb-3 font-display text-base font-bold">{cupBracketRoundLabel(round, cup.bracketSize)}</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {round.ties.map((tie) => (
                    <TieCard key={tie.tieIndex} tie={tie} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section id="past-cups" className="mb-10 scroll-mt-36">
        <h2 className="mb-4 font-display text-lg font-bold text-zinc-950 dark:text-white">Past cups</h2>
        {cupsQuery.isError ? <ErrorState message="Could not load past cups." onRetry={() => void cupsQuery.refetch()} /> : cups.length === 0 ? (
          <EmptyState title="No past cups yet" message="Finished cups will appear here with their champion and runner-up." />
        ) : (
          <div className="space-y-3">
            {cups.map((past) => (
              <div key={String(past.id)} className="surface-card min-w-0 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-display text-sm font-bold tabular-nums">{formatUtcDate(past.weekStart)}</span>
                <span className="text-xs text-zinc-500">{past.bracketSize} bracket · {past.fieldSize} qualified</span></div>
                <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2"><CupSide label="Champion" side={past.champion} />
                <CupSide label="Runner-up" side={past.runnerUp} /></div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-display text-lg font-bold text-zinc-950 dark:text-white">Rankings</h2>
        <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
          Elo style points from cup advances, starting at 1000. Each decided pairing counts once, including tiebreak advances; byes do not count. Rankings never affect qualification or seeding.
          {rankingsQuery.data?.updatedAt ? ` Updated ${formatUtcDate(rankingsQuery.data.updatedAt)}.` : ""}
        </p>
        {rankingsQuery.isError ? <ErrorState message="Could not load rankings." onRetry={() => void rankingsQuery.refetch()} /> : rankings.length === 0 ? (
          <EmptyState title="No rankings yet" message="Rankings appear after the first contested cup pairing is decided." />
        ) : (
          <>
          <ol aria-label="Meme cup rankings" className="space-y-3 sm:hidden">
            {rankings.map((row) => <li key={row.address} className="surface-card min-w-0 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="shrink-0 font-display text-sm font-bold tabular-nums text-zinc-500">#{row.rank}</span>
                <MemeLogo symbol={row.symbol} logoUrl={row.logoUrl} imageUrl={row.imageUrl} size={32} />
                <div className="min-w-0 flex-1"><p className="break-words text-sm font-bold">{row.name}</p><p className="break-words text-xs text-zinc-500" title={row.address}>{rankingSymbol(row)}</p></div>
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-3"><span className="text-xs text-zinc-500">Points</span><span className="font-display text-lg font-bold tabular-nums">{row.points.toLocaleString()}</span></div>
              <dl className="mt-3 grid grid-cols-4 gap-2 border-t border-black/[.06] pt-3 dark:border-white/[.07]">
                {[["Wins", row.wins], ["Losses", row.losses], ["Cups", row.appearances], ["Titles", row.titles]].map(([label, value]) => <div key={label}><dt className="text-xs text-zinc-500">{label}</dt><dd className="mt-1 text-sm font-bold tabular-nums">{value}</dd></div>)}
              </dl>
            </li>)}
          </ol>
          <div role="region" aria-label="Meme cup rankings table" tabIndex={0} className="surface-card hidden max-w-full overflow-x-auto rounded-2xl sm:block">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-black/[.06] text-xs uppercase tracking-wider text-zinc-400 dark:border-white/[.07]">
                  <th className="px-4 py-3 font-bold">Rank</th>
                  <th className="px-4 py-3 font-bold">Meme</th>
                  <th className="px-4 py-3 text-right font-bold">Points</th>
                  <th className="px-4 py-3 text-right font-bold">Wins</th>
                  <th className="px-4 py-3 text-right font-bold">Losses</th>
                  <th className="px-4 py-3 text-right font-bold">Cups</th>
                  <th className="px-4 py-3 text-right font-bold">Titles</th>
                </tr>
              </thead>
              <tbody>
                {rankings.map((row) => (
                  <tr key={row.address} className="border-b border-black/[.04] last:border-0 dark:border-white/[.05]">
                    <td className="px-4 py-3 font-display font-bold tabular-nums">{row.rank}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <MemeLogo symbol={row.symbol} logoUrl={row.logoUrl} imageUrl={row.imageUrl} size={28} />
                        <span className="min-w-0 max-w-60"><span className="block truncate font-semibold" title={row.name}>{row.name}</span><span className="block truncate text-xs text-zinc-500" title={row.address}>{rankingSymbol(row)}</span></span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-display font-bold tabular-nums">{row.points.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.wins}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.losses}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.appearances}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.titles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}

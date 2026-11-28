"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { stockApi, STOCK_CONTRACTS, STOCK_PRICE_ORACLE_ABI, STOCK_PRICE_DECIMALS, type StockApiFixture, type StockApiPrice } from "../lib/stockContracts";
import { STOCK_SEASON_FIRST_DAY, STOCK_SEASON_LAST_DAY, STOCK_TOTAL_ROUNDS, stockScoreline, formatSignedPctStock } from "../lib/stockFormat";
import { getPublicClient } from "../hooks/usePublicClient";
import { StockPredictions } from "./StockPredictions";
import { StockFixtureCard, stockFixtureStatus } from "./StockFixtureCard";
import { StockLeagueTable, StockTeamBadge } from "./StockLeagueTable";
import { StockScoringExplainer } from "./StockScoringExplainer";
import { EmptyState, SkeletonCards } from "./States";

const linkStyle = "inline-flex items-center justify-center rounded-xl border border-black/10 px-4 py-2.5 text-sm font-semibold transition hover:bg-blue-500/10 dark:border-white/15";
const time = (f: StockApiFixture) => Date.parse(f.kickoff ?? f.scheduledKickoff ?? f.windowStart);

function Section({ title, children, href, label = "View all" }: { title: string; children: ReactNode; href?: string; label?: string }) {
  return <section className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-bold">{title}</h2>{href && <Link href={href} className="text-sm font-semibold text-blue-600 dark:text-blue-300">{label}</Link>}</div>{children}</section>;
}

function MatchCard({ fixture, prices }: { fixture: StockApiFixture; prices: Record<number, StockApiPrice> }) {
  const live = stockFixtureStatus(fixture) === "live";
  const snapshot = useQuery({
    queryKey: ["tickr", "stocks", "snapshot", fixture.seasonId, fixture.fixtureId],
    enabled: live && Boolean(STOCK_CONTRACTS.priceOracle),
    queryFn: () => getPublicClient().readContract({ address: STOCK_CONTRACTS.priceOracle as `0x${string}`, abi: STOCK_PRICE_ORACLE_ABI, functionName: "getSnapshot", args: [BigInt(fixture.seasonId), BigInt(fixture.fixtureId)] }),
    refetchInterval: live ? 30_000 : false,
  });
  const pct = (teamId: number | undefined, start: bigint | undefined) => {
    const row = teamId === undefined ? undefined : prices[teamId];
    if (!row?.ok || !row.price || !start || start <= 0n) return null;
    const current = Number(row.price);
    const initial = Number(start) / 10 ** STOCK_PRICE_DECIMALS;
    return Number.isFinite(current) && current > 0 ? (current / initial - 1) * 100 : null;
  };
  const h = snapshot.data?.startSubmitted ? pct(fixture.home?.teamId, snapshot.data.homeStart) : null;
  const a = snapshot.data?.startSubmitted ? pct(fixture.away?.teamId, snapshot.data.awayStart) : null;
  const score = h !== null && a !== null ? stockScoreline(h, a) : null;
  return <div><StockFixtureCard fixture={fixture} liveScore={score ? [score.homeGoals, score.awayGoals] : null} />{live && <p className="mt-2 px-2 text-sm text-zinc-500">{h !== null && a !== null ? `${fixture.home?.symbol} ${formatSignedPctStock(h)} · ${fixture.away?.symbol} ${formatSignedPctStock(a)}` : "Waiting for usable prices. Open the match for feed details."}</p>}</div>;
}

export function StocksHub() {
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(0);
  // Advance time-based fixture states even when API data is unchanged.
  useEffect(() => { setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(timer); }, []);
  const fixtures = useQuery({ queryKey: ["tickr", "stocks", "fixtures"], queryFn: stockApi.fixtures, refetchInterval: 30_000 });
  const table = useQuery({ queryKey: ["tickr", "stocks", "table"], queryFn: stockApi.table, refetchInterval: 30_000 });
  const feed = useQuery({ queryKey: ["tickr", "stocks", "prices"], queryFn: stockApi.prices, refetchInterval: 30_000 });
  const prices = Object.fromEntries((feed.data ?? []).map(row => [row.teamId, row]));
  const all = (fixtures.data ?? []).filter(f => f.home && f.away);
  const matches = all.filter(f => `${f.home?.name} ${f.home?.symbol} ${f.away?.name} ${f.away?.symbol}`.toLowerCase().includes(search.trim().toLowerCase()));
  const live = matches.filter(f => stockFixtureStatus(f) === "live");
  const awaiting = matches.filter(f => stockFixtureStatus(f) === "awaiting");
  const upcoming = matches.filter(f => ["upcoming", "scheduled", "tba"].includes(stockFixtureStatus(f))).sort((a, b) => time(a) - time(b));
  const results = matches.filter(f => ["settled", "forfeit", "voided"].includes(stockFixtureStatus(f))).sort((a, b) => time(b) - time(a));
  const round = [...all].sort((a, b) => time(a) - time(b)).find(f => !f.settled && !f.voided)?.matchdayIndex;
  const cards = (items: StockApiFixture[], limit = 6) => <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{items.slice(0, limit).map(f => <MatchCard key={`${f.seasonId}:${f.fixtureId}`} fixture={f} prices={feed.isError ? {} : prices} />)}</div>;
  const tableReady = table.data?.every(r => Number.isFinite(r.goalsFor) && Number.isFinite(r.goalsAgainst));
  return <div className="space-y-10 pb-8">
    <header className="overflow-hidden rounded-[2rem] border border-blue-500/20 bg-gradient-to-br from-blue-500/15 via-blue-500/5 to-emerald-500/10 p-6 sm:p-10">
      <p className="text-sm font-bold uppercase tracking-widest text-blue-600 dark:text-blue-300">Season 1 · {STOCK_SEASON_FIRST_DAY} to {STOCK_SEASON_LAST_DAY}</p>
      <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight sm:text-6xl">Stock League</h1>
      <p className="mt-4 max-w-2xl text-lg text-zinc-600 dark:text-zinc-300">Back the stock you think will outperform its opponent. Follow the price moves, watch the score, and claim your winnings.</p>
      <div className="mt-6 flex flex-wrap gap-2 text-sm font-semibold">{["1-hour matches", "Banded scoring", "Stake TICK", round === undefined ? `${STOCK_TOTAL_ROUNDS} rounds` : `Round ${round + 1} of ${STOCK_TOTAL_ROUNDS}`].map(text => <span key={text} className="rounded-full bg-white/70 px-3 py-2 dark:bg-white/10">{text}</span>)}</div>
      <nav aria-label="Stock League" className="mt-6 flex flex-wrap gap-3"><a href="#stock-matches" className={`${linkStyle} bg-blue-600 text-white`}>Explore matches</a><Link href="/standings?league=stocks" className={linkStyle}>Standings</Link><a href="#stock-rules" className={linkStyle}>How to play</a></nav>
    </header>
    <div id="stock-matches" className="scroll-mt-24"><label htmlFor="stock-search" className="mb-2 block text-sm font-semibold">Find a stock match</label><input id="stock-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search company or ticker" className="w-full rounded-xl border border-black/15 bg-transparent px-4 py-3 dark:border-white/15" /></div>
    {fixtures.isError && <div role="alert" className="glass rounded-2xl p-5">{fixtures.data ? "Match updates are unavailable. Showing the last loaded fixtures." : "Stock fixtures are temporarily unavailable."} <button onClick={() => void fixtures.refetch()} className="font-semibold underline">Retry</button></div>}
    {fixtures.isLoading ? <div role="status" aria-label="Loading stock matches"><SkeletonCards cards={6} /></div> : <>
      {live.length > 0 && <Section title="Live now">{cards(live, live.length)}</Section>}
      {awaiting.length > 0 && <Section title="Awaiting settlement">{cards(awaiting)}</Section>}
      <Section title="Upcoming matches" href="/fixtures?league=stocks" label="All stock fixtures">{upcoming.length ? cards(upcoming) : <EmptyState title={search ? "No upcoming matches match your search" : "No upcoming matches"} message="Check the results below or return for the next round." />}</Section>
    </>}
    <Section title="Your stock predictions">{!fixtures.data ? <p role="status">{fixtures.isError ? "Load stock fixtures to see your predictions." : "Loading stock fixtures…"}</p> : <StockPredictions fixtures={all} />}</Section>
    <Section title="League standings" href="/standings?league=stocks" label="Full standings">{table.isError ? <p role="alert">Standings are temporarily unavailable. <button onClick={() => void table.refetch()} className="underline">Retry</button></p> : table.isLoading ? <p role="status">Loading standings…</p> : !table.data?.length ? <EmptyState title="The table is waiting for results" /> : !tableReady ? <p role="status">Goal totals are syncing. Standings will appear when the scan finishes.</p> : <StockLeagueTable rows={table.data} compact limit={6} />}</Section>
    {results.length > 0 && <Section title="Latest results" href="/fixtures?league=stocks">{cards(results)}</Section>}
    <Section title="Stock reference prices"><p className="text-sm text-zinc-500">NAV reference prices can remain unchanged between updates. Open a match for its settlement evidence.</p>
      {feed.isError ? <p role="alert">Price updates are unavailable. <button onClick={() => void feed.refetch()} className="underline">Retry</button></p> : feed.isLoading ? <p role="status">Loading reference prices…</p> : !feed.data?.length ? <EmptyState title="No reference prices available" /> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{feed.data.map(row => {
        const updated = row.navPriceUpdatedAt ? Date.parse(row.navPriceUpdatedAt) : NaN;
        const old = Number.isFinite(updated) && now > 0 && now - updated > 86_400_000;
        return <div key={row.teamId} className="glass rounded-2xl p-4"><StockTeamBadge teamId={row.teamId} /><p className="mt-3 font-display text-xl font-bold tabular-nums">{row.ok && row.price && Number.isFinite(Number(row.price)) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(Number(row.price)) : "Price unavailable"}</p><p className="mt-2 text-sm text-zinc-500">{!row.ok ? "Feed unavailable" : old ? "NAV older than 24 hours" : "Latest reference NAV"}</p><p className="mt-1 text-sm text-zinc-500">{Number.isFinite(updated) ? <time dateTime={row.navPriceUpdatedAt!}>{new Date(updated).toUTCString()}</time> : "Update time unavailable"}</p></div>;
      })}</div>}
    </Section>
    <section id="stock-rules" className="scroll-mt-24 space-y-4"><h2 className="font-display text-xl font-bold">Make your first stock prediction</h2><div className="grid gap-4 sm:grid-cols-3">{[["Pick a match", "Choose an upcoming fixture, then back Home, Draw, or Away."], ["Stake and watch", "Stake TICK before betting closes. Price movements determine the score using goal bands."], ["Claim after settlement", "Winning stakes share the pool after the fee. Your estimated payout can change while others stake."]].map(([title, body]) => <div key={title} className="glass rounded-2xl p-5"><h3 className="font-bold">{title}</h3><p className="mt-2 text-zinc-500">{body}</p></div>)}</div><StockScoringExplainer compact /><p className="text-sm text-zinc-500">If nobody backed the winning outcome, the pool goes to the treasury. Voided matches refund stakes. <a href="https://docs.tickrbase.top/stock-league/scoring" className="font-semibold text-blue-600 dark:text-blue-300">Read the full stock rules</a>.</p></section>
  </div>;
}

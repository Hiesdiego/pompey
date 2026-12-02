/**
 * Markets page (v0.3): the permissionless outright-markets board.
 *
 * Two sections:
 * - Featured markets (league-created templates, e.g. Matchday Top Gainer)
 * - Community markets (created by anyone via the factory)
 *
 * Market cards share the homepage layout, with template-specific questions,
 * team identity, live pool shares, and close-time context.
 */

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useTeams } from "../../hooks/useTeams";
import {
  MARKET_FACTORY_ADDRESS,
  TEMPLATES,
} from "../../lib/marketFactory";
import { EmptyState, SkeletonCards } from "../../components/States";
import { api } from "../../lib/api";
import { useMarkets as useCachedMarkets } from "../../lib/query/useMarkets";
import { useFactoryEvents } from "../../lib/query/useFactoryEvents";
import { usePriceFeed } from "../../lib/price/usePriceFeed";
import { useMarketFees } from "../../lib/query/useMarketFees";
import { MarketCard, type MarketSummary } from "../../components/MarketCard";
import { useStockMarkets } from "../../lib/query/useStockMarkets";
import { stockCardDataFromSummary, StockMarketCard } from "../../components/StockMarketCard";
import { useArenaClashes } from "../../lib/query/useArena";
import { stockPriceTargetQuestion, stockDisplaySymbol, STOCK_MARKET_FACTORY_ADDRESS } from "../../lib/stockMarketContracts";
import { ARENA_CLASH_FACTORY_ADDRESS } from "../../lib/arenaContracts";
import { marketQuestion } from "../../lib/marketQuestion";
import { queryClient } from "../../lib/query/queryClient";
import { qks } from "../../lib/query/keys";
import { MemeClashCard } from "../../components/MemeClashCard";

function useMarkets() {
  const { markets: summaries, error: queryError, dataUpdatedAt } = useCachedMarkets();
  useFactoryEvents();
  const markets = useMemo<MarketSummary[] | null>(() => summaries?.map((s) => ({
    id: BigInt(s.id),
    marketKey: s.marketKey ?? String(s.id),
    factoryAddress: s.factoryAddress ?? MARKET_FACTORY_ADDRESS,
    templateId: s.templateId,
    creator: s.creator,
    creatorName: s.creatorName,
    bettingCloseTime: BigInt(s.bettingCloseTime),
    endTime: BigInt(s.endTime),
    outcomeCount: s.outcomeCount,
    seedAmount: BigInt(s.seedAmount),
    totalStaked: BigInt(s.totalStaked),
    state: s.state,
    winnerBitmap: BigInt(s.winnerBitmap),
    payoutPerShare: BigInt(s.payoutPerShare),
    params: s.params as `0x${string}`,
    outcomeTotals: s.outcomeTotals.map((t) => BigInt(t)),
    lastStakeAt: 0,
  })) ?? null, [summaries]);
  return { markets, error: queryError?.message ?? null, updatedAt: dataUpdatedAt };
}

export default function MarketsPage() {
  const crypto = useMarkets();
  const stock = useStockMarkets();
  const arena = useArenaClashes();
  const { feesBps } = useMarketFees();
  const { teams } = useTeams();
  const { prices, status: priceStatus } = usePriceFeed(true);
  const [league, setLeague] = useState("all");
  const [state, setState] = useState("active");
  const [format, setFormat] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("closing");
  const [now, setNow] = useState(() => Date.now());
  const fixturesQuery = useQuery({ queryKey: ["market-fixture-directory"], queryFn: api.fixtures, staleTime: 60_000 });
  const fixtures = useMemo(() => new Map((fixturesQuery.data ?? []).map((f) => [f.fixtureId, f])), [fixturesQuery.data]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(timer); }, []);
  const entries = [
    ...(crypto.markets ?? []).map((m) => ({ kind: "crypto" as const, key: m.marketKey, market: m, title: marketQuestion(m.templateId, m.params, teams ?? [], fixtures), format: String(m.templateId), close: Number(m.bettingCloseTime) * 1000, end: Number(m.endTime) * 1000, pool: m.totalStaked + m.seedAmount, state: m.state, id: m.id })),
    ...(stock.data?.markets ?? []).map((m) => ({ kind: "stocks" as const, key: `s-${m.id}`, market: m, title: stockPriceTargetQuestion(stockDisplaySymbol(m.symbol), m.targetPrice, m.above, m.endTime * 1000), format: String(TEMPLATES.TARGET), close: m.bettingCloseTime * 1000, end: m.endTime * 1000, pool: BigInt(m.totalStaked) + BigInt(m.seedAmount), state: m.state, id: BigInt(m.id) })),
    ...(arena.data?.clashes ?? []).map((m) => ({ kind: "memes" as const, key: `clash-${m.id}`, market: m, title: `${m.memeSymbol} vs ${m.opponentSymbol}`, format: "clash", close: m.windowStart * 1000, end: m.windowEnd * 1000, pool: BigInt(m.totalStaked) + BigInt(m.seedAmount), state: m.state, id: BigInt(m.id) })),
  ];
  const matches = entries.filter((e) => (league === "all" || e.kind === league)
    && (format === "all" || e.format === format)
    && e.title.toLowerCase().includes(search.trim().toLowerCase())
    && (state === "active" ? e.state === 0 : state === "open" ? e.state === 0 && e.close > now : state === "closing" ? e.state === 0 && e.close > now && e.close <= now + 3_600_000 : state === "awaiting" ? e.state === 0 && e.close <= now : e.state !== 0))
    .sort((a, b) => sort === "pool" ? a.pool > b.pool ? -1 : a.pool < b.pool ? 1 : a.key.localeCompare(b.key) : sort === "deadline" ? b.end - a.end || a.key.localeCompare(b.key) : a.close - b.close || a.key.localeCompare(b.key));
  const loading = (league === "all" || league === "crypto") && !crypto.markets && !crypto.error
    || (league === "all" || league === "stocks") && Boolean(STOCK_MARKET_FACTORY_ADDRESS) && stock.isPending
    || (league === "all" || league === "memes") && Boolean(ARENA_CLASH_FACTORY_ADDRESS) && arena.isPending;
  const selectClass = "min-h-12 min-w-0 rounded-xl bg-black/[.04] px-4 text-sm font-semibold dark:bg-white/[.07]";
  return <div className="space-y-6 pb-12">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm font-bold text-[#2E7CF6]">Find your next prediction</p><h1 className="mt-2 font-display text-3xl font-black sm:text-4xl">Markets, in one place.</h1><p className="mt-3 max-w-xl text-base text-zinc-500">Browse by league, compare pools, and make your pick.</p></div><div className="flex flex-wrap gap-3"><Link href="/claims" className="btn-secondary">Claim payouts</Link><Link href="/markets/create" className="gradient-cta inline-flex min-h-12 items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold"><Plus className="h-4 w-4" /> Create market</Link></div></div>
    <section className="surface-card p-4 sm:p-5" aria-label="Search and filter markets">
      <div className="flex flex-wrap gap-2" aria-label="Leagues">{[["all","All leagues"],["crypto","Crypto"],["stocks","Stocks"],["memes","Meme Arena"]].map(([key,label]) => <button key={key} type="button" aria-pressed={league === key} onClick={() => setLeague(key)} className={`min-h-11 rounded-xl px-4 py-2.5 text-sm font-bold transition ${league === key ? "bg-[#2E7CF6] text-white" : "bg-black/[.04] text-zinc-600 hover:bg-black/[.08] dark:bg-white/[.05] dark:text-zinc-300"}`}>{label}<span className="ml-2 opacity-65">{entries.filter((e) => (key === "all" || e.kind === key) && e.state === 0).length}</span></button>)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1fr)_170px_180px_170px]">
        <input aria-label="Search markets by asset or question" type="search" placeholder="Search assets or questions..." value={search} onChange={(e) => setSearch(e.target.value)} className={selectClass} />
        <select aria-label="Market status" className={selectClass} value={state} onChange={(e) => setState(e.target.value)}><option value="active">All active</option><option value="open">Open for staking</option><option value="closing">Closing in an hour</option><option value="awaiting">Betting closed</option><option value="settled">Resolved & voided</option></select>
        <select aria-label="Market format" className={selectClass} value={format} onChange={(e) => setFormat(e.target.value)}><option value="all">All formats</option><option value={TEMPLATES.TARGET}>Price targets</option><option value={TEMPLATES.TOP_GAINER}>Top gainer</option><option value={TEMPLATES.CHAMPION}>Season champion</option><option value={TEMPLATES.H2H}>Head to head</option><option value={TEMPLATES.SPREAD}>Fixture spreads</option><option value="clash">Meme clashes</option></select>
        <select aria-label="Sort markets" className={selectClass} value={sort} onChange={(e) => setSort(e.target.value)}><option value="closing">Closing first</option><option value="pool">Largest pool</option><option value="deadline">Latest deadline</option></select>
      </div>
    </section>
    <div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-sm font-semibold text-zinc-500">{matches.length} matching {matches.length === 1 ? "market" : "markets"}{loading ? " - more loading..." : ""}</p>{(search || league !== "all" || format !== "all" || state !== "active") && <button className="btn-secondary" onClick={() => { setSearch(""); setLeague("all"); setFormat("all"); setState("active"); }}>Reset filters</button>}</div>
    {crypto.error && (league === "all" || league === "crypto") && <p role="status" className="rounded-xl bg-amber-500/10 p-4 text-sm">Crypto markets could not refresh. <button className="font-bold text-[#2E7CF6]" onClick={() => void queryClient.invalidateQueries({ queryKey: qks.markets })}>Retry</button></p>}
    {stock.isError && (league === "all" || league === "stocks") && <p role="status" className="rounded-xl bg-amber-500/10 p-4 text-sm">Stock markets could not refresh. <button className="font-bold text-[#2E7CF6]" onClick={() => void stock.refetch()}>Retry</button></p>}
    {arena.isError && (league === "all" || league === "memes") && <p role="status" className="rounded-xl bg-amber-500/10 p-4 text-sm">Meme clashes could not refresh. <button className="font-bold text-[#2E7CF6]" onClick={() => void arena.refetch()}>Retry</button></p>}
    {matches.length > 0 ? <div className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">{matches.map((entry) => entry.kind === "crypto" ? <MarketCard key={entry.key} market={entry.market} teams={teams ?? []} fixtures={fixtures} prices={prices} priceFresh={priceStatus !== "stale"} feesBps={feesBps} quoteAsOf={crypto.updatedAt} /> : entry.kind === "stocks" ? <StockMarketCard key={entry.key} market={stockCardDataFromSummary(entry.market)} feesBps={null} quoteAsOf={stock.dataUpdatedAt} /> : <MemeClashCard key={entry.key} clash={entry.market} />)}</div> : loading ? <SkeletonCards cards={6} /> : <EmptyState title="No markets match these filters" message="Try another league, format, or status." />}
  </div>;
}

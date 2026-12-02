"use client";

import { CryptoTargetCard } from "../components/CryptoTargetCard";
import { CommentaryBadge } from "../components/CommentaryBadge";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Clock3, Flame, Radio, Sparkles, Target, Trophy, Zap } from "lucide-react";
import { TEMPLATES, TEMPLATE_NAMES, MARKET_FACTORY_ADDRESS } from "../lib/marketFactory";
import { api, type ApiFixture, type ApiTableRow } from "../lib/api";
import { stockApi, STOCK_CONTRACTS, STOCK_PRICE_ORACLE_ABI, STOCK_SEASON_ID, type StockApiFixture, type StockApiPrice } from "../lib/stockContracts";
import { useMarkets } from "../lib/query/useMarkets";
import { useTeams } from "../hooks/useTeams";
import { useTickr } from "../hooks/useTickr";
import { TeamBadge } from "../components/TeamBadge";
import { SpreadFixtureBadges } from "../components/SpreadFixtureBadges";
import { LeagueTable, LeagueTableSkeleton } from "../components/LeagueTable";
import { FixtureCard, fixtureStatus, type LiveFixtureUpdate } from "../components/FixtureCard";
import { StockFixtureCard, stockFixtureStatus } from "../components/StockFixtureCard";
import { MemeClashCard } from "../components/MemeClashCard";
import { useStockLiveFeed } from "../hooks/useStockLiveFeed";
import { stockScoreline } from "../lib/stockFormat";
import { Countdown } from "../components/Countdown";
import { formatTick } from "../lib/format";
import type { MarketSummary } from "../lib/chainDirect";
import { CONTRACTS, PRICE_ORACLE_ABI, SEASON_ID } from "../lib/contracts";
import { getPublicClient } from "../hooks/usePublicClient";
import { usePriceFeed } from "../lib/price/usePriceFeed";
import { normalizeScoreline, roundPctLikeOracle, formatSignedPct } from "../lib/format";
import { getMatchDurationMs } from "../lib/matchConfig";
import { decodeAbiParameters, parseAbiParameters } from "viem";
import { TICKR_TEAMS } from "@tickr/shared/teams";
import { targetCoinById } from "../lib/targetCoins";
import { formatPriceTargetUsd, priceTargetQuestion } from "../lib/priceTargetQuestion";
import { formatUtcTime } from "../lib/utcTime";
import { QuickStakeChips, QuickStakeSheet, type QuickStakeOutcome } from "../components/QuickStake";
import { MyPicksDashboard } from "../components/MyPicksDashboard";
import { TargetCardStatus } from "../components/TargetCardStatus";
import { marketOdds, formatMarketOdds, isHighPayout } from "../lib/marketOdds";
import { useMarketFees } from "../lib/query/useMarketFees";
import { useFactoryEvents } from "../lib/query/useFactoryEvents";
import { useStockMarkets } from "../lib/query/useStockMarkets";
import { stockCardDataFromSummary, StockMarketCard } from "../components/StockMarketCard";
import { StockLeagueTable } from "../components/StockLeagueTable";
import { MemeLogo } from "../components/MemeLogo";
import { useArenaRankings, useArenaClashes } from "../lib/query/useArena";

const card = "surface-card";
const open = (m: MarketSummary) => m.state === 0 && m.bettingCloseTime * 1000 > Date.now();
const pool = (m: MarketSummary) => BigInt(m.totalStaked || "0") + BigInt(m.seedAmount || "0");

function PriceTicker({ prices }: { prices: Record<string, number> }) {
  const items = useMemo(() => TICKR_TEAMS
    .filter((team) => prices[team.symbol] !== undefined)
    .map((team) => ({ teamId: team.teamId, symbol: team.symbol, price: prices[team.symbol] }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol)), [prices]);
  if (items.length === 0) return null;
  const row = (key: string) => <div key={key} className="flex shrink-0 items-center" aria-hidden={key !== "a"}>{items.map((p) => <span key={`${key}-${p.teamId}`} className="mx-4 inline-flex items-center gap-1.5 font-display text-xs font-semibold tabular-nums text-zinc-500 dark:text-zinc-400"><span className="text-zinc-700 dark:text-zinc-300">{p.symbol}</span><span>${Number(p.price).toLocaleString("en-US", { maximumFractionDigits: 2 })}</span><span className="h-1 w-1 rounded-full bg-[#2E7CF6]/60" /></span>)}</div>;
  return <div className="relative mb-6 overflow-hidden rounded-2xl border border-black/8 bg-black/[.02] py-2.5 dark:border-white/8 dark:bg-white/[.02]"><div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-white to-transparent dark:from-black" /><div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-white to-transparent dark:from-black" /><div className="flex w-max animate-marquee">{row("a")}{row("b")}</div></div>;
}

function outcomeLabel(m: MarketSummary, i: number, teams: { symbol: string }[]) {
  if (m.templateId === TEMPLATES.TOP_GAINER || m.templateId === TEMPLATES.CHAMPION) return teams[i]?.symbol ?? `Team ${i + 1}`;
  return i === 0 ? "Yes" : "No";
}

function priceTargetTeamId(market: MarketSummary): number | null {
  if (market.templateId !== TEMPLATES.TARGET) return null;
  try {
    const [teamId] = decodeAbiParameters(parseAbiParameters("uint16, uint256, uint64, bool"), market.params as `0x${string}`);
    return Number(teamId);
  } catch {
    return null;
  }
}

function marketQuestion(market: MarketSummary, teams: { symbol: string }[], fixtures: ApiFixture[]) {
  try {
    if (market.templateId === TEMPLATES.TOP_GAINER) {
      const [, matchday] = decodeAbiParameters(parseAbiParameters("uint256, uint8"), market.params as `0x${string}`);
      return `Which coin gains the most on matchday ${Number(matchday) + 1}?`;
    }
    if (market.templateId === TEMPLATES.CHAMPION) return "Who will win the season championship?";
    if (market.templateId === TEMPLATES.H2H) {
      const [a, b] = decodeAbiParameters(parseAbiParameters("uint16, uint16, uint64, uint64"), market.params as `0x${string}`);
      return `Will ${teams[Number(a)]?.symbol ?? `Team ${a}`} outperform ${teams[Number(b)]?.symbol ?? `Team ${b}`}?`;
    }
    if (market.templateId === TEMPLATES.TARGET) {
      const [team, target, atTime, above] = decodeAbiParameters(parseAbiParameters("uint16, uint256, uint64, bool"), market.params as `0x${string}`);
      return priceTargetQuestion(targetCoinById(Number(team))?.symbol ?? teams[Number(team)]?.symbol ?? `Team ${team}`, Number(target) / 1e8, above, new Date(Number(atTime) * 1000));
    }
    if (market.templateId === TEMPLATES.SPREAD) {
      const [, fixtureId, spread] = decodeAbiParameters(parseAbiParameters("uint256, uint256, int16"), market.params as `0x${string}`);
      const fixture = fixtures.find((f) => f.fixtureId === fixtureId.toString());
      if (fixture?.home && fixture.away) {
        const goals = Math.abs(spread);
        return spread >= 0
          ? `Will ${fixture.home.symbol} beat ${fixture.away.symbol} by more than ${goals} ${goals === 1 ? "goal" : "goals"}?`
          : `Will ${fixture.home.symbol} avoid losing to ${fixture.away.symbol} by ${goals}+ ${goals === 1 ? "goal" : "goals"}?`;
      }
      return "Will the home team cover the fixture spread?";
    }
  } catch {
    return TEMPLATE_NAMES[market.templateId] ?? "Prediction market";
  }
  return TEMPLATE_NAMES[market.templateId] ?? "Prediction market";
}

function marketSubheading(market: MarketSummary, teams: { symbol: string }[]) {
  try {
    if (market.templateId === TEMPLATES.TOP_GAINER) {
      const [, matchday] = decodeAbiParameters(parseAbiParameters("uint256, uint8"), market.params as `0x${string}`);
      return `Matchday ${Number(matchday) + 1} · ${market.outcomeCount} coins`;
    }
    if (market.templateId === TEMPLATES.CHAMPION) return `Season market · ${teams.length} teams competing`;
    if (market.templateId === TEMPLATES.H2H) {
      const [a, b] = decodeAbiParameters(parseAbiParameters("uint16, uint16, uint64, uint64"), market.params as `0x${string}`);
      return `${teams[Number(a)]?.symbol ?? `Team ${a}`} vs ${teams[Number(b)]?.symbol ?? `Team ${b}`}`;
    }
    if (market.templateId === TEMPLATES.TARGET) {
      const [team, target, , above] = decodeAbiParameters(parseAbiParameters("uint16, uint256, uint64, bool"), market.params as `0x${string}`);
      return `${targetCoinById(Number(team))?.symbol ?? teams[Number(team)]?.symbol ?? `Team ${team}`} target · ${above ? "≥" : "≤"} ${formatPriceTargetUsd(Number(target) / 1e8)}`;
    }
  } catch {
    return `${market.outcomeCount} outcomes`;
  }
  return `${market.outcomeCount} outcomes`;
}

function MarketCard({ market, teams, fixtures, prices, priceFresh, featured = false }: { market: MarketSummary; teams: { symbol: string }[]; fixtures: ApiFixture[]; prices: Record<string, number>; priceFresh: boolean; featured?: boolean }) {
  const { feesBps } = useMarketFees(market.factoryAddress ?? MARKET_FACTORY_ADDRESS);
  const { dataUpdatedAt: quoteAsOf } = useMarkets();
  const total = market.outcomeTotals.reduce((a, v) => a + BigInt(v), 0n);
  const poolAmount = pool(market);
  const largest = market.outcomeTotals.reduce((best, v, i, arr) => BigInt(v) > BigInt(arr[best] ?? "0") ? i : best, 0);
  const targetTeamId = priceTargetTeamId(market);
  const rankedOutcomes = market.outcomeTotals.map((amount, index) => ({ amount, index }));
  if (market.templateId === TEMPLATES.TOP_GAINER || market.templateId === TEMPLATES.CHAMPION) {
    rankedOutcomes.sort((a, b) => BigInt(b.amount) > BigInt(a.amount) ? 1 : BigInt(b.amount) < BigInt(a.amount) ? -1 : a.index - b.index);
  }
  const closeTime = market.bettingCloseTime * 1000;
  // Quick-stake chips: same outcome set shown on the card, resolved to team
  // ids where the template encodes one (Top Gainer / Champion map index to team).
  const isOpen = open(market);
  const [quickPick, setQuickPick] = useState<QuickStakeOutcome | null>(null);
  const quickOutcomes: QuickStakeOutcome[] = market.outcomeTotals.map((amount, index) => {
    const total_ = total;
    const teamId =
      market.templateId === TEMPLATES.TOP_GAINER || market.templateId === TEMPLATES.CHAMPION
        ? index
        : priceTargetTeamId(market);
    return {
      index,
      label: outcomeLabel(market, index, teams),
      share: total_ > 0n ? Number((BigInt(amount) * 10_000n) / total_) / 100 : 0,
      odds: feesBps ? marketOdds({ stake: 10n * 10n ** 18n, sideStaked: BigInt(amount), totalStaked: BigInt(market.totalStaked), seed: BigInt(market.seedAmount), feesBps })?.multiplier ?? null : null,
      total: BigInt(amount),
      teamId,
    };
  });

  if (market.templateId === TEMPLATES.TARGET) return <CryptoTargetCard market={{ ...market, id: BigInt(market.id), marketKey: market.marketKey ?? String(market.id), factoryAddress: market.factoryAddress ?? MARKET_FACTORY_ADDRESS, bettingCloseTime: BigInt(market.bettingCloseTime), endTime: BigInt(market.endTime), seedAmount: BigInt(market.seedAmount), totalStaked: BigInt(market.totalStaked), winnerBitmap: BigInt(market.winnerBitmap), payoutPerShare: BigInt(market.payoutPerShare), params: market.params as `0x${string}`, outcomeTotals: market.outcomeTotals.map(BigInt), lastStakeAt: 0 }} teams={teams.map((t, i) => ({ teamId: i, name: t.symbol, symbol: t.symbol }))} feesBps={feesBps} quoteAsOf={quoteAsOf} />;

  // Chips are buttons, so they sit outside the <Link> (invalid nesting
  // otherwise); the wrapper carries `group` for hover reveal.
  return (
    <div className="group relative flex h-full flex-col">
    <Link href={`/markets/${market.marketKey ?? market.id}`} className={`relative flex h-full flex-col overflow-hidden ${card} transition duration-300 hover:-translate-y-1 hover:border-[#2E7CF6]/40 hover:shadow-[0_20px_60px_rgba(46,124,246,.13)] ${featured ? "p-6 sm:p-8" : "p-5"}`}>
      {featured && <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-[#2E7CF6]/10 blur-3xl" />}
      <div className="relative flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.16em] text-[#2E7CF6]"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#2E7CF6]/10"><Trophy className="h-4 w-4" /></span>{TEMPLATE_NAMES[market.templateId] ?? "Featured market"}</span>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider ${open(market) ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-zinc-500/10 text-zinc-500"}`}><i className={`h-1.5 w-1.5 rounded-full ${open(market) ? "bg-emerald-500" : "bg-zinc-400"}`} />{open(market) ? "Open" : "Closed"}</span>
      </div>
      <h3 className={`relative mt-5 max-w-2xl font-display font-bold leading-tight tracking-tight text-zinc-950 dark:text-white ${featured ? "text-2xl sm:text-3xl" : "text-lg"}`}>
        {marketQuestion(market, teams, fixtures)}
      </h3>
      {market.templateId !== TEMPLATES.TARGET && <p className="relative mt-2 text-sm text-zinc-500 dark:text-zinc-400">{marketSubheading(market, teams)}</p>}
      {market.templateId === TEMPLATES.TARGET && targetTeamId !== null && <div className="relative mt-4 flex items-center gap-3"><TeamBadge teamId={targetTeamId} size={40} showName={false} showSymbol /><span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Target coin</span></div>}
      {market.templateId === TEMPLATES.TARGET && targetTeamId !== null && market.state === 0 && <TargetCardStatus params={market.params as `0x${string}`} symbol={targetCoinById(targetTeamId)?.symbol ?? `#${targetTeamId}`} price={prices[targetCoinById(targetTeamId)?.symbol ?? ""]} fresh={priceFresh} />}
      {market.templateId === TEMPLATES.SPREAD && <SpreadFixtureBadges market={market} fixtures={fixtures} className="relative mt-4" />}
      {market.templateId === TEMPLATES.TARGET ? <div className="relative mt-5 grid grid-cols-1 gap-2.5">
        {rankedOutcomes.map(({ amount, index }) => {
          const pct = total ? Number(BigInt(amount) * 10000n / total) / 100 : 0;
          const leading = index === largest && total > 0n;
          return <div key={index} className={`min-w-0 rounded-2xl border px-4 py-3.5 ${leading ? "border-[#2E7CF6]/35 bg-[#2E7CF6]/[.07]" : "border-black/[.06] bg-black/[.02] dark:border-white/[.07] dark:bg-white/[.025]"}`}>
            <div className="flex items-center gap-3">
              <span className="text-sm font-extrabold text-zinc-800 dark:text-zinc-100">{outcomeLabel(market, index, teams)}</span>
              <span className="ml-auto shrink-0 text-right"><span className="block font-display text-base font-black tabular-nums text-zinc-950 dark:text-white sm:text-xl">{formatMarketOdds(quickOutcomes[index].odds ?? null)}</span>{open(market) && isHighPayout(quickOutcomes[index].odds ?? null, BigInt(market.totalStaked), 10n * 10n ** 18n, BigInt(amount)) && <span className="block text-[9px] font-bold uppercase text-amber-600 dark:text-amber-300 sm:text-[10px]">High payout</span>}</span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-black/[.06] dark:bg-white/[.08]"><div className={`h-full rounded-full ${leading ? "bg-gradient-to-r from-[#2E7CF6] to-cyan-400" : "bg-zinc-300 dark:bg-zinc-600"}`} style={{ width: `${Math.max(pct, pct ? 3 : 0)}%` }} /></div>
          </div>;
        })}
      </div> : <div className={`relative mt-6 grid grid-cols-2 gap-2 ${featured ? "sm:grid-cols-4" : ""}`}>
        {rankedOutcomes.slice(0, featured ? 8 : 4).map(({ amount, index }) => {
          const pct = total ? Number(BigInt(amount) * 10000n / total) / 100 : 0;
          const leading = index === largest && total > 0n;
          return <div key={index} className={`min-w-0 rounded-2xl border p-3 ${leading ? "border-[#2E7CF6]/35 bg-[#2E7CF6]/[.07]" : "border-black/[.06] bg-black/[.02] dark:border-white/[.07] dark:bg-white/[.025]"}`}>
            <div className="flex min-w-0 items-center gap-1 sm:gap-2.5">
              {(market.templateId === TEMPLATES.TOP_GAINER || market.templateId === TEMPLATES.CHAMPION) && <TeamBadge teamId={index} size={20} showName={false} />}
              <span className="min-w-0 flex-1 truncate text-xs font-bold text-zinc-800 dark:text-zinc-100 sm:text-sm">{outcomeLabel(market, index, teams)}</span>
              <span className="shrink-0 text-right"><span className="block font-display text-xs font-black tabular-nums text-zinc-950 dark:text-white sm:text-base">{formatMarketOdds(quickOutcomes[index].odds ?? null)}</span>{open(market) && isHighPayout(quickOutcomes[index].odds ?? null, BigInt(market.totalStaked), 10n * 10n ** 18n, BigInt(amount)) && <span className="block text-[8px] font-bold uppercase text-amber-600 dark:text-amber-300 sm:text-[9px]">High payout</span>}</span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-black/[.06] dark:bg-white/[.08]"><div className={`h-full rounded-full ${leading ? "bg-gradient-to-r from-[#2E7CF6] to-cyan-400" : "bg-zinc-300 dark:bg-zinc-600"}`} style={{ width: `${Math.max(pct, pct ? 3 : 0)}%` }} /></div>
          </div>;
        })}
      </div>}
      <p className="mt-3 hidden text-[10px] text-zinc-500 sm:block">Projected for 10 TICK, assuming one winner · {quoteAsOf ? `quote refreshed ${formatUtcTime(quoteAsOf)}` : "checking pool"} · final odds may move</p>
      <div className="relative mt-auto flex items-center justify-between gap-3 border-t border-black/[.06] pt-4 dark:border-white/[.07]" style={{ marginTop: featured ? 24 : 18 }}>
        <div><p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Total pool</p><p className="mt-0.5 font-display text-sm font-extrabold tabular-nums text-zinc-900 dark:text-white">{formatTick(poolAmount)} <span className="text-xs font-semibold text-zinc-500">TICK</span></p></div>
        {open(market) ? <div className="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-zinc-500"><Clock3 className="h-3.5 w-3.5" /><Countdown target={closeTime} /></div> : <span className="text-xs font-semibold text-zinc-500">View market</span>}
        <span className="grid h-9 w-9 place-items-center rounded-full bg-[#2E7CF6] text-white transition-transform group-hover:translate-x-1"><ArrowUpRight className="h-4 w-4" /></span>
      </div>
    </Link>
      <div className="relative -mt-2 px-1 pb-1">
        <QuickStakeChips outcomes={quickOutcomes} bettingOpen={isOpen} onPick={setQuickPick} />
      </div>
      <QuickStakeSheet
        marketId={BigInt(market.id)}
        marketKey={market.marketKey}
        factoryAddress={market.factoryAddress}
        question={marketQuestion(market, teams, fixtures)}
        outcome={quickPick}
        outcomeTotals={market.outcomeTotals.map((v) => BigInt(v))}
        totalStaked={BigInt(market.totalStaked)}
        seedAmount={BigInt(market.seedAmount)}
        feesBps={feesBps}
        onClose={() => setQuickPick(null)}
      />
    </div>
  );
}

function FeaturedCarousel({ markets, teams, fixtures, stockFixtures, prices, priceFresh, loading }: { markets: MarketSummary[]; teams: { symbol: string }[]; fixtures: ApiFixture[]; stockFixtures: StockApiFixture[]; prices: Record<string, number>; priceFresh: boolean; loading: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(query.matches); update();
    query.addEventListener("change", update); return () => query.removeEventListener("change", update);
  }, []);
  const topFixtures = useMemo(() => [
    ...fixtures.filter((f) => ["live","upcoming","scheduled"].includes(fixtureStatus(f))).map((fixture) => ({ kind: "crypto" as const, fixture, key: `fixture:crypto:${fixture.seasonId}:${fixture.fixtureId}`, live: fixtureStatus(fixture) === "live" })),
    ...stockFixtures.filter((f) => ["live","upcoming","scheduled"].includes(stockFixtureStatus(f))).map((fixture) => ({ kind: "stocks" as const, fixture, key: `fixture:stocks:${fixture.seasonId}:${fixture.fixtureId}`, live: stockFixtureStatus(fixture) === "live" })),
  ].sort((a, b) => Number(b.live) - Number(a.live) || Number(Boolean(b.fixture.commentarySelected)) - Number(Boolean(a.fixture.commentarySelected)) || Date.parse(a.fixture.kickoff ?? a.fixture.scheduledKickoff ?? a.fixture.windowStart) - Date.parse(b.fixture.kickoff ?? b.fixture.scheduledKickoff ?? b.fixture.windowStart)).slice(0, 4), [fixtures, stockFixtures]);
  const marketSlides = markets.slice(0, 4).map((market) => ({ kind: "market" as const, market, key: `market:${market.marketKey ?? market.id}` }));
  const slides = [...topFixtures.slice(0, 1), ...marketSlides.slice(0, 1), ...topFixtures.slice(1), ...marketSlides.slice(1)];
  const count = slides.length;
  const active = Math.min(activeIndex, Math.max(0, count - 1));
  const slide = slides[active];
  useEffect(() => {
    if (count < 2 || paused || interacting || reduceMotion) return;
    const timer = window.setTimeout(() => setActiveIndex((index) => (index + 1) % count), 8000);
    return () => window.clearTimeout(timer);
  }, [active, count, paused, interacting, reduceMotion]);
  if (!slide && loading) return <div className={`${card} min-h-[390px] animate-pulse p-8`} role="status" aria-label="Loading featured fixtures and markets" />;
  if (!slide) return <div className={`${card} p-8`}><Sparkles className="h-6 w-6 text-[#2E7CF6]" /><h2 className="mt-4 font-display text-xl font-bold">The next matchday is on its way</h2><p className="mt-2 text-sm text-zinc-500">New fixtures and featured markets appear here automatically.</p><Link href="/fixtures" className="btn-secondary mt-5">Explore fixtures</Link></div>;
  return <div aria-roledescription="carousel" aria-label="Featured fixtures and markets" onMouseEnter={() => setInteracting(true)} onMouseLeave={() => setInteracting(false)} onFocusCapture={() => setInteracting(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInteracting(false); }}>
    <div aria-live={paused || interacting ? "polite" : "off"} aria-atomic="true" key={slide.key}>
      {slide.kind === "market" ? <MarketCard market={slide.market} teams={teams} fixtures={fixtures} prices={prices} priceFresh={priceFresh} featured /> : <div className="surface-card p-5 sm:p-7"><div className="mb-5 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-bold text-[#2E7CF6]">{slide.live ? "In play now" : "Match to watch"} / {slide.kind === "stocks" ? "Stock League" : "Crypto League"}</span>{slide.fixture.commentarySelected && <span className="rounded-full bg-[#2E7CF6]/10 px-3 py-1.5 text-sm font-semibold">Live commentary</span>}</div><h3 className="mb-5 font-display text-2xl font-black sm:text-3xl">{slide.fixture.home?.name} <span className="text-zinc-400">vs</span> {slide.fixture.away?.name}</h3>{slide.kind === "stocks" ? <StockFixtureCard fixture={slide.fixture} /> : <FixtureCard fixture={slide.fixture} />}<p className="mt-4 text-sm text-zinc-500">{slide.live ? "Follow the price action and live match score." : "Research the matchup and make your pick before staking closes."}</p></div>}
    </div>
    {count > 1 && <div className="mt-3 flex items-center justify-between gap-3"><span className="text-sm font-semibold text-zinc-500">{active + 1} of {count}</span><div className="flex gap-2"><button type="button" className="btn-secondary" onClick={() => setPaused((value) => !value)} aria-pressed={paused}>{paused ? "Play" : "Pause"}</button><button type="button" className="btn-secondary !px-3" onClick={() => setActiveIndex((active - 1 + count) % count)} aria-label="Previous featured item"><ChevronLeft className="h-5 w-5" /></button><button type="button" className="btn-secondary !px-3" onClick={() => setActiveIndex((active + 1) % count)} aria-label="Next featured item"><ChevronRight className="h-5 w-5" /></button></div></div>}
  </div>;
}

function SectionHeading({ icon: Icon, title, subtitle, href }: { icon: typeof Flame; title: string; subtitle: string; href?: string }) {
  return <div className="mb-4 flex items-end justify-between gap-3"><div><div className="flex items-center gap-2"><Icon className="h-4 w-4 text-[#2E7CF6]" /><h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">{title}</h2></div><p className="mt-1 text-xs text-zinc-500">{subtitle}</p></div>{href && <Link href={href} className="inline-flex items-center gap-1 text-xs font-bold text-[#2E7CF6] hover:underline">View all <ArrowRight className="h-3.5 w-3.5" /></Link>}</div>;
}

function LiveFixtureCard({ fixture, prices }: { fixture: ApiFixture; prices: Record<string, number> }) {
  const [snapshot, setSnapshot] = useState<{ homeStart: bigint; awayStart: bigint } | null>(null);
  useEffect(() => {
    let alive = true;
    if (!CONTRACTS.priceOracle) return;
    getPublicClient().readContract({
      address: CONTRACTS.priceOracle as `0x${string}`,
      abi: PRICE_ORACLE_ABI,
      functionName: "getSnapshot",
      args: [SEASON_ID, BigInt(fixture.fixtureId)],
    }).then((raw) => {
      const s = raw as { homeStart: bigint; awayStart: bigint; startSubmitted: boolean };
      if (alive && s.startSubmitted) setSnapshot({ homeStart: s.homeStart, awayStart: s.awayStart });
    }).catch(() => {});
    return () => { alive = false; };
  }, [fixture.fixtureId]);
  if (!fixture.home || !fixture.away) return null;
  const change = (start: bigint, price: number | undefined) => start > 0n && price !== undefined ? (price - Number(start) / 1e8) / (Number(start) / 1e8) * 100 : null;
  const h = change(snapshot?.homeStart ?? 0n, prices[fixture.home.symbol]);
  const a = change(snapshot?.awayStart ?? 0n, prices[fixture.away.symbol]);
  const score = h === null || a === null ? null : normalizeScoreline(roundPctLikeOracle(h), roundPctLikeOracle(a));
  const homeLeads = h !== null && (a === null || h > a);
  const awayLeads = a !== null && (h === null || a > h);
  const kickoff = fixture.kickoff ? Date.parse(fixture.kickoff) : Date.now();
  const minutes = Math.max(0, Math.ceil((kickoff + getMatchDurationMs() - Date.now()) / 60_000));
  return <Link href={`/match/${fixture.fixtureId}`} className={`${card} group block overflow-hidden p-5 transition hover:-translate-y-0.5 hover:border-red-500/30`}>
    <div className="flex items-center justify-between"><span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-red-500"><Radio className="h-3 w-3 animate-pulse" /> Live</span><span className="text-xs font-semibold text-zinc-500">{minutes}m left</span></div>
    <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <div className="min-w-0"><TeamBadge teamId={fixture.home.teamId} size={34} showName={false} /><p className="mt-2 truncate text-sm font-bold">{fixture.home.name}</p><p className={`mt-0.5 text-xs font-bold tabular-nums ${h === null ? "text-zinc-400" : h >= 0 ? "text-emerald-500" : "text-red-500"}`}>{h === null ? "Waiting for price" : formatSignedPct(h)}</p></div>
      <div className="rounded-2xl border border-black/[.06] bg-black/[.025] px-4 py-3 text-center dark:border-white/[.07] dark:bg-white/[.025]"><p className="font-display text-2xl font-extrabold tabular-nums">{score ? `${score[0]}:${score[1]}` : "– : –"}</p><p className="mt-1 text-[9px] font-bold uppercase tracking-widest text-zinc-400">Live score</p></div>
      <div className="min-w-0 text-right"><div className="flex justify-end"><TeamBadge teamId={fixture.away.teamId} size={34} showName={false} /></div><p className="mt-2 truncate text-sm font-bold">{fixture.away.name}</p><p className={`mt-0.5 text-xs font-bold tabular-nums ${a === null ? "text-zinc-400" : a >= 0 ? "text-emerald-500" : "text-red-500"}`}>{a === null ? "Waiting for price" : formatSignedPct(a)}</p></div>
    </div>
    <div className="mt-4 flex items-center justify-between border-t border-black/[.06] pt-3 text-xs dark:border-white/[.07]"><span className="font-semibold text-zinc-500">Matchday {fixture.matchdayIndex + 1} <CommentaryBadge selected={fixture.commentarySelected} voided={fixture.voided} /></span><span className="inline-flex items-center gap-1 font-bold text-[#2E7CF6]">Open match <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" /></span></div>
  </Link>;
}

/**
 * Live stock fixture card for the home page. Mirrors LiveFixtureCard,
 * but the kickoff NAV snapshot comes from the StockPriceOracle and the
 * live NAV prices come from useStockLiveFeed, namespaced by stock
 * teamId, never from the crypto price map. The score uses
 * stockScoreline (banded scoring, first goal at 0.10%), never the crypto 0.5% helper.
 * StockFixtureCard renders the card itself, including its quick-stake
 * chips once the match is stakable, so this wrapper only supplies the
 * live score.
 */
function LiveStockFixtureCard({ fixture, prices, liveUpdate }: { fixture: StockApiFixture; prices: Record<number, StockApiPrice>; liveUpdate?: LiveFixtureUpdate }) {
  const [snapshot, setSnapshot] = useState<{ homeStart: bigint; awayStart: bigint } | null>(null);
  useEffect(() => {
    let alive = true;
    if (!STOCK_CONTRACTS.priceOracle) return;
    getPublicClient().readContract({
      address: STOCK_CONTRACTS.priceOracle as `0x${string}`,
      abi: STOCK_PRICE_ORACLE_ABI,
      functionName: "getSnapshot",
      args: [STOCK_SEASON_ID, BigInt(fixture.fixtureId)],
    }).then((raw) => {
      const s = raw as { homeStart: bigint; awayStart: bigint; startSubmitted: boolean };
      if (alive && s.startSubmitted) setSnapshot({ homeStart: s.homeStart, awayStart: s.awayStart });
    }).catch(() => {});
    return () => { alive = false; };
  }, [fixture.fixtureId]);
  if (!fixture.home || !fixture.away) return null;
  const pct = (start: bigint, price: string | null | undefined) => {
    if (start <= 0n || price === null || price === undefined) return null;
    const startPrice = Number(start) / 1e8;
    const currentPrice = Number(price);
    return startPrice > 0 && Number.isFinite(currentPrice) ? ((currentPrice - startPrice) / startPrice) * 100 : null;
  };
  const h = pct(snapshot?.homeStart ?? 0n, prices[fixture.home.teamId]?.price);
  const a = pct(snapshot?.awayStart ?? 0n, prices[fixture.away.teamId]?.price);
  const liveScore: [number, number] | null = h === null || a === null ? null : (() => { const s = stockScoreline(h, a); return [s.homeGoals, s.awayGoals] as [number, number]; })();
  return <StockFixtureCard fixture={fixture} liveUpdate={liveUpdate} liveScore={liveScore} />;
}

export default function HomePage() {
  useFactoryEvents();
  const { markets, isLoading } = useMarkets();
  const stockMarketQuery = useStockMarkets();
  const arenaClashesQuery = useArenaClashes();
  const arenaRankings = useArenaRankings();
  const stockTable = useQuery({ queryKey: ["home-stock-table"], queryFn: () => stockApi.table(), refetchInterval: 30_000 });
  const { teams: teamData } = useTeams();
  const { authenticated } = useTickr();
  const { prices, status: priceStatus } = usePriceFeed(true);
  const { fixtureUpdates: stockUpdates, prices: stockPrices } = useStockLiveFeed(true);
  const teams = teamData ?? [];
  const [fixtures, setFixtures] = useState<ApiFixture[]>([]);
  const [stockFixtures, setStockFixtures] = useState<StockApiFixture[]>([]);
  const [table, setTable] = useState<ApiTableRow[] | null>(null);
  useEffect(() => {
    let live = true;
    const loadFixtures = () => { api.fixtures().then((v) => { if (live) setFixtures(v); }).catch(() => {}); };
    const loadStockFixtures = () => { stockApi.fixtures().then((v) => { if (live) setStockFixtures(v); }).catch(() => {}); };
    const loadTable = () => { api.table().then((v) => { if (live) setTable(v); }).catch(() => {}); };
    loadFixtures(); loadStockFixtures(); loadTable();
    const fixtureTimer = window.setInterval(() => { loadFixtures(); loadStockFixtures(); }, 15_000);
    const dataTimer = window.setInterval(() => { if (!table || table.length === 0) loadTable(); }, 15_000);
    return () => { live = false; window.clearInterval(fixtureTimer); window.clearInterval(dataTimer); };
  }, [table?.length]);
  const sorted = useMemo(() => [...(markets ?? [])].filter(open).sort((a, b) => Number(pool(b) - pool(a))), [markets]);
  const trendingMarkets = sorted.slice(0, 6);
  const featured = useMemo(() => (markets ?? []).filter((m) => (m.templateId === TEMPLATES.TOP_GAINER || m.templateId === TEMPLATES.CHAMPION) && m.state === 0), [markets]);
  const liveMatches = fixtures.filter((f) => fixtureStatus(f) === "live");
  const upcoming = fixtures.filter((f) => { const s = fixtureStatus(f); return s === "upcoming" || s === "scheduled"; }).sort((a, b) => Date.parse(a.kickoff ?? a.scheduledKickoff ?? "") - Date.parse(b.kickoff ?? b.scheduledKickoff ?? "")).slice(0, 6);
  const liveStock = stockFixtures.filter((f) => stockFixtureStatus(f, stockUpdates[f.fixtureId]) === "live");
  const upcomingStock = stockFixtures.filter((f) => { const s = stockFixtureStatus(f, stockUpdates[f.fixtureId]); return s === "upcoming" || s === "scheduled"; }).sort((a, b) => Date.parse(a.kickoff ?? a.scheduledKickoff ?? a.windowStart) - Date.parse(b.kickoff ?? b.scheduledKickoff ?? b.windowStart)).slice(0, 6);
  const liveMemes = (arenaClashesQuery.data?.clashes ?? []).filter((c) => c.status === "inplay");
  const upcomingMemes = (arenaClashesQuery.data?.clashes ?? []).filter((c) => c.status === "upcoming").sort((a, b) => a.windowStart - b.windowStart).slice(0, 6);
  const closing = sorted.map((market) => ({ market, closesAt: market.bettingCloseTime * 1000 }))
    .sort((a, b) => a.closesAt - b.closesAt).slice(0, 12);
  const names = teams.map((t) => ({ symbol: t.symbol }));

  return <div className="space-y-6 pb-14 sm:space-y-10">
    <section className="relative overflow-hidden rounded-2xl bg-[#102951] p-5 text-white sm:rounded-[2rem] sm:px-10 sm:py-12">
      <div className="pointer-events-none absolute -right-24 -top-32 h-96 w-96 rounded-full bg-[#2E7CF6]/35 blur-3xl" />
      <div className="relative max-w-3xl">
        <p className="text-xs font-semibold text-blue-200 sm:text-sm">Crypto / Stocks / Meme Arena</p>
        <h1 className="mt-3 max-w-2xl font-display text-2xl font-black leading-[1.15] tracking-tight sm:mt-4 sm:text-5xl">Real markets.<br /><span className="sm:hidden">A new matchday.</span><span className="hidden sm:inline">A whole new matchday.</span></h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100/80 sm:mt-5 sm:text-base sm:leading-7"><span className="sm:hidden">Follow fixtures. Back your prediction with TICK.</span><span className="hidden sm:inline">Follow the fixtures. Read the price action. Back your prediction with TICK and watch the match unfold.</span></p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:mt-7 sm:flex sm:flex-wrap sm:gap-3">
          <Link href="/fixtures" className="gradient-cta inline-flex min-h-11 items-center justify-center rounded-xl px-3 py-2.5 text-sm font-bold sm:min-h-12 sm:px-5 sm:py-3 sm:text-base"><span className="sm:hidden">Fixtures</span><span className="hidden sm:inline">Explore fixtures</span></Link>
          <Link href="/markets" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white/15 px-3 py-2.5 text-sm font-bold hover:bg-white/25 sm:min-h-12 sm:px-5 sm:py-3 sm:text-base"><span className="sm:hidden">Markets</span><span className="hidden sm:inline">Browse markets</span></Link>
          <Link href="/how-to-play" className="hidden min-h-12 items-center px-3 text-sm font-semibold text-blue-100 sm:inline-flex">How to play</Link>
        </div>
      </div>
      <div className="relative mt-4 flex flex-wrap items-center gap-3 text-xs font-semibold text-blue-100/90 sm:mt-8 sm:text-sm">
        <div className="grid gap-1 sm:flex sm:gap-3">
          <span className="sm:rounded-full sm:bg-white/10 sm:px-4 sm:py-2">{liveMatches.length + liveStock.length + liveMemes.length} matches live</span>
          <span className="sm:rounded-full sm:bg-white/10 sm:px-4 sm:py-2">{upcoming.length + upcomingStock.length} fixtures up next</span>
        </div>
        <Link href="/campaign" className="hidden rounded-full bg-white/10 px-4 py-2 hover:bg-white/20 sm:inline-flex">500 USDC jackpot rewards</Link>
        <Link href="/how-to-play" className="ml-auto inline-flex min-h-11 items-center text-blue-100 underline underline-offset-4 sm:hidden">How to play</Link>
      </div>
    </section>
    <PriceTicker prices={prices} />
    {authenticated && <MyPicksDashboard markets={markets ?? []} fixtures={fixtures} teams={teams} />}
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_350px]">
      <section><div className="mb-4"><p className="text-[11px] font-extrabold uppercase tracking-[.2em] text-[#2E7CF6]">The market is moving</p><h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white sm:text-3xl">In the spotlight</h2></div><FeaturedCarousel markets={featured} teams={names} fixtures={fixtures} stockFixtures={stockFixtures} prices={prices} priceFresh={priceStatus !== "stale"} loading={isLoading && !markets} /></section>
      <aside className="space-y-5"><section><div className="mb-3 flex items-center justify-between">{table === null ? <div className="skeleton h-5 w-28 rounded-md" aria-hidden /> : <h2 className="font-display text-base font-bold">League table</h2>}<Link href="/standings" className="text-xs font-bold text-[#2E7CF6]">Full table</Link></div><div className={card + " overflow-hidden p-2"}>{table === null ? <LeagueTableSkeleton rows={8} compact /> : <LeagueTable rows={table} limit={8} compact />}</div></section>
        <section className="hidden md:block"><div className="mb-3 flex items-center justify-between"><h2 className="font-display text-base font-bold">Stock league</h2><Link href="/stocks/standings" className="text-xs font-bold text-[#2E7CF6]">Full table</Link></div><div className={card + " overflow-hidden p-2"}>{stockTable.isPending ? <LeagueTableSkeleton rows={5} compact /> : stockTable.isError ? <p className="p-3 text-sm text-zinc-500">Stock standings are refreshing.</p> : <StockLeagueTable rows={stockTable.data ?? []} limit={5} compact />}</div></section>
        <section className="hidden md:block"><div className="mb-3 flex items-center justify-between"><h2 className="font-display text-base font-bold">Meme Arena rankings</h2><Link href="/arena" className="text-xs font-bold text-pink-500">Full rankings</Link></div><div className={card + " overflow-hidden p-2"}>{arenaRankings.isLoading ? <LeagueTableSkeleton rows={5} compact /> : <table className="w-full text-sm"><thead><tr className="border-b border-black/5 text-xs uppercase text-zinc-500 dark:border-white/10"><th className="p-2 text-left">#</th><th className="p-2 text-left">Meme</th><th className="p-2 text-right">Titles</th><th className="p-2 text-right">Pts</th></tr></thead><tbody>{(arenaRankings.data?.rankings ?? []).slice(0, 5).map((row) => <tr key={row.address} className="border-b border-black/5 last:border-0 dark:border-white/5"><td className="p-2 font-bold tabular-nums">{row.rank}</td><td className="p-2"><span className="flex items-center gap-2"><MemeLogo symbol={row.symbol} logoUrl={row.logoUrl} imageUrl={row.imageUrl} size={22} /><span className="max-w-24 truncate font-semibold" title={row.name}>{row.symbol}</span></span></td><td className="p-2 text-right tabular-nums">{row.titles}</td><td className="p-2 text-right font-bold tabular-nums text-pink-500">{Math.round(row.points).toLocaleString()}</td></tr>)}</tbody></table>}{!arenaRankings.isLoading && !arenaRankings.data?.rankings.length && <p className="p-3 text-sm text-zinc-500">{arenaRankings.isError ? "Rankings are refreshing." : "Rankings appear after the first cup."}</p>}</div></section>
        {authenticated && <Link href="/markets/create" className="group block overflow-hidden rounded-3xl bg-gradient-to-br from-[#1765dc] via-[#2E7CF6] to-[#6ea7ff] p-5 text-white shadow-lg shadow-[#2E7CF6]/20 transition hover:-translate-y-0.5"><div className="flex items-start justify-between"><span className="grid h-10 w-10 place-items-center rounded-2xl bg-white/15"><Zap className="h-5 w-5" /></span><ArrowUpRight className="h-5 w-5 transition-transform group-hover:translate-x-1 group-hover:-translate-y-1" /></div><h3 className="mt-4 max-w-[16rem] font-display text-lg font-extrabold leading-snug">Get others to stake on your market.</h3><p className="mt-1 text-sm text-white/75">Make your call. Bring the crowd.</p><span className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-[#1d5fc9]">Create a market <ArrowRight className="h-4 w-4" /></span></Link>}
      </aside>
    </div>

    {liveMatches.length > 0 && <section><SectionHeading icon={Flame} title="Matches in play" subtitle="Live crypto performance score · tap a match to stake" href="/fixtures" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{liveMatches.map((f) => <LiveFixtureCard key={f.fixtureId} fixture={f} prices={prices} />)}</div></section>}

    {upcoming.length > 0 && <section><SectionHeading icon={Clock3} title="Upcoming matches" subtitle="The next fixtures on the schedule" href="/fixtures" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{upcoming.map((f) => <FixtureCard key={f.fixtureId} fixture={f} />)}</div></section>}

    {liveStock.length > 0 && <section><SectionHeading icon={Flame} title="Stock matches in play" subtitle="Live stock performance score, tap a match to stake" href="/fixtures?league=stocks" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{liveStock.map((f) => <LiveStockFixtureCard key={f.fixtureId} fixture={f} prices={stockPrices} liveUpdate={stockUpdates[f.fixtureId]} />)}</div></section>}

    {upcomingStock.length > 0 && <section><SectionHeading icon={Clock3} title="Upcoming stock matches" subtitle="The next stock fixtures on the schedule" href="/fixtures?league=stocks" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{upcomingStock.map((f) => <StockFixtureCard key={f.fixtureId} fixture={f} liveUpdate={stockUpdates[f.fixtureId]} />)}</div></section>}

    {liveMemes.length > 0 && <section><SectionHeading icon={Flame} title="Meme clashes in play" subtitle="Live meme performance score, tap a clash to stake" href="/fixtures?league=memes" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{liveMemes.map((c) => <MemeClashCard key={c.id} clash={c} />)}</div></section>}

    {upcomingMemes.length > 0 && <section><SectionHeading icon={Clock3} title="Upcoming meme clashes" subtitle="The next meme clashes on the schedule" href="/fixtures?league=memes" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{upcomingMemes.map((c) => <MemeClashCard key={c.id} clash={c} />)}</div></section>}

    <section id="trending" className="scroll-mt-32"><SectionHeading icon={Flame} title="Trending markets" subtitle="The biggest pools right now" href="/markets" />{isLoading && !markets ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><div className={`${card} h-64 animate-pulse`} /><div className={`${card} h-64 animate-pulse`} /><div className={`${card} h-64 animate-pulse`} /></div> : trendingMarkets.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{trendingMarkets.map((market) => <MarketCard key={market.marketKey ?? market.id} market={market} teams={names} fixtures={fixtures} prices={prices} priceFresh={priceStatus !== "stale"} />)}</div> : <div className={`${card} p-8 text-center text-sm text-zinc-500`}>No open markets yet. Check back soon.</div>}</section>

    {(stockMarketQuery.data?.markets.some((market) => market.state === 0) ?? false) && <section><SectionHeading icon={Target} title="Stock price targets" subtitle="Pick Yes or No on a stock price by a deadline" href="/markets" /><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{stockMarketQuery.data!.markets.filter((market) => market.state === 0).slice(0, 3).map((market) => <StockMarketCard key={`stock-${market.id}`} market={stockCardDataFromSummary(market)} feesBps={null} quoteAsOf={stockMarketQuery.dataUpdatedAt} />)}</div></section>}

    {closing.length > 0 && <section><SectionHeading icon={Clock3} title="Closing soon" subtitle="A final chance to take a position" href="/markets" /><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{closing.map(({ market }) => <MarketCard key={market.marketKey ?? market.id} market={market} teams={names} fixtures={fixtures} prices={prices} priceFresh={priceStatus !== "stale"} />)}</div></section>}
  </div>;
}

"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMarkets } from "../lib/query/useMarkets";
import { useStockMarkets } from "../lib/query/useStockMarkets";
import { usePriceFeed } from "../lib/price/usePriceFeed";
import { useWatchlist, saveWatchNotice, saveWatchlist } from "../lib/watchlist";
import { fixtureWatchKey } from "../lib/watchTargets";
import { decodeTargetTerms } from "../lib/targetMarket";
import { TEMPLATES } from "../lib/marketFactory";
import { targetCoinById } from "../lib/targetCoins";
import { api } from "../lib/api";
import { stockApi } from "../lib/stockContracts";
import { stockMarketApi } from "../lib/stockMarketContracts";

export function WatchAlertMonitor() {
  const { wallet, entries } = useWatchlist();
  const { markets } = useMarkets();
  const stockMarkets = useStockMarkets();
  const { prices, status, updatedAt } = usePriceFeed(entries.length > 0);
  const followFixtures = entries.some((e) => e.marketId.includes(":"));
  const cryptoFixtures = useQuery({ queryKey: ["watched-fixtures", "crypto"], queryFn: api.fixtures, enabled: followFixtures, refetchInterval: 30_000 });
  const stockFixtures = useQuery({ queryKey: ["watched-fixtures", "stocks"], queryFn: stockApi.fixtures, enabled: followFixtures, refetchInterval: 30_000 });
  const stockList = useQuery({ queryKey: ["watched-stock-nav"], queryFn: stockMarketApi.list, enabled: entries.some((e) => e.marketId.startsWith("s-")), refetchInterval: 60_000 });

  useEffect(() => {
    if (!wallet || !entries.length) return;
    const now = Date.now();
    const finished: string[] = [];
    for (const entry of entries) {
      const notify = (type: string, message: string, destination = entry.marketId) => {
        const key = `${entry.marketId}:${destination}:${type}`;
        if (!saveWatchNotice(wallet, { key, marketId: destination, message, at: now })) return;
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          try { new Notification("TICKR update", { body: message, tag: key }); } catch { /* Saved in-app. */ }
        }
      };
      if (entry.marketId.includes(":")) {
        const [kind, league, seasonOrTeam, fixtureId] = entry.marketId.split(":");
        const fixtures = league === "stocks" ? stockFixtures.data : cryptoFixtures.data;
        for (const fixture of fixtures ?? []) {
          const matches = kind === "fixture" ? fixture.seasonId === seasonOrTeam && fixture.fixtureId === fixtureId
            : fixture.home?.teamId === Number(seasonOrTeam) || fixture.away?.teamId === Number(seasonOrTeam);
          if (!matches) continue;
          const destination = fixtureWatchKey(league === "stocks" ? "stocks" : "crypto", fixture.seasonId, fixture.fixtureId);
          const label = `${fixture.home?.symbol ?? "Home"} vs ${fixture.away?.symbol ?? "Away"}`;
          if (fixture.settled || fixture.voided) {
            // Team follows announce recent results, not every historical fixture on first follow.
            if (entry.settled && (kind === "fixture" || Date.parse(fixture.windowEnd) >= now - 24 * 60 * 60_000)) notify("settled", `${label}: ${fixture.voided ? "voided, refunds available" : "result posted"}.`, destination);
            if (kind === "fixture") finished.push(entry.marketId);
            continue;
          }
          const kickoff = Date.parse(fixture.kickoff ?? fixture.scheduledKickoff ?? "");
          if (entry.closing && Number.isFinite(kickoff) && kickoff > now && kickoff - now <= 60 * 60_000) notify(`kickoff:${kickoff}`, `${label} starts within an hour${fixture.kickoffRevealed ? "" : " (provisional schedule)"}.`, destination);
        }
        continue;
      }
      const stock = entry.marketId.startsWith("s-");
      const market = stock ? stockMarkets.data?.markets.find((m) => `s-${m.id}` === entry.marketId)
        : markets?.find((m) => (m.marketKey ?? String(m.id)) === entry.marketId);
      if (!market) continue;
      if (market.state !== 0) {
        if (entry.settled) notify("settled", `Market #${entry.marketId} has ${market.state === 1 ? "resolved" : "voided"}. View your position.`);
        finished.push(entry.marketId);
        continue;
      }
      const closeMs = market.bettingCloseTime * 1000;
      if (entry.closing && closeMs > now && closeMs - now <= 60 * 60_000) notify("closing", `Market #${entry.marketId} closes within an hour.`);
      if (!entry.nearTarget || now >= closeMs) continue;
      if (stock && "targetPrice" in market) {
        const quote = stockList.data?.find((s) => s.contractAddress.toLowerCase() === market.tokenAddress.toLowerCase());
        const target = Number(market.targetPrice) / 1e8;
        const price = Number(quote?.navPrice);
        if (target > 0 && price > 0 && quote?.navUpdatedAt && now - Date.parse(quote.navUpdatedAt) < 24 * 60 * 60_000 && Math.abs(price - target) / target <= .01) notify("near-target", `${market.symbol} NAV is within 1% of the target in market #${entry.marketId}.`);
      } else if ("templateId" in market && market.templateId === TEMPLATES.TARGET && status !== "stale") {
        const terms = decodeTargetTerms(market.params as `0x${string}`);
        const symbol = terms ? targetCoinById(terms.teamId)?.symbol : undefined;
        const price = symbol ? prices[symbol] : undefined;
        if (terms && price && now - (updatedAt[symbol!] ?? 0) < 60_000 && Math.abs(price - terms.target) / terms.target <= .01) notify("near-target", `${symbol} is within 1% of the target in market #${entry.marketId}.`);
      }
    }
    if (finished.length) saveWatchlist(wallet, entries.filter((entry) => !finished.includes(entry.marketId)));
  }, [wallet, entries, markets, stockMarkets.data, cryptoFixtures.data, stockFixtures.data, stockList.data, prices, status, updatedAt]);
  return null;
}

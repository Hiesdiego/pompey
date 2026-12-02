"use client";
import { decodeAbiParameters, parseAbiParameters } from "viem";
import { PriceTargetCard } from "./StockMarketCard";
import { TeamBadge } from "./TeamBadge";
import { targetCoinById } from "../lib/targetCoins";
import { priceTargetQuestion } from "../lib/priceTargetQuestion";
import type { MarketSummary, TeamRef } from "./MarketCard";

export function CryptoTargetCard({ market, teams, feesBps, quoteAsOf }: { market: MarketSummary; teams: TeamRef[]; feesBps: readonly [number, number, number] | null; quoteAsOf: number }) {
  const [teamId, target, atTime, above] = decodeAbiParameters(parseAbiParameters("uint16, uint256, uint64, bool"), market.params);
  const team = teams.find((t) => t.teamId === Number(teamId)) ?? targetCoinById(Number(teamId));
  const symbol = team?.symbol ?? `#${teamId}`;
  return <PriceTargetCard market={{ ...market, tokenAddress: "", symbol, name: team?.name ?? symbol, iconUrl: null, targetPrice: target, above }}
    feesBps={feesBps} quoteAsOf={quoteAsOf} variant="factory"
    questionOverride={priceTargetQuestion(symbol, Number(target) / 1e8, above, new Date(Number(atTime) * 1000))}
    asset={<TeamBadge teamId={Number(teamId)} size={40} showName={false} showSymbol />} />;
}

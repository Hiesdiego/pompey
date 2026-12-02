"use client";
import { useQuery } from "@tanstack/react-query";
import { useSharedPrices } from "../lib/price/useSharedPrices";
import { stockMarketApi, stockDisplaySymbol } from "../lib/stockMarketContracts";
import { formatPriceTargetUsd } from "../lib/priceTargetQuestion";
import { formatUtcDateTime } from "../lib/utcTime";

export function TargetPriceContext({ league, symbol, target, above, active }: { league: "crypto" | "stocks"; symbol: string; target: number; above: boolean; active: boolean }) {
  const crypto = useSharedPrices(league === "crypto" && active);
  const stocks = useQuery({ queryKey: ["target-stock-reference-prices"], queryFn: stockMarketApi.list, enabled: league === "stocks" && active, staleTime: 30_000, refetchInterval: active ? 60_000 : false });
  const stock = stocks.data?.find((s) => stockDisplaySymbol(s.symbol) === stockDisplaySymbol(symbol));
  const timestamp = league === "stocks" ? Date.parse(stock?.navUpdatedAt ?? "") : crypto.updatedAt[symbol];
  const rawPrice = league === "stocks" ? Number(stock?.navPrice) : crypto.prices[symbol];
  const price = active && Number.isFinite(rawPrice) && rawPrice > 0 && timestamp && Date.now() - timestamp < (league === "stocks" ? 24 * 3_600_000 : 60_000) ? rawPrice : null;
  const distance = price === null ? null : (price - target) / target * 100;
  const comparison = above ? league === "stocks" ? "Above" : "At or above" : "At or below";
  return <section className="surface-card p-5 sm:p-6" aria-label="Price target context"><h2 className="font-display text-lg font-bold">Target tracker</h2><dl className="mt-4 grid gap-4 sm:grid-cols-3"><div><dt className="text-sm text-zinc-500">{league === "stocks" ? "Reference NAV" : "Reference spot"}</dt><dd className="mt-1 text-2xl font-black tabular-nums">{price === null ? "—" : formatPriceTargetUsd(price)}</dd></div><div><dt className="text-sm text-zinc-500">{comparison}</dt><dd className="mt-1 text-2xl font-black tabular-nums">{formatPriceTargetUsd(target)}</dd></div><div><dt className="text-sm text-zinc-500">Distance to target</dt><dd className="mt-1 text-2xl font-black tabular-nums">{distance === null ? "—" : `${distance >= 0 ? "+" : ""}${distance.toFixed(2)}%`}</dd></div></dl><p className="mt-4 text-sm text-zinc-500">{price !== null ? `Reference updated ${formatUtcDateTime(timestamp)}. The final result uses the recorded settlement price.` : active ? "Waiting for a fresh reference price. You can still inspect the market and its target." : "This market has settled. The recorded result is shown above."}</p></section>;
}

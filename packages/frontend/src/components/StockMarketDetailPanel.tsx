"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTickr } from "../hooks/useTickr";
import { useContractWrite } from "../hooks/useContractWrite";
import { getPublicClient } from "../hooks/usePublicClient";
import { useStockMarket } from "../lib/query/useStockMarket";
import { useMarketFees } from "../lib/query/useMarketFees";
import { queryClient } from "../lib/query/queryClient";
import { qks } from "../lib/query/keys";
import { STOCK_MARKET_FACTORY_ADDRESS, STOCK_MARKET_FACTORY_ABI, stockDisplaySymbol, stockPriceTargetQuestion } from "../lib/stockMarketContracts";
import { MatchResearch } from "./MatchResearch";
import { StockLogo } from "./StockLogo";
import { PriceTargetDetail } from "./PriceTargetDetail";
import { ErrorState, SkeletonMarketDetail } from "./States";
import { toast } from "./Toast";

export function StockMarketDetailPanel() {
  const routeKey = String(useParams().id ?? "");
  const id = /^s-(0|[1-9]\d*)$/.test(routeKey) ? BigInt(routeKey.slice(2)) : null;
  const { playerAddress } = useTickr();
  const { write, pending } = useContractWrite();
  const query = useStockMarket(id);
  const market = query.market;
  const { feesBps } = useMarketFees(STOCK_MARKET_FACTORY_ADDRESS);
  const position = useQuery({
    queryKey: ["stock-target-position", routeKey, playerAddress],
    enabled: Boolean(market && playerAddress),
    refetchInterval: 15_000,
    queryFn: async () => {
      const client = getPublicClient();
      const [yes, no, claimed] = await Promise.all([
        client.readContract({ address: STOCK_MARKET_FACTORY_ADDRESS, abi: STOCK_MARKET_FACTORY_ABI, functionName: "stakes", args: [id!, playerAddress!, 0n] }),
        client.readContract({ address: STOCK_MARKET_FACTORY_ADDRESS, abi: STOCK_MARKET_FACTORY_ABI, functionName: "stakes", args: [id!, playerAddress!, 1n] }),
        client.readContract({ address: STOCK_MARKET_FACTORY_ADDRESS, abi: STOCK_MARKET_FACTORY_ABI, functionName: "claimed", args: [id!, playerAddress!] }),
      ]);
      return { stakes: [yes, no], claimed };
    },
  });
  async function claim() {
    try {
      await write({ address: STOCK_MARKET_FACTORY_ADDRESS, abi: STOCK_MARKET_FACTORY_ABI, functionName: "claim", args: [id!], label: "Claim stock payout" });
      toast.success("Payout claimed");
      await Promise.all([position.refetch(), query.refetch()]);
      void queryClient.invalidateQueries({ queryKey: qks.stockMarkets });
      if (playerAddress) void queryClient.invalidateQueries({ queryKey: qks.balance(playerAddress.toLowerCase()) });
    } catch (error) { toast.error("Claim failed", error instanceof Error ? error.message : String(error)); }
  }
  if (id === null) return <ErrorState message="Invalid stock market ID." onRetry={() => void query.refetch()} />;
  if (!STOCK_MARKET_FACTORY_ADDRESS) return <ErrorState message="Stock markets are not configured on this network." onRetry={() => void query.refetch()} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  if (!market) return <SkeletonMarketDetail />;
  const symbol = stockDisplaySymbol(market.symbol);
  return <PriceTargetDetail market={{
    id, marketKey: routeKey, factoryAddress: STOCK_MARKET_FACTORY_ADDRESS,
    question: stockPriceTargetQuestion(symbol, market.targetPrice, market.above, market.endTime * 1000),
    symbol, target: Number(market.targetPrice) / 1e8, above: market.above, name: market.name || symbol, bettingCloseTime: market.bettingCloseTime, endTime: market.endTime,
    totalStaked: BigInt(market.totalStaked), seedAmount: BigInt(market.seedAmount),
    outcomeTotals: market.outcomeTotals.map(BigInt), state: market.state,
    winnerBitmap: BigInt(market.winnerBitmap), payoutPerShare: BigInt(market.payoutPerShare), league: "stocks",
  }} asset={<StockLogo symbol={market.symbol} iconUrl={market.iconUrl} size={44} />} feesBps={feesBps}
    stakes={playerAddress ? position.data?.stakes ?? null : []} claimed={position.data?.claimed ?? false}
    positionError={position.isError} busy={pending} onClaim={() => void claim()}
    rules={<p>The result uses the tokenized stock NAV at the deadline. A healthy feed may use its last NAV within 24 hours; without an eligible NAV the market is void. Yes wins for an above market only when NAV is strictly above the target. A below market includes equality.</p>}><MatchResearch league="stocks" symbols={[market.symbol]} /></PriceTargetDetail>;
}

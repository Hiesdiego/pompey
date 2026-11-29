"use client";

import { CommentaryBadge } from "./CommentaryBadge";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTickr } from "../hooks/useTickr";
import { getPublicClient } from "../hooks/usePublicClient";
import { stockApi, STOCK_CONTRACTS, STOCK_PREDICTION_POOL_ABI, type StockApiFixture } from "../lib/stockContracts";
import { formatTick } from "../lib/format";
import { EmptyState } from "./States";

export function StockPredictions({ fixtures }: { fixtures: StockApiFixture[] }) {
  const { authenticated, playerAddress, login } = useTickr();
  const positions = useQuery({
    queryKey: ["tickr", "stocks", "positions", playerAddress, fixtures.map(f => `${f.seasonId}:${f.fixtureId}:${f.settled}:${f.voided}`).join(",")],
    enabled: authenticated && Boolean(playerAddress && STOCK_CONTRACTS.predictionPool) && fixtures.length > 0,
    refetchInterval: 30_000,
    queryFn: async () => {
      if (!playerAddress) return [];
      const client = getPublicClient();
      const address = STOCK_CONTRACTS.predictionPool as `0x${string}`;
      const abi = STOCK_PREDICTION_POOL_ABI;
      const result: { fixture: StockApiFixture; stakes: bigint[]; action: string; claimable: boolean }[] = [];
      for (let i = 0; i < fixtures.length; i += 24) {
        const chunk = fixtures.slice(i, i + 24);
        const reads = await client.multicall({ contracts: chunk.flatMap(f => [0, 1, 2].map(o => ({ address, abi, functionName: "getStake" as const, args: [BigInt(f.seasonId), BigInt(f.fixtureId), playerAddress, o] as const }))) });
        if (reads.some(r => r.status === "failure")) throw new Error("Some predictions could not be loaded.");
        for (let j = 0; j < chunk.length; j++) {
          const fixture = chunk[j];
          const stakes = [0, 1, 2].map(o => reads[j * 3 + o].result as bigint);
          if (!stakes.some(s => s > 0n)) continue;
          let action = "View prediction";
          let claimable = false;
          if (fixture.settled || fixture.voided) {
            const [pool, claimed] = await Promise.all([
              stockApi.pool(fixture.fixtureId),
              client.readContract({ address, abi, functionName: "claimed", args: [BigInt(fixture.seasonId) * 1_000_000n + BigInt(fixture.fixtureId), playerAddress] }),
            ]);
            claimable = !claimed && (pool.voided || (pool.settled && pool.winningOutcome !== null && stakes[pool.winningOutcome] > 0n));
            action = claimed ? "View recorded result" : claimable ? pool.voided ? "Claim refund" : "Claim winnings" : "View result";
          }
          result.push({ fixture, stakes, action, claimable });
        }
      }
      return result.sort((a, b) => Number(b.claimable) - Number(a.claimable) || Number(a.fixture.settled || a.fixture.voided) - Number(b.fixture.settled || b.fixture.voided));
    },
  });
  if (!authenticated) return <div className="glass rounded-2xl p-5"><p className="mb-3 text-zinc-500">Sign in to track your stock predictions and claim winnings.</p><button onClick={login} className="rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white">Sign in</button></div>;
  if (!STOCK_CONTRACTS.predictionPool) return <p>Stock predictions are not configured on this network.</p>;
  if (!playerAddress || positions.isLoading) return <p role="status">Loading your stock predictions…</p>;
  if (positions.isError) return <p role="alert">Your stock predictions are unavailable. <button onClick={() => void positions.refetch()} className="underline">Retry</button></p>;
  if (!positions.data?.length) return <EmptyState title="Your next prediction starts here" message="Choose a stock match to back a team or a draw." />;
  return <div className="grid gap-3 sm:grid-cols-2">{positions.data.map(({ fixture: f, stakes, action }) => <Link key={`${f.seasonId}:${f.fixtureId}`} href={`/stocks/match/${f.fixtureId}`} className="glass rounded-2xl p-5 hover:ring-1 hover:ring-blue-500"><h3 className="font-semibold">{f.home?.name} vs {f.away?.name} <CommentaryBadge selected={f.commentarySelected} voided={f.voided} /></h3><p className="mt-2 text-sm text-zinc-500">{stakes.map((s, o) => s > 0n ? `${[f.home?.symbol ?? "Home", "Draw", f.away?.symbol ?? "Away"][o]}: ${formatTick(s)} TICK` : null).filter(Boolean).join(" · ")}</p><p className="mt-3 text-sm font-semibold text-blue-600 dark:text-blue-300">{action}</p></Link>)}</div>;
}

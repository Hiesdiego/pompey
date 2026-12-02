"use client";
import { useQuery } from "@tanstack/react-query";
import { usePrivy } from "@privy-io/react-auth";
import { useTickr } from "../hooks/useTickr";
import type { LeaguePerformance } from "../lib/performanceMetrics";
import { formatTick } from "../lib/format";
import { formatUtcDateTime } from "../lib/utcTime";

export function LeaguePerformancePanel() {
  const { playerAddress } = useTickr();
  const { getAccessToken } = usePrivy();
  const query = useQuery({ queryKey: ["league-performance", playerAddress], enabled: Boolean(playerAddress), staleTime: 30_000,
    queryFn: async () => {
      const token = await getAccessToken(); if (!token) throw new Error("Sign in to view financial analytics.");
      const response = await fetch(`/api/social/performance?wallet=${playerAddress}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(25_000), cache: "no-store" });
      if (!response.ok) throw new Error("Cross-league analytics could not load.");
      return response.json() as Promise<LeaguePerformance & { caughtUp: boolean; asOf: string | null }>;
    },
  });
  const data = query.data;
  const signed = (value: string) => `${BigInt(value) > 0n ? "+" : ""}${formatTick(BigInt(value))}`;
  return <section className="surface-card min-w-0 p-5 sm:p-6" aria-label="Cross-league financial performance"><h2 className="font-display text-xl font-bold">Performance across leagues</h2><p className="mt-2 text-sm text-zinc-500">All indexed seasons for this wallet. Net results include every outcome you backed, after fees. Voided stakes are excluded from ROI.</p>
    {query.isPending ? <p role="status" className="mt-5 text-sm text-zinc-500">Loading league results…</p> : query.isError ? <p role="status" className="mt-5 text-sm text-zinc-500">Cross-league analytics are unavailable. <button className="font-semibold text-[#2E7CF6]" onClick={() => void query.refetch()}>Retry</button></p> : data && <>
      {(!data.caughtUp || data.incomplete > 0) && <p className="mt-4 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">{!data.caughtUp && "Historical results are still indexing. "}{data.incomplete > 0 && `${data.incomplete} winning fixture positions await a claim event and are excluded from net results.`}</p>}
      <dl className="mt-5 grid gap-3 sm:grid-cols-3">{[["Net P&L", `${signed(data.netPnlTick)} TICK`],["ROI",data.roi === null ? "—" : `${data.roi.toFixed(2)}%`],["Fees paid",`${formatTick(BigInt(data.feesPaidTick))} TICK`]].map(([label,value]) => <div key={label} className="min-w-0 rounded-2xl bg-[#2E7CF6]/[.06] p-4"><dt className="text-sm text-zinc-500">{label}</dt><dd className="mt-2 text-xl font-black tabular-nums">{value}</dd></div>)}</dl>
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[520px] text-sm"><caption className="sr-only">Net results and fees by league</caption><thead className="text-left text-zinc-500"><tr>{["League","Settled","Net P&L","ROI","Fees paid"].map((h) => <th key={h} scope="col" className="px-3 py-3">{h}</th>)}</tr></thead><tbody>{data.byLeague.map((row) => <tr key={row.league} className="border-t border-black/5 dark:border-white/10"><th scope="row" className="px-3 py-4 text-left capitalize">{row.league}</th><td className="px-3 py-4 tabular-nums">{row.settled}</td><td className="px-3 py-4 font-bold tabular-nums">{signed(row.netPnlTick)}</td><td className="px-3 py-4 tabular-nums">{row.roi === null ? "—" : `${row.roi.toFixed(2)}%`}</td><td className="px-3 py-4 tabular-nums">{formatTick(BigInt(row.feesPaidTick))}</td></tr>)}</tbody></table></div>
      <p className="mt-4 text-sm leading-6 text-zinc-500">Fees paid measure the deduction from your gross share of winning pools to the recorded net payout, including contract rounding. They are already included in net P&L. {data.asOf && `Indexed through ${formatUtcDateTime(data.asOf)}.`}</p>
    </>}
  </section>;
}

"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BACKEND_API_URL } from "../lib/contracts";
import { api, type ApiPriceHistoryPoint } from "../lib/api";
import { formatUtcDate, formatUtcTime } from "../lib/utcTime";

interface Research {
  news: Array<{ title: string; url: string; source: string; publishedAt: string }>;
  earnings: { date: string; hour: string; sourceUrl: string } | null;
  earningsStatus: string; asOf: string;
}
async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${BACKEND_API_URL}${path}`, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error("Research is temporarily unavailable.");
  return response.json() as Promise<T>;
}
function MovementChart({ points, symbol }: { points: ApiPriceHistoryPoint[]; symbol: string }) {
  const valid = points.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.p) && p.p > 0).sort((a, b) => a.t - b.t);
  if (valid.length < 2) return <p className="py-6 text-sm text-zinc-500">Price history is collecting. A chart appears after two recorded prices.</p>;
  const min = Math.min(...valid.map((p) => p.p)), max = Math.max(...valid.map((p) => p.p));
  const span = max - min || max * .001;
  const first = valid[0], last = valid[valid.length - 1];
  const x = (t: number) => 10 + (t - first.t) / Math.max(1, last.t - first.t) * 580;
  const y = (p: number) => 125 - (p - min) / span * 110;
  const change = (last.p - first.p) / first.p * 100;
  const path = valid.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(2)},${y(p.p).toFixed(2)}`).join(" ");
  const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v < 1 ? 6 : 2 });
  return <div><div className="flex flex-wrap justify-between gap-2"><span className="text-xl font-black tabular-nums">{usd(last.p)}</span><span className={`font-bold tabular-nums ${change >= 0 ? "text-emerald-600" : "text-red-500"}`}>{change >= 0 ? "+" : ""}{change.toFixed(2)}% over recorded period</span></div><svg role="img" aria-label={`${symbol} recorded price history, ${usd(first.p)} to ${usd(last.p)}, ${change.toFixed(2)} percent change`} viewBox="0 0 600 140" className="mt-3 h-36 w-full"><path d={path} fill="none" stroke="#2E7CF6" strokeWidth="3" strokeLinejoin="round" /><circle cx={x(last.t)} cy={y(last.p)} r="4" fill="#2E7CF6" /></svg><div className="flex justify-between gap-3 text-sm text-zinc-500"><span>{formatUtcTime(first.t)}</span><span>{formatUtcTime(last.t)} UTC</span></div><p className="mt-2 text-sm text-zinc-500">Recorded range: {usd(min)} – {usd(max)}. Quotes are research context; match settlement uses oracle snapshots.</p></div>;
}
function AssetResearch({ league, symbol }: { league: "crypto" | "stocks"; symbol: string }) {
  const ticker = league === "stocks" ? symbol.replace(/c$/, "") : symbol;
  const news = useQuery({ queryKey: ["asset-research", league, ticker], queryFn: () => get<Research>(`/api/research/${league}/${encodeURIComponent(ticker)}`), staleTime: 120_000, retry: 1 });
  const history = useQuery({ queryKey: ["research-history", league, symbol], queryFn: () => league === "crypto" ? api.priceHistory(symbol) : get<ApiPriceHistoryPoint[]>(`/api/stocks/price-history/${encodeURIComponent(symbol)}`), staleTime: 30_000, refetchInterval: 60_000, retry: 1 });
  return <div className="min-w-0 space-y-5 rounded-2xl bg-black/[.025] p-4 dark:bg-white/[.03]">
    <h3 className="font-display text-lg font-bold">{ticker}</h3>
    {history.isPending ? <p role="status" className="text-sm text-zinc-500">Loading price history…</p> : history.isError ? <div className="text-sm text-zinc-500">Price history could not load. <button className="font-semibold text-[#2E7CF6]" onClick={() => void history.refetch()}>Retry</button></div> : <MovementChart points={history.data ?? []} symbol={ticker} />}
    {league === "stocks" && <div className="rounded-xl bg-[#2E7CF6]/[.06] p-3"><p className="text-sm font-bold">Next earnings</p>{news.data?.earnings ? <p className="mt-1 text-sm"><time dateTime={news.data.earnings.date}>{formatUtcDate(`${news.data.earnings.date}T12:00:00Z`)}</time> · {news.data.earnings.hour === "bmo" ? "Before market open" : news.data.earnings.hour === "amc" ? "After market close" : "Time to be announced"} · <a href={news.data.earnings.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#2E7CF6]">Calendar source</a></p> : <p className="mt-1 text-sm text-zinc-500">{news.isPending ? "Checking earnings calendar…" : news.data?.earningsStatus === "not-scheduled" ? "No upcoming report listed in the next 90 days." : "An earnings date is not available from the calendar source."}</p>}</div>}
    <div><h4 className="text-sm font-bold">Latest source-linked news</h4>{news.isPending ? <p role="status" className="mt-2 text-sm text-zinc-500">Loading headlines…</p> : news.isError ? <p className="mt-2 text-sm text-zinc-500">Headlines could not load. <button className="font-semibold text-[#2E7CF6]" onClick={() => void news.refetch()}>Retry</button></p> : news.data?.news.length ? <ul className="mt-2 divide-y divide-black/5 dark:divide-white/10">{news.data.news.map((item) => <li key={item.url} className="py-3"><a href={item.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold leading-6 hover:text-[#2E7CF6]">{item.title}</a><p className="mt-1 text-sm text-zinc-500">{item.source} · {formatUtcDate(item.publishedAt)}</p></li>)}</ul> : <p className="mt-2 text-sm text-zinc-500">No relevant headlines from the last 24 hours.</p>}</div>
  </div>;
}

export function MatchResearch({ league, symbols }: { league: "crypto" | "stocks"; symbols: string[] }) {
  const [expanded, setExpanded] = useState(false);
  return <details className="info-disclosure mb-5" onToggle={(e) => setExpanded(e.currentTarget.open)}><summary>Price research, news & upcoming events<span aria-hidden="true" className="disclosure-chevron">{"\u2304"}</span></summary>{expanded && <div className="disclosure-content"><div className={`grid gap-4 ${symbols.length > 1 ? "lg:grid-cols-2" : ""}`}>{[...new Set(symbols)].map((symbol) => <AssetResearch key={`${league}:${symbol}`} league={league} symbol={symbol} />)}</div></div>}</details>;
}

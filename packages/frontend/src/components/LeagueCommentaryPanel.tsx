"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, Radio, Sparkles } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { BACKEND_API_URL } from "../lib/contracts";

interface Line { id: string; voice: "professional" | "witty" | "analytics"; kind: string; line: string; createdAt: string; minute?: number | null; event?: string | null; sources?: { label: string; url: string; publishedAt?: string }[] }
const booth = {
  professional: { name: "Dee", role: "Lead commentator", color: "text-blue-600 dark:text-blue-300" },
  witty: { name: "Rekt", role: "Colour commentary", color: "text-amber-600 dark:text-amber-300" },
  analytics: { name: "Ora", role: "News & numbers", color: "text-violet-600 dark:text-violet-300" },
};

export function LeagueCommentaryPanel({ league, fixtureId, selected, settled, voided }: { league: "crypto" | "stocks"; fixtureId: string; selected?: boolean; settled: boolean; voided?: boolean }) {
  const query = useQuery({
    queryKey: ["league-commentary", league, fixtureId],
    enabled: !!selected && !voided,
    queryFn: async () => {
      const prefix = league === "stocks" ? "/api/stocks/fixtures" : "/api/fixtures";
      const res = await fetch(`${BACKEND_API_URL}${prefix}/${encodeURIComponent(fixtureId)}/commentary`, { signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error("Commentary unavailable");
      return await res.json() as { selected: boolean; lines: Line[] };
    },
    // Settlement is followed by a separate three-voice analysis exchange.
    refetchInterval: (q) => settled && Object.keys(booth).every((voice) => q.state.data?.lines.some((l) => l.kind === "post_match" && l.voice === voice)) ? false : 15_000,
  });
  if (!selected || voided || query.data?.selected === false) return null;
  return <section className="glass mb-6 rounded-3xl p-5 sm:p-6" aria-label="Match commentary">
    <h2 className="font-display text-lg font-bold">The commentary booth</h2>
    <div className="mt-3 flex flex-wrap gap-3">{Object.values(booth).map((voice) => <p key={voice.name} className="text-xs"><span className={`font-bold ${voice.color}`}>{voice.name}</span><span className="text-zinc-500"> · {voice.role}</span></p>)}</div>
    {query.isError && <p role="status" className="mt-4 text-sm text-zinc-500">Commentary updates are temporarily unavailable. <button className="font-semibold underline" onClick={() => void query.refetch()}>Retry</button></p>}
    {query.data?.lines.length ? <CommentaryFeed key={`${league}:${fixtureId}`} lines={query.data.lines} settled={settled} /> : !query.isError && <p className="mt-4 text-sm text-zinc-500">{query.isPending ? "Connecting to the booth..." : settled ? "The booth's final verdict is on its way." : "Dee, Rekt and Ora will be on air when the match gets under way."}</p>}
  </section>;
}

const events: Record<string, string> = {
  kickoff: "On air", goal: "Score update", equalizer: "Equalizer", lead_change: "Lead change", comeback: "Comeback",
  score_reduction: "Score reduced", pressure: "Near a scoring band", stalemate: "Level game", pulse: "Numbers desk",
  forfeit: "Forfeit verdict", full_time: "Full-time",
  news: "News desk", momentum: "Watching momentum", analysis: "Post-match analysis",
};
const majorEvents = new Set(["kickoff", "score", "goal", "equalizer", "lead_change", "comeback", "score_reduction", "forfeit", "full_time", "analysis", "post_match"]);

function CommentaryFeed({ lines, settled }: { lines: Line[]; settled: boolean }) {
  const feed = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const [highlights, setHighlights] = useState(false);
  const [lastReadId, setLastReadId] = useState<string | null>(null);
  const latestId = lines.at(-1)?.id;
  const visible = highlights ? lines.filter((line) => majorEvents.has(line.event ?? line.kind)) : lines;
  const lastReadIndex = lines.findIndex((line) => line.id === lastReadId);
  const unread = !following && lastReadIndex >= 0 ? lines.length - lastReadIndex - 1 : 0;

  useLayoutEffect(() => {
    if (following && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [latestId, following, highlights]);

  function jumpToLatest() {
    // A new quiet update might be hidden by the key-moments filter.
    setHighlights(false);
    setFollowing(true);
    setLastReadId(latestId ?? null);
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }

  return <div className="mt-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="inline-flex rounded-lg bg-black/[.04] p-1 dark:bg-white/[.05]" role="group" aria-label="Filter commentary">
        {[false, true].map((keyOnly) => <button key={String(keyOnly)} type="button" aria-pressed={highlights === keyOnly} onClick={() => { setHighlights(keyOnly); setFollowing(false); setLastReadId(latestId ?? null); }} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-blue-500 ${highlights === keyOnly ? "bg-white text-blue-600 shadow-sm dark:bg-white/10 dark:text-blue-300" : "text-zinc-500"}`}>
          {keyOnly && <Sparkles className="h-3 w-3" aria-hidden="true" />}{keyOnly ? "Key moments" : "All commentary"}
        </button>)}
      </div>
      <p className="inline-flex items-center gap-1.5 text-xs text-zinc-500"><Radio className={`h-3 w-3 ${settled ? "" : "text-emerald-500"}`} aria-hidden="true" />{settled ? "Match archive" : following ? "Following latest" : "Reading earlier"}</p>
    </div>
    <div ref={feed} role="log" aria-live="off" aria-label="Commentary feed, oldest to newest" onScroll={() => {
      const element = feed.current;
      if (!element) return;
      const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
      setFollowing(atBottom);
      if (atBottom || following) setLastReadId(latestId ?? null);
    }} className="max-h-[30rem] space-y-3 overflow-y-auto overscroll-contain rounded-xl pr-1 focus-visible:outline-2 focus-visible:outline-blue-500" tabIndex={0}>
      {visible.length ? visible.map((line) => {
        const event = line.event ?? line.kind;
        const major = majorEvents.has(event);
        const name = booth[line.voice];
        return <article key={line.id} className={`rounded-xl border p-3 ${major ? event === "score_reduction" || event === "forfeit" ? "border-amber-500/25 bg-amber-500/[.05]" : "border-blue-500/20 bg-blue-500/[.04]" : "border-transparent bg-black/[.03] dark:bg-white/[.04]"}`}>
          {line.kind === "post_match" && visible.find((entry) => entry.kind === "post_match")?.id === line.id && <h3 className="mb-3 font-display text-sm font-bold">Post-match analysis</h3>}
          <div className="flex items-center justify-between gap-3">
            <p className={`inline-flex items-center gap-2 text-xs font-bold ${name.color}`}><span aria-hidden="true" className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-current/10">{name.name[0]}</span>{name.name}</p>
            <div className="flex items-center gap-2 text-[10px] font-semibold text-zinc-500"><span>{events[event] ?? (line.kind === "score" ? "Score update" : "Live commentary")}</span><time dateTime={line.createdAt} title={new Date(line.createdAt).toUTCString()} className="shrink-0 rounded bg-black/5 px-1.5 py-0.5 tabular-nums dark:bg-white/10">{line.minute !== null && line.minute !== undefined ? `${line.minute}'` : "Archive"}</time></div>
          </div>
          <p className="mt-2 text-sm leading-6 text-zinc-700 dark:text-zinc-200">{line.line}</p>
          {!!line.sources?.length && <ul className="mt-2 flex flex-wrap gap-3 text-[11px] text-zinc-500">{line.sources.filter((source) => source.url.startsWith("https://")).map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{source.label}</a>{source.publishedAt && <time dateTime={source.publishedAt} className="ml-1">{new Date(source.publishedAt).toLocaleString("en-GB", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} UTC</time>}</li>)}</ul>}
        </article>;
      }) : <p className="p-3 text-sm text-zinc-500">Key moments will appear here as the match develops.</p>}
    </div>
    <div className="mt-3 flex min-h-8 items-center justify-between gap-3">
      <p role="status" aria-live="polite" className="text-xs text-zinc-500">{unread > 0 ? `${unread} new ${unread === 1 ? "entry" : "entries"}` : ""}</p>
      {(!following || highlights) && <button type="button" onClick={jumpToLatest} className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"><ArrowDown className="h-3 w-3" aria-hidden="true" />Jump to latest</button>}
    </div>
  </div>;
}

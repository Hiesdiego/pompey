"use client";

import { useQuery } from "@tanstack/react-query";
import { BACKEND_API_URL } from "../lib/contracts";

interface Line { id: string; voice: "professional" | "witty" | "analytics"; kind: string; line: string; createdAt: string }
const booth = {
  professional: { name: "Dee", role: "Match call", color: "text-blue-600 dark:text-blue-300" },
  witty: { name: "Rekt", role: "Colour commentary", color: "text-amber-600 dark:text-amber-300" },
  analytics: { name: "Ora", role: "The numbers", color: "text-violet-600 dark:text-violet-300" },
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
    // Keep polling after settlement until all three final verdicts arrive.
    refetchInterval: (q) => settled && Object.keys(booth).every((voice) => q.state.data?.lines.some((l) => l.kind === "full_time" && l.voice === voice)) ? false : 15_000,
  });
  if (!selected || voided || query.data?.selected === false) return null;
  return <section className="glass mb-6 rounded-3xl p-5 sm:p-6" aria-label="Match commentary">
    <h2 className="font-display text-lg font-bold">The commentary booth</h2>
    <div className="mt-3 flex flex-wrap gap-3">{Object.values(booth).map((voice) => <p key={voice.name} className="text-xs"><span className={`font-bold ${voice.color}`}>{voice.name}</span><span className="text-zinc-500"> · {voice.role}</span></p>)}</div>
    {query.isError && <p role="status" className="mt-4 text-sm text-zinc-500">Commentary updates are temporarily unavailable. <button className="font-semibold underline" onClick={() => void query.refetch()}>Retry</button></p>}
    {query.data?.lines.length ? <div className="mt-4 max-h-[30rem] space-y-3 overflow-y-auto" tabIndex={0} aria-label="Commentary feed">{query.data.lines.map((line) => <article key={line.id} className="rounded-xl bg-black/[.03] p-3 dark:bg-white/[.04]">
      <p className={`text-xs font-bold ${booth[line.voice].color}`}>{booth[line.voice].name}<span className="ml-2 font-normal text-zinc-500">{line.kind === "full_time" ? "Full-time" : line.kind === "kickoff" ? "On air" : "Live commentary"}</span></p>
      <p className="mt-1 text-sm leading-6 text-zinc-700 dark:text-zinc-200">{line.line}</p>
    </article>)}</div> : !query.isError && <p className="mt-4 text-sm text-zinc-500">{query.isPending ? "Connecting to the booth…" : settled ? "The booth’s final verdict is on its way." : "Dee, Rekt and Ora will be on air when the match gets under way."}</p>}
  </section>;
}

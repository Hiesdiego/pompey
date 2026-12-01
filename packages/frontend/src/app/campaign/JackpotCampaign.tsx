"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, CircleHelp, Clock3, History, Loader2, LockKeyhole, Trophy } from "lucide-react";
import { JACKPOT, fixtureKey, jackpotEntryResult, type JackpotEntry, type JackpotFixture, type JackpotHistoryItem, type JackpotOutcome, type JackpotRound, type JackpotStatus } from "@tickr/shared/jackpot";
import { useTickr } from "@/hooks/useTickr";
import { cn } from "@/lib/cn";
import { StockLogo } from "@/components/StockLogo";
import { TeamBadge } from "@/components/TeamBadge";
import { Countdown } from "@/components/Countdown";

type Board = { rounds: JackpotRound[]; serverNow: string };
type HistoryPage = { items: JackpotHistoryItem[]; nextCursor: string | null };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const time = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
function windowLabel(round: JackpotRound) {
  const last = new Date(Date.parse(round.window_end) - 1).toISOString();
  return day(round.window_start) === day(last) ? day(last) : `${day(round.window_start)} – ${day(last)}`;
}
function outcomeLabel(f: JackpotFixture, outcome: JackpotOutcome) {
  return outcome === 0 ? `${f.home.symbol} win` : outcome === 1 ? "Draw" : `${f.away.symbol} win`;
}
async function request<T>(path: string, token?: string | null, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init, cache: "no-store", signal: AbortSignal.timeout(15_000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.body ? { "Content-Type": "application/json" } : {}) },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error === "legal_acceptance_required" ? "Accept the terms to enter this campaign." : body.error === "invalid_token" || body.error === "missing_token" ? "Please sign in again to continue." : body.error ?? "Something went wrong. Please try again.");
  return body as T;
}

function EntryStatus({ status }: { status: JackpotStatus }) {
  const styles = {
    pending: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
    won: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    failed: "bg-red-500/10 text-red-700 dark:text-red-300",
    void: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  };
  return <span className={cn("inline-flex rounded-full px-3 py-1 text-sm font-bold", styles[status])}>{status === "won" ? "Jackpot won" : status === "failed" ? "Failed" : status === "void" ? "Void" : "Pending"}</span>;
}

function FixtureIdentity({ fixture: f }: { fixture: JackpotFixture }) {
  return <div className="flex min-w-0 items-center gap-3">
    <div className="flex shrink-0 -space-x-2" aria-hidden="true">
      {f.league === "stocks" ? <><StockLogo symbol={f.home.symbol} size={30} /><StockLogo symbol={f.away.symbol} size={30} /></> : <><TeamBadge teamId={f.home.teamId} size={30} showName={false} /><TeamBadge teamId={f.away.teamId} size={30} showName={false} /></>}
    </div>
    <div className="min-w-0">
      <Link href={`${f.league === "stocks" ? "/stocks" : ""}/match/${encodeURIComponent(f.fixtureId)}`} className="block font-display font-bold text-zinc-900 hover:text-blue-600 dark:text-white" title={`${f.home.name} vs ${f.away.name}`}>{f.home.symbol} <span className="font-normal text-zinc-400">vs</span> {f.away.symbol}</Link>
      <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{f.league === "stocks" ? "Stocks" : "Crypto"} · {time(f.kickoff)} UTC</p>
    </div>
  </div>;
}

function JackpotSlip({ round, entry, now, authenticated, wallet, login, getToken, onSave }: {
  round: JackpotRound; entry?: JackpotEntry; now: number; authenticated: boolean; wallet: string | null;
  login: () => void; getToken: () => Promise<string | null>; onSave: () => void;
}) {
  const [picks, setPicks] = useState<Array<JackpotOutcome | null>>(entry?.picks ?? Array(7).fill(null));
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [saved, setSaved] = useState<JackpotEntry | undefined>(entry);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = round.state === "active" && now < Date.parse(round.closes_at) && now < Date.parse(JACKPOT.endsAt);
  const selected = picks.filter((p) => p !== null).length;

  useEffect(() => {
    if (!entry) return;
    setSaved(entry);
    if (!dirtyRef.current) setPicks(entry.picks);
  }, [entry]);

  async function save() {
    if (!wallet || selected !== 7 || saving || !open) return;
    setSaving(true); setError(null); setMessage(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Please sign in again to save your entry.");
      const result = await request<{ entry: JackpotEntry }>("/api/campaign/entries", token, {
        method: "PUT", body: JSON.stringify({ windowStart: round.window_start, walletAddress: wallet, picks }),
      });
      setSaved(result.entry); dirtyRef.current = false; setDirty(false);
      setMessage("Your seven picks are saved. You can edit them until this round closes.");
      onSave();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save your entry."); }
    finally { setSaving(false); }
  }

  return <section className="glass overflow-hidden rounded-3xl border border-black/5 dark:border-white/10" aria-label="Jackpot entry">
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/5 p-5 sm:p-6 dark:border-white/10">
      <div><p className="text-sm font-semibold text-blue-600 dark:text-blue-300">{windowLabel(round)} · UTC</p><h2 className="mt-1 font-display text-2xl font-bold">Pick all seven results</h2></div>
      {saved ? <EntryStatus status={round.state === "void" ? "void" : jackpotEntryResult(round.fixtures, saved.picks).status} /> : <span className="rounded-full bg-black/5 px-3 py-1 text-sm font-semibold dark:bg-white/5">{open ? "Free entry" : "Entries closed"}</span>}
    </div>
    <div className="divide-y divide-black/5 dark:divide-white/10">
      {round.fixtures.map((f, index) => <fieldset key={fixtureKey(f)} disabled={!open || saving} className="grid gap-4 p-5 sm:grid-cols-[1fr_1fr] sm:items-center sm:p-6">
        <legend className="sr-only">Fixture {index + 1}: {f.home.name} vs {f.away.name}</legend>
        <FixtureIdentity fixture={f} />
        <div>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Result for ${f.home.symbol} vs ${f.away.symbol}`}>
            {([0, 1, 2] as const).map((outcome) => <button key={outcome} type="button" aria-pressed={picks[index] === outcome} aria-label={outcomeLabel(f, outcome)} onClick={() => {
              setPicks((old) => old.map((p, i) => i === index ? outcome : p)); dirtyRef.current = true; setDirty(true); setMessage(null); setError(null);
            }} className={cn("min-h-12 rounded-xl border px-2 py-2 text-sm font-bold transition-colors disabled:cursor-default", picks[index] === outcome ? "border-blue-500 bg-blue-600 text-white shadow-sm" : "border-black/10 bg-white/50 text-zinc-600 enabled:hover:border-blue-400 dark:border-white/10 dark:bg-white/5 dark:text-zinc-300")}>
              {outcome === 0 ? f.home.symbol : outcome === 1 ? "Draw" : f.away.symbol}
            </button>)}
          </div>
          {(f.outcome !== null || f.voided) && <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">Result: {f.voided ? "Void" : outcomeLabel(f, f.outcome!)}{picks[index] !== null && !f.voided ? picks[index] === f.outcome ? " · Correct" : " · Incorrect" : ""}</p>}
        </div>
      </fieldset>)}
    </div>
    <div className="border-t border-black/5 bg-black/[.02] p-5 sm:p-6 dark:border-white/10 dark:bg-white/[.02]">
      {round.reason && <p className="mb-4 text-sm text-amber-700 dark:text-amber-300">{round.reason}</p>}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><p className="font-semibold">{selected} of 7 selected {saved && !dirty && <Check className="ml-1 inline h-4 w-4 text-emerald-500" />}</p><p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{open ? `Closes ${time(round.closes_at)} UTC` : saved ? "Your saved picks are locked in." : "You did not enter this round."}</p></div>
        {open && (!authenticated ? <button type="button" onClick={login} className="gradient-cta rounded-xl px-6 py-3 text-sm font-bold">Sign in to enter</button> : <button type="button" onClick={save} disabled={!wallet || selected !== 7 || saving || (!!saved && !dirty)} className="gradient-cta flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-45">{saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? "Saving…" : !wallet ? "Loading wallet…" : saved ? dirty ? "Save changes" : "Entry saved" : "Enter jackpot — free"}</button>)}
      </div>
      {dirty && open && <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">You have unsaved picks. Save before the deadline to enter them.</p>}
      {message && <p role="status" className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">{error}</p>}
    </div>
  </section>;
}

function HistoryCard({ entry }: { entry: JackpotHistoryItem }) {
  const finished = entry.round.fixtures.filter((f) => f.outcome !== null || f.voided).length;
  return <details className="glass rounded-2xl border border-black/5 p-5 dark:border-white/10">
    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-4">
      <div><p className="font-display text-lg font-bold">{windowLabel(entry.round)}</p><p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{entry.correct_picks}/7 correct · {finished}/7 results · View picks</p></div>
      <EntryStatus status={entry.status} />
    </summary>
    <div className="mt-5 space-y-4 border-t border-black/5 pt-4 dark:border-white/10">
      {entry.round.fixtures.map((f, i) => <div key={fixtureKey(f)} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-semibold">{f.home.symbol} vs {f.away.symbol} <span className="font-normal text-zinc-500">({f.league === "stocks" ? "Stocks" : "Crypto"})</span></span><span>Your pick: {outcomeLabel(f, entry.picks[i])} · {entry.round.state === "void" ? "Round void" : f.voided ? "Void" : f.outcome === null ? "Pending" : f.outcome === entry.picks[i] ? "Correct" : "Incorrect"}</span></div>)}
      <p className="text-sm text-zinc-500 dark:text-zinc-400">Last saved {time(entry.updated_at)} UTC · Reward wallet <span className="break-all font-mono">{entry.wallet_address}</span></p>
      {entry.round.reason && <p className="text-sm text-amber-700 dark:text-amber-300">{entry.round.reason}</p>}
      {entry.status === "won" && <p className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">All seven correct. Your win is recorded for manual rewards. Reference: <span className="break-all font-mono">{entry.id}</span></p>}
    </div>
  </details>;
}

export function JackpotCampaign() {
  const { authenticated, playerAddress, privyUserId, login } = useTickr();
  const { getAccessToken } = usePrivy();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"play" | "history">("play");
  const [chosen, setChosen] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const board = useQuery({ queryKey: ["jackpot", "board"], queryFn: () => request<Board>("/api/campaign"), refetchInterval: 30_000, retry: 1 });
  const history = useInfiniteQuery({
    queryKey: ["jackpot", "history", privyUserId], enabled: authenticated && !!privyUserId,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const token = await getAccessToken();
      if (!token) throw new Error("Please sign in again to load your history.");
      return request<HistoryPage>(`/api/campaign/entries${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`, token);
    },
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: 30_000, retry: 1,
  });
  useEffect(() => {
    // Use the server clock for lock UI. The database independently enforces it.
    const offset = board.data ? Date.parse(board.data.serverNow) - Date.now() : 0;
    setNow(Date.now() + offset);
    const timer = window.setInterval(() => setNow(Date.now() + offset), 1000);
    return () => window.clearInterval(timer);
  }, [board.data]);
  const rounds = board.data?.rounds ?? [];
  const selected = rounds.find((r) => r.window_start === chosen) ?? rounds.find((r) => r.state === "active" && now < Date.parse(r.closes_at)) ?? [...rounds].reverse().find((r) => Date.parse(r.window_start) <= now) ?? rounds[0];
  const entries = authenticated ? history.data?.pages.flatMap((page) => page.items) ?? [] : [];
  const entry = entries.find((e) => selected && Date.parse(e.window_start) === Date.parse(selected.window_start));
  const isOpen = selected?.state === "active" && now < Date.parse(selected.closes_at);
  const afterSeason = now >= Date.parse(JACKPOT.endsAt);

  useEffect(() => {
    if (!board.data?.rounds.length) return;
    const at = Date.parse(board.data.serverNow);
    const available = board.data.rounds;
    const initial = available.find((r) => r.state === "active" && at < Date.parse(r.closes_at))
      ?? [...available].reverse().find((r) => Date.parse(r.window_start) <= at) ?? available[0];
    // Keep an in-progress slip visible when its deadline passes.
    setChosen((value) => value ?? initial.window_start);
  }, [board.data]);

  return <div className="mx-auto max-w-5xl space-y-7 pb-8">
    <section className="relative overflow-hidden rounded-3xl bg-[#0B1B3D] p-6 text-white sm:p-10">
      <div className="pointer-events-none absolute -right-16 -top-24 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl" />
      <div className="relative flex items-start justify-between gap-4">
        <div><p className="text-sm font-bold uppercase tracking-widest text-blue-200">TICKR CAMPAIGN · FREE TO ENTER</p><h1 className="mt-4 font-display text-4xl font-bold tracking-tight sm:text-5xl">Seven picks.<br /><span className="text-[#F6C453]">One perfect run.</span></h1><p className="mt-5 max-w-lg text-base leading-relaxed text-blue-100/80">Stocks meet crypto. Call all seven results correctly to win the Season Jackpot.</p></div>
        <div className="hidden rounded-3xl border border-amber-300/20 bg-amber-300/10 p-5 sm:block"><Trophy className="h-14 w-14 text-[#F6C453]" strokeWidth={1.4} /></div>
      </div>
      <div className="relative mt-7 grid gap-4 border-t border-white/10 pt-5 text-sm sm:grid-cols-3"><p><span className="block font-bold">A fresh round every 2 days</span><span className="mt-1 block text-blue-100/65">Seven randomly selected fixtures</span></p><p><span className="block font-bold">7 out of 7 wins</span><span className="mt-1 block text-blue-100/65">One shared draw. One entry each.</span></p><p><span className="block font-bold">Through 16 December 2026</span><span className="mt-1 block text-blue-100/65">Winners recorded for manual rewards</span></p></div>
    </section>

    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex gap-1 rounded-2xl bg-black/5 p-1 dark:bg-white/5" role="group" aria-label="Campaign view">{(["play", "history"] as const).map((value) => <button key={value} type="button" onClick={() => setTab(value)} aria-pressed={tab === value} className={cn("flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold", tab === value ? "bg-white text-blue-700 shadow-sm dark:bg-white/10 dark:text-blue-200" : "text-zinc-500 dark:text-zinc-400")}>{value === "play" ? <Trophy className="h-4 w-4" /> : <History className="h-4 w-4" />}{value === "play" ? "Jackpot rounds" : "My history"}</button>)}</div>
      <a href="#jackpot-rules" className="flex items-center gap-2 text-sm font-semibold text-zinc-500 hover:text-blue-600 dark:text-zinc-400"><CircleHelp className="h-4 w-4" />How to play</a>
    </div>

    {tab === "play" ? <>
      {board.isPending ? <div role="status" className="glass flex items-center gap-3 rounded-2xl p-8"><Loader2 className="h-5 w-5 animate-spin text-blue-500" />Loading jackpot rounds…</div> : board.isError ? <div role="alert" className="glass rounded-2xl p-6"><p>{board.error.message}</p><button type="button" onClick={() => void board.refetch()} className="mt-3 font-bold text-blue-600 dark:text-blue-300">Try again</button></div> : !selected ? <div className="glass rounded-2xl p-8"><h2 className="font-display text-xl font-bold">{afterSeason ? "This campaign has ended" : "The next draw is on its way"}</h2><p className="mt-2 text-zinc-500 dark:text-zinc-400">{afterSeason ? "Your entries and results remain available in My history." : "Jackpot rounds appear when seven eligible fixtures, including both stocks and crypto, are available. Check back for the next two-day window."}</p></div> : <>
        <div className="grid items-center gap-4 sm:grid-cols-[1fr_auto]">
          <label className="flex items-center gap-3 text-sm font-semibold">Round<span className="relative min-w-0 flex-1"><select value={selected.window_start} onChange={(event) => setChosen(event.target.value)} className="min-h-12 w-full appearance-none rounded-xl border border-black/10 bg-white py-2 pl-3 pr-10 text-base text-zinc-800 dark:border-white/10 dark:bg-[#141e30] dark:text-white">{rounds.map((r) => <option key={r.window_start} value={r.window_start}>{windowLabel(r)} · {r.state === "void" ? "Void" : r.state === "settled" ? "Settled" : now < Date.parse(r.closes_at) ? "Open" : "Closed"}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" /></span></label>
          <div className="flex items-center gap-2 rounded-xl bg-blue-500/10 px-4 py-3 text-sm font-semibold text-blue-700 dark:text-blue-200">{isOpen ? <><Clock3 className="h-4 w-4" />Closes in <Countdown targetMs={Date.now() + Date.parse(selected.closes_at) - now} /></> : <><LockKeyhole className="h-4 w-4" />{selected.state === "void" ? "Round void" : selected.state === "settled" ? "Round settled" : "Picks locked · awaiting results"}</>}</div>
        </div>
        {authenticated && history.isPending ? <p role="status" className="text-sm text-zinc-500">Loading your saved entry…</p> : authenticated && history.isError ? <div role="alert" className="glass rounded-2xl p-5"><p>{history.error.message}</p><button type="button" onClick={() => void history.refetch()} className="mt-2 font-bold text-blue-600">Retry loading your entry</button></div> : <JackpotSlip key={`${selected.window_start}:${privyUserId ?? "guest"}`} round={selected} entry={entry} now={now} authenticated={authenticated} wallet={playerAddress} login={login} getToken={getAccessToken} onSave={() => { void queryClient.invalidateQueries({ queryKey: ["jackpot", "history", privyUserId] }); }} />}
      </>}
    </> : <section aria-label="My jackpot history" className="space-y-4">
      {!authenticated ? <div className="glass rounded-2xl p-8"><h2 className="font-display text-xl font-bold">Your jackpot journey</h2><p className="mt-2 text-zinc-500 dark:text-zinc-400">Sign in to see your saved picks and results.</p><button type="button" onClick={login} className="gradient-cta mt-5 rounded-xl px-5 py-3 text-sm font-bold">Sign in</button></div> : history.isPending ? <p role="status" className="p-6 text-zinc-500">Loading your history…</p> : history.isError ? <div role="alert" className="glass rounded-2xl p-6"><p>{history.error.message}</p><button type="button" onClick={() => void history.refetch()} className="mt-3 font-bold text-blue-600">Try again</button></div> : entries.length === 0 ? <div className="glass rounded-2xl p-8"><h2 className="font-display text-xl font-bold">Your first perfect run starts here</h2><p className="mt-2 text-zinc-500 dark:text-zinc-400">Enter a jackpot round and your seven picks will appear here.</p><button type="button" onClick={() => setTab("play")} className="mt-4 font-bold text-blue-600 dark:text-blue-300">View jackpot rounds</button></div> : <>{entries.map((e) => <HistoryCard key={e.id} entry={e} />)}{history.hasNextPage && <button type="button" onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage} className="rounded-xl border border-black/10 px-5 py-3 text-sm font-bold dark:border-white/10">{history.isFetchingNextPage ? "Loading…" : "Load more entries"}</button>}</>}
    </section>}

    <section id="jackpot-rules" className="glass scroll-mt-32 rounded-3xl p-6 sm:p-8">
      <h2 className="font-display text-xl font-bold">How the jackpot works</h2>
      <ol className="mt-5 grid list-decimal gap-x-10 gap-y-4 pl-5 text-base leading-relaxed text-zinc-600 sm:grid-cols-2 dark:text-zinc-300">
        <li>Entry is free. Choose home win, draw or away win for each of seven fixtures. Every round includes stocks and crypto.</li>
        <li>One entry per account per round. Save all seven picks, then edit and save again any time before the deadline.</li>
        <li>Entries close one hour before the first selected fixture. The same fixtures and deadline apply to everyone.</li>
        <li>All seven picks must be correct to win. One incorrect result means a failed entry. Results follow the settled league pools, including forfeits.</li>
        <li>If any selected fixture is voided, the entire jackpot round is void. Fixtures brought forward or moved outside the window also void the round. A delayed kickoff never reopens entries.</li>
        <li>Wins are recorded for manual rewards. No automatic payout or prize amount is promised. Your saved wallet and entry reference identify your win.</li>
      </ol>
      <p className="mt-5 border-t border-black/5 pt-4 text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">Windows follow UTC kickoff dates and run every two days through 16 December 2026. The final window covers 16 December only. Windows without seven eligible fixtures from both leagues are skipped. Results may take a little time to confirm after full time.</p>
    </section>
  </div>;
}

import { WRAP, wrapCutoff } from "./yearWrap";

export type RecapLeague = "crypto" | "stocks" | "memes" | "cup";
export const RECAP_VERSION = 3;
export const LEAGUE_NAMES: Record<RecapLeague, string> = { crypto: "Crypto League", stocks: "Stock League", memes: "Meme Arena", cup: "Crypto Cup" };
export interface RecapSource { address: string; label: string; league: RecapLeague; status: "ready" | "syncing" | "unavailable"; asOf: string | null }
export interface RecapDetail { title: string; pick: string; team?: string; result?: string }
export interface RecapStake {
  contract_address: string; season_id: string; market_id: string; league: RecapLeague; kind: string;
  outcome: number; created_at: string; tx_hash: string; log_index: number; detail?: RecapDetail;
}
export interface RecapResult { contract_address: string; season_id: string; market_id: string; state: "resolved" | "voided"; winner_bitmap: string; resolved_at: string }
export const recapKey = (r: { contract_address: string; season_id: string; market_id: string }) => `${r.contract_address.toLowerCase()}:${r.season_id}:${r.market_id}`;
export interface RecapMoment { title: string; pick: string; result: string; at: string; league: RecapLeague }
export interface RecapIdentity {
  username: string | null; walletLabel: string | null; favouriteCrypto: string | null;
  favouriteCryptoStatus: "set" | "unset" | "unavailable";
}
export interface RecapRank {
  status: "ranked" | "unranked" | "syncing";
  place: number | null; cohortSize: number; correct: number; settled: number; tied: number; topPercent: number | null;
}
export interface RecapData {
  version: number; snapshotId: string; generatedAt: string; cutoff: string; edition: "live" | "final" | "syncing";
  network: string; sources: RecapSource[]; metadataComplete: boolean;
  predictions: number; markets: number; activeDays: number; leagues: number;
  settledPicks: number; correctPicks: number; accuracy: number | null; longestStreak: number;
  favouriteLeague: string | null; favouriteTeam: string | null; teamCoverage: number;
  firstPick: RecapMoment | null; standout: RecapMoment | null; personality: string;
  dee: string; rekt: string;
  identity: RecapIdentity; ranking: RecapRank;
}

/** Only known, single-outcome settlements enter accuracy or the settled-pick streak. */
export function calculateRecap(stakes: RecapStake[], results: RecapResult[], sources: RecapSource[], now: number): RecapData {
  const cutoff = wrapCutoff(now), end = Date.parse(cutoff), start = Date.parse(WRAP.startsAt);
  const events = new Set<string>();
  const groups = new Map<string, RecapStake[]>();
  const days = new Set<string>();
  for (const stake of stakes) {
    const time = Date.parse(stake.created_at), event = `${stake.tx_hash.toLowerCase()}:${stake.log_index}`;
    if (time < start || time >= end || !Number.isFinite(time) || events.has(event)) continue;
    events.add(event);
    const key = recapKey(stake), group = groups.get(key) ?? [];
    group.push(stake); groups.set(key, group);
    days.add(new Date(time + 3_600_000).toISOString().slice(0, 10));
  }
  const resultMap = new Map(results.map((r) => [recapKey(r), r]));
  const leagueCounts = new Map<RecapLeague, number>(), teamCounts = new Map<string, number>();
  const settled: Array<{ row: RecapStake; won: boolean; at: string }> = [];
  let predictions = 0, teamCoverage = 0, described = 0;
  for (const [key, group] of groups) {
    const picks = new Map(group.map((r) => [r.outcome, r]));
    predictions += picks.size;
    leagueCounts.set(group[0].league, (leagueCounts.get(group[0].league) ?? 0) + 1);
    for (const row of picks.values()) {
      if (row.detail) described++;
      if (row.detail?.team) { teamCoverage++; teamCounts.set(row.detail.team, (teamCounts.get(row.detail.team) ?? 0) + 1); }
    }
    const result = resultMap.get(key), resolved = Date.parse(result?.resolved_at ?? "");
    const row = group[0];
    if (picks.size !== 1 || result?.state !== "resolved" || !Number.isFinite(resolved) || resolved >= end || !/^\d+$/.test(result.winner_bitmap) || !Number.isInteger(row.outcome) || row.outcome < 0 || row.outcome > 255) continue;
    settled.push({ row, won: (BigInt(result.winner_bitmap) & (1n << BigInt(row.outcome))) !== 0n, at: result.resolved_at });
  }
  settled.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || recapKey(a.row).localeCompare(recapKey(b.row)));
  let streak = 0, longestStreak = 0;
  for (const pick of settled) { streak = pick.won ? streak + 1 : 0; longestStreak = Math.max(longestStreak, streak); }
  const rank = <T extends string>(counts: Map<T, number>) => [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  const favourite = rank(leagueCounts), team = rank(teamCounts);
  const all = [...groups.values()].flat().sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || recapKey(a).localeCompare(recapKey(b)));
  const first = all[0], best = [...settled].reverse().find((s) => s.won);
  const moment = (row: RecapStake, at: string, result: string): RecapMoment => {
    const settlement = resultMap.get(recapKey(row));
    const score = settlement?.state === "resolved" && Date.parse(settlement.resolved_at) < end ? row.detail?.result : undefined;
    return { title: row.detail?.title ?? `${LEAGUE_NAMES[row.league]} ${row.kind.replaceAll("_", " ")} #${row.market_id}`, pick: row.detail?.pick ?? `Outcome ${row.outcome + 1}`, result: score ? `${result} · ${score}` : result, at, league: row.league };
  };
  const correctPicks = settled.filter((s) => s.won).length;
  const syncing = !sources.length || sources.some((s) => s.status !== "ready");
  const final = !syncing && now >= Date.parse(WRAP.endsAt) && sources.every((s) => s.asOf && Date.parse(s.asOf) >= Date.parse(WRAP.endsAt));
  const personality = !predictions ? syncing ? "Your story is syncing" : "Your next chapter" : groups.size < 5 ? "The Opening Chapter" : leagueCounts.size >= 3 ? "The League Explorer" : longestStreak >= 3 ? "The Form Finder" : "The Regular";
  const lead = !predictions ? syncing ? "We are still collecting your history. The booth will wait for the facts." : "No picks were found in the configured sources for this wallet and period. There is a new season ahead." : `${predictions} distinct picks across ${groups.size} contests${favourite ? `, with ${LEAGUE_NAMES[favourite]} your busiest league` : ""}.`;
  const dee = `${lead}${settled.length ? ` ${correctPicks} of ${settled.length} settled single-outcome picks were correct${longestStreak > 1 ? `, including a run of ${longestStreak}` : ""}.` : ""}`;
  const rekt = !predictions ? syncing ? "The history is loading. Even I won't roast a blank spreadsheet." : "The booth has saved you a seat for the next chapter." : leagueCounts.size >= 3 ? "Three leagues or more? You explored the whole stadium. Hope you remembered where you parked." : longestStreak >= 3 ? `${longestStreak} correct calls in a row. I was about to say 'lucky', but that is becoming a long sentence.` : groups.size < 5 ? "A short opening chapter. The sequel has plenty of room to work with." : favourite ? `${LEAGUE_NAMES[favourite]} saw the most of you. At this point, the stewards probably know your seat.` : "You kept the booth busy. My microphone would like a day off.";
  return { version: RECAP_VERSION, snapshotId: "", generatedAt: new Date(now).toISOString(), cutoff, edition: final ? "final" : syncing ? "syncing" : "live", network: "", sources, metadataComplete: described === predictions, predictions, markets: groups.size, activeDays: days.size, leagues: leagueCounts.size, settledPicks: settled.length, correctPicks, accuracy: settled.length ? Math.round(correctPicks / settled.length * 100) : null, longestStreak, favouriteLeague: favourite ? LEAGUE_NAMES[favourite] : null, favouriteTeam: team, teamCoverage, firstPick: first ? moment(first, first.created_at, "Your first recorded pick of the period") : null, standout: best ? moment(best.row, best.at, "Correct settled pick") : null, personality, dee, rekt, identity: { username: null, walletLabel: null, favouriteCrypto: null, favouriteCryptoStatus: "unset" }, ranking: { status: syncing ? "syncing" : "unranked", place: null, cohortSize: 0, correct: correctPicks, settled: settled.length, tied: 0, topPercent: null } };
}

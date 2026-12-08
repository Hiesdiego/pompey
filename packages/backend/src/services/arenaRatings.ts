/** Cup ratings are projected atomically from bracket decisions by
 * sql/arena-rankings-advancement.sql. No decay; byes do not count. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { K_BY_ROUND, type ArenaRoundId } from "./arenaCupService.js";

export { K_BY_ROUND };
export type { ArenaRoundId };

/** Rating of a meme on its first cup appearance. */
export const START_RATING = 1000;

/** Max memes served on the rankings board. */
export const RANKINGS_LIMIT = 140;

/** Elo expectation that a player rated `ra` beats a player rated `rb`. */
export function expectedScore(ra: number, rb: number): number {
  return 1 / (1 + 10 ** (-(ra - rb) / 400));
}

/**
 * Zero-sum Elo update for one played tie. Returns the signed deltas:
 * winnerDelta is positive, loserDelta is its exact negation.
 */
export function eloUpdate(
  winnerPoints: number,
  loserPoints: number,
  k: number
): { winnerDelta: number; loserDelta: number } {
  const expectedWinner = expectedScore(winnerPoints, loserPoints);
  const winnerDelta = Math.round(k * (1 - expectedWinner) * 100) / 100;
  return { winnerDelta, loserDelta: -winnerDelta };
}

/** K factor for a cup round. */
export function roundK(roundId: ArenaRoundId): number {
  return K_BY_ROUND[roundId];
}

export interface ArenaRatingRow {
  address: string;
  symbol: string;
  points: number;
  wins: number;
  losses: number;
  appearances: number;
  firstAppearanceAt: string | null;
}

export interface ArenaRankingEntry extends ArenaRatingRow {
  rank: number;
  titles?: number;
  runnerUps?: number;
}

export const EXCLUDED_RATING_ADDRESSES = new Set(["0x13939985e2595e8a518143bacc5aba928afaf222"]);

export interface RatingCupSource {
  id: string;
  week_key: string;
  seeded_at: string | null;
  created_at: string;
  status: string;
  champion: string | null;
  runner_up: string | null;
  arena_cup_ties: Array<{
    id: string; round: ArenaRoundId; tie_index: number; meme_a: string | null;
    meme_b: string | null; symbol_a: string | null; symbol_b: string | null;
    winner: string | null; status: string; created_at: string;
  }>;
}

/** Schema-compatible projection during rollout, using the SQL rebuild's order. */
export function projectCupRankings(cups: RatingCupSource[]): ArenaRankingEntry[] {
  const rows = new Map<string, ArenaRatingRow>();
  const titles = new Map<string, number>();
  const runnerUps = new Map<string, number>();
  const rounds = ["R32", "R16", "QF", "SF", "F"];
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  for (const cup of [...cups].sort((a, b) => compare(a.week_key, b.week_key) || compare(a.id, b.id))) {
    const appeared = new Set<string>();
    for (const tie of [...cup.arena_cup_ties].sort((a, b) =>
      compare(a.created_at, b.created_at) || compare(a.id, b.id))) {
      for (const [address, symbol] of [[tie.meme_a, tie.symbol_a], [tie.meme_b, tie.symbol_b]]) {
        if (!address) continue;
        const key = address.toLowerCase();
        if (appeared.has(key)) continue;
        appeared.add(key);
        const row = rows.get(key) ?? { address: key, symbol: symbol ?? "", points: START_RATING,
          wins: 0, losses: 0, appearances: 0, firstAppearanceAt: cup.seeded_at ?? cup.created_at };
        row.appearances++;
        row.symbol = symbol ?? "";
        rows.set(key, row);
      }
    }
    for (const tie of [...cup.arena_cup_ties].sort((a, b) =>
      rounds.indexOf(a.round) - rounds.indexOf(b.round) || a.tie_index - b.tie_index || compare(a.id, b.id))) {
      if (!tie.winner || !["won", "advanced_double_void", "advanced_deadline"].includes(tie.status)) continue;
      const a = tie.meme_a?.toLowerCase();
      const b = tie.meme_b?.toLowerCase();
      const winnerKey = tie.winner.toLowerCase();
      if (!a || !b || a === b || (winnerKey !== a && winnerKey !== b)) throw new Error(`Invalid decided cup tie: ${tie.id}`);
      const winner = rows.get(winnerKey)!;
      const loser = rows.get(winnerKey === a ? b : a)!;
      const { winnerDelta } = eloUpdate(winner.points, loser.points, roundK(tie.round));
      winner.points = Math.round((winner.points + winnerDelta) * 100) / 100;
      loser.points = Math.round((loser.points - winnerDelta) * 100) / 100;
      winner.wins++;
      loser.losses++;
    }
    if (cup.status === "completed") {
      if (cup.champion) { const key = cup.champion.toLowerCase(); titles.set(key, (titles.get(key) ?? 0) + 1); }
      if (cup.runner_up) { const key = cup.runner_up.toLowerCase(); runnerUps.set(key, (runnerUps.get(key) ?? 0) + 1); }
    }
  }
  return rankRatings([...rows.values()].filter((r) => !EXCLUDED_RATING_ADDRESSES.has(r.address)))
    .map((r) => ({ ...r, titles: titles.get(r.address) ?? 0, runnerUps: runnerUps.get(r.address) ?? 0 }));
}

/**
 * Order rating rows into the rankings board: points desc, then more
 * wins, then earlier first appearance. Pure: exported for tests.
 * Qualification alone does not rank a meme: a contested pairing must
 * have been decided. Address is the final deterministic tiebreak.
 */
export function rankRatings(rows: ArenaRatingRow[], limit: number = RANKINGS_LIMIT): ArenaRankingEntry[] {
  return rows
    .filter((r) => r.appearances >= 1 && r.wins + r.losses > 0)
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      const at = a.firstAppearanceAt ? Date.parse(a.firstAppearanceAt) : Number.POSITIVE_INFINITY;
      const bt = b.firstAppearanceAt ? Date.parse(b.firstAppearanceAt) : Number.POSITIVE_INFINITY;
      if (at !== bt) return at < bt ? -1 : 1;
      return a.address.toLowerCase().localeCompare(b.address.toLowerCase());
    })
    .slice(0, limit)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// ---------------------------------------------------------- persistence

export class ArenaRatings {
  private readonly db: SupabaseClient | null;

  constructor(db: SupabaseClient | null) {
    this.db = db;
  }

  /** The rankings board: top 140, ranked by rankRatings. */
  async getRankings(): Promise<{ rankings: ArenaRankingEntry[]; updatedAt: string }> {
    if (!this.db) return { rankings: [], updatedAt: new Date().toISOString() };
    // One SQL snapshot contains ratings, exclusions and honours, avoiding
    // mixed generations when a bracket decision commits during a request.
    const { data, error } = await this.db.rpc("arena_get_rankings", { board_limit: RANKINGS_LIMIT });
    if (error) {
      if (!["PGRST202", "42883"].includes(error.code)) throw error;
      // The joined read is one PostgreSQL snapshot, including cup honours.
      // Never fall back to the stale incremental rating table.
      const { data: cups, error: sourceError } = await this.db.from("arena_cups")
        .select("id,week_key,seeded_at,created_at,status,champion,runner_up,arena_cup_ties(id,round,tie_index,meme_a,meme_b,symbol_a,symbol_b,winner,status,created_at)")
        .order("week_key", { ascending: true }).limit(1000);
      if (sourceError) throw sourceError;
      if (cups?.length === 1000) throw new Error("Install the rankings migration before history exceeds the fallback limit");
      return { rankings: projectCupRankings((cups ?? []) as RatingCupSource[]), updatedAt: new Date().toISOString() };
    }
    return {
      rankings: (data ?? []).map((row: {
        address: string; symbol: string; points: number; wins: number; losses: number;
        appearances: number; first_appearance_at: string | null; titles: number; runner_ups: number;
      }, i: number) => ({
        rank: i + 1, address: row.address, symbol: row.symbol, points: Number(row.points),
        wins: row.wins, losses: row.losses, appearances: row.appearances,
        firstAppearanceAt: row.first_appearance_at, titles: Number(row.titles), runnerUps: Number(row.runner_ups),
      })),
      updatedAt: new Date().toISOString(),
    };
  }
}

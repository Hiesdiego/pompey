/** Rules shared by the campaign producer, API and entry slip. Dates are UTC. */
export const JACKPOT = {
  name: "Season Jackpot",
  startsAt: "2026-11-26T00:00:00.000Z",
  endsAt: "2026-12-17T00:00:00.000Z",
  windowMs: 2 * 24 * 60 * 60_000,
  lockMs: 60 * 60_000,
  size: 7,
} as const;

export type JackpotOutcome = 0 | 1 | 2;
export type JackpotLeague = "crypto" | "stocks";
export type JackpotStatus = "pending" | "won" | "failed" | "void";
export interface JackpotTeam { teamId: number; name: string; symbol: string }
export interface JackpotFixture {
  league: JackpotLeague;
  seasonId: string;
  fixtureId: string;
  home: JackpotTeam;
  away: JackpotTeam;
  kickoff: string;
  outcome: JackpotOutcome | null;
  voided: boolean;
}
export interface JackpotRound {
  scope: string;
  window_start: string;
  window_end: string;
  closes_at: string;
  fixtures: JackpotFixture[];
  state: "active" | "settled" | "void";
  revision: number;
  reason: string | null;
  settled_at: string | null;
}
export interface JackpotEntry {
  id: string;
  window_start: string;
  wallet_address: string;
  picks: JackpotOutcome[];
  status: JackpotStatus;
  correct_picks: number;
  created_at: string;
  updated_at: string;
  settled_at: string | null;
}
export interface JackpotHistoryItem extends JackpotEntry { round: JackpotRound }

export function jackpotScope(chain: string, cryptoRegistry: string, cryptoSeason: string, stockRegistry: string, stockSeason: string): string {
  return ["jackpot-2026", chain, cryptoRegistry, cryptoSeason, stockRegistry, stockSeason].join(":").toLowerCase();
}

export function jackpotWindows(): Array<{ start: string; end: string }> {
  const end = Date.parse(JACKPOT.endsAt);
  const windows = [];
  for (let at = Date.parse(JACKPOT.startsAt); at < end; at += JACKPOT.windowMs) {
    windows.push({ start: new Date(at).toISOString(), end: new Date(Math.min(at + JACKPOT.windowMs, end)).toISOString() });
  }
  return windows;
}

export function validJackpotPicks(value: unknown): value is JackpotOutcome[] {
  return Array.isArray(value) && value.length === JACKPOT.size && Array.from(value).every((pick) => pick === 0 || pick === 1 || pick === 2);
}

export function fixtureKey(f: Pick<JackpotFixture, "league" | "seasonId" | "fixtureId">): string {
  return `${f.league}:${f.seasonId}:${f.fixtureId}`;
}

/** Fisher-Yates with a server-supplied cryptographic random integer. Both leagues must appear. */
export function drawJackpot(fixtures: JackpotFixture[], start: string, end: string, now: number, randomInt: (max: number) => number): JackpotFixture[] | null {
  // Never create a partial window after its matches may have started.
  if (Date.parse(start) <= now || Date.parse(start) >= Date.parse(JACKPOT.endsAt)) return null;
  const unique = new Map(fixtures.map((f) => [fixtureKey(f), f]));
  const candidates = [...unique.values()].filter((f) => {
    const kickoff = Date.parse(f.kickoff);
    return !f.voided && f.outcome === null && kickoff >= Date.parse(start) && kickoff < Date.parse(end) && kickoff - JACKPOT.lockMs > now;
  });
  if (candidates.length < JACKPOT.size || !candidates.some((f) => f.league === "crypto") || !candidates.some((f) => f.league === "stocks")) return null;
  const shuffle = <T>(items: T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const shuffled = shuffle(candidates);
  const selected = shuffled.slice(0, JACKPOT.size);
  if (selected.every((f) => f.league === selected[0].league)) {
    selected[selected.length - 1] = shuffled.find((f) => f.league !== selected[0].league)!;
  }
  return selected.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || fixtureKey(a).localeCompare(fixtureKey(b)));
}

export function jackpotEntryResult(fixtures: JackpotFixture[], picks: JackpotOutcome[]): { status: JackpotStatus; correct: number } {
  if (fixtures.length !== JACKPOT.size || !validJackpotPicks(picks)) throw new Error("Invalid jackpot entry");
  const correct = fixtures.filter((f, i) => f.outcome !== null && f.outcome === picks[i] && !f.voided).length;
  if (fixtures.some((f) => f.voided)) return { status: "void", correct };
  if (fixtures.some((f, i) => f.outcome !== null && f.outcome !== picks[i])) return { status: "failed", correct };
  return { status: correct === JACKPOT.size ? "won" : "pending", correct };
}

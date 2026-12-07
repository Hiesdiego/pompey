/** Frozen v2 cup schedule, in UTC. Each round occupies one day of its cup week.
 * Main: 04:00–16:00, replay: 18:00–23:00, deadline: following 00:00.
 * Pairings register as soon as known, often the preceding day.
 */
export const CUP_MAIN_SECONDS = 12 * 3600;
export const CUP_REPLAY_SECONDS = 5 * 3600;
export const CUP_MAIN_LEAD_SECONDS = 3 * 3600;
export const CUP_REPLAY_LEAD_SECONDS = 3600;
export const CUP_ROUNDS = ["R32", "R16", "QF", "SF", "F"] as const;

export function cupRoundSchedule(weekKey: string, bracketSize: number, round: string) {
  const rounds = CUP_ROUNDS.slice(bracketSize === 32 ? 0 : bracketSize === 16 ? 1 : 2);
  const index = rounds.findIndex((r) => r === round);
  if (index < 0 || ![8, 16, 32].includes(bracketSize)) throw new Error("Invalid cup round");
  const start = Date.parse(`${weekKey}T00:00:00.000Z`) / 1000 + index * 86400;
  if (!Number.isFinite(start)) throw new Error("Invalid cup week");
  return { kickoff: start + 4 * 3600, replayKickoff: start + 18 * 3600, deadline: start + 86400 };
}

export function cupRulesForWeek(week: string, activationWeek: string): 1 | 2 {
  return activationWeek !== "" && week >= activationWeek ? 2 : 1;
}

export function canRegisterCupClash(kickoff: number, replay: boolean, nowSeconds: number): boolean {
  // Two minutes for transaction inclusion; never shorten the promised betting period.
  return nowSeconds + (replay ? CUP_REPLAY_LEAD_SECONDS : CUP_MAIN_LEAD_SECONDS) + 120 < kickoff;
}

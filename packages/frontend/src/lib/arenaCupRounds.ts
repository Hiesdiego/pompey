export type ArenaCupRoundId = "R32" | "R16" | "QF" | "SF" | "F";

const ROUND_IDS: readonly ArenaCupRoundId[] = ["R32", "R16", "QF", "SF", "F"];
const LABELS: Record<ArenaCupRoundId, string> = {
  R32: "Round of 32",
  R16: "Round of 16",
  QF: "Quarter-final",
  SF: "Semi-final",
  F: "Final",
};

export function cupRoundLabel(round: ArenaCupRoundId): string {
  return LABELS[round];
}

type BracketRound = {
  round: number;
  roundId?: ArenaCupRoundId;
  ties: readonly { round?: ArenaCupRoundId }[];
};

/** Later rounds are created as the cup progresses, so loaded round count is not the bracket size. */
export function cupBracketRoundLabel(round: BracketRound, bracketSize?: number | null): string {
  const roundId = round.roundId ?? round.ties.find((tie) => tie.round)?.round;
  if (roundId && ROUND_IDS.includes(roundId)) return cupRoundLabel(roundId);

  // Older API responses still include the seeded bracket size and a zero-based round index.
  if (bracketSize && [8, 16, 32].includes(bracketSize) && Number.isInteger(round.round) && round.round >= 0) {
    const id = ROUND_IDS[ROUND_IDS.length - Math.log2(bracketSize) + round.round];
    if (id) return cupRoundLabel(id);
  }
  return `Round ${round.round + 1}`;
}

import type { RecapIdentity, RecapRank } from "./recapMetrics";

export function recapRanking(row: { place: number | string; cohort_size: number | string; correct: number | string; settled: number | string; tied: number | string; top_percent: number | string }): RecapRank {
  const place = Number(row.place), cohortSize = Number(row.cohort_size), correct = Number(row.correct), settled = Number(row.settled), tied = Number(row.tied), topPercent = Number(row.top_percent);
  if (![place, cohortSize, correct, settled, tied, topPercent].every(Number.isSafeInteger) || place < 1 || cohortSize < place || correct < 0 || settled < 1 || correct > settled || tied < 1 || place + tied - 1 > cohortSize || topPercent < 1 || topPercent > 100) throw new Error("Invalid recap ranking result");
  const numerator = (place + tied - 1) * 100 + cohortSize - 1;
  if (!Number.isSafeInteger(numerator) || topPercent !== Math.floor(numerator / cohortSize)) throw new Error("Inconsistent recap percentile");
  return { status: "ranked", place, cohortSize, correct, settled, tied, topPercent };
}

export function recapIdentity(wallet: string, profile: { username: string; favourite_team_id: number } | null, teams: Array<{ teamId: number; name: string; symbol: string }>): RecapIdentity {
  const selected = profile?.favourite_team_id;
  const hasFavourite = selected !== undefined && Number.isInteger(selected) && selected >= 0;
  const team = hasFavourite ? teams.find((t) => t.teamId === selected) : undefined;
  return {
    username: profile?.username ?? null,
    walletLabel: /^0x[0-9a-f]{40}$/i.test(wallet) ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : null,
    favouriteCrypto: team ? `${team.name} (${team.symbol})` : null,
    favouriteCryptoStatus: team ? "set" : hasFavourite ? "unavailable" : "unset",
  };
}

/** Upper percentile tiers only: never round a user's position into a better tier. */
export function recapRankLabel(rank: RecapRank) {
  if (rank.status === "syncing") return "Predictor rank: history syncing";
  if (rank.status === "unranked" || rank.place === null) return "Predictor rank: not yet ranked";
  if (rank.correct === 0 || rank.topPercent === null || rank.topPercent > 75) return `Rank #${rank.place} of ${rank.cohortSize}`;
  const tier = [1, 5, 10, 20, 25, 50, 75].find((p) => p >= rank.topPercent!);
  return tier ? `Top ${tier}% of predictors` : `Rank #${rank.place} of ${rank.cohortSize}`;
}

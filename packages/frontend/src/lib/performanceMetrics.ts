export interface PerformanceStake {
  contract_address: string; season_id: string; market_id: string;
  league: "crypto" | "stocks" | "memes"; kind: string; outcome: number; amount_tick: string;
}
export interface PerformanceResult {
  contract_address: string; season_id: string; market_id: string;
  state: "resolved" | "voided"; winner_bitmap: string; payout_per_share: string | null;
  gross_pool: string; winning_total: string; resolved_at: string;
}
export interface PerformanceClaim {
  contract_address: string; season_id: string; market_id: string; payout_tick: string;
}
const identity = (r: { contract_address: string; season_id: string; market_id: string }) => `${r.contract_address.toLowerCase()}:${r.season_id}:${r.market_id}`;
export function calculateLeaguePerformance(stakes: PerformanceStake[], results: PerformanceResult[], claims: PerformanceClaim[]) {
  const resultMap = new Map(results.map((r) => [identity(r), r]));
  const claimMap = new Map(claims.map((r) => [identity(r), r]));
  const groups = new Map<string, PerformanceStake[]>();
  for (const stake of stakes) { const key = identity(stake); groups.set(key, [...(groups.get(key) ?? []), stake]); }
  const byLeague = (["crypto", "stocks", "memes"] as const).map((league) => {
    let volume = 0n, settledStake = 0n, payout = 0n, fees = 0n, open = 0n, settled = 0, incomplete = 0, voided = 0;
    for (const [key, rows] of groups) {
      if (rows[0].league !== league) continue;
      const amount = rows.reduce((sum, row) => sum + BigInt(row.amount_tick), 0n);
      volume += amount;
      const result = resultMap.get(key);
      if (!result) { open += amount; continue; }
      if (result.state === "voided") { voided++; continue; }
      const bitmap = BigInt(result.winner_bitmap);
      const winning = rows.filter((r) => (bitmap & (1n << BigInt(r.outcome))) !== 0n).reduce((sum, r) => sum + BigInt(r.amount_tick), 0n);
      // Pool fees can change before claim. Winning fixture stakes stay unknown until an actual claim event.
      const claim = claimMap.get(key);
      let received: bigint;
      if (claim) received = BigInt(claim.payout_tick);
      else if (winning === 0n || BigInt(result.winning_total) === 0n) received = 0n;
      else if (result.payout_per_share !== null) {
        const byOutcome = new Map<number, bigint>();
        for (const row of rows) if ((bitmap & (1n << BigInt(row.outcome))) !== 0n) byOutcome.set(row.outcome, (byOutcome.get(row.outcome) ?? 0n) + BigInt(row.amount_tick));
        received = [...byOutcome.values()].reduce((sum, value) => sum + value * BigInt(result.payout_per_share!) / 10n ** 18n, 0n);
      } else { incomplete++; continue; }
      const gross = BigInt(result.winning_total) > 0n ? winning * BigInt(result.gross_pool) / BigInt(result.winning_total) : 0n;
      fees += gross > received ? gross - received : 0n;
      settledStake += amount; payout += received; settled++;
    }
    const net = payout - settledStake;
    return { league, volumeTick: volume.toString(), settledStakeTick: settledStake.toString(), netPnlTick: net.toString(), feesPaidTick: fees.toString(), openStakeTick: open.toString(), settled, incomplete, voided, roi: settledStake > 0n ? Number(net * 10_000n / settledStake) / 100 : null };
  });
  const sum = (field: "netPnlTick" | "feesPaidTick" | "settledStakeTick") => byLeague.reduce((s, r) => s + BigInt(r[field]), 0n);
  const denominator = sum("settledStakeTick");
  return { byLeague, netPnlTick: sum("netPnlTick").toString(), feesPaidTick: sum("feesPaidTick").toString(), roi: denominator ? Number(sum("netPnlTick") * 10_000n / denominator) / 100 : null, incomplete: byLeague.reduce((s, r) => s + r.incomplete, 0) };
}
export type LeaguePerformance = ReturnType<typeof calculateLeaguePerformance>;

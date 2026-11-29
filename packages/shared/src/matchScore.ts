/** Mirrors PriceOracle's integer basis-point and 0.5% goal rounding. */
export function scoreFromSnapshot(homeStart: bigint, awayStart: bigint, homeEnd: bigint, awayEnd: bigint): [number, number] {
  const roundedGoals = (start: bigint, end: bigint): number => {
    const bps = ((end - start) * 10_000n) / start;
    return Number(bps >= 0n ? (bps + 25n) / 50n : (bps - 25n) / 50n);
  };
  const home = roundedGoals(homeStart, homeEnd);
  const away = roundedGoals(awayStart, awayEnd);
  return [Math.max(0, home) + Math.max(0, -away), Math.max(0, away) + Math.max(0, -home)];
}

/** Mirrors StockPriceOracle's integer bps bands, including negative moves. */
export function stockScoreFromSnapshot(homeStart: bigint, awayStart: bigint, homeEnd: bigint, awayEnd: bigint): [number, number] {
  const goals = (start: bigint, end: bigint) => {
    const bps = ((end - start) * 10_000n) / start;
    const magnitude = bps < 0n ? -bps : bps;
    const edges = [10n, 25n, 75n, 150n, 300n, 600n];
    const band = edges.findIndex((edge) => magnitude < edge);
    const count = band < 0 ? 6 + Number((magnitude - 600n) / 300n) : band;
    return bps < 0n ? -count : count;
  };
  const home = goals(homeStart, homeEnd), away = goals(awayStart, awayEnd);
  return [Math.max(0, home) + Math.max(0, -away), Math.max(0, away) + Math.max(0, -home)];
}

import { marketOdds } from "./marketOdds";

/** All target cards and detail pages use this exact, empty-pool-safe calculation. */
export function priceTargetOutcomes(market: { outcomeTotals: bigint[]; totalStaked: bigint; seedAmount: bigint; state: number; winnerBitmap: bigint; payoutPerShare?: bigint }, open: boolean, feesBps: readonly [number, number, number] | null) {
  const total = market.outcomeTotals.reduce((sum, value) => sum + value, 0n);
  return [0, 1].map((index) => {
    const amount = market.outcomeTotals[index] ?? 0n;
    const winner = market.state === 1 && (market.winnerBitmap & (1n << BigInt(index))) !== 0n;
    return { index, label: index === 0 ? "Yes" : "No", teamId: null, total: amount,
      share: total > 0n ? Number(amount * 10_000n / total) / 100 : 0,
      odds: market.state === 1 ? winner && market.payoutPerShare !== undefined ? Number(market.payoutPerShare) / 1e18 : null
        : open && feesBps ? marketOdds({ stake: 10n * 10n ** 18n, sideStaked: amount, totalStaked: market.totalStaked, seed: market.seedAmount, feesBps })?.multiplier ?? null : null,
    };
  });
}

export type SettlementLeague = "crypto" | "stocks" | "memes";

/** Keep these rules visible before a stake, as well as beside the final result. */
export function ExceptionalOutcomeRules({ league }: { league: SettlementLeague | "all" }) {
  return (
    <aside aria-label="Exceptional outcomes and refunds" className="mb-6 rounded-2xl border border-amber-500/25 bg-amber-500/[.06] p-4 text-sm text-zinc-700 dark:text-zinc-300">
      <h2 className="font-display font-bold text-zinc-900 dark:text-white">Exceptional outcomes &amp; refunds</h2>
      <ul className="mt-2 space-y-2">
        {(league === "stocks" || league === "all") && <li><strong>Stock forfeit:</strong> If one team has no usable kickoff or final NAV, its opponent wins 3–0. This is a settled result, so normal payout rules apply. A healthy, unchanged NAV within the 24h heartbeat is usable.</li>}
        <li><strong>Void &amp; refund:</strong> {league === "stocks"
          ? "If both teams have no usable performance data, the match is void. Every staker can reclaim their full stake, 1:1 with no fee, using Reclaim stake after the void is recorded."
          : league === "all"
            ? "Stocks: both teams missing usable performance data voids the match. Memes: a missing snapshot or a raw move of ±30% or more on either side voids the clash. Crypto: the owner can void an unplayable match. Voided stakes can be reclaimed 1:1 with no fee through the match page. A delay alone does not trigger a refund."
          : league === "memes"
            ? "A missing snapshot price or a raw move of ±30% or more on either side voids the clash. There is no winner; every stake can be claimed back 1:1 with no fee."
            : "If a match cannot be played or settled, the owner can record a void. Every staker can then reclaim their full stake, 1:1 with no fee, using Reclaim stake. A delay alone does not trigger a refund."}</li>
        <li className="rounded-xl bg-amber-500/10 p-3"><strong>Nobody backs the winner → treasury receives the pool.</strong> If no one staked on the winning outcome, the entire pool, including the seed, goes to the TICKR treasury at settlement. There is no payout or refund for losing picks.{league === "stocks" && " This also applies to a settled stock forfeit."}</li>
      </ul>
    </aside>
  );
}

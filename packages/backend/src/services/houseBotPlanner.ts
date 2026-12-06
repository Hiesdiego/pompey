/**
 * House bot planner: the pure decision core of the house bots (see
 * houseBotConfig.ts for what the bots are). This v2 file extends the
 * v1 planner with market creation, repeat staking and action pacing.
 *
 * This module is deliberately free of chain, config and IO imports so
 * the strategy can be unit-tested in isolation (houseBotPlanner.test.ts)
 * and so the service (houseBotService.ts) stays a thin shell of reads
 * and writes around it.
 *
 * STAKE STRATEGY: fill empty outcomes first. When repeat staking is
 * enabled, fully funded targets remain eligible and selection favours
 * outcomes with the largest existing stake. This reflects pool popularity,
 * not an independent probability forecast. Per-target attempt caps, cooldowns,
 * per-bot limits and the shared daily budget bound additional exposure.
 *
 * CREATION STRATEGY: the service proposes candidate markets (template
 * plus fully encoded params, already checked against the factory's
 * createdMarket/activeMarket views so a duplicate can never be
 * planned). The planner bounds them: a global daily creation cap, one
 * attempt per candidate key per day, and the 250 TICK seed per
 * creation deducted from the same daily TICK budget the stakes use.
 *
 * PACING: nextActionDelayMs gives the executor its anti-burst delay
 * between sends (a floor plus uniform random jitter), so a pass of
 * actions is spread over time instead of landing in one block.
 */

export type HouseSurface =
  | "crypto-fixture"
  | "stock-fixture"
  | "crypto-market"
  | "stock-market"
  | "clash";

export interface FillCandidate {
  surface: HouseSurface;
  /** Unique key for caps and the stake ledger, e.g. "clash:41" or
   *  "crypto-market:0x915c...:12" (factory address included where one
   *  surface is served by several contracts). */
  key: string;
  /** The on-chain id the surface's stake() takes (fixtureId, marketId
   *  or clashId). */
  targetId: bigint;
  /** Staked total per outcome index, in wei. Length = outcome count. */
  totals: bigint[];
  /** Epoch ms when staking closes (best known), for logging/sorting
   *  by the caller. The planner preserves the caller's order. */
  closesAtMs: number;
}

export interface PlannedFill {
  surface: HouseSurface;
  key: string;
  targetId: bigint;
  outcome: number;
  amountWei: bigint;
}

export interface PlannerLimits {
  allowRepeatStakes?: boolean;
  favouriteWeightPercent?: number;
  maxActions: number;
  maxFillsPerTargetPerDay: number;
  /** Remaining daily budget in wei; planned fills deduct from it. */
  dailyBudgetWei: bigint;
  minStakeWei: bigint;
  maxStakeWei: bigint;
}

export interface PlannerState {
  /** Fill count today per candidate key (successful AND reverted
   *  attempts both count, so a target whose stake keeps reverting
   *  cannot burn gas in a loop). */
  fillsTodayByKey: ReadonlyMap<string, number>;
  lastAttemptAtByKey?: ReadonlyMap<string, number>;
  nowMs?: number;
  targetCooldownMs?: number;
}

/** UTC day key (YYYY-MM-DD) for the daily caps and budget. */
export function houseDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function targetKey(surface: HouseSurface, discriminator: string, targetId: bigint): string {
  return discriminator === ""
    ? `${surface}:${targetId.toString()}`
    : `${surface}:${discriminator}:${targetId.toString()}`;
}

/** Outcome indices with zero staked, in ascending order. */
export function emptyOutcomes(totals: readonly bigint[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < totals.length; i++) {
    if (totals[i] === 0n) out.push(i);
  }
  return out;
}

/** Valid totals are required even when repeat staking is enabled. */
export function hasStakeOpportunity(totals: readonly bigint[], allowRepeatStakes: boolean): boolean {
  return totals.length >= 2 && totals.every(total => total >= 0n) &&
    (allowRepeatStakes || totals.some(total => total === 0n));
}

/** Empty sides take priority; funded pools can favour their most-backed side.
 * The remaining probability selects a non-favourite side. Ties are uniform.
 */
export function chooseStakeOutcome(totals: readonly bigint[], favouriteWeightPercent: number, rng: () => number): number {
  const pick = (indices: number[]) => indices[Math.min(indices.length - 1, Math.floor(rng() * indices.length))];
  const empty = emptyOutcomes(totals);
  if (empty.length) return pick(empty);
  const maximum = totals.reduce((a, b) => a > b ? a : b, 0n);
  const favourites = totals.map((_, i) => i).filter(i => totals[i] === maximum);
  const others = totals.map((_, i) => i).filter(i => totals[i] !== maximum);
  if (!others.length) return pick(favourites);
  return pick(rng() * 100 < favouriteWeightPercent ? favourites : others);
}

/** Plan at most one stake per target per pass, respecting caps, cooldowns
 * and budget. Caller ordering supplies target priority. Reverted attempts
 * count too; the executor persists counters before approvals or sends.
 */
export function planFills(
  candidates: readonly FillCandidate[],
  state: PlannerState,
  limits: PlannerLimits,
  rng: () => number
): PlannedFill[] {
  const fills: PlannedFill[] = [];
  let budgetLeft = limits.dailyBudgetWei;
  const seen = new Set<string>();
  const tickWei = 10n ** 18n;
  const minWhole = limits.minStakeWei / tickWei;
  const maxWhole = limits.maxStakeWei / tickWei;

  for (const candidate of candidates) {
    if (fills.length >= limits.maxActions) break;
    if (budgetLeft < limits.minStakeWei) break;

    if (seen.has(candidate.key)) continue;
    seen.add(candidate.key);
    if (!hasStakeOpportunity(candidate.totals, limits.allowRepeatStakes ?? false)) continue;
    const lastAttempt = state.lastAttemptAtByKey?.get(candidate.key);
    if (lastAttempt !== undefined && state.nowMs !== undefined &&
        state.nowMs - lastAttempt < (state.targetCooldownMs ?? 0)) continue;
    const usedToday = state.fillsTodayByKey.get(candidate.key) ?? 0;
    if (usedToday >= limits.maxFillsPerTargetPerDay) continue;

    const outcome = chooseStakeOutcome(candidate.totals, limits.favouriteWeightPercent ?? 70, rng);

    let whole = minWhole;
    if (maxWhole > minWhole) {
      whole = minWhole + BigInt(Math.floor(rng() * Number(maxWhole - minWhole + 1n)));
    }
    let amountWei = whole * tickWei;
    if (amountWei > budgetLeft) {
      const clampedWhole = budgetLeft / tickWei;
      if (clampedWhole < minWhole) continue;
      amountWei = clampedWhole * tickWei;
    }

    budgetLeft -= amountWei;
    fills.push({
      surface: candidate.surface,
      key: candidate.key,
      targetId: candidate.targetId,
      outcome,
      amountWei,
    });
  }
  return fills;
}

// ---------------------------------------------------------------------------
// Market creation planning
// ---------------------------------------------------------------------------

export interface CreationCandidate {
  /** MarketFactory template id (0 TOP_GAINER, 1 CHAMPION, 2 H2H,
   *  3 TARGET, 4 SPREAD). */
  templateId: number;
  surface?: "crypto-market" | "stock-market" | "clash";
  factory?: `0x${string}`;
  terms?: readonly unknown[];
  group?: string;
  /** Unique key for the one-attempt-per-day rule and the creation
   *  ledger, e.g. "create:3:0x<params hex>". Because the key embeds
   *  the exact params, two different parameterisations of the same
   *  template are different candidates, and an exact duplicate of an
   *  existing market can never be proposed twice (the service also
   *  checks the factory's createdMarket view before proposing). */
  key: string;
  /** ABI-encoded template params, exactly as createMarket takes them. */
  params: `0x${string}`;
  /** The creation seed the factory pulls (CREATION_SEED, 250 TICK). */
  seedWei: bigint;
  /** Human-readable label for logs, e.g. "TARGET BTC above 97,500 in 24h". */
  label: string;
}

export interface PlannedCreation extends CreationCandidate {}

export interface CreationLimits {
  /** Creations still allowed this pass (the caller's remaining
   *  per-pass action budget, shared with fills). */
  maxCreations: number;
  /** Global creations cap per UTC day. */
  maxCreationsPerDay: number;
  /** Remaining daily TICK budget in wei; each planned creation
   *  deducts its seed. */
  dailyBudgetWei: bigint;
}

export interface CreationState {
  /** Creations already made today (attempts count, landed or not). */
  creationsToday: number;
  /** Candidate keys already attempted today: one attempt per key per
   *  day, so a candidate whose creation keeps reverting is not
   *  retried until tomorrow. */
  attemptedKeysToday: ReadonlySet<string>;
}

/**
 * Plan one pass of market creations. Candidates arrive pre-validated
 * and pre-deduped from the service; the planner only bounds them.
 * Rules:
 * - Stops at maxCreations and at the daily creation cap.
 * - A candidate already attempted today is skipped.
 * - A candidate whose seed exceeds the remaining daily budget is
 *   skipped (creations are never clamped: a seed is all or nothing).
 * - Candidate order is preserved (the service orders by preference).
 */
export function planCreations(
  candidates: readonly CreationCandidate[],
  state: CreationState,
  limits: CreationLimits,
  rng: () => number
): PlannedCreation[] {
  void rng; // creations are order-preserving; rng kept for symmetry with planFills
  const planned: PlannedCreation[] = [];
  let budgetLeft = limits.dailyBudgetWei;
  let madeToday = state.creationsToday;
  const attempted = new Set(state.attemptedKeysToday);

  for (const candidate of candidates) {
    if (planned.length >= limits.maxCreations) break;
    if (madeToday >= limits.maxCreationsPerDay) break;
    if (attempted.has(candidate.key)) continue;
    if (candidate.seedWei > budgetLeft) continue;

    budgetLeft -= candidate.seedWei;
    madeToday++;
    attempted.add(candidate.key);
    planned.push({ ...candidate });
  }
  return planned;
}

// ---------------------------------------------------------------------------
// Pacing
// ---------------------------------------------------------------------------

/**
 * Delay before the next send, in ms: a fixed floor plus a uniform
 * random jitter in [0, jitterMs]. The executor sleeps this between
 * actions so the fleet's transactions spread out instead of bursting
 * into consecutive blocks. rng returns [0, 1).
 */
export function nextActionDelayMs(gapMs: number, jitterMs: number, rng: () => number): number {
  const gap = Math.max(0, Math.floor(gapMs));
  const jitter = Math.max(0, Math.floor(jitterMs));
  if (jitter === 0) return gap;
  return gap + Math.floor(rng() * (jitter + 1));
}

/** Rotate groups across restarts so abundant target candidates cannot starve others. */
export function rotateCreations(candidates: readonly CreationCandidate[], previous?: string): CreationCandidate[] {
  const groups = new Map<string, CreationCandidate[]>();
  for (const candidate of candidates) {
    const key = candidate.group ?? `crypto:${candidate.templateId}`;
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  const keys = [...groups.keys()].sort();
  const split = previous ? keys.findIndex(key => key > previous) : 0;
  const ordered = split < 0 ? keys : [...keys.slice(split), ...keys.slice(0, split)];
  const out: CreationCandidate[] = [];
  while (ordered.some(key => groups.get(key)!.length)) {
    for (const key of ordered) { const item = groups.get(key)!.shift(); if (item) out.push(item); }
  }
  return out;
}

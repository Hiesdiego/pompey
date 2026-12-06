/**
 * Unit tests for the house bot planner (pure strategy: fill selection,
 * market-creation bounds, pacing). Run with:
 *   bun test src/services/houseBotPlanner.test.ts
 * from packages/backend. The planner has no chain or IO dependencies,
 * so these tests exercise the real strategy end to end; the rng is
 * injected, which keeps every case deterministic. The v1 fill tests
 * are carried over unchanged; the creation and pacing tests are new
 * in v2.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptyOutcomes,
  houseDayKey,
  nextActionDelayMs,
  planCreations,
  planFills,
  targetKey,
  type CreationCandidate,
  type FillCandidate,
  type PlannerLimits,
} from "./houseBotPlanner.js";

const TICK = 10n ** 18n;

const limits = (over: Partial<PlannerLimits> = {}): PlannerLimits => ({
  maxActions: 6,
  maxFillsPerTargetPerDay: 2,
  dailyBudgetWei: 5_000n * TICK,
  minStakeWei: 25n * TICK,
  maxStakeWei: 100n * TICK,
  ...over,
});

const candidate = (over: Partial<FillCandidate> = {}): FillCandidate => ({
  surface: "clash",
  key: "clash:1",
  targetId: 1n,
  totals: [0n, 0n],
  closesAtMs: 0,
  ...over,
});

/** Deterministic rng that walks a fixed sequence, then repeats 0. */
const seqRng = (seq: number[]) => {
  let i = 0;
  return () => seq[i++] ?? 0;
};

test("emptyOutcomes returns only the zero-staked indices", () => {
  assert.deepEqual(emptyOutcomes([0n, 5n, 0n]), [0, 2]);
  assert.deepEqual(emptyOutcomes([1n, 2n]), []);
  assert.deepEqual(emptyOutcomes([]), []);
});

test("targetKey includes the discriminator only when present", () => {
  assert.equal(targetKey("clash", "", 41n), "clash:41");
  assert.equal(
    targetKey("crypto-market", "0x915c36ffb6fe3cd65780fcafa2b489ce6eafdca1", 12n),
    "crypto-market:0x915c36ffb6fe3cd65780fcafa2b489ce6eafdca1:12"
  );
});

test("houseDayKey is the UTC calendar day", () => {
  assert.equal(houseDayKey(Date.UTC(2026, 10, 30, 23, 59)), "2026-11-30");
  assert.equal(houseDayKey(Date.UTC(2026, 11, 1, 0, 1)), "2026-12-01");
});

test("a fully covered target is skipped when repeat staking is disabled", () => {
  const fills = planFills(
    [candidate({ totals: [10n * TICK, 5n * TICK] })],
    { fillsTodayByKey: new Map() },
    limits(),
    seqRng([0, 0])
  );
  assert.equal(fills.length, 0);
});

test("a one-sided target gets exactly one fill, on the empty side", () => {
  const fills = planFills(
    [candidate({ totals: [50n * TICK, 0n] })],
    { fillsTodayByKey: new Map() },
    limits(),
    seqRng([0.9, 0]) // any outcome draw must still land on the only empty side
  );
  assert.equal(fills.length, 1);
  assert.equal(fills[0].outcome, 1);
  assert.equal(fills[0].amountWei, 25n * TICK); // rng 0 -> minimum of the band
});

test("an all-empty target fills one random empty outcome per pass", () => {
  const fills = planFills(
    [candidate({ totals: [0n, 0n, 0n] })],
    { fillsTodayByKey: new Map() },
    limits(),
    seqRng([0.5, 0.5])
  );
  assert.equal(fills.length, 1);
  assert.equal(fills[0].outcome, 1); // floor(0.5 * 3)
  assert.ok(fills[0].amountWei >= 25n * TICK && fills[0].amountWei <= 100n * TICK);
  assert.equal(fills[0].amountWei % TICK, 0n); // whole TICK only
});

test("the per-target daily cap is respected", () => {
  const fills = planFills(
    [candidate()],
    { fillsTodayByKey: new Map([["clash:1", 2]]) },
    limits(),
    seqRng([0, 0])
  );
  assert.equal(fills.length, 0);
});

test("the per-pass action cap stops planning", () => {
  const many = Array.from({ length: 10 }, (_, i) =>
    candidate({ key: `clash:${i}`, targetId: BigInt(i) })
  );
  const fills = planFills(many, { fillsTodayByKey: new Map() }, limits({ maxActions: 3 }), () => 0);
  assert.equal(fills.length, 3);
});

test("the daily budget clamps the last fill, then blocks the rest", () => {
  const two = [
    candidate({ key: "clash:1", targetId: 1n }),
    candidate({ key: "clash:2", targetId: 2n }),
  ];
  const fills = planFills(
    two,
    { fillsTodayByKey: new Map() },
    limits({ dailyBudgetWei: 130n * TICK }),
    seqRng([0, 0.99, 0, 0.99]) // both draws ask for ~100 TICK
  );
  assert.equal(fills.length, 2);
  assert.equal(fills[0].amountWei, 100n * TICK);
  assert.equal(fills[1].amountWei, 30n * TICK); // clamped to what is left

  const blocked = planFills(
    two,
    { fillsTodayByKey: new Map() },
    limits({ dailyBudgetWei: 20n * TICK }), // below the 25 TICK minimum
    () => 0
  );
  assert.equal(blocked.length, 0);
});

test("repeat stakes can back a funded favourite or another funded side", () => {
  const row = candidate({ totals: [90n * TICK, 10n * TICK] });
  const repeat = limits({ allowRepeatStakes: true, favouriteWeightPercent: 70 });
  assert.equal(planFills([row], { fillsTodayByKey: new Map() }, repeat, seqRng([0.1, 0, 0]))[0].outcome, 0);
  assert.equal(planFills([row], { fillsTodayByKey: new Map() }, repeat, seqRng([0.9, 0, 0]))[0].outcome, 1);
  assert.equal(planFills([row], { fillsTodayByKey: new Map() }, { ...repeat, dailyBudgetWei: 20n * TICK }, () => 0).length, 0);
  assert.equal(planFills([row], { fillsTodayByKey: new Map([[row.key, 2]]) }, repeat, () => 0).length, 0);
});

test("empty outcomes still take priority and funded ties are uniform", () => {
  const repeat = limits({ allowRepeatStakes: true, favouriteWeightPercent: 100 });
  assert.equal(planFills([candidate({ totals: [100n * TICK, 0n] })], { fillsTodayByKey: new Map() }, repeat, () => 0)[0].outcome, 1);
  assert.equal(planFills([candidate({ totals: [10n, 10n, 10n] })], { fillsTodayByKey: new Map() }, repeat, seqRng([0.9, 0]))[0].outcome, 2);
});

test("repeat cooldown survives a daily counter reset and expires at its boundary", () => {
  const row = candidate({ totals: [10n, 20n] });
  const state = { fillsTodayByKey: new Map<string, number>(), lastAttemptAtByKey: new Map([[row.key, 1000]]), nowMs: 1999, targetCooldownMs: 1000 };
  const repeat = limits({ allowRepeatStakes: true });
  assert.equal(planFills([row], state, repeat, () => 0).length, 0);
  assert.equal(planFills([row], { ...state, nowMs: 2000 }, repeat, () => 0).length, 1);
});

test("invalid totals and duplicate targets cannot produce repeated sends", () => {
  const repeat = limits({ allowRepeatStakes: true });
  for (const totals of [[], [1n], [10n, -1n]]) {
    assert.equal(planFills([candidate({ totals })], { fillsTodayByKey: new Map() }, repeat, () => 0).length, 0);
  }
  const row = candidate({ totals: [10n, 20n] });
  assert.equal(planFills([row, row], { fillsTodayByKey: new Map() }, repeat, () => 0).length, 1);
});

// ---------------------------------------------------------------------------
// Market creation planning (new in v2)
// ---------------------------------------------------------------------------

const SEED = 250n * TICK;

const creation = (over: Partial<CreationCandidate> = {}): CreationCandidate => ({
  templateId: 3,
  key: "create:3:0xaaaa",
  params: "0xaaaa",
  seedWei: SEED,
  label: "TARGET test",
  ...over,
});

const creationLimits = (over: Partial<Parameters<typeof planCreations>[2]> = {}) => ({
  maxCreations: 6,
  maxCreationsPerDay: 8,
  dailyBudgetWei: 5_000n * TICK,
  ...over,
});

test("a creation candidate within all caps is planned at full seed", () => {
  const planned = planCreations(
    [creation()],
    { creationsToday: 0, attemptedKeysToday: new Set() },
    creationLimits(),
    () => 0
  );
  assert.equal(planned.length, 1);
  assert.equal(planned[0].seedWei, SEED);
  assert.equal(planned[0].templateId, 3);
});

test("a candidate already attempted today is skipped", () => {
  const planned = planCreations(
    [creation()],
    { creationsToday: 0, attemptedKeysToday: new Set(["create:3:0xaaaa"]) },
    creationLimits(),
    () => 0
  );
  assert.equal(planned.length, 0);
});

test("the global daily creation cap stops planning", () => {
  const planned = planCreations(
    [creation()],
    { creationsToday: 8, attemptedKeysToday: new Set() },
    creationLimits(),
    () => 0
  );
  assert.equal(planned.length, 0);
});

test("the per-pass cap stops creation planning", () => {
  const many = Array.from({ length: 5 }, (_, i) =>
    creation({ key: `create:3:0x${i}`, params: `0x${i}` as `0x${string}` })
  );
  const planned = planCreations(
    many,
    { creationsToday: 0, attemptedKeysToday: new Set() },
    creationLimits({ maxCreations: 2 }),
    () => 0
  );
  assert.equal(planned.length, 2);
});

test("a creation whose seed exceeds the remaining budget is skipped, never clamped", () => {
  const planned = planCreations(
    [creation()],
    { creationsToday: 0, attemptedKeysToday: new Set() },
    creationLimits({ dailyBudgetWei: 100n * TICK }),
    () => 0
  );
  assert.equal(planned.length, 0);
});

test("creation seeds deduct from the shared daily budget across candidates", () => {
  const two = [
    creation({ key: "create:3:0x1", params: "0x1" }),
    creation({ key: "create:3:0x2", params: "0x2" }),
  ];
  const planned = planCreations(
    two,
    { creationsToday: 0, attemptedKeysToday: new Set() },
    creationLimits({ dailyBudgetWei: 300n * TICK }),
    () => 0
  );
  assert.equal(planned.length, 1);
});

// ---------------------------------------------------------------------------
// Pacing (new in v2)
// ---------------------------------------------------------------------------

test("nextActionDelayMs returns the bare gap when jitter is zero", () => {
  assert.equal(nextActionDelayMs(15_000, 0, () => 0.5), 15_000);
});

test("nextActionDelayMs adds uniform jitter within bounds", () => {
  assert.equal(nextActionDelayMs(15_000, 30_000, () => 0), 15_000);
  const high = nextActionDelayMs(15_000, 30_000, () => 0.99999);
  assert.ok(high > 15_000 && high <= 45_000);
});

test("nextActionDelayMs clamps negative inputs to zero", () => {
  assert.equal(nextActionDelayMs(-5, -5, () => 0.5), 0);
});

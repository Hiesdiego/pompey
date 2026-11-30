import assert from "node:assert/strict";
import test from "node:test";
import { roundPctLikeOracle, normalizeScoreline } from "./format";
import { roundPctLikeOracleArena, settledClashScoreline } from "./arenaContracts";
import { roundPctLikeOracleStock } from "./stockFormat";
import { scoreFromSnapshot, stockScoreFromSnapshot } from "@tickr/shared/matchScore";

test("crypto and meme projections truncate bps before half-goal rounding", () => {
  for (const round of [roundPctLikeOracle, roundPctLikeOracleArena]) {
    for (const [pct, goals] of [[0.2488, 0], [0.25, 1], [0.7488, 1], [0.75, 2], [1.2488, 2], [1.25, 3]]) {
      assert.equal(round(pct), goals);
      assert.equal(Math.abs(round(-pct)), goals);
    }
  }
  assert.deepEqual(normalizeScoreline(roundPctLikeOracle(0.2488), roundPctLikeOracle(0.138)), [0, 0]);
  assert.deepEqual(scoreFromSnapshot(1_000_000n, 1_000_000n, 1_002_488n, 1_001_380n), [0, 0]);
});

test("settled meme goals use exact recorded prices", () => {
  assert.deepEqual(settledClashScoreline({ memeStartPrice: "100", oppStartPrice: "100", memeEndPrice: "100.2488", oppEndPrice: "100.138" }), { memeGoals: 0, oppGoals: 0 });
  assert.deepEqual(settledClashScoreline({ memeStartPrice: "0.000001", oppStartPrice: "100", memeEndPrice: "0.00000101", oppEndPrice: "100" }), { memeGoals: 2, oppGoals: 0 });
  assert.equal(settledClashScoreline({ memeStartPrice: null, oppStartPrice: "100", memeEndPrice: "101", oppEndPrice: "100" }), null);
});

test("settled meme goals accept small numeric prices serialized in scientific notation", () => {
  assert.deepEqual(settledClashScoreline({ memeStartPrice: 1e-7, oppStartPrice: 100, memeEndPrice: 1.1e-7, oppEndPrice: 100 }), { memeGoals: 20, oppGoals: 0 });
});

test("final snapshot scores preserve draws, losses and stock band edges", () => {
  assert.deepEqual(scoreFromSnapshot(100_000n, 100_000n, 100_000n, 100_000n), [0, 0]);
  assert.deepEqual(stockScoreFromSnapshot(100_000n, 100_000n, 101_680n, 100_500n), [4, 2]);
  assert.deepEqual(stockScoreFromSnapshot(100_000n, 100_000n, 99_430n, 100_000n), [0, 2]);
  assert.deepEqual(stockScoreFromSnapshot(100_000n, 100_000n, 100_100n, 100_000n), [1, 0]);
});

test("stock projections preserve their own bands at either side of an edge", () => {
  for (const [pct, goals] of [[0.0999, 0], [0.1, 1], [0.2499, 1], [0.25, 2], [0.7499, 2], [0.75, 3], [1.4999, 3], [1.5, 4]]) {
    assert.equal(roundPctLikeOracleStock(pct), goals);
    assert.equal(Math.abs(roundPctLikeOracleStock(-pct)), goals);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { stockRawGoals, stockScoreline } from "../src/lib/content-stock.ts";
import { stockGoalsForBps, normalizeScorelineStock } from "../../frontend/src/lib/stockFormat.ts";

test("stock documentation uses the current band boundaries for positive and negative moves", () => {
  for (const [bps, goals] of [[0, 0], [9, 0], [10, 1], [24, 1], [25, 2], [74, 2], [75, 3], [149, 3], [150, 4], [299, 4], [300, 5], [599, 5], [600, 6], [899, 6], [900, 7], [1200, 8], [2100, 11]]) {
    assert.equal(stockRawGoals(bps), goals);
    if (goals > 0) assert.equal(stockRawGoals(-bps), -goals);
  }
  assert.equal(stockRawGoals(9.99), 0);
  assert.equal(stockRawGoals(-9.99), -0);
});

test("the docs preserve uncapped outcomes and agree with frontend scoring", () => {
  assert.deepEqual(stockScoreline(stockRawGoals(168), stockRawGoals(50)), [4, 2]);
  assert.deepEqual(stockScoreline(stockRawGoals(-57), 0), [0, 2]);
  assert.deepEqual(stockScoreline(stockRawGoals(2100), stockRawGoals(-2100)), [22, 0]);
  for (let bps = 0; bps <= 3000; bps++) assert.equal(stockRawGoals(bps), stockGoalsForBps(bps));
  assert.deepEqual(stockScoreline(-4, -2), normalizeScorelineStock(-4, -2));
});

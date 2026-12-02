import assert from "node:assert/strict";
import test from "node:test";
import { priceTargetOutcomes } from "./priceTargetOutcomes";
const unit = 10n ** 18n;
const empty = { outcomeTotals: [BigInt("0"), BigInt("0")], totalStaked: BigInt("0"), seedAmount: 250n * unit, state: 0, winnerBitmap: 0n };
test("a stock or crypto target with no stakes can render and quote both picks", () => {
  const outcomes = priceTargetOutcomes(empty, true, [300,200,100]);
  assert.deepEqual(outcomes.map((o) => o.share), [0,0]);
  assert.deepEqual(outcomes.map((o) => o.odds), [25.94,25.94]);
  assert.deepEqual(outcomes.map((o) => o.label), ["Yes","No"]);
});
test("target share and odds use the same pools and fees in both leagues", () => {
  const outcomes = priceTargetOutcomes({ ...empty, outcomeTotals: [20n*unit,80n*unit], totalStaked: 100n*unit }, true, [300,200,100]);
  assert.deepEqual(outcomes.map((o) => o.share), [20,80]);
  assert.ok(outcomes.every((o) => o.odds !== null && Number.isFinite(o.odds)));
  assert.ok(outcomes[0].odds! > outcomes[1].odds!);
  assert.deepEqual(priceTargetOutcomes(empty,true,null).map((o) => o.odds), [null,null]);
});
test("resolved cards use final odds, while voided and closed cards do not quote new stakes", () => {
  const resolved = priceTargetOutcomes({ ...empty,state:1,winnerBitmap:2n,payoutPerShare:3n*unit },false,[300,200,100]);
  assert.deepEqual(resolved.map((o) => o.odds), [null,3]);
  assert.deepEqual(priceTargetOutcomes({...empty,state:2},false,[300,200,100]).map((o) => o.odds),[null,null]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { drawCommentary, transferCommentary, type CommentaryFixture } from "./leagueCommentarySelection.js";
import { stockScoreFromSnapshot } from "@tickr/shared/matchScore";

const fixtures = (count = 6): CommentaryFixture[] => Array.from({ length: count }, (_, i) => ({
  fixtureId: BigInt(i + 1), matchdayIndex: 0, kickoffMs: (i + 1) * 1000, matchEndMs: (i + 2) * 1000, settled: false,
}));

test("round draws contain 1-3 unique available games, capped by round size", () => {
  for (const count of [1, 2, 3]) {
    let first = true;
    const slots = drawCommentary(fixtures(), (max: number) => {
      if (first) { first = false; return count - 1; }
      return max - 1;
    });
    assert.equal(slots.length, count);
    assert.equal(new Set(slots.map((s) => s.current)).size, count);
  }
  assert.equal(drawCommentary(fixtures(1), () => 2).length, 1);
  assert.deepEqual(drawCommentary([]), []);
  assert.deepEqual(drawCommentary(fixtures().map((f) => ({ ...f, settled: true }))), []);
  assert.deepEqual(drawCommentary(fixtures().map((f) => ({ ...f, voided: true }))), []);
});

test("voided stock rights go to the next future game without displacing another broadcaster", () => {
  const round = fixtures();
  round[0].voided = true;
  round[2].voided = true;
  const original = [{ original: "1", current: "1" }, { original: "2", current: "2" }];
  const transferred = transferCommentary(original, [...round].reverse(), 1500);
  assert.deepEqual(transferred, [{ original: "1", current: "4" }, { original: "2", current: "2" }]);
  assert.equal(original[0].current, "1");
  assert.deepEqual(transferCommentary(transferred, round, 1500), transferred);
  round[3].settled = true;
  assert.deepEqual(transferCommentary(transferred, round, 9000), transferred);
  round[3].voided = true;
  assert.equal(transferCommentary(transferred, round, 4500)[0].current, "5");
});

test("transfers never award ended games or wrap to earlier fixtures", () => {
  const round = fixtures();
  round[3].voided = true;
  round[4].settled = true;
  assert.equal(transferCommentary([{ original: "4", current: "4" }], round, 5500)[0].current, "6");
  assert.equal(transferCommentary([{ original: "4", current: "4" }], round, 6500)[0].current, null);
});

test("several simultaneous voids transfer to distinct replacements", () => {
  const round = fixtures();
  round[0].voided = true; round[1].voided = true;
  assert.deepEqual(transferCommentary([{ original: "1", current: "1" }, { original: "2", current: "2" }], round, 0)
    .map((s) => s.current), ["3", "4"]);
});

test("stock commentary scores use contract bands, integer truncation and loss normalization", () => {
  const start = 1_000_000n;
  for (const [bps, goals] of [[9, 0], [10, 1], [24, 1], [25, 2], [75, 3], [150, 4], [300, 5], [600, 6], [900, 7], [1200, 8]]) {
    assert.deepEqual(stockScoreFromSnapshot(start, start, start + BigInt(bps) * 100n, start), [goals, 0]);
    assert.deepEqual(stockScoreFromSnapshot(start, start, start - BigInt(bps) * 100n, start), [0, goals]);
  }
  assert.deepEqual(stockScoreFromSnapshot(start, start, 1_016_800n, 1_005_000n), [4, 2]);
  assert.deepEqual(stockScoreFromSnapshot(start, start, start + 999n, start), [0, 0]);
});

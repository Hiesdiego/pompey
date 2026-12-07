import assert from "node:assert/strict";
import test from "node:test";
import { arenaClashQuestion } from "./arenaContracts";

test("clash questions show the actual legacy, main cup and replay windows", () => {
  for (const hours of [24, 12, 5]) {
    assert.equal(arenaClashQuestion("meme", "rival", "meme", hours * 3600),
      `Will MEME outperform RIVAL over the next ${hours} hours?`);
  }
  assert.equal(arenaClashQuestion("meme", "rival", "meme", 3600),
    "Will MEME outperform RIVAL in the next hour?");
});

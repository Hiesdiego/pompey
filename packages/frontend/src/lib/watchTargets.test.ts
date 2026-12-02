import assert from "node:assert/strict";
import test from "node:test";
import { fixtureWatchKey, teamWatchKey, watchHref, isWatchKey } from "./watchTargets";
test("accepts legacy markets and separates stock, crypto, team and fixture identities", () => {
  for (const key of ["0", "n-3", "v-4", "s-0", fixtureWatchKey("stocks",1,0), teamWatchKey("stocks",0)]) assert.equal(isWatchKey(key), true);
  for (const key of ["s-01", "s--1", "fixture:stocks:1:../../x", "team:other:0", "https://evil.test"]) assert.equal(isWatchKey(key), false);
  assert.notEqual(fixtureWatchKey("stocks", 1, 0), fixtureWatchKey("crypto", 1, 0));
  assert.notEqual(fixtureWatchKey("stocks", 1, 0), fixtureWatchKey("stocks", 2, 0));
  assert.equal(watchHref("s-0"), "/markets/s-0");
  assert.equal(watchHref(fixtureWatchKey("stocks", 1, 0)), "/stocks/match/0");
  assert.equal(watchHref(fixtureWatchKey("crypto", 2, 7)), "/match/7");
});

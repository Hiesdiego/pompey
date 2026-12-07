import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeFunctionData, encodeFunctionData } from "viem";
import { externalCreationCandidates, STOCK_CREATION_ABI, CLASH_CREATION_ABI } from "./houseBotCreation.js";
import { planCreations, rotateCreations } from "./houseBotPlanner.js";

const address = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
const now = Date.UTC(2026, 11, 5);
const stock = { contractAddress: address(1), symbol: "TEST", navPrice: "53.339875", hasNav: true, navUpdatedAt: new Date(now).toISOString() } as any;
const meme = (n: number) => ({ address: address(n), symbol: `MEME${n}`, creationEnabled: true, liquidityUsd: 6000, priceUsd: 0.02, pairedStock: { address: address(1), symbol: "TEST" } }) as any;
function candidates(stocks = [stock], memes = [meme(2), meme(3)], at = now) {
  return externalCreationCandidates(stocks, memes, address(4), address(5), at, () => 0.25);
}

test("stock and clash routes encode all supported variants without cup ties", () => {
  const rows = candidates();
  assert.equal(rows.filter(x => x.surface === "stock-market").length, 1);
  assert.deepEqual(new Set(rows.filter(x => x.surface === "clash").map(x => x.group)), new Set(["clash:0:3600", "clash:0:86400", "clash:1:3600", "clash:1:86400"]));
  for (const row of rows) {
    const abi = row.surface === "clash" ? CLASH_CREATION_ABI : STOCK_CREATION_ABI;
    const data = encodeFunctionData({ abi, functionName: row.surface === "clash" ? "createClash" : "createMarket", args: [...row.terms!, "Test participant"] as any });
    assert.deepEqual(decodeFunctionData({ abi, data }).args, [...row.terms!, "Test participant"]);
    if (row.surface === "clash") assert.equal(row.terms![6], false);
  }
});

test("stale or invalid NAVs and disabled or unpaired memes fail closed", () => {
  assert.equal(candidates([{ ...stock, navUpdatedAt: new Date(now - 86400001).toISOString() }], []).length, 0);
  assert.equal(candidates([{ ...stock, contractAddress: address(0) }], []).length, 0);
  assert.equal(candidates([{ ...stock, navPrice: "NaN" }], []).length, 0);
  assert.equal(candidates([{ ...stock, symbol: "X".repeat(17) }], []).length, 0);
  assert.equal(candidates([], [{ ...meme(2), creationEnabled: false }, { ...meme(3), liquidityUsd: 0 }]).length, 0);
  assert.equal(candidates([], [meme(2), { ...meme(3), pairedStock: { address: address(9) } }]).length, 0);
});

test("target deadline cutoff leaves clashes available", () => {
  const rows = candidates([stock], [meme(2), meme(3)], Date.UTC(2026, 11, 31));
  assert.equal(rows.some(x => x.surface === "stock-market"), false);
  assert.ok(rows.some(x => x.surface === "clash"));
});

test("persistent rotation visits every group and planning retains routing and seed caps", () => {
  const rows = candidates();
  const groups = new Set(rows.map(x => x.group));
  let previous: string | undefined;
  const visited = new Set();
  for (let i = 0; i < groups.size; i++) {
    const planned = planCreations(rotateCreations(rows, previous), { creationsToday: i, attemptedKeysToday: new Set() }, { maxCreations: 1, maxCreationsPerDay: 16, dailyBudgetWei: 250n * 10n ** 18n }, Math.random);
    assert.equal(planned.length, 1);
    assert.ok(planned[0].factory);
    assert.ok(planned[0].terms);
    previous = planned[0].group;
    visited.add(previous);
  }
  assert.deepEqual(visited, groups);
  assert.equal(planCreations(rows, { creationsToday: 0, attemptedKeysToday: new Set() }, { maxCreations: 4, maxCreationsPerDay: 16, dailyBudgetWei: 249n * 10n ** 18n }, Math.random).length, 0);
});


test("unpaired memes at the front of the cache cannot hide later eligible clashes", () => {
  const unpaired = [6, 7, 8].map(n => ({ ...meme(n), pairedStock: null }));
  const rows = candidates([stock], [...unpaired, meme(2), meme(3)]);
  assert.ok(rows.some(row => row.surface === "clash"));
});

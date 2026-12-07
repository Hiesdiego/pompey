import assert from "node:assert/strict";
import test from "node:test";
import { AsyncCache } from "./asyncCache.js";

test("shares concurrent reads, caches missing rows, and refreshes on expiry", async () => {
  let now = 0, calls = 0;
  const cache = new AsyncCache<string, number | null>(60, 2, () => now);
  const load = async () => { calls++; return null; };
  assert.deepEqual(await Promise.all([cache.get("a", load), cache.get("a", load)]), [null, null]);
  now = 59; await cache.get("a", load); assert.equal(calls, 1);
  now = 60; await cache.get("a", load); assert.equal(calls, 2);
  cache.delete("a"); await cache.get("a", load); assert.equal(calls, 3);
});

test("failed or invalidated in-flight reads cannot poison a newer cache entry", async () => {
  const cache = new AsyncCache<string, number>(60);
  let reject!: (error: Error) => void;
  const old = cache.get("a", () => new Promise<number>((_, fail) => { reject = fail; }));
  await Promise.resolve(); cache.clear();
  assert.equal(await cache.get("a", async () => 2), 2);
  reject(new Error("unavailable")); await assert.rejects(old);
  assert.equal(await cache.get("a", async () => 3), 2);
  await assert.rejects(cache.get("b", async () => { throw new Error("retry"); }));
  assert.equal(await cache.get("b", async () => 4), 4);
});

test("cache size stays bounded", async () => {
  const cache = new AsyncCache<string, number>(60_000, 2);
  for (const key of ["a", "b", "c"]) await cache.get(key, async () => 1);
  assert.equal(await cache.get("a", async () => 2), 2);
});

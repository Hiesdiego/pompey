import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { buildStockRouter, type StockApiDeps } from "./stockRoutes.js";
import type { StockFixtureView } from "../services/stockMatchLifecycle.js";

const fixture = (id: bigint): StockFixtureView => ({ fixtureId: id, homeTeamId: 0, awayTeamId: 1, matchdayIndex: 0,
  windowStartMs: Date.UTC(2026, 10, 26), windowEndMs: Date.UTC(2026, 10, 27),
  kickoffMs: Date.UTC(2026, 10, 26, 14), kickoffRevealed: true,
  matchEndMs: Date.UTC(2026, 10, 26, 15), settled: true });

test("fixture lists return before slow RPC reads, isolate bad dates, and publish results progressively", { timeout: 10_000 }, async () => {
  let finishRead!: (value: unknown) => void;
  const slowRead = new Promise(resolve => { finishRead = resolve; });
  const cached = new Map();
  const calls: bigint[] = [];
  const fixtures = [fixture(1n), { ...fixture(2n), windowStartMs: NaN }, fixture(3n)];
  const deps = {
    commentary: {
      cachedRights: () => new Set(["1"]),
      rights: () => { throw new Error("Lists must not wait for database reconciliation"); },
    },
    lifecycle: { getFixtures: () => fixtures, getScheduledKickoffs: () => new Map() },
    reader: {
      getForfeitMap: () => new Map(),
      getCachedStockFixtureResult: (_season: bigint, id: bigint) => cached.get(id) ?? null,
      getStockFixtureResult: async (_season: bigint, id: bigint) => {
        calls.push(id);
        if (id === 1n) { const result = await slowRead; cached.set(id, result); return result; }
        throw new Error("bad result read");
      },
    },
  } as unknown as StockApiDeps;
  const router = buildStockRouter(deps);
  const handler = router.stack.find(layer => layer.route?.path === "/api/stocks/fixtures")!.route!.stack[0].handle;
  const list = async () => {
    let body: { fixtureId: string; homeGoals: number | null }[] = [];
    const res = { setHeader() {}, json(value: typeof body) { body = value; } } as unknown as Response;
    await handler({} as Request, res, () => {});
    return body;
  };
  const first = await list();
  assert.deepEqual(first.map(f => f.fixtureId), ["1", "3"]);
  assert.equal(first[0].homeGoals, null);
  await list();
  assert.deepEqual(calls, [1n], "Polling must not start overlapping background passes");
  finishRead({ homeGoals: 2, awayGoals: 1, voided: false });
  await new Promise(resolve => setImmediate(resolve));
  const updated = await list();
  assert.equal(updated[0].homeGoals, 2);
  assert.ok(calls.includes(3n), "Failed results must not stop the remaining fixtures");
});

import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PublicClient } from "viem";
import { LeagueCommentary } from "./leagueCommentary.js";

type Row = Record<string, unknown>;
/** In-memory Supabase boundary: preserves unique rows and revision filters. */
function database() {
  const tables = new Map<string, Row[]>();
  const client = { from(table: string) {
    let action = "read", payload: Row = {}, single = false;
    const filters: [string, unknown][] = [];
    const query = {
      select() { return query; }, limit() { return query; }, order() { return query; }, gte() { return query; },
      eq(key: string, value: unknown) { filters.push([key, value]); return query; },
      insert(value: Row) { action = "insert"; payload = value; return query; },
      update(value: Row) { action = "update"; payload = value; return query; },
      maybeSingle() { single = true; return query; }, single() { single = true; return query; },
      then(resolve: (result: { data: Row | Row[] | null; error: { code: string } | null }) => unknown) {
        const rows = tables.get(table) ?? []; tables.set(table, rows);
        let found = rows.filter((r) => filters.every(([key, value]) => r[key] === value));
        if (action === "insert") {
          if (rows.some((r) => table.endsWith("rounds") ? r.scope === payload.scope && r.round === payload.round : r.event_id === payload.event_id)) {
            return Promise.resolve(resolve({ data: null, error: { code: "23505" } }));
          }
          const row = structuredClone({ revision: 0, created_at: new Date().toISOString(), ...payload });
          rows.push(row); found = [row];
        }
        if (action === "update") found.forEach((r) => Object.assign(r, structuredClone(payload)));
        return Promise.resolve(resolve({ data: structuredClone(single ? found[0] ?? null : found), error: null }));
      },
    };
    return query;
  } };
  return { client: client as unknown as SupabaseClient, tables };
}

function fixture(id: number, round = 0) {
  return { fixtureId: BigInt(id), matchdayIndex: round, kickoffMs: Date.now() + id * 60_000, matchEndMs: Date.now() + (id + 60) * 60_000,
    kickoffRevealed: true, settled: false, voided: false, homeTeamId: 0, awayTeamId: 1 };
}

test("broadcast draws survive restarts and stay separate by round and league", async () => {
  const db = database();
  const fixtures = [fixture(1), fixture(2), fixture(3), fixture(4, 1), fixture(5, 1), fixture(6, 1)];
  const create = (scope = "stocks:season1") => new LeagueCommentary(db.client, {
    scope, league: scope.startsWith("stocks") ? "stocks" : "crypto", seasonId: 1n,
    oracle: "0x0000000000000000000000000000000000000001", client: {} as PublicClient,
    fixtures: () => fixtures, scheduled: () => new Map(), symbol: (id) => String(id), price: () => 1n,
  });
  const first = create(); await first.start();
  try {
    const picked = await first.rights();
    for (const group of [["1", "2", "3"], ["4", "5", "6"]]) assert.ok(group.filter((id) => picked.has(id)).length >= 1);
    const restarted = create(); await restarted.start();
    try { assert.deepEqual(await restarted.rights(), picked); } finally { restarted.stop(); }
    const crypto = create("crypto:season1"); await crypto.start();
    try { await crypto.rights(); assert.equal(db.tables.get("league_commentary_rounds")?.length, 4); } finally { crypto.stop(); }
  } finally { first.stop(); }
});

test("void transfers are saved, survive another restart, and keep completed replacements", async () => {
  const db = database();
  db.tables.set("league_commentary_rounds", [{ scope: "stocks", round: 0, slots: [{ original: "1", current: "1" }], revision: 0 }]);
  const fixtures = [fixture(1), fixture(2), fixture(3)];
  const create = () => new LeagueCommentary(db.client, {
    scope: "stocks", league: "stocks", seasonId: 1n, oracle: "0x0000000000000000000000000000000000000001", client: {} as PublicClient,
    fixtures: () => fixtures, scheduled: () => new Map(), symbol: (id) => String(id), price: () => 1n,
  });
  const first = create(); await first.start();
  try {
    assert.deepEqual(await first.rights(), new Set(["1"]));
    fixtures[0].voided = true;
    assert.deepEqual(await first.rights(), new Set(["2"]));
    fixtures[1].settled = true;
    assert.deepEqual(await first.rights(), new Set(["2"]));
    const restarted = create(); await restarted.start();
    try { assert.deepEqual(await restarted.rights(), new Set(["2"])); } finally { restarted.stop(); }
  } finally { first.stop(); }
});

test("all three voices call stock scores and confirmed forfeits without duplicate events", async () => {
  const db = database();
  db.tables.set("league_commentary_rounds", [{ scope: "stocks", round: 0, slots: [{ original: "1", current: "1" }], revision: 0 }]);
  const f = fixture(1);
  let home = 1_016_800n;
  const previousEnabled = process.env.LEAGUE_COMMENTARY_ENABLED;
  process.env.LEAGUE_COMMENTARY_ENABLED = "false";
  const service = new LeagueCommentary(db.client, {
    scope: "stocks", league: "stocks", seasonId: 1n, oracle: "0x0000000000000000000000000000000000000001",
    client: { readContract: async () => ({ homeStart: 1_000_000n, awayStart: 1_000_000n, homeEnd: 0n, awayEnd: 0n, startSubmitted: true, endSubmitted: false }) } as unknown as PublicClient,
    fixtures: () => [f], scheduled: () => new Map(), symbol: (id) => id === 0 ? "NVDA" : "AAPL",
    price: (id) => id === 0 ? home : 1_005_000n, result: async () => [0, 3],
  });
  try {
    await service.start(); await service.rights(); service.stop();
    // Let the startup pass finish while the fixture still has a future kickoff.
    await new Promise<void>((resolve) => setImmediate(resolve));
    f.kickoffMs = Date.now() - 60_000;
    await service.tick();
    let lines = await service.getLines("1");
    assert.deepEqual(lines.map((l) => l.voice), ["professional", "witty", "analytics"]);
    assert.ok(lines.every((l) => l.line.includes("NVDA 4-2 AAPL")));
    await service.tick();
    assert.equal((await service.getLines("1")).length, 3);
    home = 1_030_000n;
    await service.tick();
    lines = await service.getLines("1");
    assert.equal(lines.length, 6);
    assert.ok(lines.slice(-3).every((l) => l.kind === "score" && l.line.includes("5-2")));
    f.settled = true;
    await service.tick();
    lines = await service.getLines("1");
    assert.equal(lines.length, 9);
    assert.ok(lines.slice(-3).every((l) => l.kind === "full_time" && l.line.includes("0-3")));
    await service.tick();
    assert.equal((await service.getLines("1")).length, 9);
  } finally {
    service.stop();
    if (previousEnabled === undefined) delete process.env.LEAGUE_COMMENTARY_ENABLED;
    else process.env.LEAGUE_COMMENTARY_ENABLED = previousEnabled;
  }
});

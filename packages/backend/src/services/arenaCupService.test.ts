import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cupRoundSchedule, cupRulesForWeek, canRegisterCupClash } from "./arenaCupSchedule.js";

process.env.BACKEND_SIGNER_PRIVATE_KEY = `0x${"11".repeat(32)}`;
process.env.MARKET_FACTORY_ADDRESS = `0x${"22".repeat(20)}`;
process.env.ARENA_CLASH_FACTORY_ADDRESS = `0x${"33".repeat(20)}`;

type Row = Record<string, any>;
class MemoryDb {
  reads = new Map<string, number>();
  tables: Record<string, Row[]> = { arena_cups: [], arena_cup_ties: [], arena_cup_clashes: [], arena_volume_snapshots: [] };
  from(table: string) {
    let filters: Array<(r: Row) => boolean> = [];
    let insert: Row | undefined;
    let patch: Row | undefined;
    let upsert = false;
    let one = false;
    const query: any = {
      select: () => query,
      is: (key: string, value: unknown) => { filters.push((r) => r[key] === value); return query; },
      eq: (key: string, value: unknown) => { filters.push((r) => r[key] === value); return query; },
      gte: (key: string, value: unknown) => { filters.push((r) => r[key] >= value!); return query; },
      order: () => query, limit: () => query,
      single: () => { one = true; return query; },
      insert: (row: Row) => { insert = row; return query; },
      upsert: (row: Row) => { insert = row; upsert = true; return query; },
      update: (row: Row) => { patch = row; return query; },
      then: (resolve: (value: unknown) => void) => {
        if (!insert && !patch) this.reads.set(table, (this.reads.get(table) ?? 0) + 1);
        const rows = this.tables[table] ??= [];
        let selected = rows.filter((r) => filters.every((f) => f(r)));
        if (insert) {
          const existing = upsert ? rows.find((r) => r.clash_id === insert!.clash_id) : undefined;
          const row = existing ?? { id: `${table}-${rows.length}`, winner: null, clash_id: null, replays: 0,
            champion: null, champion_symbol: null, runner_up: null, runner_up_symbol: null,
            completed_at: null, rules_version: 1, ...insert };
          if (existing) Object.assign(existing, insert); else rows.push(row);
          selected = [row];
        }
        if (patch) selected.forEach((r) => Object.assign(r, patch));
        resolve({ data: one ? selected[0] ?? null : selected.map((r) => ({ ...r })), error: null });
      },
    };
    return query;
  }
}

const base = Date.parse("2026-12-14T00:00:00Z");
const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
function cup(db: MemoryDb, version: 1 | 2, size = 8) {
  db.tables.arena_cups.push({ id: "cup", week_key: "2026-12-14", status: "live", rules_version: version,
    bracket_size: size, field_size: size, seeded_at: new Date(base).toISOString() });
}
function tie(db: MemoryDb, index: number, clash = index, round = "QF") {
  const row = { id: `tie-${round}-${index}`, cup_id: "cup", round, tie_index: index, seed_a: index * 2 + 1,
    seed_b: index * 2 + 2, meme_a: addr(index * 2 + 1), meme_b: addr(index * 2 + 2), symbol_a: "A", symbol_b: "B",
    clash_id: clash, status: "live", winner: null, replays: 0 };
  db.tables.arena_cup_ties.push(row);
  return row;
}
async function service(db: MemoryDb, state: { state: number; winner: 0 | 1 | null } = { state: 2, winner: null }) {
  const { ArenaCupService } = await import("./arenaCupService.js");
  const calls: Array<Parameters<import("./arenaCupService.js").CupClashCreator>[0]> = [];
  const instance = new ArenaCupService({ db: db as unknown as SupabaseClient, getMemes: () => [],
    ratings: null,
    clashCreator: async (args) => { calls.push(args); return 100 + calls.length; },
    verifyV2: async () => {}, finalizeExpired: async () => state });
  return { instance, calls };
}

test("Arena metadata shares reads, caches non-cup clashes, and invalidates after replay writes", async () => {
  const db = new MemoryDb(); cup(db, 1); tie(db, 0); tie(db, 1);
  const { instance } = await service(db);
  await Promise.all([instance.getTieForClash(99), instance.getTieForClash(99)]);
  await instance.getTieForClash(99);
  assert.equal(db.reads.get("arena_cup_ties"), 1);
  assert.equal(db.reads.get("arena_cup_clashes"), 1);
  await Promise.all([instance.getFeaturedClashIds(), instance.getFeaturedClashIds()]);
  assert.equal(db.reads.get("arena_featured_clashes"), 1);
  await instance.getTieForClash(0);
  assert.equal(await instance.getTieForClash(101), null);
  await instance.onClashVoided(0);
  assert.equal((await instance.getTieForClash(101))?.replays, 1);
});

test("a second keeper's cached callback cannot decide an old clash or overwrite a winner", async () => {
  const db = new MemoryDb(); cup(db, 1); const a = tie(db, 0); tie(db, 1);
  const first = (await service(db)).instance;
  const second = (await service(db)).instance;
  await second.getTieForClash(0);
  await first.onClashVoided(0);
  await second.onClashResolved(0, 1);
  assert.equal(a.clash_id, 101);
  assert.equal(a.winner, null);
  await first.getTieForClash(101);
  await second.onClashResolved(101, 0);
  await first.onClashResolved(101, 1);
  assert.equal(a.winner, addr(1));
});

test("full bracket fits five days, with 12h main, 5h replay and a daily deadline", () => {
  for (const [size, first] of [[32, "R32"], [16, "R16"], [8, "QF"]] as const) {
    const initial = cupRoundSchedule("2026-12-14", size, first);
    assert.equal(initial.kickoff, base / 1000 + 4 * 3600);
    assert.equal(initial.replayKickoff + 5 * 3600, initial.deadline - 3600);
    const final = cupRoundSchedule("2026-12-14", size, "F");
    assert.ok(final.deadline <= base / 1000 + 5 * 86400);
  }
  assert.equal(cupRulesForWeek("2026-12-07", "2026-12-14"), 1);
  assert.equal(cupRulesForWeek("2026-12-14", "2026-12-14"), 2);
  assert.equal(cupRulesForWeek("2026-12-21", ""), 1);
  assert.equal(canRegisterCupClash(base / 1000 + 4 * 3600, false, base / 1000), true);
  assert.equal(canRegisterCupClash(base / 1000 + 4 * 3600, false, base / 1000 + 3600), false);
});

test("legacy cup still waits for the whole round and creates a legacy replay", async (t) => {
  t.mock.method(Date, "now", () => base);
  const db = new MemoryDb(); cup(db, 1); const a = tie(db, 0); tie(db, 1);
  const { instance, calls } = await service(db);
  await instance.onClashResolved(0, 0);
  assert.equal(calls.length, 0);
  await instance.onClashVoided(1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kickoff, undefined);
  assert.equal(calls[0].durationSeconds, undefined);
  assert.equal(a.winner, addr(1));
});

test("v2 opens the next pairing immediately when its two winners are known", async (t) => {
  t.mock.method(Date, "now", () => base + 16 * 3600_000);
  const db = new MemoryDb(); cup(db, 2); tie(db, 0); tie(db, 1); tie(db, 2); tie(db, 3);
  const { instance, calls } = await service(db);
  await instance.onClashResolved(0, 0);
  await instance.onClashResolved(1, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].durationSeconds, 43200);
  assert.equal(calls[0].kickoff, base / 1000 + 86400 + 4 * 3600);
  assert.equal(db.tables.arena_cup_ties.filter((r) => r.round === "SF").length, 1);
  await instance.onClashResolved(1, 1);
  assert.equal(calls.length, 1);
});

test("one 5h replay only; repeated and late callbacks cannot change advancement or ratings", async (t) => {
  t.mock.method(Date, "now", () => base + 16 * 3600_000);
  const db = new MemoryDb(); cup(db, 2); const a = tie(db, 0);
  const { instance, calls } = await service(db);
  await instance.onClashVoided(0);
  assert.equal(calls[0].durationSeconds, 18000);
  assert.equal(calls[0].kickoff, base / 1000 + 18 * 3600);
  assert.equal(a.replays, 1);
  await instance.onClashVoided(0);
  assert.equal(calls.length, 1);
  await instance.onClashVoided(101);
  assert.equal(a.winner, addr(1));
  assert.equal(a.status, "advanced_double_void");
  await instance.onClashResolved(101, 1);
  assert.equal(a.winner, addr(1));
  assert.equal(calls.length, 1);
});

test("late void skips replay instead of shortening its staking period", async (t) => {
  t.mock.method(Date, "now", () => base + 17.5 * 3600_000);
  const db = new MemoryDb(); cup(db, 2); const a = tie(db, 0);
  const { instance, calls } = await service(db);
  await instance.onClashVoided(0);
  assert.equal(calls.length, 0);
  assert.equal(a.winner, addr(1));
});

test("deadline advances only after confirmed void; valid on-chain results still count", async (t) => {
  t.mock.method(Date, "now", () => base + 86400_000);
  for (const state of [{ state: 0, winner: null }, { state: 2, winner: null }, { state: 1, winner: 1 }] as const) {
    const db = new MemoryDb(); cup(db, 2); const a = tie(db, 0);
    const { instance } = await service(db, state);
    await instance.tick(Date.now());
    assert.equal(a.winner, state.state === 0 ? null : state.state === 2 ? addr(1) : addr(2));
  }
});

test("deadline sweep leaves legacy cups and their existing deadlines untouched", async (t) => {
  t.mock.method(Date, "now", () => base + 86400_000);
  const db = new MemoryDb(); cup(db, 1); const a = tie(db, 0);
  const { instance } = await service(db);
  await instance.tick(Date.now());
  assert.equal(a.winner, null);
  assert.equal(a.status, "live");
});

test("out-of-order results keep the correct next-round bracket slots", async (t) => {
  t.mock.method(Date, "now", () => base + 16 * 3600_000);
  const db = new MemoryDb(); cup(db, 2);
  for (let i = 0; i < 4; i++) tie(db, i);
  const { instance } = await service(db);
  for (const id of [2, 3, 0, 1]) await instance.onClashResolved(id, 0);
  const next = db.tables.arena_cup_ties.filter((r) => r.round === "SF").sort((a, b) => a.tie_index - b.tie_index);
  assert.equal(next.length, 2);
  assert.equal(next[0].meme_a, addr(1));
  assert.equal(next[0].meme_b, addr(3));
  assert.equal(next[1].meme_a, addr(5));
  assert.equal(next[1].meme_b, addr(7));
});

test("persisted draw recovers interrupted registration without duplicate markets", async (t) => {
  t.mock.method(Date, "now", () => base);
  const db = new MemoryDb(); cup(db, 2);
  db.tables.arena_cups[0].draw = Array.from({ length: 8 }, (_, i) => ({ address: addr(i + 1), symbol: `M${i}` }));
  const { ArenaCupService } = await import("./arenaCupService.js");
  let attempts = 0;
  const instance = new ArenaCupService({ db: db as unknown as SupabaseClient, getMemes: () => [], ratings: null,
    clashCreator: async () => { attempts++; if (attempts === 1) throw new Error("Temporary RPC failure"); return 100 + attempts; },
    verifyV2: async () => {} });
  await instance.tick(base);
  assert.equal(db.tables.arena_cup_ties.length, 4);
  assert.ok(db.tables.arena_cup_ties.every((r) => r.clash_id !== null));
  const created = attempts;
  await instance.tick(base);
  assert.equal(attempts, created);
  assert.equal(db.tables.arena_cup_clashes.length, 4);
});

test("v2 capability failure cannot create or change a cup", async () => {
  const { arenaConfig } = await import("../arenaConfig.js");
  const mutable = arenaConfig as { cupV2FromWeek: string };
  const before = mutable.cupV2FromWeek;
  mutable.cupV2FromWeek = "2026-12-14";
  try {
    const db = new MemoryDb();
    const { ArenaCupService } = await import("./arenaCupService.js");
    const instance = new ArenaCupService({ db: db as unknown as SupabaseClient, getMemes: () => [], ratings: null,
      verifyV2: async () => { throw new Error("Factory not upgraded"); } });
    await assert.rejects(() => instance.seedCup("2026-12-14", base), /not upgraded/);
    assert.equal(db.tables.arena_cups.length, 0);
  } finally { mutable.cupV2FromWeek = before; }
});

import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JACKPOT, drawJackpot, fixtureKey, jackpotEntryResult, jackpotScope, jackpotWindows, validJackpotPicks, type JackpotFixture, type JackpotRound } from "@tickr/shared/jackpot";
import { JackpotCampaign, type CampaignFixture } from "./jackpotCampaign.js";

const start = "2026-12-02T00:00:00.000Z";
const end = "2026-12-04T00:00:00.000Z";
const now = Date.parse("2026-12-01T12:00:00Z");
function fixtures(): CampaignFixture[] {
  return Array.from({ length: 16 }, (_, i) => ({
    league: i < 10 ? "crypto" : "stocks", seasonId: i < 10 ? "2" : "1", fixtureId: String(i % 10),
    home: { teamId: i, name: `Home ${i}`, symbol: `H${i}` }, away: { teamId: i + 1, name: `Away ${i}`, symbol: `A${i}` },
    kickoff: new Date(Date.parse(start) + (i + 1) * 3_600_000).toISOString(), outcome: null, voided: false, settled: false,
  }));
}
function round(): JackpotRound {
  const chosen = drawJackpot(fixtures(), start, end, now, () => 0)!;
  return { scope: "test", window_start: start, window_end: end, closes_at: new Date(Date.parse(chosen[0].kickoff) - JACKPOT.lockMs).toISOString(), fixtures: chosen, state: "active", revision: 0, reason: null, settled_at: null };
}

test("two-day UTC windows cover the season exactly, with a one-day final window", () => {
  const windows = jackpotWindows();
  assert.equal(windows[0].start, JACKPOT.startsAt);
  assert.equal(windows.at(-1)?.end, JACKPOT.endsAt);
  assert.deepEqual(windows.at(-1), { start: "2026-12-16T00:00:00.000Z", end: "2026-12-17T00:00:00.000Z" });
  windows.slice(1).forEach((window, i) => assert.equal(window.start, windows[i].end));
});

test("draws are unique, mixed, chronological and immutable to the caller", () => {
  const source = fixtures();
  const before = JSON.stringify(source);
  // Exercise both opposite ends of the random range and repeated fixture ids across leagues.
  for (const random of [() => 0, (max: number) => max - 1]) {
    const drawn = drawJackpot([...source, source[0]], start, end, now, random)!;
    assert.equal(drawn.length, 7);
    assert.equal(new Set(drawn.map(fixtureKey)).size, 7);
    assert.equal(new Set(drawn.map((f) => f.league)).size, 2);
    assert.deepEqual(drawn.map((f) => f.kickoff), drawn.map((f) => f.kickoff).sort());
  }
  assert.equal(JSON.stringify(source), before);
});

test("short, single-league and already-started windows never publish a partial jackpot", () => {
  assert.equal(drawJackpot(fixtures().slice(0, 6), start, end, now, () => 0), null);
  assert.equal(drawJackpot(fixtures().filter((f) => f.league === "crypto"), start, end, now, () => 0), null);
  assert.equal(drawJackpot(fixtures(), start, end, Date.parse(start), () => 0), null);
  const invalid = fixtures().map((f) => ({ ...f, voided: f.league === "stocks" }));
  assert.equal(drawJackpot(invalid, start, end, now, () => 0), null);
});

test("window boundaries are inclusive at start, exclusive at end, with a strict one-hour lock", () => {
  const source = fixtures();
  source[0].kickoff = start;
  source[1].kickoff = end;
  source[2].kickoff = "2026-12-17T00:00:00.000Z";
  const drawn = drawJackpot(source, start, end, now, (max) => max - 1)!;
  assert.ok(drawn.some((f) => fixtureKey(f) === fixtureKey(source[0])));
  assert.ok(!drawn.some((f) => fixtureKey(f) === fixtureKey(source[1]) || fixtureKey(f) === fixtureKey(source[2])));
  assert.equal(drawJackpot(source, start, end, Date.parse(start) - JACKPOT.lockMs, () => 0)?.some((f) => f.kickoff === start), false);
});

test("picks reject missing, extra, string, fractional and invalid outcomes", () => {
  assert.equal(validJackpotPicks([0, 1, 2, 0, 1, 2, 0]), true);
  for (const input of [null, {}, [], Array(7), [0, 1, 2], Array(8).fill(0), [0, 0, 0, 0, 0, 0, "1"], Array(7).fill(0.5), Array(7).fill(3)]) {
    assert.equal(validJackpotPicks(input), false);
  }
});

test("seven confirmed correct picks win; unknown, lost and void results stay distinct", () => {
  const source: JackpotFixture[] = round().fixtures.map((f) => ({ ...f, outcome: 1 }));
  const picks = [1, 1, 1, 1, 1, 1, 1] as const;
  assert.deepEqual(jackpotEntryResult(source, [...picks]), { status: "won", correct: 7 });
  source[6].outcome = null;
  assert.deepEqual(jackpotEntryResult(source, [...picks]), { status: "pending", correct: 6 });
  source[0].outcome = 2;
  assert.deepEqual(jackpotEntryResult(source, [...picks]), { status: "failed", correct: 5 });
  source[6].voided = true;
  assert.deepEqual(jackpotEntryResult(source, [...picks]), { status: "void", correct: 5 });
});

test("scope separates deployment, chain and both season ids", () => {
  const scope = jackpotScope("testnet", "0xABC", "2", "0xDEF", "1");
  assert.equal(scope, jackpotScope("testnet", "0xabc", "2", "0xdef", "1"));
  assert.notEqual(scope, jackpotScope("mainnet", "0xabc", "2", "0xdef", "1"));
  assert.notEqual(scope, jackpotScope("testnet", "0xabc", "3", "0xdef", "1"));
  assert.notEqual(scope, jackpotScope("testnet", "0xabc", "2", "0xdef", "2"));
});

function fakeDb(initial: JackpotRound[] = []) {
  const rounds = structuredClone(initial);
  const records: Array<Record<string, unknown>> = [];
  const inserts: Array<Record<string, unknown>> = [];
  const db = {
    from: () => ({
      select: () => ({ eq: () => ({ order: async () => ({ data: structuredClone(rounds), error: null }) }) }),
      upsert: async (value: Record<string, unknown>, options: { ignoreDuplicates: boolean }) => {
        assert.equal(options.ignoreDuplicates, true);
        inserts.push(value);
        if (!rounds.some((r) => r.window_start === value.window_start)) rounds.push({ ...value, state: "active", revision: 0, reason: null, settled_at: null } as unknown as JackpotRound);
        return { error: null };
      },
    }),
    rpc: async (_name: string, args: Record<string, unknown>) => { records.push(args); return { data: true, error: null }; },
  } as unknown as SupabaseClient;
  return { db, rounds, records, inserts };
}

test("producer persists a shared draw once and reuses it after restart", async () => {
  const { db, inserts, rounds } = fakeDb();
  const producer = { scope: "test", fixtures, pool: async () => { throw new Error("Future pools must not be read"); } };
  await new JackpotCampaign(db, producer).tick(now);
  assert.equal(inserts.length, 1);
  const saved = JSON.stringify(rounds);
  await new JackpotCampaign(db, producer).tick(now);
  assert.equal(inserts.length, 1);
  assert.equal(JSON.stringify(rounds), saved);
});

test("producer uses confirmed pool outcomes, including draws and forfeit winners", async () => {
  const r = round();
  const { db, records } = fakeDb([r]);
  let calls = 0;
  await new JackpotCampaign(db, { scope: "test", fixtures, pool: async () => ({ settled: true, voided: false, winningOutcome: calls++ % 3 }) }).tick(Date.parse(end));
  assert.equal(calls, 7);
  assert.equal(records.length, 1);
  assert.deepEqual((records[0].p_fixtures as JackpotFixture[]).map((f) => f.outcome), [0, 1, 2, 0, 1, 2, 0]);
  assert.equal(records[0].p_revision, 0);
});

test("pool outages do not record fabricated results or overwrite the stored draw", async () => {
  const r = round();
  const { db, records, rounds } = fakeDb([r]);
  await assert.rejects(new JackpotCampaign(db, { scope: "test", fixtures, pool: async () => { throw new Error("RPC unavailable"); } }).tick(Date.parse(end)), /RPC unavailable/);
  assert.equal(records.length, 0);
  assert.deepEqual(rounds[0], r);
});

test("voided fixtures void a round; delayed kickoffs cannot extend the entry deadline", async () => {
  const r = round();
  const source = fixtures();
  source.find((f) => fixtureKey(f) === fixtureKey(r.fixtures[0]))!.voided = true;
  const later = source.find((f) => fixtureKey(f) === fixtureKey(r.fixtures[1]))!;
  later.kickoff = new Date(Date.parse(later.kickoff) + 60_000).toISOString();
  const { db, records } = fakeDb([r]);
  await new JackpotCampaign(db, { scope: "test", fixtures: () => source, pool: async () => { throw new Error("An unrelated pool is offline"); } }).tick(Date.parse(end));
  assert.match(String(records[0].p_void_reason), /voided/);
  assert.equal(records[0].p_closes_at, r.closes_at);
});

test("brought-forward or out-of-window fixtures void the jackpot", async () => {
  for (const kickoff of ["2026-12-01T23:00:00Z", end]) {
    const r = round();
    const source = fixtures();
    source.find((f) => fixtureKey(f) === fixtureKey(r.fixtures[0]))!.kickoff = kickoff;
    const { db, records } = fakeDb([r]);
    await new JackpotCampaign(db, { scope: "test", fixtures: () => source, pool: async () => ({ settled: false, voided: false, winningOutcome: null }) }).tick(now);
    assert.ok(records[0].p_void_reason);
  }
});

test("unloaded leagues and missing storage are safe no-ops", async () => {
  const { db, records, inserts } = fakeDb();
  const producer = { scope: "test", fixtures: () => fixtures().filter((f) => f.league === "crypto"), pool: async () => { throw new Error("Unexpected pool read"); } };
  await new JackpotCampaign(db, producer).tick(now);
  await new JackpotCampaign(null, producer).tick(now);
  assert.equal(records.length + inserts.length, 0);
});

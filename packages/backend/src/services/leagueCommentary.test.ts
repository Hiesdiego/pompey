import assert from "node:assert/strict";
import test, { beforeEach, afterEach } from "node:test";
let previousHold: string | undefined;
beforeEach(() => { previousHold = process.env.LEAGUE_COMMENTARY_GOAL_HOLD_SECONDS; process.env.LEAGUE_COMMENTARY_GOAL_HOLD_SECONDS = "0"; });
afterEach(() => { if (previousHold === undefined) delete process.env.LEAGUE_COMMENTARY_GOAL_HOLD_SECONDS; else process.env.LEAGUE_COMMENTARY_GOAL_HOLD_SECONDS = previousHold; });
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PublicClient } from "viem";
import { LeagueCommentary } from "./leagueCommentary.js";

type Row = Record<string, unknown>;
/** In-memory Supabase boundary: preserves unique rows and revision filters. */
function database() {
  const tables = new Map<string, Row[]>();
  const reads = new Map<string, number>();
  let failingVoice: string | null = null;
  const client = { from(table: string) {
    let action = "read", payload: Row = {}, single = false;
    const filters: [string, unknown][] = [];
    const query = {
      select() { return query; }, limit() { return query; }, order() { return query; }, gte() { return query; },
      eq(key: string, value: unknown) { filters.push([key, value]); return query; },
      insert(value: Row) { action = "insert"; payload = value; return query; },
      upsert(value: Row) { action = "upsert"; payload = value; return query; },
      update(value: Row) { action = "update"; payload = value; return query; },
      maybeSingle() { single = true; return query; }, single() { single = true; return query; },
      then(resolve: (result: { data: Row | Row[] | null; error: { code: string } | null }) => unknown) {
        if (action === "read") reads.set(table, (reads.get(table) ?? 0) + 1);
        const rows = tables.get(table) ?? []; tables.set(table, rows);
        let found = rows.filter((r) => filters.every(([key, value]) => r[key] === value));
        if (action === "upsert") {
          const row = rows.find((r) => r.scope === payload.scope && r.fixture_id === payload.fixture_id && r.minute === payload.minute);
          if (row) Object.assign(row, structuredClone(payload));
          else rows.push(structuredClone(payload));
        }
        if (action === "insert") {
          if (table === "league_commentary_lines" && payload.voice === failingVoice) {
            failingVoice = null;
            return Promise.resolve(resolve({ data: null, error: { code: "temporary-write-failure" } }));
          }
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
  return { client: client as unknown as SupabaseClient, tables, reads, failNextVoice: (voice: string) => { failingVoice = voice; } };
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
    assert.deepEqual(first.cachedRights(), picked);
    for (const group of [["1", "2", "3"], ["4", "5", "6"]]) assert.ok(group.filter((id) => picked.has(id)).length >= 1);
    const restarted = create(); await restarted.start();
    try { assert.deepEqual(await restarted.rights(), picked); } finally { restarted.stop(); }
    const crypto = create("crypto:season1"); await crypto.start();
    try { await crypto.rights(); assert.equal(db.tables.get("league_commentary_rounds")?.length, 4); } finally { crypto.stop(); }
  } finally { first.stop(); }
});

async function booth(extra: Partial<ConstructorParameters<typeof LeagueCommentary>[1]> = {}) {
  const db = database();
  db.tables.set("league_commentary_rounds", [{ scope: "stocks", round: 0, slots: [{ original: "1", current: "1" }], revision: 0 }]);
  const f = fixture(1);
  const prices = { home: 1_000_000n, away: 1_002_500n };
  const create = () => new LeagueCommentary(db.client, {
    scope: "stocks", league: "stocks", seasonId: 1n, oracle: "0x0000000000000000000000000000000000000001",
    client: { readContract: async () => ({ homeStart: 1_000_000n, awayStart: 1_000_000n, homeEnd: prices.home, awayEnd: prices.away, startSubmitted: true, endSubmitted: f.settled }) } as unknown as PublicClient,
    fixtures: () => [f], scheduled: () => new Map(), symbol: (id) => id === 0 ? "NVDA" : "AAPL", price: (id) => id === 0 ? prices.home : prices.away, ...extra,
  });
  const start = async () => {
    const service = create();
    const kickoff = f.kickoffMs;
    f.kickoffMs = Date.now() + 60_000;
    await service.start(); await service.rights(); service.stop();
    await new Promise<void>((resolve) => setImmediate(resolve));
    f.kickoffMs = kickoff;
    return service;
  };
  return { db, f, prices, start, at: (minute: number) => { f.kickoffMs = Date.now() - minute * 60_000 - 100; } };
}

test("saved observations recover the comeback story and momentum after a restart", async () => {
  const b = await booth();
  const first = await b.start();
  b.at(1); await first.tick();
  b.prices.home = 1_002_500n; b.at(7); await first.tick();
  assert.equal((await first.getLines("1")).at(-1)?.event, "equalizer");
  const restarted = await b.start();
  b.prices.home = 1_007_500n; b.at(10); await restarted.tick();
  const comeback = (await restarted.getLines("1")).at(-1)!;
  assert.equal(comeback.event, "comeback");
  assert.equal(comeback.facts?.previous?.scoreA, 2);
  assert.match(comeback.facts!.statements.history, /trailed 0-2/);
  assert.match(comeback.facts!.statements.momentumA, /since 1'/);
  assert.equal(b.db.tables.get("league_commentary_observations")?.length, 3);
});

test("a partial score exchange resumes its original reply after restart", async () => {
  const b = await booth();
  const first = await b.start();
  b.at(1); await first.tick();
  b.db.failNextVoice("witty");
  b.prices.home = 1_002_500n; b.at(7); await first.tick();
  assert.equal((await first.getLines("1")).filter((l) => l.event === "equalizer").length, 1);
  const restarted = await b.start();
  b.prices.home = 1_007_500n; b.at(10); await restarted.tick();
  const replies = (await restarted.getLines("1")).filter((l) => l.event === "equalizer");
  assert.equal(replies.length, 2);
  assert.equal(replies[1].voice, "witty");
  assert.equal(replies[1].minute, 7);
  await restarted.tick();
  assert.equal((await restarted.getLines("1")).at(-1)?.event, "comeback");
});

test("a quiet game records samples without false goals or repeated quiet exchanges", async () => {
  const b = await booth();
  const service = await b.start();
  b.at(1); await service.tick();
  b.at(5); await service.tick();
  const count = (await service.getLines("1")).length;
  b.prices.away += 100n; b.at(6); await service.tick();
  assert.equal((await service.getLines("1")).length, count);
  assert.equal(b.db.tables.get("league_commentary_observations")?.length, 3);
  assert.equal((await service.getLines("1")).filter((l) => l.kind === "score").length, 0);
  assert.equal(b.db.reads.get("league_commentary_observations"), 2); // schema probe + one history read
});

test("completed broadcasts are loaded once after restart and never polled again", async (t) => {
  const b = await booth();
  b.db.tables.set("league_commentary_lines", [{ scope: "stocks", fixture_id: "1", event_id: "close:professional",
    kind: "post_match", voice: "professional", facts: { phase: "closing" }, line: "Goodbye", tokens_used: 0 }]);
  const service = await b.start();
  b.at(60); b.f.settled = true;
  await service.tick();
  const reads = b.db.reads.get("league_commentary_lines");
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 120_000);
  await Promise.all([service.getLines("1"), service.getLines("1"), service.tick()]);
  assert.equal(b.db.reads.get("league_commentary_lines"), reads);
  assert.equal(b.db.reads.get("league_commentary_observations"), 1); // schema probe only
});

test("provisional scores produce momentum talk until stable, and Dee makes the held call", async () => {
  process.env.LEAGUE_COMMENTARY_GOAL_HOLD_SECONDS = "60";
  let clock = Date.now();
  const b = await booth({ now: () => clock });
  b.prices.away = 1_000_000n;
  const service = await b.start(); b.at(1); await service.tick();
  b.prices.home = 1_001_000n;
  clock += 1_000; await service.tick();
  let lines = await service.getLines("1");
  assert.ok(lines.some((l) => l.event === "momentum"));
  assert.equal(lines.some((l) => l.kind === "score"), false);
  assert.ok(lines.filter((l) => l.event === "momentum").every((l) => !/1-0|GOAL[!.]|goals? scored/i.test(l.line)));
  clock += 30_000; await service.tick();
  assert.equal((await service.getLines("1")).some((l) => l.kind === "score"), false);
  clock += 30_000; await service.tick();
  lines = (await service.getLines("1")).filter((l) => l.kind === "score");
  assert.deepEqual(lines.map((l) => l.voice), ["professional", "witty"]);
  assert.match(lines[0].line, /1-0/);
});

test("Ora breaks relevant news using full names, then Dee and Rekt respond with linked sources", async () => {
  const article = { title: "SOL developers publish a new network update", url: "https://example.com/solana", source: "example.com", publishedAt: new Date().toISOString() };
  const b = await booth({ name: (id) => id === 0 ? "Solana" : "Bitcoin", symbol: (id) => id === 0 ? "SOL" : "BTC", news: async () => [article] });
  const service = await b.start(); b.at(1); await service.tick();
  b.at(2); await service.tick();
  const lines = (await service.getLines("1")).filter((l) => l.event === "news");
  assert.deepEqual(lines.map((l) => l.voice), ["analytics", "professional", "witty"]);
  assert.match(lines[0].line, /Solana developers/);
  assert.match(lines[1].line, /Thanks, Ora/);
  assert.match(lines[2].line, /Dee/);
  assert.equal((await service.getFeed("1")).find((l) => l.event === "news")?.sources[0]?.url, article.url);
  const restarted = await b.start(); b.at(7); await restarted.tick();
  assert.equal((await restarted.getLines("1")).filter((l) => l.event === "news").length, 3);
});

test("rejected model claims use verified fallback text and record the rejection", async (t) => {
  const saved = { enabled: process.env.LEAGUE_COMMENTARY_ENABLED, key: process.env.LEAGUE_COMMENTARY_LLM_PRO_API_KEY };
  process.env.LEAGUE_COMMENTARY_ENABLED = "true";
  process.env.LEAGUE_COMMENTARY_LLM_PRO_API_KEY = "test-key";
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ factId: "host", colour: "NVDA has led throughout." }) } }], usage: { total_tokens: 123 },
  }), { status: 200 }));
  try {
    const b = await booth(); const service = await b.start(); b.at(1); await service.tick();
    const row = b.db.tables.get("league_commentary_lines")!.find((r) => r.voice === "professional")!;
    assert.equal(row.generation_source, "template");
    assert.equal(row.rejection_reason, "team-claim");
    assert.equal(row.tokens_used, 123);
    assert.equal(String(row.line).includes("throughout"), false);
  } finally {
    for (const [key, value] of [["LEAGUE_COMMENTARY_ENABLED", saved.enabled], ["LEAGUE_COMMENTARY_LLM_PRO_API_KEY", saved.key]]) {
      if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
    }
  }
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
    price: (id) => id === 0 ? home : 1_005_000n, result: async () => ({ score: [0, 3], forfeit: true }),
  });
  try {
    await service.start(); await service.rights(); service.stop();
    // Let the startup pass finish while the fixture still has a future kickoff.
    await new Promise<void>((resolve) => setImmediate(resolve));
    f.kickoffMs = Date.now() - 60_000;
    await service.tick();
    let lines = await service.getLines("1");
    assert.deepEqual(lines.map((l) => l.voice), ["professional", "witty"]);
    assert.ok(lines.some((l) => l.line.includes("NVDA against AAPL")));
    assert.ok(lines.every((l) => l.minute === 1 && l.facts?.current.scoreA === 4));
    assert.ok((await service.getFeed("1")).every((l) => !("facts" in l)));
    await service.tick();
    assert.equal((await service.getLines("1")).length, 2);
    home = 1_030_000n;
    await service.tick();
    lines = await service.getLines("1");
    assert.equal(lines.length, 4);
    assert.ok(lines.slice(-2).every((l) => l.kind === "score"));
    assert.ok(lines.slice(-2).some((l) => l.voice === "professional" && l.line.includes("5-2")));
    f.settled = true;
    await service.tick();
    lines = await service.getLines("1");
    assert.equal(lines.length, 6);
    assert.ok(lines.slice(-2).every((l) => l.kind === "full_time" && l.event === "forfeit"));
    assert.ok(lines.slice(-2).some((l) => l.line.includes("wins by forfeit")));
    await service.tick();
    assert.equal((await service.getLines("1")).length, 9);
    assert.ok((await service.getLines("1")).slice(-3).every((l) => l.kind === "post_match"));
    await service.tick();
    assert.equal((await service.getLines("1")).length, 12);
    assert.equal((await service.getLines("1")).at(-1)?.voice, "professional");
    assert.match((await service.getLines("1")).at(-1)!.line, /thanks.*Tickr/i);
    assert.equal((await service.getFeed("1")).at(-1)?.broadcastComplete, true);
    await service.tick();
    assert.equal((await service.getLines("1")).length, 12);
  } finally {
    service.stop();
    if (previousEnabled === undefined) delete process.env.LEAGUE_COMMENTARY_ENABLED;
    else process.env.LEAGUE_COMMENTARY_ENABLED = previousEnabled;
  }
});

test("a full feed still completes both post-match exchanges after an interrupted closing reply", async () => {
  const savedCap = process.env.LEAGUE_COMMENTARY_MAX_LINES_PER_MATCH;
  const savedEnabled = process.env.LEAGUE_COMMENTARY_ENABLED;
  process.env.LEAGUE_COMMENTARY_MAX_LINES_PER_MATCH = "10";
  process.env.LEAGUE_COMMENTARY_ENABLED = "false";
  try {
    const b = await booth({ context: async () => ({ fetchedAt: new Date().toISOString(), statements: { gap: "NVDA hold a 2-point advantage over AAPL in the latest table." } }) });
    const service = await b.start(); b.at(1); await service.tick();
    assert.equal((await service.getLines("1")).length, 2);
    b.at(10); await service.tick();
    assert.equal((await service.getLines("1")).length, 2);
    b.f.settled = true;
    await service.tick(); // full-time
    await service.tick(); // review
    b.db.failNextVoice("professional");
    await service.tick(); // closing discussion, host write fails
    let feed = await service.getFeed("1");
    assert.equal(feed.some((l) => l.broadcastComplete), false);
    const restarted = await b.start();
    await restarted.tick();
    feed = await restarted.getFeed("1");
    assert.equal(feed.length, 10);
    assert.equal(feed.filter((l) => l.broadcastComplete).length, 1);
    assert.equal(feed.at(-1)?.voice, "professional");
    assert.equal(feed.at(-1)?.replyTo, "Rekt");
    assert.match(feed.find((l) => l.phase === "closing")!.line, /league points.*2-point advantage/);
    await restarted.tick();
    assert.equal((await restarted.getFeed("1")).length, 10);
  } finally {
    if (savedCap === undefined) delete process.env.LEAGUE_COMMENTARY_MAX_LINES_PER_MATCH; else process.env.LEAGUE_COMMENTARY_MAX_LINES_PER_MATCH = savedCap;
    if (savedEnabled === undefined) delete process.env.LEAGUE_COMMENTARY_ENABLED; else process.env.LEAGUE_COMMENTARY_ENABLED = savedEnabled;
  }
});

test("successful conversational scripts receive the actual previous speaker and preserve verified facts", async (t) => {
  const savedEnabled = process.env.LEAGUE_COMMENTARY_ENABLED, savedKey = process.env.LEAGUE_COMMENTARY_LLM_API_KEY;
  process.env.LEAGUE_COMMENTARY_ENABLED = "true";
  process.env.LEAGUE_COMMENTARY_LLM_API_KEY = "test-shared-key";
  const requests: { messages: { role: string; content: string }[] }[] = [];
  t.mock.method(globalThis, "fetch", async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)); requests.push(request);
    const context = JSON.parse(request.messages[1].content);
    const id = Object.keys(context.allowedFacts)[0];
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ script: `{{${id}}}` }) } }], usage: { total_tokens: 100 } }));
  });
  try {
    const b = await booth(); const service = await b.start(); b.at(1); await service.tick();
    assert.equal(requests.length, 2);
    const reply = JSON.parse(requests[1].messages[1].content);
    assert.equal(reply.replyTo.speaker, "Dee");
    assert.equal(reply.replyTo.text, (await service.getLines("1"))[0].line);
    assert.ok(b.db.tables.get("league_commentary_lines")!.every((r) => r.generation_source === "model"));
    assert.equal((await service.getFeed("1"))[1].replyTo, "Dee");
  } finally {
    if (savedEnabled === undefined) delete process.env.LEAGUE_COMMENTARY_ENABLED; else process.env.LEAGUE_COMMENTARY_ENABLED = savedEnabled;
    if (savedKey === undefined) delete process.env.LEAGUE_COMMENTARY_LLM_API_KEY; else process.env.LEAGUE_COMMENTARY_LLM_API_KEY = savedKey;
  }
});


test("fixture badges do not wait for commentary rights reconciliation", () => {
  const service = new LeagueCommentary(null, {
    scope: "stocks", league: "stocks", seasonId: 1n,
    oracle: "0x0000000000000000000000000000000000000001", client: {} as PublicClient,
    fixtures: () => [], scheduled: () => new Map(), symbol: String, price: () => 0n,
  });
  let started = false;
  service.rights = () => { started = true; return new Promise(() => {}); };
  assert.equal(service.cachedRights().size, 0);
  assert.equal(started, true);
});

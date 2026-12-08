import assert from "node:assert/strict";
import test, { after, type TestContext } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const sql = async (name: string) => readFile(new URL(`../../sql/${name}`, import.meta.url), "utf8");
const migration = await sql("arena-rankings-advancement.sql");
const cup1 = "00000000-0000-0000-0000-000000000001";
const cup2 = "00000000-0000-0000-0000-000000000002";
const fixture = "0x13939985e2595e8a518143bacc5aba928afaf222";

let shared: PGlite | undefined;
after(async () => { await shared?.close(); });
async function database(_t: TestContext) {
  if (!shared) {
    shared = new PGlite();
    await shared.exec("create role anon; create role authenticated; create role service_role;");
  }
  const db = shared;
  await db.exec("reset role; drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;");
  await db.exec(await sql("arena-schema.sql"));
  await db.exec("grant all on arena_ratings, arena_rating_history to service_role;");
  await db.exec(await sql("arena-cup-v2.sql"));
  await db.query(`insert into arena_cups (id, week_key, status, seeded_at) values
    ($1, '2026-11-23', 'live', '2026-11-23'), ($2, '2026-11-30', 'live', '2026-11-30')`, [cup1, cup2]);
  return db;
}

async function tie(db: PGlite, args: {
  cup?: string; round?: string; slot?: number; a?: string; b?: string | null;
  winner?: string | null; status?: string; clash?: number | null;
} = {}) {
  return (await db.query<{ id: string }>(`insert into arena_cup_ties
    (cup_id, round, tie_index, meme_a, meme_b, symbol_a, symbol_b, winner, status, clash_id)
    values ($1,$2,$3,$4,$5,'A','B',$6,$7,$8) returning id`, [
    args.cup ?? cup1, args.round ?? "QF", args.slot ?? 0, args.a ?? "0xaaa",
    args.b === undefined ? "0xbbb" : args.b, args.winner ?? null, args.status ?? "live", args.clash ?? null,
  ])).rows[0].id;
}

const board = async (db: PGlite) => (await db.query<{
  address: string; points: number; wins: number; losses: number; appearances: number; titles: number; runner_ups: number;
}>("select * from arena_get_rankings()" )).rows;
const snapshot = async (db: PGlite) => ({
  ratings: (await db.query("select address, symbol, points, wins, losses, appearances, first_appearance_at from arena_ratings order by address")).rows,
  history: (await db.query(`select cup_id, tie_id, clash_id, round, kind, meme_address, opponent_address, delta, points_after, created_at
    from arena_rating_history order by cup_id, kind, tie_id, meme_address`)).rows,
});

test("backfill counts every advancement once with unchanged round K and zero-sum points", async (t) => {
  const db = await database(t);
  for (const [i, round] of ["R32", "R16", "QF", "SF", "F"].entries()) {
    await tie(db, { round, a: `a${i}`, b: `b${i}`, winner: `a${i}`,
      status: ["won", "advanced_double_void", "advanced_deadline"][i % 3] });
  }
  await db.exec(migration);
  const rows = await board(db);
  for (const [i, gain] of [10, 12.5, 15, 20, 30].entries()) {
    assert.deepEqual(rows.find((r) => r.address === `a${i}`), {
      address: `a${i}`, symbol: "A", points: 1000 + gain, wins: 1, losses: 0,
      appearances: 1, first_appearance_at: new Date("2026-11-23"), titles: 0, runner_ups: 0,
    });
    assert.equal(rows.find((r) => r.address === `b${i}`)?.points, 1000 - gain);
  }
  assert.equal(rows.reduce((n, r) => n + r.points, 0), 10000);
  const before = await snapshot(db);
  await db.exec("select arena_rebuild_ratings(); select arena_rebuild_ratings();");
  assert.deepEqual(await snapshot(db), before);
  await db.exec(migration);
  assert.deepEqual(await snapshot(db), before);
});

test("pending, void originals, byes and the exact TEST fixture do not appear on the board", async (t) => {
  const db = await database(t);
  await db.exec(migration);
  const replay = await tie(db, { a: "dogshit", b: fixture, status: "void_replay", clash: 62 });
  await tie(db, { slot: 1, a: "bye", b: null, status: "bye", winner: "bye" });
  await tie(db, { slot: 2, a: "pending", b: "opponent" });
  assert.equal((await board(db)).length, 0);
  await db.query("update arena_cup_ties set status = 'advanced_double_void', winner = meme_a where id = $1", [replay]);
  assert.deepEqual((await board(db)).map((r) => [r.address, r.wins, r.losses]), [["dogshit", 1, 0]]);
  const history = await db.query("select clash_id from arena_rating_history where tie_id = $1", [replay]);
  assert.deepEqual(history.rows, [{ clash_id: 62 }, { clash_id: 62 }]);
  // The hidden fixture still supplies the opponent side of the zero-sum update.
  assert.equal((await db.query<{ points: number }>("select points from arena_ratings where address = $1", [fixture])).rows[0].points, 985);
  await db.query("update arena_cup_ties set symbol_a = 'TEST' where meme_a = 'dogshit'");
  assert.equal((await board(db))[0].address, "dogshit");
});

test("replay victory uses the deciding clash, and repeated callbacks never accumulate results", async (t) => {
  const db = await database(t);
  await db.exec(migration);
  const id = await tie(db, { clash: 1 });
  await db.query("update arena_cup_ties set clash_id = 2, replays = 1, status = 'void_replay' where id = $1", [id]);
  assert.equal((await board(db)).length, 0);
  await db.query("update arena_cup_ties set winner = meme_b, status = 'won' where id = $1", [id]);
  const before = await snapshot(db);
  await db.query("update arena_cup_ties set winner = meme_b, status = 'won' where id = $1", [id]);
  assert.deepEqual(await snapshot(db), before);
  assert.equal((await board(db))[0].address, "0xbbb");
  assert.deepEqual((await db.query("select clash_id from arena_rating_history where kind = 'result'")).rows,
    [{ clash_id: 2 }, { clash_id: 2 }]);
});

test("late historical corrections replay later cups and appearances use the entering rating", async (t) => {
  const db = await database(t);
  await db.exec(migration);
  const first = await tie(db);
  await tie(db, { cup: cup2, winner: "0xaaa", status: "won" });
  await db.query("update arena_cup_ties set winner = meme_a, status = 'won' where id = $1", [first]);
  const rows = await board(db);
  assert.equal(rows[0].wins, 2);
  assert.equal(rows[0].appearances, 2);
  assert.equal(rows[0].points, 1028.71);
  assert.equal((await db.query<{ points_after: number }>(`select points_after from arena_rating_history
    where kind = 'appearance' and cup_id = $1 and meme_address = '0xaaa'`, [cup2])).rows[0].points_after, 1015);
  assert.equal(rows.reduce((n, r) => n + r.points, 0), 2000);
  const before = await snapshot(db);
  await db.exec("select arena_rebuild_ratings()");
  assert.deepEqual(await snapshot(db), before);
});

test("invalid winners and transaction failures roll back both bracket and rating changes", async (t) => {
  const db = await database(t);
  await db.exec(migration);
  const id = await tie(db, { winner: "0xaaa", status: "won" });
  const before = await snapshot(db);
  await assert.rejects(db.query("update arena_cup_ties set winner = 'outsider' where id = $1", [id]), /Invalid decided cup tie/);
  assert.deepEqual(await snapshot(db), before);
  await assert.rejects(db.transaction(async (tx) => {
    await tx.query("update arena_cup_ties set winner = meme_b where id = $1", [id]);
    throw new Error("simulate crash");
  }), /simulate crash/);
  assert.deepEqual(await snapshot(db), before);
  assert.equal((await db.query<{ winner: string }>("select winner from arena_cup_ties where id = $1", [id])).rows[0].winner, "0xaaa");
});

test("board orders exact ties by identity, honours by address, and caps the returned limit", async (t) => {
  const db = await database(t);
  await db.exec(migration);
  await tie(db, { a: "0xDDD", b: "0xEEE", winner: "0xDDD", status: "advanced_deadline" });
  await tie(db, { slot: 1, a: "0xAAA", b: "0xBBB", winner: "0xAAA", status: "won" });
  await db.query("update arena_cups set status = 'completed', champion = '0xAAA', runner_up = '0xDDD' where id = $1", [cup1]);
  const rows = await board(db);
  assert.deepEqual(rows.map((r) => r.address), ["0xaaa", "0xddd", "0xbbb", "0xeee"]);
  assert.equal(rows[0].titles, 1);
  assert.equal(rows[1].runner_ups, 1);
  assert.equal((await db.query("select * from arena_get_rankings(1)")).rows.length, 1);
  assert.equal((await db.query("select * from arena_get_rankings(-1)")).rows.length, 0);
  await db.exec("set role service_role");
  await db.exec("select arena_rebuild_ratings()");
  assert.equal((await board(db)).length, 4);
  await assert.rejects(db.exec("update arena_ratings set wins = 999"), /permission denied/);
  await assert.rejects(db.exec("delete from arena_rating_history"), /permission denied/);
  await db.exec("reset role");
  await db.exec("set role anon");
  await assert.rejects(db.exec("select arena_rebuild_ratings()"), /permission denied/);
  await assert.rejects(db.exec("select * from arena_get_rankings()"), /permission denied/);
});

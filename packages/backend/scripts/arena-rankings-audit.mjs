// Read-only remote audit: simulate the migration in an in-memory PostgreSQL DB.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { PGlite } from '@electric-sql/pglite';
import dotenv from 'dotenv';
import { projectCupRankings } from '../src/services/arenaRatings.ts';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
const remote = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } });
const sql = async (name) => readFile(new URL(`../sql/${name}`, import.meta.url), 'utf8');
async function read(table) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await remote.from(table).select('*').order(table === 'arena_ratings' ? 'address' : 'id')
      .range(offset, offset + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
const cups = await read('arena_cups');
const ties = await read('arena_cup_ties');
const oldRatings = await read('arena_ratings');
const local = new PGlite();
try {
  await local.exec('create role anon; create role authenticated; create role service_role;');
  await local.exec(await sql('arena-schema.sql'));
  await local.exec(await sql('arena-cup-v2.sql'));
  for (const [table, rows] of [['arena_cups', cups], ['arena_cup_ties', ties]]) {
    for (const row of rows) {
      const columns = Object.keys(row);
      if (columns.some((c) => !/^[a-z_]+$/.test(c))) throw new Error('Unexpected database column');
      await local.query(`insert into ${table} (${columns.join(',')}) values (${columns.map((_, i) => `$${i + 1}`).join(',')})`,
        columns.map((c) => row[c]));
    }
  }
  const started = performance.now();
  await local.exec(await sql('arena-rankings-advancement.sql'));
  const elapsedMs = Math.round(performance.now() - started);
  const rebuilt = (await local.query('select * from arena_get_rankings()')).rows;
  const compatibility = projectCupRankings(cups.map((c) => ({ ...c,
    arena_cup_ties: ties.filter((t) => t.cup_id === c.id) })));
  assert.deepEqual(compatibility.map((r) => [r.address, r.points, r.wins, r.losses, r.appearances, r.titles, r.runnerUps]),
    rebuilt.map((r) => [r.address, r.points, r.wins, r.losses, r.appearances, r.titles, r.runner_ups]));
  const decided = ties.filter((t) => ['won', 'advanced_double_void', 'advanced_deadline'].includes(t.status));
  const results = (await local.query("select count(*)::integer n from arena_rating_history where kind = 'result'")).rows[0].n;
  assert.equal(results, decided.length * 2);
  const accounting = (await local.query('select sum(wins) wins, sum(losses) losses, sum(points) points, count(*) n from arena_ratings')).rows[0];
  assert.equal(accounting.wins, accounting.losses);
  assert.ok(Math.abs(accounting.points - accounting.n * 1000) < 0.001);
  await local.exec('select arena_rebuild_ratings()');
  assert.deepEqual((await local.query('select * from arena_get_rankings()')).rows, rebuilt);
  console.log(JSON.stringify({ cups: cups.length, ties: ties.length, decided: decided.length, resultEntries: results,
    rebuildMs: elapsedMs, oldBoardSize: oldRatings.length, newBoardSize: rebuilt.length,
    pointsRange: [Math.min(...rebuilt.map((r) => r.points)), Math.max(...rebuilt.map((r) => r.points))] }));
  console.table(rebuilt.map((r, i) => ({ rank: i + 1, symbol: r.symbol, address: r.address,
    points: r.points, wins: r.wins, losses: r.losses, cups: r.appearances })));
  const evalAddress = '0x10f52295e129817e8e4b28da0dab067321ec2222';
  console.log('EVAL losses:', ties.filter((t) => t.winner && t.winner.toLowerCase() !== evalAddress
    && [t.meme_a?.toLowerCase(), t.meme_b?.toLowerCase()].includes(evalAddress))
    .map((t) => ({ week: cups.find((c) => c.id === t.cup_id)?.week_key, round: t.round,
      opponent: t.meme_a?.toLowerCase() === evalAddress ? t.symbol_b : t.symbol_a })));
} finally {
  await local.close();
}

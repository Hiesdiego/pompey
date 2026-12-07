import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";

process.env.BACKEND_SIGNER_PRIVATE_KEY = `0x${"11".repeat(32)}`;
process.env.MARKET_FACTORY_ADDRESS = `0x${"22".repeat(20)}`;

const address = `0x${"33".repeat(20)}`;
const opponent = `0x${"44".repeat(20)}`;

test("Arena API supplies dates, hydrated sides and usable bracket rounds", async () => {
  const { buildArenaRouter } = await import("./arenaRoutes.js");
  let round = "F";
  const cup = { id: "cup", weekKey: "2026-11-23", status: "completed", bracketSize: 16, champion: address,
    championSymbol: "MEME", runnerUp: opponent, runnerUpSymbol: "OTHER" };
  const deps = {
    registry: { getMemes: () => [{ address, symbol: "MEME", name: "My Meme", logoUrl: "https://example.com/logo.png", imageUrl: null }] },
    reader: {}, ratings: { getRankings: async () => ({ rankings: [{ address, symbol: "MEME", titles: 2 }] }) },
    cupService: { getCups: async () => [cup], getCurrentCup: async () => ({ cup, ties: [{
      round, tieIndex: 0, memeA: address, symbolA: "MEME", memeB: opponent, symbolB: "OTHER", winner: address, status: "won",
    }] }) },
  } as unknown as Parameters<typeof buildArenaRouter>[0];
  const app = express(); app.use(buildArenaRouter(deps));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const history = await (await fetch(`${origin}/api/arena/cups`)).json() as {
      data: { cups: Array<{ weekStart: string; champion: { name: string; logoUrl: string }; runnerUp: { name: string } }> };
    };
    assert.equal(history.data.cups[0].weekStart, "2026-11-23");
    assert.equal(history.data.cups[0].champion.name, "My Meme");
    assert.equal(history.data.cups[0].champion.logoUrl, "https://example.com/logo.png");
    assert.equal(history.data.cups[0].runnerUp.name, "OTHER");
    const current = await (await fetch(`${origin}/api/arena/cups/current`)).json() as {
      data: { cup: { rounds: Array<{ round: number; roundId: string; ties: Array<{ memeA: { address: string }; status: string }> }> } };
    };
    assert.equal(current.data.cup.rounds[0].round, 0);
    assert.equal(current.data.cup.rounds[0].roundId, "F");
    assert.equal(current.data.cup.rounds[0].ties[0].memeA.address, address);
    assert.equal(current.data.cup.rounds[0].ties[0].status, "settled");
    round = "R16";
    const partial = await (await fetch(`${origin}/api/arena/cups/current`)).json() as typeof current;
    assert.equal(partial.data.cup.rounds.length, 1);
    assert.equal(partial.data.cup.rounds[0].roundId, "R16");
    const rankings = await (await fetch(`${origin}/api/arena/rankings`)).json() as {
      data: { rankings: Array<{ titles: number; name: string }> };
    };
    assert.equal(rankings.data.rankings[0].titles, 2);
    assert.equal(rankings.data.rankings[0].name, "My Meme");
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});

test("titles count completed cups by address across symbol changes", async () => {
  const { ArenaRatings } = await import("../services/arenaRatings.js");
  const db = { from: (table: string) => ({ select: () => table === "arena_ratings" ? {
    gte: () => ({ order: () => ({ limit: async () => ({ data: [{ address, symbol: "NEW", points: 1100,
      wins: 3, losses: 1, appearances: 2, first_appearance_at: "2026-11-01" }], error: null }) }) }),
  } : { eq: async (_column: string, status: string) => {
    assert.equal(status, "completed");
    return { data: [{ champion: address.toUpperCase(), runner_up: opponent }, { champion: address, runner_up: opponent },
      { champion: opponent, runner_up: address }], error: null };
  } } }) } as unknown as SupabaseClient;
  const result = await new ArenaRatings(db).getRankings();
  assert.equal(result.rankings[0].titles, 2);
  assert.equal(result.rankings[0].runnerUps, 1);
});

test("v2 bracket exposes staking time before kickoff and explains administrative advancement", async (t) => {
  const base = Date.parse("2026-12-14T00:00:00Z");
  t.mock.method(Date, "now", () => base);
  const { buildArenaRouter } = await import("./arenaRoutes.js");
  const tie = { round: "QF", tieIndex: 0, memeA: address, memeB: opponent, symbolA: "A", symbolB: "B",
    clashId: 9, winner: null as string | null, status: "live", replays: 0 };
  const deps = { registry: { getMemes: () => [] }, reader: {}, ratings: null,
    cupService: { getCurrentCup: async () => ({ cup: { id: "cup", weekKey: "2026-12-14",
      rulesVersion: 2, bracketSize: 8, status: "live" }, ties: [tie] }) } } as unknown as Parameters<typeof buildArenaRouter>[0];
  const app = express(); app.use(buildArenaRouter(deps));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/arena/cups/current`;
  try {
    const read = async () => (await (await fetch(url)).json() as any).data.cup.rounds[0].ties[0];
    const upcoming = await read();
    assert.equal(upcoming.status, "upcoming");
    assert.equal(upcoming.scheduledKickoff, base / 1000 + 4 * 3600);
    assert.equal(upcoming.roundDeadline, base / 1000 + 86400);
    tie.replays = 1; tie.status = "void_replay";
    assert.equal((await read()).scheduledKickoff, base / 1000 + 18 * 3600);
    tie.status = "advanced_deadline"; tie.winner = address;
    const settled = await read();
    assert.equal(settled.status, "settled");
    assert.equal(settled.advancementReason, "round_deadline");
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});

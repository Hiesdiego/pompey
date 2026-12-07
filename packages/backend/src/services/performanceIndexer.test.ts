import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics, parseAbi, type PublicClient } from "viem";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PerformanceIndexer } from "./performanceIndexer.js";

const address = `0x${"11".repeat(20)}` as `0x${string}`;
const wallet = `0x${"22".repeat(20)}` as `0x${string}`;
function database(writes: Array<{ table: string; row: Record<string, unknown> }>, fail = false) {
  return { from: (table: string) => ({
    select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: null, error: null }),
    upsert: async (row: Record<string, unknown>) => { if (fail && table === "performance_stakes") return { error: new Error("write interrupted") }; writes.push({ table, row }); return { error: null }; },
  }) } as unknown as SupabaseClient;
}
const stakeAbi = parseAbi(["event Staked(uint256 indexed seasonId, uint256 indexed fixtureId, address indexed player, uint8 outcome, uint256 amount)"]);
const staked = {
  address, blockNumber: 10n, transactionHash: `0x${"33".repeat(32)}`, logIndex: 0,
  topics: encodeEventTopics({ abi: stakeAbi, eventName: "Staked", args: { seasonId: 1n, fixtureId: 0n, player: wallet } }),
  data: encodeAbiParameters([{ type: "uint8" },{ type: "uint256" }], [0,10n ** 20n]),
};
test("indexes a stock fixture stake without losing integer precision or fixture zero", async () => {
  const writes: Array<{ table: string; row: Record<string, unknown> }> = [];
  const ranges: Array<[bigint,bigint]> = [];
  const client = { getBytecode: async ({ blockNumber }: { blockNumber: bigint }) => blockNumber >= 1n ? "0x1234" : "0x", getBlockNumber: async () => 1005n, getBlock: async () => ({ timestamp: 1796083200n }), getLogs: async (args: { fromBlock: bigint; toBlock: bigint }) => { ranges.push([args.fromBlock,args.toBlock]); return args.fromBlock === 1n ? [staked] : []; } } as unknown as PublicClient;
  await new PerformanceIndexer(database(writes), client, 84532, [{ address, league: "stocks", kind: "fixture", fromBlock: 9999n }]).tick();
  assert.deepEqual(ranges,[[1n,900n],[901n,1000n]]);
  const stake = writes.find((w) => w.table === "performance_stakes")!.row;
  assert.equal(stake.market_id,"0"); assert.equal(stake.amount_tick,"100000000000000000000");
  assert.equal(stake.wallet,wallet.toLowerCase()); assert.equal(stake.league,"stocks");
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").at(-1)!.row.last_block,"1000");
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").at(-1)!.row.scan_from_block,"1");
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").at(-1)!.row.history_complete,true);
});

test("Cup stakes and settlements carry block times and separate match/spread identities", async () => {
  const writes: Array<{ table: string; row: Record<string, unknown> }> = [];
  const abi = parseAbi(["event MatchStaked(uint16 indexed matchId,address indexed player,uint8 side,uint256 amount)", "event SpreadSettled(uint256 indexed spreadId,bool covered,uint256 totalPool)"]);
  const logs = [
    { ...staked, topics: encodeEventTopics({ abi, eventName: "MatchStaked", args: { matchId: 0, player: wallet } }), data: encodeAbiParameters([{ type: "uint8" },{ type: "uint256" }], [1, 10n]) },
    { ...staked, logIndex: 1, topics: encodeEventTopics({ abi, eventName: "SpreadSettled", args: { spreadId: 0n } }), data: encodeAbiParameters([{ type: "bool" },{ type: "uint256" }], [true, 50n]) },
  ];
  const client = { getBytecode: async () => "0x1234", getBlockNumber: async () => 15n, getBlock: async () => ({ timestamp: 1796083200n }), getLogs: async () => logs } as unknown as PublicClient;
  await new PerformanceIndexer(database(writes),client,84532,[{address,league:"cup",kind:"cup",fromBlock:10n}]).tick();
  const stake = writes.find((w) => w.table === "performance_stakes")!.row;
  const settled = writes.find((w) => w.table === "performance_results")!.row;
  assert.equal(stake.season_id,"cup:match"); assert.equal(stake.kind,"cup_match"); assert.equal(stake.outcome,1);
  assert.equal(settled.season_id,"cup:spread"); assert.equal(settled.winner_bitmap,"1");
  assert.equal(stake.created_at,"2026-12-01T00:00:00.000Z"); assert.equal(settled.resolved_at,stake.created_at);
});
test("a failed ledger write leaves the watermark untouched so retry can replay the event", async () => {
  const writes: Array<{ table: string; row: Record<string, unknown> }> = [];
  const client = { getBytecode: async ({ blockNumber }: { blockNumber: bigint }) => blockNumber >= 10n ? "0x1234" : "0x", getBlockNumber: async () => 15n, getBlock: async () => ({ timestamp: 1796083200n }), getLogs: async () => [staked] } as unknown as PublicClient;
  await new PerformanceIndexer(database(writes,true),client,84532,[{address,league:"stocks",kind:"fixture",fromBlock:10n}]).tick();
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").length,0);
});

test("quiet live scans reuse cursors, checkpoint every five minutes, and resume after restart", async () => {
  let reads = 0, writes = 0, now = 1_000_000, latest = 105n;
  let durable: Record<string, unknown> | null = null;
  let failCheckpoint = false;
  const db = { from: () => ({
    select() { return this; }, eq() { return this; },
    maybeSingle: async () => { reads++; return { data: durable, error: null }; },
    upsert: async (row: Record<string, unknown>) => {
      if (failCheckpoint) return { error: new Error("checkpoint unavailable") };
      writes++; durable = row; return { error: null };
    },
  }) } as unknown as SupabaseClient;
  const ranges: Array<[bigint, bigint]> = [];
  const client = {
    getBlockNumber: async () => latest, getBytecode: async () => "0x1234",
    getBlock: async () => ({ timestamp: 1796083200n }),
    getLogs: async (r: { fromBlock: bigint; toBlock: bigint }) => { ranges.push([r.fromBlock, r.toBlock]); return []; },
  } as unknown as PublicClient;
  const sources = [{ address, league: "stocks" as const, kind: "fixture" as const, fromBlock: 0n }];
  const indexer = new PerformanceIndexer(db, client, 84532, sources, () => now);
  await indexer.tick(); assert.equal(reads, 1); assert.equal(writes, 1);
  for (let i = 0; i < 19; i++) { now += 15_000; latest += 7n; await indexer.tick(); }
  assert.equal(reads, 1); assert.equal(writes, 1);
  assert.equal(ranges[1][0], 101n);
  now += 15_000; latest += 7n; await indexer.tick(); assert.equal(writes, 2);
  const savedBlock = BigInt(durable!.last_block as string);
  now += 300_000; latest += 10n; failCheckpoint = true;
  await indexer.tick(); const failedFrom = ranges.at(-1)![0];
  failCheckpoint = false; await indexer.tick();
  assert.equal(ranges.at(-1)![0], failedFrom, "failed checkpoint must retry its range");
  // The restart reads the last durable checkpoint, including a quiet tail.
  now += 15_000; latest += 7n; await indexer.tick();
  const restartBlock = BigInt(durable!.last_block as string);
  assert.ok(restartBlock > savedBlock);
  await new PerformanceIndexer(db, client, 84532, sources, () => now).tick();
  assert.equal(reads, 2);
  assert.equal(ranges.at(-1)![0], restartBlock + 1n);
});

test("events checkpoint immediately inside the quiet checkpoint interval", async () => {
  let latest = 14n;
  const writes: Array<{ table: string; row: Record<string, unknown> }> = [];
  const client = {
    getBytecode: async () => "0x1234", getBlockNumber: async () => latest,
    getBlock: async () => ({ timestamp: 1796083200n }),
    getLogs: async ({ fromBlock }: { fromBlock: bigint }) => fromBlock === 10n ? [staked] : [],
  } as unknown as PublicClient;
  const indexer = new PerformanceIndexer(database(writes), client, 84532, [{ address, league: "stocks", kind: "fixture", fromBlock: 0n }]);
  await indexer.tick(); latest = 15n; await indexer.tick();
  assert.equal(writes.filter((w) => w.table === "performance_stakes").length, 1);
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").length, 2);
});

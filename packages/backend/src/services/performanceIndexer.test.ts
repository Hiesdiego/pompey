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
  const client = { getBlockNumber: async () => 1005n, getBlock: async () => ({ timestamp: 1796083200n }), getLogs: async (args: { fromBlock: bigint; toBlock: bigint }) => { ranges.push([args.fromBlock,args.toBlock]); return args.fromBlock === 1n ? [staked] : []; } } as unknown as PublicClient;
  await new PerformanceIndexer(database(writes), client, 84532, [{ address, league: "stocks", kind: "fixture", fromBlock: 1n }]).tick();
  assert.deepEqual(ranges,[[1n,900n],[901n,1000n]]);
  const stake = writes.find((w) => w.table === "performance_stakes")!.row;
  assert.equal(stake.market_id,"0"); assert.equal(stake.amount_tick,"100000000000000000000");
  assert.equal(stake.wallet,wallet.toLowerCase()); assert.equal(stake.league,"stocks");
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").at(-1)!.row.last_block,"1000");
});
test("a failed ledger write leaves the watermark untouched so retry can replay the event", async () => {
  const writes: Array<{ table: string; row: Record<string, unknown> }> = [];
  const client = { getBlockNumber: async () => 15n, getBlock: async () => ({ timestamp: 1796083200n }), getLogs: async () => [staked] } as unknown as PublicClient;
  await new PerformanceIndexer(database(writes,true),client,84532,[{address,league:"stocks",kind:"fixture",fromBlock:10n}]).tick();
  assert.equal(writes.filter((w) => w.table === "performance_watermarks").length,0);
});

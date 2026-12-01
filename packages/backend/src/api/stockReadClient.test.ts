import assert from "node:assert/strict";
import test from "node:test";
import type { PublicClient } from "viem";

process.env.BACKEND_SIGNER_PRIVATE_KEY = `0x${"11".repeat(32)}`;
process.env.MARKET_FACTORY_ADDRESS = `0x${"22".repeat(20)}`;
process.env.STOCK_LEADERBOARD_SCAN_START_BLOCK = "0";

test("stock history scans are bounded and resume at the next chunk", async () => {
  const { StockChainReader } = await import("./stockReadClient.js");
  const ranges: [bigint, bigint][] = [];
  const reader = new StockChainReader({
    getBlockNumber: async () => 200000n,
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
      assert.ok(toBlock - fromBlock < 200n);
      ranges.push([fromBlock, toBlock]); return [];
    },
  } as unknown as PublicClient);
  const scan = reader as unknown as { scanNewResultEvents: (season: bigint) => Promise<void> };
  await scan.scanNewResultEvents(1n);
  assert.equal(ranges.length, 20);
  assert.equal(ranges[0][0], 0n);
  await scan.scanNewResultEvents(1n);
  assert.equal(ranges[20][0], ranges[19][1] + 1n);
});

test("a failed forfeit scan retains completed chunks instead of restarting from genesis", async () => {
  const { StockChainReader } = await import("./stockReadClient.js");
  const ranges: bigint[] = [];
  let fail = true;
  const reader = new StockChainReader({
    getBlockNumber: async () => 3000n,
    getLogs: async ({ fromBlock }: { fromBlock: bigint }) => {
      ranges.push(fromBlock);
      if (fromBlock === 200n && fail) throw new Error("RPC unavailable");
      return [];
    },
  } as unknown as PublicClient);
  const scan = reader as unknown as { scanNewForfeitEvents: (season: bigint) => Promise<void> };
  await assert.rejects(scan.scanNewForfeitEvents(1n), /RPC unavailable/);
  fail = false;
  await scan.scanNewForfeitEvents(1n);
  assert.deepEqual(ranges.slice(0, 3), [0n, 200n, 200n]);
});

test("individual result reads never start the historical index", async () => {
  const { StockChainReader } = await import("./stockReadClient.js");
  const reader = new StockChainReader({
    readContract: async () => ({ settled: false, voided: false }),
    getBlockNumber: async () => { throw new Error("Global index must not run"); },
    getLogs: async () => { throw new Error("An unsettled fixture must not scan logs"); },
  } as unknown as PublicClient);
  assert.equal(await reader.getStockFixtureResult(1n, 34n), null);
});

test("a settled result is available even when the historical index cannot run", async () => {
  const { StockChainReader } = await import("./stockReadClient.js");
  const hash = `0x${"33".repeat(32)}`;
  const reader = new StockChainReader({
    readContract: async ({ functionName }: { functionName: string }) => functionName === "getPool"
      ? { settled: true, voided: false, winningOutcome: 2 }
      : { kickoffTimestamp: 1000n, windowStart: 900n },
    getBlock: async ({ blockNumber }: { blockNumber?: bigint }) => ({ number: blockNumber ?? 10000n, timestamp: blockNumber ?? 10000n }),
    getBlockNumber: async () => { throw new Error("Historical indexing unavailable"); },
    getLogs: async ({ event, args }: { event: { name: string }; args: { fixtureId: bigint } }) => {
      assert.equal(args.fixtureId, 34n);
      return event.name === "ForfeitRecorded" ? [] : [{ blockHash: hash, transactionHash: hash,
        args: { seasonId: 1n, fixtureId: 34n, homeTeamId: 2, awayTeamId: 10, outcome: 2, homeGoals: 0, awayGoals: 4 } }];
    },
  } as unknown as PublicClient);
  const result = await reader.getStockFixtureResult(1n, 34n);
  assert.deepEqual([result?.homeGoals, result?.awayGoals], [0, 4]);
  assert.equal(result?.forfeit, null);
});

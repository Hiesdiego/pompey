import assert from "node:assert/strict";
import test from "node:test";
import type { PublicClient } from "viem";
import { StockFixtureResultReader } from "./stockFixtureResultReader.js";

const address = `0x${"11".repeat(20)}` as const;
const hash = `0x${"22".repeat(32)}` as const;
function setup() {
  const pool = { settled: true, voided: false, winningOutcome: 1 };
  const result = { args: { seasonId: 1n, fixtureId: 34n, homeTeamId: 2, awayTeamId: 10, outcome: 1, homeGoals: 10, awayGoals: 10 }, blockHash: hash, transactionHash: hash };
  const state = { at: 1500n, forfeit: false, failResults: false, failForfeit: false, head: 10000n, kickoff: 1000n, prunedBelow: 0n };
  const ranges: [bigint, bigint][] = [];
  const reads: string[] = [];
  const client = {
    readContract: async ({ functionName }: { functionName: string }) => {
      reads.push(functionName);
      if (functionName === "getPool") return pool;
      if (functionName === "getFixture") return { homeTeamId: 2, awayTeamId: 10, kickoffTimestamp: state.kickoff, windowStart: 900n };
      throw new Error("Unexpected contract read");
    },
    getBlock: async ({ blockNumber }: { blockNumber?: bigint }) => {
      const number = blockNumber ?? state.head;
      if (number < state.prunedBelow) throw new Error("pruned history unavailable");
      return { number, timestamp: number };
    },
    getLogs: async ({ event, args, fromBlock, toBlock }: { event: { name: string }; args: { fixtureId: bigint; seasonId: bigint }; fromBlock: bigint; toBlock: bigint }) => {
      assert.equal(args.fixtureId, 34n, "Never run an unfiltered season-wide scan for one result");
      assert.equal(args.seasonId, 1n);
      if (event.name === "ForfeitRecorded") {
        if (state.failForfeit) throw new Error("forfeit read failed");
        return state.forfeit ? [{ args: { forfeitingTeamId: 2 }, transactionHash: hash }] : [];
      }
      ranges.push([fromBlock, toBlock]);
      assert.ok(toBlock - fromBlock < 200n, "Stay within the public RPC's 200-block limit");
      if (state.failResults) throw new Error("result read failed");
      return fromBlock <= state.at && state.at <= toBlock ? [result] : [];
    },
  } as unknown as PublicClient;
  const reader = new StockFixtureResultReader(client, { predictionPool: address, matchRegistry: address, resultEngine: address });
  return { reader, pool, result, state, ranges, reads };
}

test("reads recorded goals without waiting for the league index or reapplying upgraded scoring", async () => {
  const b = setup();
  const result = await b.reader.get(1n, 34n);
  assert.ok(result);
  assert.equal(result?.homeGoals, 10);
  assert.equal(result.awayGoals, 10);
  assert.equal(result.forfeit, null);
  assert.ok(b.ranges[0][0] > 0n, "Locate the match window instead of scanning from genesis");
});

test("concurrent result requests share one read and final results remain cached", async () => {
  const b = setup();
  const [a, c] = await Promise.all([b.reader.get(1n, 34n), b.reader.get(1n, 34n)]);
  assert.deepEqual(a, c);
  await b.reader.get(1n, 34n);
  assert.equal(b.reads.filter((name) => name === "getPool").length, 1);
});

test("uses the settlement transaction's forfeit event and actual locked score", async () => {
  const b = setup(); b.state.forfeit = true; b.pool.winningOutcome = 2;
  Object.assign(b.result.args, { outcome: 2, homeGoals: 0, awayGoals: 3 });
  const result = await b.reader.get(1n, 34n);
  assert.deepEqual(result?.forfeit, { forfeitingTeamId: 2 });
  assert.deepEqual([result?.homeGoals, result?.awayGoals], [0, 3]);
});

test("voided and unsettled pools never produce a played result", async () => {
  const b = setup(); b.pool.voided = true;
  assert.equal((await b.reader.get(1n, 34n))?.voided, true);
  assert.equal(b.ranges.length, 0);
  const pending = setup(); pending.pool.settled = false;
  assert.equal(await pending.reader.get(1n, 34n), null);
  pending.pool.settled = true;
  assert.ok(await pending.reader.get(1n, 34n));
});

test("bounded lookups resume after successful chunks without losing unusually late settlements", async () => {
  const b = setup(); b.state.at = 3500n;
  assert.equal(await b.reader.get(1n, 34n), null);
  assert.equal(b.ranges.length, 12);
  assert.ok(await b.reader.get(1n, 34n));
  assert.equal(b.ranges[12][0], b.ranges[11][1] + 1n);
});

test("RPC failures do not fabricate results, skip failed chunks or cache an unknown forfeit flag", async () => {
  const b = setup(); b.state.failResults = true;
  await assert.rejects(b.reader.get(1n, 34n), /result read failed/);
  b.state.failResults = false; b.state.failForfeit = true;
  await assert.rejects(b.reader.get(1n, 34n), /forfeit read failed/);
  b.state.failForfeit = false;
  assert.ok(await b.reader.get(1n, 34n));
  assert.equal(b.ranges[0][0], b.ranges[1][0]);
});

test("conflicting events never become a final-score or commentary claim", async () => {
  const b = setup(); b.pool.winningOutcome = 2;
  await assert.rejects(b.reader.get(1n, 34n), /conflicts with settled pool/);
});

test("recent fixtures can be read through an RPC with pruned historical headers", async () => {
  const b = setup();
  Object.assign(b.state, { head: 100000n, kickoff: 99000n, at: 99500n, prunedBelow: 80000n });
  assert.ok(await b.reader.get(1n, 34n));
  assert.ok(b.ranges[0][0] > 98000n);
});


test("list reads use only completed cached results without starting RPC requests", async () => {
  const b = setup();
  assert.equal(b.reader.getCached(1n, 34n), null);
  assert.equal(b.reads.length, 0);
  const result = await b.reader.get(1n, 34n);
  const count = b.reads.length;
  assert.equal(b.reader.getCached(1n, 34n), result);
  assert.equal(b.reader.getCached(2n, 34n), null);
  assert.equal(b.reads.length, count);
});

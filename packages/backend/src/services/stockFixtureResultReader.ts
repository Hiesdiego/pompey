import { parseAbi, parseAbiItem, type Address, type PublicClient } from "viem";
import type { StockFixtureResult } from "../api/stockReadClient.js";

const poolAbi = parseAbi(["function getPool(uint256 seasonId, uint256 fixtureId) view returns ((uint256 totalHome, uint256 totalDraw, uint256 totalAway, uint256 seed, bool settled, bool voided, uint8 winningOutcome))"]);
const fixtureAbi = parseAbi(["function getFixture(uint256 fixtureId) view returns ((uint16 homeTeamId, uint16 awayTeamId, uint8 matchdayIndex, uint64 windowStart, uint64 windowEnd, uint64 kickoffTimestamp, bool kickoffRevealed, bool settled, bool voided, uint64 matchEndTimestamp))"]);
const resultEvent = parseAbiItem("event ResultRecorded(uint256 indexed seasonId, uint256 indexed fixtureId, uint16 homeTeamId, uint16 awayTeamId, uint8 outcome, int16 homeGoals, int16 awayGoals)");
const forfeitEvent = parseAbiItem("event ForfeitRecorded(uint256 indexed seasonId, uint256 indexed fixtureId, uint16 homeTeamId, uint16 awayTeamId, uint16 forfeitingTeamId, uint8 outcome)");
// Verified against the public Base Sepolia endpoint: larger ranges return -32614.
const chunkSize = 200n;
const chunksPerPass = 12;

/** Read a settled fixture's own events, independently of the league history index.
 * Recorded goals are preserved even when the oracle's scoring rules were upgraded. */
export class StockFixtureResultReader {
  private readonly results = new Map<string, StockFixtureResult>();
  private readonly pending = new Map<string, Promise<StockFixtureResult | null>>();
  private readonly cursors = new Map<string, bigint>();
  private readonly timestamps = new Map<bigint, bigint>();

  constructor(private readonly client: PublicClient, private readonly contracts: { predictionPool: Address; matchRegistry: Address; resultEngine: Address }) {}

  getCached(seasonId: bigint, fixtureId: bigint): StockFixtureResult | null {
    return this.results.get(`${seasonId}:${fixtureId}`) ?? null;
  }

  async get(seasonId: bigint, fixtureId: bigint): Promise<StockFixtureResult | null> {
    const key = `${seasonId}:${fixtureId}`;
    const cached = this.results.get(key);
    if (cached) return cached;
    const pending = this.pending.get(key);
    if (pending) return pending;
    const read = this.load(seasonId, fixtureId, key).then((result) => {
      if (result) { this.results.set(key, result); this.cursors.delete(key); }
      return result;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, read);
    return read;
  }

  private async load(seasonId: bigint, fixtureId: bigint, key: string): Promise<StockFixtureResult | null> {
    const pool = await this.client.readContract({ address: this.contracts.predictionPool, abi: poolAbi, functionName: "getPool", args: [seasonId, fixtureId] });
    if (pool.voided) return { fixtureId: String(fixtureId), homeTeamId: -1, awayTeamId: -1, outcome: -1, homeGoals: 0, awayGoals: 0, forfeit: null, voided: true };
    if (!pool.settled) return null;
    const head = await this.client.getBlock({ blockTag: "latest" });
    if (head.number === null) throw new Error("Stock result lookup needs a confirmed block");
    const cursor = this.cursors.get(key);
    let from: bigint;
    if (cursor === undefined) {
      const fixture = await this.client.readContract({ address: this.contracts.matchRegistry, abi: fixtureAbi, functionName: "getFixture", args: [fixtureId] });
      // Results are recorded at/after kickoff. Include the preceding block at the boundary.
      const start = fixture.kickoffTimestamp || fixture.windowStart;
      from = await this.blockAtOrBefore(start, head.number, head.timestamp);
      this.cursors.set(key, from);
    } else from = cursor;
    for (let pass = 0; pass < chunksPerPass && from <= head.number; pass++) {
      const to: bigint = from + chunkSize - 1n < head.number ? from + chunkSize - 1n : head.number;
      const logs = await this.client.getLogs({ address: this.contracts.resultEngine, event: resultEvent, args: { seasonId, fixtureId }, fromBlock: from, toBlock: to, strict: true });
      const recorded = logs[0];
      if (recorded) {
        if (!recorded.blockHash) throw new Error("Stock result event has no confirmed block hash");
        // ForfeitRecorded and ResultRecorded are emitted by the same settlement transaction.
        const forfeits = await this.client.getLogs({ address: this.contracts.resultEngine, event: forfeitEvent, args: { seasonId, fixtureId }, blockHash: recorded.blockHash, strict: true });
        const forfeitingTeamId = forfeits.find((log) => log.transactionHash === recorded.transactionHash)?.args.forfeitingTeamId;
        const a = recorded.args;
        if (a.homeGoals < 0 || a.awayGoals < 0 || a.outcome !== pool.winningOutcome) throw new Error("Stock result event conflicts with settled pool");
        if (forfeitingTeamId !== undefined && forfeitingTeamId !== a.homeTeamId && forfeitingTeamId !== a.awayTeamId) throw new Error("Stock forfeit names a team outside the fixture");
        return { fixtureId: String(fixtureId), homeTeamId: a.homeTeamId, awayTeamId: a.awayTeamId, outcome: a.outcome,
          homeGoals: a.homeGoals, awayGoals: a.awayGoals, forfeit: forfeitingTeamId === undefined ? null : { forfeitingTeamId }, voided: false };
      }
      from = to + 1n;
      // Save after each successful chunk; failures and slow catch-up resume here.
      this.cursors.set(key, from);
    }
    return null;
  }

  private async blockAtOrBefore(timestamp: bigint, latest: bigint, latestTimestamp: bigint): Promise<bigint> {
    this.timestamps.set(latest, latestTimestamp);
    // Start near the match, rather than asking a pruned RPC for genesis-era headers.
    let distance = 4096n;
    let low = latest > distance ? latest - distance : 0n, high = latest;
    while (low > 0n && await this.timestampAt(low) > timestamp) {
      high = low;
      distance *= 2n;
      low = latest > distance ? latest - distance : 0n;
    }
    while (low < high) {
      const mid = (low + high + 1n) / 2n;
      const at = await this.timestampAt(mid);
      if (at <= timestamp) low = mid; else high = mid - 1n;
    }
    return low > 0n ? low - 1n : 0n;
  }

  private async timestampAt(blockNumber: bigint): Promise<bigint> {
    const cached = this.timestamps.get(blockNumber);
    if (cached !== undefined) return cached;
    const timestamp = (await this.client.getBlock({ blockNumber })).timestamp;
    if (this.timestamps.size >= 4096) this.timestamps.delete(this.timestamps.keys().next().value!);
    this.timestamps.set(blockNumber, timestamp);
    return timestamp;
  }
}

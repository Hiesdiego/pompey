import { decodeEventLog, parseAbi, type Address, type PublicClient } from "viem";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "../lib/logger.js";

export interface PerformanceSource { address: Address; league: "crypto" | "stocks" | "memes"; kind: "fixture" | "market" | "clash"; fromBlock: bigint }
const FACTORY_EVENTS = parseAbi([
  "event MarketStaked(uint256 indexed marketId, address indexed user, uint256 outcome, uint256 amount)",
  "event ClashStaked(uint256 indexed clashId, address indexed user, uint256 outcome, uint256 amount)",
  "event MarketResolved(uint256 indexed marketId, uint256 winnerBitmap, uint256 payoutPerShare, address resolver)",
  "event ClashResolved(uint256 indexed clashId, uint256 winnerBitmap, uint256 payoutPerShare, address resolver)",
  "event MarketVoided(uint256 indexed marketId, address voider)",
  "event ClashVoided(uint256 indexed clashId, address voider, string reason)",
  "event Claimed(uint256 indexed marketId, address indexed user, uint256 payout)",
]);
const POOL_EVENTS = parseAbi([
  "event Staked(uint256 indexed seasonId, uint256 indexed fixtureId, address indexed player, uint8 outcome, uint256 amount)",
  "event Settled(uint256 indexed seasonId, uint256 indexed fixtureId, uint8 winningOutcome, uint256 totalPool)",
  "event Claimed(uint256 indexed seasonId, uint256 indexed fixtureId, address indexed player, uint256 payout)",
  "event Refunded(uint256 indexed seasonId, uint256 indexed fixtureId, address indexed player, uint256 amount)",
  "event FixtureVoided(uint256 indexed seasonId, uint256 indexed fixtureId)",
  "event FixtureVoided(uint256 indexed seasonId, uint256 indexed fixtureId, uint256 seedToTreasury)",
  "event VoidClaimed(uint256 indexed seasonId, uint256 indexed fixtureId, address indexed player, uint256 refund)",
]);
const TOTALS_ABI = parseAbi(["function outcomeTotals(uint256,uint256) view returns (uint256)"]);
const SETTLEMENT_ABI = parseAbi(["function marketSettlement(uint256) view returns (uint256 seedAmount,uint256 totalStaked,uint8 state,uint256 winnerBitmap,uint256 payoutPerShare)"]);
const CLASH_SETTLEMENT_ABI = parseAbi(["function clashSettlement(uint256) view returns (uint256 seedAmount,uint256 totalStaked,uint8 state,uint256 winnerBitmap,uint256 payoutPerShare,uint256,uint256,uint256,uint256)"]);
const CRYPTO_POOL_ABI = parseAbi(["function pools(uint256) view returns (uint256 totalHome,uint256 totalDraw,uint256 totalAway,uint256 seed,bool settled,uint8 winningOutcome,bool voided)"]);
const STOCK_POOL_ABI = parseAbi(["function pools(uint256) view returns (uint256 totalHome,uint256 totalDraw,uint256 totalAway,uint256 seed,bool settled,bool voided,uint8 winningOutcome)"]);

/** Bounded, restartable event ledger. Failed writes never advance a watermark. */
export class PerformanceIndexer {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  constructor(private db: SupabaseClient | null, private client: PublicClient, private chainId: number, private sources: PerformanceSource[]) {}
  start() {
    if (!this.db || !this.sources.length) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), 15_000);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  async tick() {
    if (!this.db || this.busy) return;
    this.busy = true;
    try {
      const latest = await this.client.getBlockNumber();
      const target = latest > 5n ? latest - 5n : 0n;
      for (const source of this.sources) {
        try { await this.scan(source, target); }
        catch (error) { logger.warn("[performance] index pass failed", { source: source.address, error: String(error) }); }
      }
    } catch (error) { logger.warn("[performance] chain unavailable", { error: String(error) }); } finally { this.busy = false; }
  }
  private async scan(source: PerformanceSource, target: bigint) {
    const address = source.address.toLowerCase();
    const { data, error } = await this.db!.from("performance_watermarks").select("last_block").eq("chain_id", this.chainId).eq("contract_address", address).maybeSingle();
    if (error) throw error;
    let from = data ? BigInt(data.last_block) + 1n : source.fromBlock;
    // At most 4 bounded log reads per source per pass, even during backfill.
    for (let pass = 0; pass < 4 && from <= target; pass++) {
      const to = from + 899n < target ? from + 899n : target;
      const logs = await this.client.getLogs({ address: source.address, fromBlock: from, toBlock: to });
      for (const log of logs) {
        let decoded;
        try { decoded = decodeEventLog({ abi: source.kind === "fixture" ? POOL_EVENTS : FACTORY_EVENTS, data: log.data, topics: log.topics, strict: false }); } catch { continue; }
        const args = decoded.args as Record<string, unknown>;
        const id = String(args.marketId ?? args.clashId ?? args.fixtureId);
        const season = String(args.seasonId ?? "0");
        const event = decoded.eventName;
        const timestamp = new Date(Number((await this.client.getBlock({ blockNumber: log.blockNumber! })).timestamp) * 1000).toISOString();
        const identity = { chain_id: this.chainId, contract_address: address, season_id: season, market_id: id };
        const save = async (table: string, row: object, onConflict: string) => {
          const { error: writeError } = await this.db!.from(table).upsert(row, { onConflict });
          if (writeError) throw writeError;
        };
        if (event.endsWith("Staked") || event === "Staked") {
          await save("performance_stakes", { ...identity, tx_hash: log.transactionHash, log_index: log.logIndex, league: source.league, kind: source.kind,
            wallet: String(args.user ?? args.player).toLowerCase(), outcome: Number(args.outcome), amount_tick: String(args.amount), created_at: timestamp }, "chain_id,tx_hash,log_index");
        } else if (event === "Claimed" || event === "Refunded" || event === "VoidClaimed") {
          await save("performance_claims", { ...identity, wallet: String(args.user ?? args.player).toLowerCase(), payout_tick: String(args.payout ?? args.amount ?? args.refund), claimed_at: timestamp }, "chain_id,contract_address,season_id,market_id,wallet");
        } else if (event.endsWith("Resolved") || event === "Settled" || event.includes("Voided")) {
          const voided = event.includes("Voided");
          let gross = 0n, winning = 0n, bitmap = BigInt(String(args.winnerBitmap ?? 0)), perShare: string | null = args.payoutPerShare === undefined ? null : String(args.payoutPerShare);
          if (!voided && source.kind === "fixture") {
            const pool = await this.client.readContract({ address: source.address, abi: source.league === "stocks" ? STOCK_POOL_ABI : CRYPTO_POOL_ABI, functionName: "pools", args: [BigInt(season) * 1_000_000n + BigInt(id)], blockNumber: log.blockNumber! });
            bitmap = 1n << BigInt(String(args.winningOutcome));
            const values = [pool[0], pool[1], pool[2]];
            gross = values.reduce((sum, n) => sum + n, pool[3]);
            winning = values[Number(args.winningOutcome)] ?? 0n;
          } else if (!voided) {
            // Trailing stock finalPrice is deliberately ignored; the first five fields match.
            const info = source.kind === "clash"
              ? await this.client.readContract({ address: source.address, abi: CLASH_SETTLEMENT_ABI, functionName: "clashSettlement", args: [BigInt(id)], blockNumber: log.blockNumber! })
              : await this.client.readContract({ address: source.address, abi: SETTLEMENT_ABI, functionName: "marketSettlement", args: [BigInt(id)], blockNumber: log.blockNumber! });
            gross = info[0] + info[1];
            for (let index = 0; index < 256; index++) if ((bitmap & (1n << BigInt(index))) !== 0n) winning += await this.client.readContract({ address: source.address, abi: TOTALS_ABI, functionName: "outcomeTotals", args: [BigInt(id), BigInt(index)], blockNumber: log.blockNumber! });
          }
          await save("performance_results", { ...identity, state: voided ? "voided" : "resolved", winner_bitmap: bitmap.toString(), payout_per_share: perShare, gross_pool: gross.toString(), winning_total: winning.toString(), resolved_at: timestamp }, "chain_id,contract_address,season_id,market_id");
        }
      }
      const { error: watermarkError } = await this.db!.from("performance_watermarks").upsert({ chain_id: this.chainId, contract_address: address, last_block: to.toString(), target_block: target.toString(), updated_at: new Date().toISOString() }, { onConflict: "chain_id,contract_address" });
      if (watermarkError) throw watermarkError;
      from = to + 1n;
    }
  }
}

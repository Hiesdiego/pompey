/** Automated, identified TICKR house participants on Base Sepolia. */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decodeEventLog, decodeAbiParameters, decodeFunctionData, encodeFunctionData, encodeAbiParameters, parseAbiParameters, type Abi, type AbiFunction, type PublicClient } from "viem";
import { config } from "../config.js";
import { stockConfig, stockConfigured } from "../stockConfig.js";
import { stockMarketConfig, stockMarketConfigured } from "../stockMarketConfig.js";
import { arenaConfig, arenaConfigured } from "../arenaConfig.js";
import {
  activeBotLimit,
  houseBotConfig,
  type HouseBotWalletConfig,
} from "../houseBotConfig.js";
import { logger } from "../lib/logger.js";
import { runLoop, type LoopHandle } from "../lib/loop.js";
import { tickrChain } from "../lib/rpc.js";
import { scaledToPrice } from "../lib/priceMath.js";
import type { ChainCache, MarketSummary } from "./chainCache.js";
import type { PriceFeed } from "./priceFeed.js";
import { HouseBotPrivy, type PrivySendResult } from "./houseBotPrivy.js";
import { createHouseBotPublicClient } from "./houseBotRpc.js";
import { HouseBotStore } from "./houseBotStore.js";
import { HouseBotSessions, createBotSessionDriver, type BotSessionState } from "./houseBotSessions.js";
import { botActivitySummary, recordBotTask, pruneBotActivity, type BotActivityState } from "./houseBotActivity.js";
import { HouseBotProfiles } from "./houseBotProfiles.js";
import {
  hasStakeOpportunity,
  rotateCreations,
  houseDayKey,
  nextActionDelayMs,
  planCreations,
  planFills,
  targetKey,
  type CreationCandidate,
  type FillCandidate,
  type HouseSurface,
  type PlannedFill,
} from "./houseBotPlanner.js";

import { externalCreationCandidates, STOCK_CREATION_ABI, CLASH_CREATION_ABI, CLASH_CREATED_EVENT_ABI, MAX_TARGET_TIME } from "./houseBotCreation.js";
import type { StockListEntry } from "./stockListService.js";
import type { ArenaRegistryEntry } from "./arenaRegistryService.js";

// ---------------------------------------------------------------------------
// Minimal ABIs: only what the bots call.
// ---------------------------------------------------------------------------

const ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

/** Fixture pool writes + crypto getPool. PredictionPool.getPool tuple
 *  order: totals, seed, settled, winningOutcome, voided. The stock
 *  pool's stake/claim/getStake encodings are byte-identical, so writes
 *  for both stacks use this ABI; only getPool decoding differs (see
 *  STOCK_POOL_READ_ABI). */
const FIXTURE_POOL_WRITE_ABI = [
  {
    type: "function",
    name: "stake",
    stateMutability: "nonpayable",
    inputs: [
      { name: "seasonId", type: "uint256" },
      { name: "fixtureId", type: "uint256" },
      { name: "outcome", type: "uint8" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [
      { name: "seasonId", type: "uint256" },
      { name: "fixtureId", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "claimVoid",
    stateMutability: "nonpayable",
    inputs: [
      { name: "seasonId", type: "uint256" },
      { name: "fixtureId", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

const CRYPTO_POOL_READ_ABI = [
  {
    type: "function",
    name: "getPool",
    stateMutability: "view",
    inputs: [
      { name: "seasonId", type: "uint256" },
      { name: "fixtureId", type: "uint256" },
    ],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "totalHome", type: "uint256" },
          { name: "totalDraw", type: "uint256" },
          { name: "totalAway", type: "uint256" },
          { name: "seed", type: "uint256" },
          { name: "settled", type: "bool" },
          { name: "winningOutcome", type: "uint8" },
          { name: "voided", type: "bool" },
        ],
      },
    ],
  },
] as const;

/** StockPredictionPool.getPool: voided BEFORE winningOutcome. */
const STOCK_POOL_READ_ABI = [
  {
    type: "function",
    name: "getPool",
    stateMutability: "view",
    inputs: [
      { name: "seasonId", type: "uint256" },
      { name: "fixtureId", type: "uint256" },
    ],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "totalHome", type: "uint256" },
          { name: "totalDraw", type: "uint256" },
          { name: "totalAway", type: "uint256" },
          { name: "seed", type: "uint256" },
          { name: "settled", type: "bool" },
          { name: "voided", type: "bool" },
          { name: "winningOutcome", type: "uint8" },
        ],
      },
    ],
  },
] as const;

export const REGISTRY_READ_ABI = [
  {
    type: "function",
    name: "fixtureCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "isBettingOpen",
    stateMutability: "view",
    inputs: [{ name: "fixtureId", type: "uint256" }],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "seasonStartTimestamp",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint64" }],
  },
  {
    type: "function",
    name: "matchdayIntervalSeconds",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint64" }],
  },
  {
    type: "function",
    name: "matchdaysGenerated",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint8" }],
  },
  {
    type: "function",
    name: "getFixture",
    stateMutability: "view",
    inputs: [{ name: "fixtureId", type: "uint256" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "homeTeamId", type: "uint16" },
          { name: "awayTeamId", type: "uint16" },
          { name: "matchdayIndex", type: "uint8" },
          { name: "windowStart", type: "uint64" },
          { name: "windowEnd", type: "uint64" },
          { name: "kickoffTimestamp", type: "uint64" },
          { name: "kickoffRevealed", type: "bool" },
          { name: "settled", type: "bool" },
          { name: "matchEndTimestamp", type: "uint64" },
          { name: "voided", type: "bool" },
        ],
      },
    ],
  },
] as const;

const MARKET_FACTORY_ABI = [
  {
    type: "function",
    name: "marketCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "marketInfo",
    stateMutability: "view",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [
      { name: "templateId", type: "uint8" },
      { name: "creator", type: "address" },
      { name: "creatorName", type: "string" },
      { name: "createdAt", type: "uint64" },
      { name: "bettingCloseTime", type: "uint64" },
      { name: "endTime", type: "uint64" },
      { name: "voidAfter", type: "uint64" },
      { name: "params", type: "bytes" },
      { name: "outcomeCount", type: "uint8" },
    ],
  },
  {
    type: "function",
    name: "marketSettlement",
    stateMutability: "view",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [
      { name: "seedAmount", type: "uint256" },
      { name: "totalStaked", type: "uint256" },
      { name: "state", type: "uint8" },
      { name: "winnerBitmap", type: "uint256" },
      { name: "payoutPerShare", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "outcomeTotals",
    stateMutability: "view",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint256" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "stake",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint256" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "createMarket",
    stateMutability: "nonpayable",
    inputs: [
      { name: "templateId", type: "uint8" },
      { name: "params", type: "bytes" },
      { name: "creatorName", type: "string" },
    ],
    outputs: [{ name: "marketId", type: "uint256" }],
  },
  {
    type: "function",
    name: "activeMarket",
    stateMutability: "view",
    inputs: [
      { name: "templateId", type: "uint8" },
      { name: "params", type: "bytes" },
    ],
    outputs: [
      { name: "exists", type: "bool" },
      { name: "marketId", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "createdMarket",
    stateMutability: "view",
    inputs: [
      { name: "templateId", type: "uint8" },
      { name: "params", type: "bytes" },
    ],
    outputs: [
      { name: "created", type: "bool" },
      { name: "marketId", type: "uint256" },
    ],
  },
] as const;

const STOCK_MARKET_FACTORY_ABI = [
  {
    type: "function",
    name: "marketCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "marketInfo",
    stateMutability: "view",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [
      { name: "token", type: "address" },
      { name: "symbol", type: "string" },
      { name: "direction", type: "uint8" },
      { name: "targetPrice", type: "uint256" },
      { name: "creator", type: "address" },
      { name: "creatorName", type: "string" },
      { name: "createdAt", type: "uint64" },
      { name: "bettingCloseTime", type: "uint64" },
      { name: "endTime", type: "uint64" },
      { name: "voidAfter", type: "uint64" },
      { name: "outcomeCount", type: "uint8" },
    ],
  },
  {
    type: "function",
    name: "marketSettlement",
    stateMutability: "view",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [
      { name: "seedAmount", type: "uint256" },
      { name: "totalStaked", type: "uint256" },
      { name: "state", type: "uint8" },
      { name: "winnerBitmap", type: "uint256" },
      { name: "payoutPerShare", type: "uint256" },
      { name: "finalPrice", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "outcomeTotals",
    stateMutability: "view",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint256" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "stake",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint256" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [],
  },
] as const;

const CLASH_FACTORY_ABI = [
  {
    type: "function",
    name: "clashCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "clashInfo",
    stateMutability: "view",
    inputs: [{ name: "clashId", type: "uint256" }],
    outputs: [
      { name: "memeToken", type: "address" },
      { name: "memeSymbol", type: "string" },
      { name: "opponentKind", type: "uint8" },
      { name: "opponentToken", type: "address" },
      { name: "opponentSymbol", type: "string" },
      { name: "creator", type: "address" },
      { name: "creatorName", type: "string" },
      { name: "createdAt", type: "uint64" },
      { name: "windowStart", type: "uint64" },
      { name: "windowEnd", type: "uint64" },
      { name: "cupTie", type: "bool" },
      { name: "outcomeCount", type: "uint8" },
    ],
  },
  {
    type: "function",
    name: "clashSettlement",
    stateMutability: "view",
    inputs: [{ name: "clashId", type: "uint256" }],
    outputs: [
      { name: "seedAmount", type: "uint256" },
      { name: "totalStaked", type: "uint256" },
      { name: "state", type: "uint8" },
      { name: "winnerBitmap", type: "uint256" },
      { name: "payoutPerShare", type: "uint256" },
      { name: "memeStartPrice", type: "uint256" },
      { name: "memeEndPrice", type: "uint256" },
      { name: "oppStartPrice", type: "uint256" },
      { name: "oppEndPrice", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "outcomeTotals",
    stateMutability: "view",
    inputs: [
      { name: "clashId", type: "uint256" },
      { name: "outcome", type: "uint256" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "stake",
    stateMutability: "nonpayable",
    inputs: [
      { name: "clashId", type: "uint256" },
      { name: "outcome", type: "uint256" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [{ name: "clashId", type: "uint256" }],
    outputs: [],
  },
] as const;

/** MarketFactory.CREATION_SEED, verified in MarketFactory.sol. */
const CREATION_SEED_WEI = 250n * 10n ** 18n;

// ---------------------------------------------------------------------------
// Small building blocks (mirroring the snapshot submitter's patterns).
// ---------------------------------------------------------------------------

/** Serialized send queue: one per bot wallet, so a wallet's sends stay
 *  ordered and its pacing/cap bookkeeping stays coherent. Privy owns
 *  the nonce; the queue only serializes this process's requests. */
class TxQueue {
  private tail: Promise<unknown> = Promise.resolve();

  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const TICK_WEI = 10n ** 18n;
const MAX_UINT256 = 2n ** 256n - 1n;
/** Do not stake into a clash in its final 2 minutes before windowStart:
 *  the stake would race the close and likely burn gas on a revert. */
const CLASH_CLOSE_BUFFER_MS = 120_000;
/** Claims are checked at most this many records per pass, and executed
 *  at most this many per pass (gas-bounded, like the keepers). The
 *  budget is shared between stake claims and creation seed recovery. */
const CLAIM_CHECKS_PER_PASS = 20;
const CLAIMS_PER_PASS = 3;
/** Matchday schedule reads (season start, interval, count) are cached
 *  in-process for this long; they change at most once a season. */
const SCHEDULE_CACHE_MS = 10 * 60_000;
/** Multicall chunk size for the batched balance/allowance refresh. */

interface BotWallet {
  cfg: HouseBotWalletConfig;
  address: `0x${string}`;
  queue: TxQueue;
  tickBalanceWei: bigint;
  ethBalanceWei: bigint;
  /** Gas dormancy: true while the ETH balance is under the floor.
   *  Mirrors the registry entry in the state file. */
  dormant: boolean;
}

type StakeStatus = "open" | "claimed" | "lost" | "refunded";

interface StakeRecord {
  key: string;
  surface: HouseSurface;
  /** Pool or factory contract the stake went to (claims go back there). */
  contract: `0x${string}`;
  /** Fixtures only: the season the pool keys on. */
  seasonId: string | null;
  targetId: string;
  outcome: number;
  bot: `0x${string}`;
  amountWei: string;
  at: number;
  status: StakeStatus;
  txHash?: string;
}

type CreationStatus = "open" | "resolved" | "seed-recovered" | "seed-unrecoverable";

interface CreationRecord {
  surface?: "crypto-market" | "stock-market" | "clash";
  key: string;
  factory: `0x${string}`;
  templateId: number;
  params: `0x${string}`;
  /** Canonical id from the factory duplicate lookup, never a guessed count. */
  expectedMarketId: string;
  bot: `0x${string}`;
  seedWei: string;
  at: number;
  txHash: string;
  status: CreationStatus;
}

/** Operations registry entry persisted in the state file: everything
 *  needed to fund, cap, pause and activate each bot. Operations only. */
interface BotRegistryEntry {
  walletId: string;
  address: `0x${string}`;
  username: string;
  favouriteTeamId: number;
  bio: string;
  dormant: boolean;
  dormantSince: number | null;
}

interface HouseState {
  auth?: BotSessionState;
  activity?: BotActivityState;
  scanCursors?: Record<string, string>;
  scanTurn?: number;
  lastCreationCheckAt?: number;
  lastCreationGroup?: string;
  fillGroupTurns?: Record<string, number>;
  firstOpenCryptoFixture?: { season: string; id: string };
  version: 2;
  bots: BotRegistryEntry[];
  fillsByDay: Record<string, Record<string, number>>;
  stakeAttemptsByDay?: Record<string, Record<string, Record<string, number>>>;
  lastStakeAttemptByKey?: Record<string, number>;
  spentByDay: Record<string, string>;
  /** Action counts (stakes + creations; attempts included). */
  actionsByDay: Record<string, number>;
  actionsByBotDay: Record<string, Record<string, number>>;
  creationsByDay: Record<string, number>;
  creationsByBotDay: Record<string, Record<string, number>>;
  /** Creation attempts per candidate key per day ("day:key" -> count). */
  creationAttempts: Record<string, number>;
  stakes: StakeRecord[];
  creations: CreationRecord[];
  pending?: { bot: `0x${string}`; hash?: `0x${string}`; to: `0x${string}`; data: `0x${string}`; requestId: string; requestedAt: number };
}

/** Where a candidate's stake/claim calls go. Kept per pass, keyed by
 *  the candidate key, so PlannedFill stays chain-free. */
interface TargetRoute {
  contract: `0x${string}`;
  seasonId: bigint | null;
}

interface PoolView {
  totalHome: bigint;
  totalDraw: bigint;
  totalAway: bigint;
  settled: boolean;
  voided: boolean;
  winningOutcome: number;
}

interface SettlementView {
  state: number;
  winnerBitmap: bigint;
}

interface FixtureView {
  kickoffTimestamp: bigint;
  settled: boolean;
}

interface ScanGroup {
  candidates: FillCandidate[];
  routes: Map<string, TargetRoute>;
  /** Crypto fixtures only: the earliest fixture id that is not
   *  settled or voided, used to bound the SPREAD candidate reads. */
  firstOpenFixtureId?: bigint;
}

interface ScheduleInfo {
  seasonStartSec: bigint;
  intervalSec: bigint;
  matchdaysGenerated: number;
  at: number;
}

export interface HouseBotDeps {
  creationData?: () => { stocks: StockListEntry[]; memes: ArenaRegistryEntry[] };
  publicClient?: PublicClient;
  db: SupabaseClient | null;
  chainCache: ChainCache | null;
  priceFeed: PriceFeed | null;
}

export class HouseBotService {
  private readonly sessionGate: HouseBotSessions;
  private readonly publicClient: PublicClient;
  private readonly privy: HouseBotPrivy;
  private readonly profiles: HouseBotProfiles;
  private readonly chainCache: ChainCache | null;
  private readonly priceFeed: PriceFeed | null;
  private readonly creationData?: HouseBotDeps["creationData"];
  private readonly bots: BotWallet[] = [];
  private readonly statePath: string;
  private readonly store: HouseBotStore | null;
  private lastPassAt = 0;
  private storeInitialized = false;
  private lastConfirmedReceipt: { hash: `0x${string}`; logs: { address: string; data: `0x${string}`; topics: `0x${string}`[] }[] } | null = null;
  private lastPassError: string | null = null;
  private state: HouseState = {
    version: 2,
    bots: [],
    fillsByDay: {},
    spentByDay: {},
    actionsByDay: {},
    actionsByBotDay: {},
    creationsByDay: {},
    creationsByBotDay: {},
    creationAttempts: {},
    stakes: [],
    creations: [],
  };
  private stateDirty = false;
  /** Targets known settled/resolved/voided this process lifetime:
   *  their state never reverts, so scans skip the reads. */
  private readonly terminalTargets = new Set<string>();
  /** Confirmed unlimited allowances; loaded only when a selected bot needs one. */
  private allowanceCache = new Map<string, bigint>();
  private scheduleCache: ScheduleInfo | null = null;
  private loop: LoopHandle | null = null;
  private lastBalanceRefreshAt = 0;
  private lastRpcAt = 0;
  private rpcTail: Promise<void> = Promise.resolve();
  private readonly claimCheckedAt = new WeakMap<StakeRecord, number>();

  constructor(deps: HouseBotDeps) {
    if (houseBotConfig.stateStorage === "supabase" && !deps.db) throw new Error("Durable house bot storage requires Supabase");
    this.store = houseBotConfig.stateStorage === "supabase" ? new HouseBotStore(deps.db!, houseBotConfig.fleetId) : null;
    this.sessionGate = new HouseBotSessions(houseBotConfig.privy.appId, houseBotConfig.sessionOrigin,
      createBotSessionDriver({ ...houseBotConfig.privy, origin: houseBotConfig.sessionOrigin, requestGapMs: houseBotConfig.sessionRequestGapMs }),
      Date.now, houseBotConfig.privy.authorizationPrivateKey);
    this.publicClient = deps.publicClient ?? createHouseBotPublicClient(config.baseSepoliaRpcUrl, config.fallbackRpcUrls);
    this.chainCache = deps.chainCache;
    this.priceFeed = deps.priceFeed;
    this.creationData = deps.creationData;
    this.privy = new HouseBotPrivy({
      appId: houseBotConfig.privy.appId,
      appSecret: houseBotConfig.privy.appSecret,
      authorizationPrivateKey: houseBotConfig.privy.authorizationPrivateKey,
      chainId: tickrChain().id,
      sponsorGas: houseBotConfig.sponsorGas,
    });
    this.profiles = new HouseBotProfiles(deps.db, config.seasonId);
    for (const cfg of houseBotConfig.wallets) {
      this.bots.push({
        cfg,
        address: cfg.address,
        queue: new TxQueue(),
        tickBalanceWei: 0n,
        ethBalanceWei: 0n,
        dormant: false,
      });
    }
    this.statePath =
      houseBotConfig.statePath !== ""
        ? houseBotConfig.statePath
        : resolve(dirname(fileURLToPath(import.meta.url)), "../../data/house-bots-state.json");
    this.loadState();
    this.syncRegistry();
    // The boot log carries the operations registry: the addresses to
    // fund, cap and activate. It is a management list for the
    // operator, printed so a deploy can be eyeballed against the
    // setup script's output.
    logger.info("[HouseBots] initialized", {
      bots: this.bots.map((b) => b.address),
      registeredBots: this.bots.length,
      activeBots: activeBotLimit(),
      tickSeconds: houseBotConfig.tickSeconds,
      stakeBandTick: [houseBotConfig.minStakeTick, houseBotConfig.maxStakeTick],
      stakeStrategy: {
        repeatStakes: houseBotConfig.allowRepeatStakes,
        favouriteWeightPercent: houseBotConfig.favouriteWeightPercent,
        targetCooldownSeconds: houseBotConfig.targetCooldownSeconds,
        maxAttemptsPerTargetPerDay: houseBotConfig.maxFillsPerTargetPerDay,
        maxAttemptsPerBotPerTargetPerDay: houseBotConfig.maxStakesPerBotPerTargetPerDay,
      },
      maxActionsPerPass: houseBotConfig.maxActionsPerPass,
      maxActionsPerBotPerDay: houseBotConfig.maxActionsPerBotPerDay,
      maxActionsPerDay: houseBotConfig.maxActionsPerDay,
      dailyBudgetTick: houseBotConfig.dailyBudgetTick,
      creations: houseBotConfig.creations,
      sponsorGas: houseBotConfig.sponsorGas,
      surfaces: houseBotConfig.surfaces,
      claimsEnabled: houseBotConfig.claimsEnabled,
      statePath: this.statePath,
    });
  }

  status() {
    const day = houseDayKey(Date.now());
    return { running: this.loop !== null, storage: houseBotConfig.stateStorage, leased: this.store?.leased ?? null,
      activeBots: activeBotLimit(), eligibleBots: this.activeBots().filter(bot => this.botEligible(day, bot, 10n * TICK_WEI)).length,
      lastPassAt: this.lastPassAt || null, lastPassError: this.lastPassError,
      actionsToday: this.state.actionsByDay[day] ?? 0, creationAttemptsToday: this.state.creationsByDay[day] ?? 0,
      confirmedCreationsToday: this.state.creations.filter(c => houseDayKey(c.at) === day).length,
      activity: botActivitySummary(this.state.activity),
      sessions: { required: houseBotConfig.requireSession,
        originConfigured: Boolean(houseBotConfig.sessionOrigin),
        registeredBots: this.activeBots().filter(b => Boolean(b.cfg.privyUserId)).length,
        recordedUnexpired: this.activeBots().filter(b => {
          const session = this.state.auth?.sessions[b.cfg.walletId];
          return Boolean(session && session.userId === b.cfg.privyUserId && session.origin === houseBotConfig.sessionOrigin && session.expiration * 1000 > Date.now() + 60_000);
        }).length,
        cooldownUntil: this.state.auth?.cooldownUntil ?? null,
        retryingBots: Object.values(this.state.auth?.retryAfter ?? {}).filter(at => at > Date.now()).length },
      lastCreatedAt: this.state.creations.at(-1)?.at ?? null, pendingTransaction: Boolean(this.state.pending) };
  }

  /** The bot wallet addresses (operations registry). */
  get addresses(): `0x${string}`[] {
    return this.bots.map((b) => b.address);
  }

  /** Bots allowed to act under phased activation, in registry order. */
  private activeBots(): BotWallet[] {
    return this.bots.slice(0, activeBotLimit());
  }

  start(): void {
    if (this.loop) return;
    if (houseBotConfig.profilesEnabled) {
      // Fire and forget: profile claiming must never block the loop,
      // and HouseBotProfiles.syncAll swallows its own errors.
      void this.profiles.syncAll(houseBotConfig.wallets);
    }
    this.loop = runLoop("house-bots", houseBotConfig.tickSeconds * 1000, async () => {
      try {
        if (this.store && (!this.store.leased || !this.storeInitialized)) {
          const loaded = await this.store.acquire() as HouseState;
          if (!loaded || loaded.version !== 2 || !Array.isArray(loaded.stakes) || !Array.isArray(loaded.creations) || !Array.isArray(loaded.bots)) throw new Error("Invalid durable bot journal");
          this.storeInitialized = true;
          this.state = loaded;
          this.syncRegistry();
          this.lastBalanceRefreshAt = 0;
        }
        await this.pass();
        this.lastPassAt = Date.now();
        this.lastPassError = null;
      } catch (error) {
        this.lastPassError = error instanceof Error ? error.message.replace(/https?:\/\/[^\s]+/g, "[redacted]").slice(0, 200) : "Worker pass failed";
        throw new Error(this.lastPassError);
      }
    }, {
      immediate: true,
    });
    logger.info("[HouseBots] started", {
      registeredBots: this.bots.length,
      activeBots: activeBotLimit(),
    });
  }

  async stop(): Promise<void> {
    this.loop?.stop();
    this.loop = null;
    try { await this.saveState(); }
    finally { await this.store?.release(); }
    logger.info("[HouseBots] stopped");
  }

  // -------------------------------------------------------------- state file

  private loadState(): void {
      if (!existsSync(this.statePath)) return;
      const parsed = JSON.parse(readFileSync(this.statePath, "utf8")) as HouseState;
      if (parsed && parsed.version === 2 && Array.isArray(parsed.stakes) && Array.isArray(parsed.creations) && Array.isArray(parsed.bots)) {
        this.state = parsed;
      } else throw new Error("Invalid house bot state; refusing to reset budgets or claim history");
  }

  private async saveState(): Promise<void> {
    if (!this.stateDirty) return;
    try {
      if (this.store) await this.store.save(this.state);
      mkdirSync(dirname(this.statePath), { recursive: true });
      const tmp = `${this.statePath}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.state));
      renameSync(tmp, this.statePath);
      this.stateDirty = false;
    } catch (err) {
      logger.error("[HouseBots] state save failed", { error: String(err) });
      throw err;
    }
  }

  /** The state file's registry mirrors the configured wallets (the
   *  .env registry is the source of truth for identity; the state
   *  copy carries the runtime dormancy flags). */
  private syncRegistry(): void {
    const previous = new Map(this.state.bots.map((b) => [b.address, b]));
    const next: BotRegistryEntry[] = houseBotConfig.wallets.map((w) => {
      const old = previous.get(w.address);
      return {
        walletId: w.walletId,
        address: w.address,
        username: w.username,
        favouriteTeamId: w.favouriteTeamId,
        bio: w.bio,
        dormant: old?.dormant ?? false,
        dormantSince: old?.dormantSince ?? null,
      };
    });
    for (const bot of this.bots) {
      const entry = next.find((e) => e.address === bot.address);
      if (entry) bot.dormant = entry.dormant;
    }
    if (JSON.stringify(next) !== JSON.stringify(this.state.bots)) {
      this.state.bots = next;
      this.stateDirty = true;
    }
  }

  private setDormant(bot: BotWallet, dormant: boolean): void {
    if (bot.dormant === dormant) return;
    bot.dormant = dormant;
    const entry = this.state.bots.find((e) => e.address === bot.address);
    if (entry) {
      entry.dormant = dormant;
      entry.dormantSince = dormant ? Date.now() : null;
    }
    this.stateDirty = true;
    if (dormant) {
      logger.warn("[HouseBots] bot laying low: ETH balance below the gas floor", {
        bot: bot.address,
        username: bot.cfg.username,
        ethBalanceWei: bot.ethBalanceWei.toString(),
        minGasWei: houseBotConfig.minGasWei.toString(),
      });
    } else {
      logger.info("[HouseBots] bot back from dormancy: gas topped up", {
        bot: bot.address,
        username: bot.cfg.username,
      });
    }
  }

  private pruneState(nowMs: number): void {
    const today = houseDayKey(nowMs);
    const yesterday = houseDayKey(nowMs - 86_400_000);
    const keepDay = (day: string) => day === today || day === yesterday;
    for (const map of [
      this.state.fillsByDay,
      this.state.stakeAttemptsByDay ?? {},
      this.state.spentByDay,
      this.state.actionsByDay,
      this.state.actionsByBotDay,
      this.state.creationsByDay,
      this.state.creationsByBotDay,
    ]) {
      for (const day of Object.keys(map)) {
        if (!keepDay(day)) {
          delete (map as Record<string, unknown>)[day];
          this.stateDirty = true;
        }
      }
    }
    for (const key of Object.keys(this.state.creationAttempts)) {
      const day = key.slice(0, 10);
      if (!keepDay(day)) {
        delete this.state.creationAttempts[key];
        this.stateDirty = true;
      }
    }
    for (const [key, at] of Object.entries(this.state.lastStakeAttemptByKey ?? {})) {
      if (nowMs - at > Math.max(7 * 86400000, houseBotConfig.targetCooldownSeconds * 1000)) {
        delete this.state.lastStakeAttemptByKey![key];
        this.stateDirty = true;
      }
    }
    const cutoff = nowMs - 14 * 86_400_000;
    const beforeStakes = this.state.stakes.length;
    this.state.stakes = this.state.stakes.filter((s) => s.status === "open" || s.at >= cutoff);
    if (this.state.stakes.length !== beforeStakes) this.stateDirty = true;
    const beforeCreations = this.state.creations.length;
    this.state.creations = this.state.creations.filter(
      (c) => c.status === "open" || c.at >= cutoff
    );
    if (this.state.creations.length !== beforeCreations) this.stateDirty = true;
  }

  // -------------------------------------------------------------- read helper

  /** Loosely-typed readContract: the five surfaces expose near-identical
   *  views with different tuple shapes, so results are cast to the
   *  caller's local view interface. A failed read is a skipped target
   *  this pass, never a crash. */
  private async read<T>(
    label: string,
    params: {
      address: `0x${string}`;
      abi: readonly unknown[];
      functionName: string;
      args?: readonly unknown[];
    }
  ): Promise<T | null> {
    try {
      const value = await this.pacedRequest(() => this.publicClient.readContract(params as never));
      const fn = (params.abi as AbiFunction[]).find((entry) => entry.type === "function" && entry.name === params.functionName);
      if (fn && fn.outputs.length > 1 && Array.isArray(value)) {
        return Object.fromEntries(fn.outputs.map((output, index) => [output.name, value[index]])) as T;
      }
      return value as T;
    } catch (err) {
      logger.warn("[HouseBots] read failed, skipping target", { label, error: err instanceof Error ? err.name : "RPC read failed" });
      return null;
    }
  }

  private async pacedRequest<T>(request: () => Promise<T>): Promise<T> {
    const previous = this.rpcTail ?? Promise.resolve();
    let release!: () => void;
    this.rpcTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try {
      const gap = houseBotConfig.rpcGapMs - (Date.now() - (this.lastRpcAt ?? 0));
      if (gap > 0) await sleep(gap);
      this.lastRpcAt = Date.now();
      return await request();
    } finally { release(); }
  }

  private scanIds(key: string, count: bigint, recentFirst = false): bigint[] {
    if (count === 0n) return [];
    const cursors = (this.state.scanCursors ??= {});
    const size = BigInt(Math.min(houseBotConfig.scanPageSize, 100));
    const recentSize = recentFirst && count > size ? (size * 3n) / 4n : 0n;
    const rollingSize = size - recentSize;
    const start = BigInt(cursors[key] ?? (count > size ? count - size : 0n).toString()) % count;
    const ids: bigint[] = [];
    // Revisit the newest clashes every pass; keep bounded backfill for older ones.
    for (let id = count - recentSize; id < count; id++) ids.push(id);
    for (let offset = 0n; offset < count && BigInt(ids.length) < size; offset++) {
      const id = (start + offset) % count;
      if (!ids.includes(id)) ids.push(id);
    }
    cursors[key] = ((start + rollingSize) % count).toString();
    this.stateDirty = true;
    return ids;
  }

  private async batchRead(calls: { address: `0x${string}`; abi: readonly unknown[]; functionName: string; args?: readonly unknown[] }[]): Promise<unknown[]> {
    const values: unknown[] = [];
    for (let start = 0; start < calls.length; start += 40) {
      const chunk = calls.slice(start, start + 40);
      const results = await this.pacedRequest(() => this.publicClient.multicall({ contracts: chunk as never, allowFailure: true, batchSize: 32_768 })) as { status: string; result?: unknown }[];
      results.forEach((entry, index) => {
        if (entry.status !== "success") { values.push(null); return; }
        const fn = (chunk[index].abi as AbiFunction[]).find(fn => fn.type === "function" && fn.name === chunk[index].functionName);
        values.push(fn && fn.outputs.length > 1 && Array.isArray(entry.result)
          ? Object.fromEntries(fn.outputs.map((output, position) => [output.name, (entry.result as unknown[])[position]]))
          : entry.result);
      });
    }
    return values;
  }

  private async candidateTotals(items: { surface: HouseSurface; key: string; targetId: bigint; closesAtMs: number; outcomeCount: number; address: `0x${string}`; abi: readonly unknown[] }[]): Promise<FillCandidate[]> {
    const totals = await this.batchRead(items.flatMap(item => Array.from({ length: item.outcomeCount }, (_, outcome) => ({ address: item.address, abi: item.abi, functionName: "outcomeTotals", args: [item.targetId, BigInt(outcome)] }))));
    let offset = 0;
    const candidates: FillCandidate[] = [];
    for (const item of items) {
      const values = totals.slice(offset, offset + item.outcomeCount);
      offset += item.outcomeCount;
      if (values.length === item.outcomeCount && values.every(value => typeof value === "bigint") && hasStakeOpportunity(values as bigint[], houseBotConfig.allowRepeatStakes)) candidates.push({ surface: item.surface, key: item.key, targetId: item.targetId, closesAtMs: item.closesAtMs, totals: values as bigint[] });
    }
    return candidates;
  }

  // -------------------------------------------------------------- scanners

  private async scanFixtures(opts: {
    surface: "crypto-fixture" | "stock-fixture";
    registry: `0x${string}`;
    pool: `0x${string}`;
    seasonId: bigint;
    stock: boolean;
  }): Promise<ScanGroup> {
    const candidates: FillCandidate[] = [];
    const routes = new Map<string, TargetRoute>();
    let firstOpenFixtureId: bigint | undefined;
    const count = await this.read<bigint>("fixtureCount", {
      address: opts.registry,
      abi: REGISTRY_READ_ABI,
      functionName: "fixtureCount",
    });
    if (count === null) return { candidates, routes };

    const ids = this.scanIds(opts.surface + ":" + opts.seasonId, count).filter(id => !this.terminalTargets.has(targetKey(opts.surface, opts.seasonId.toString(), id)));
    const calls = ids.flatMap(id => [
      { address: opts.pool, abi: opts.stock ? STOCK_POOL_READ_ABI : CRYPTO_POOL_READ_ABI, functionName: "getPool", args: [opts.seasonId, id] },
      { address: opts.registry, abi: REGISTRY_READ_ABI, functionName: "isBettingOpen", args: [id] },
    ]);
    const results = await this.batchRead(calls);
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index];
      const key = targetKey(opts.surface, opts.seasonId.toString(), id);
      const pool = results[index * 2] as PoolView | null;
      const open = results[index * 2 + 1];
      if (!pool) continue;
      if (pool.settled || pool.voided) {
        this.terminalTargets.add(key);
        continue;
      }
      if (!open) continue;
      if (firstOpenFixtureId === undefined) firstOpenFixtureId = id;
      const totals = [pool.totalHome, pool.totalDraw, pool.totalAway];
      if (!hasStakeOpportunity(totals, houseBotConfig.allowRepeatStakes)) continue;
      candidates.push({
        surface: opts.surface,
        key,
        targetId: id,
        totals,
        closesAtMs: 0, // fixtures scan in id order: earliest matchday first
      });
      routes.set(key, { contract: opts.pool, seasonId: opts.seasonId });
    }
    return { candidates, routes, firstOpenFixtureId };
  }

  private async scanMarkets(opts: {
    surface: "crypto-market" | "stock-market";
    factory: `0x${string}`;
    stock: boolean;
  }): Promise<ScanGroup> {
    const candidates: FillCandidate[] = [];
    const routes = new Map<string, TargetRoute>();
    const pending: Parameters<HouseBotService["candidateTotals"]>[0] = [];
    const abi = opts.stock ? STOCK_MARKET_FACTORY_ABI : MARKET_FACTORY_ABI;
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    const count = await this.read<bigint>("marketCount", {
      address: opts.factory,
      abi,
      functionName: "marketCount",
    });
    if (count === null) return { candidates, routes };

    const ids = this.scanIds(opts.surface + ":" + opts.factory.toLowerCase(), count).filter(id => !this.terminalTargets.has(targetKey(opts.surface, opts.factory.toLowerCase(), id)));
    const metadata = await this.batchRead(ids.flatMap(id => [
      { address: opts.factory, abi, functionName: "marketSettlement", args: [id] },
      { address: opts.factory, abi, functionName: "marketInfo", args: [id] },
    ]));
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index], key = targetKey(opts.surface, opts.factory.toLowerCase(), id);
      const settlement = metadata[index * 2] as SettlementView | null;
      const info = metadata[index * 2 + 1] as { bettingCloseTime: bigint; endTime: bigint; outcomeCount: number } | null;
      if (!settlement || !info) continue;
      if (settlement.state !== 0) { this.terminalTargets.add(key); continue; }
      const close = info.bettingCloseTime > 0n ? info.bettingCloseTime : info.endTime;
      if (nowSec >= close) { this.terminalTargets.add(key); continue; }
      pending.push({ surface: opts.surface, key, targetId: id, closesAtMs: Number(close) * 1000, outcomeCount: info.outcomeCount, address: opts.factory, abi });
      routes.set(key, { contract: opts.factory, seasonId: null });
    }
    candidates.push(...await this.candidateTotals(pending));
    candidates.sort((a, b) => a.closesAtMs - b.closesAtMs);
    return { candidates, routes };
  }

  /** Main-factory crypto markets from the shared ChainCache: the same
   *  summaries the API serves, already refreshed by the cache warmer,
   *  so this scan costs no extra RPC reads. Falls back to the direct
   *  scan when the cache is unavailable or errors. */
  private async scanMarketsViaCache(factory: `0x${string}`): Promise<ScanGroup> {
    if (!this.chainCache) {
      return this.scanMarkets({ surface: "crypto-market", factory, stock: false });
    }
    let markets: MarketSummary[];
    try {
      markets = (await this.chainCache.getMarkets()).markets;
    } catch (err) {
      logger.warn("[HouseBots] chainCache read failed, falling back to direct market scan", {
        error: err instanceof Error ? err.name : "Request failed",
      });
      return this.scanMarkets({ surface: "crypto-market", factory, stock: false });
    }
    const candidates: FillCandidate[] = [];
    const routes = new Map<string, TargetRoute>();
    const nowSec = Math.floor(Date.now() / 1000);
    for (const m of markets) {
      const id = BigInt(m.id);
      const key = targetKey("crypto-market", factory.toLowerCase(), id);
      if (m.state !== 0) {
        this.terminalTargets.add(key);
        continue;
      }
      if (this.terminalTargets.has(key)) continue;
      const closeSec = m.bettingCloseTime > 0 ? m.bettingCloseTime : m.endTime;
      if (nowSec >= closeSec) continue;
      const totals = m.outcomeTotals.map((t) => BigInt(t));
      if (!hasStakeOpportunity(totals, houseBotConfig.allowRepeatStakes)) continue;
      candidates.push({
        surface: "crypto-market",
        key,
        targetId: id,
        totals,
        closesAtMs: closeSec * 1000,
      });
      routes.set(key, { contract: factory, seasonId: null });
    }
    candidates.sort((a, b) => a.closesAtMs - b.closesAtMs);
    return { candidates, routes };
  }

  private async scanClashes(): Promise<ScanGroup> {
    const candidates: FillCandidate[] = [];
    const routes = new Map<string, TargetRoute>();
    const pending: Parameters<HouseBotService["candidateTotals"]>[0] = [];
    const factory = arenaConfig.factoryAddress;
    const nowMs = Date.now();
    const count = await this.read<bigint>("clashCount", {
      address: factory,
      abi: CLASH_FACTORY_ABI,
      functionName: "clashCount",
    });
    if (count === null) return { candidates, routes };

    const ids = this.scanIds("clash:" + factory.toLowerCase(), count, true).filter(id => !this.terminalTargets.has(targetKey("clash", "", id)));
    const metadata = await this.batchRead(ids.flatMap(id => [
      { address: factory, abi: CLASH_FACTORY_ABI, functionName: "clashSettlement", args: [id] },
      { address: factory, abi: CLASH_FACTORY_ABI, functionName: "clashInfo", args: [id] },
    ]));
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index], key = targetKey("clash", "", id);
      const settlement = metadata[index * 2] as SettlementView | null;
      const info = metadata[index * 2 + 1] as { windowStart: bigint; outcomeCount: number } | null;
      if (!settlement || !info) continue;
      if (settlement.state !== 0 || nowMs >= Number(info.windowStart) * 1000 - CLASH_CLOSE_BUFFER_MS) { this.terminalTargets.add(key); continue; }
      pending.push({ surface: "clash", key, targetId: id, closesAtMs: Number(info.windowStart) * 1000, outcomeCount: info.outcomeCount, address: factory, abi: CLASH_FACTORY_ABI });
      routes.set(key, { contract: factory, seasonId: null });
    }
    candidates.push(...await this.candidateTotals(pending));
    candidates.sort((a, b) => a.closesAtMs - b.closesAtMs);
    return { candidates, routes };
  }

  // ------------------------------------------------- creation candidates

  /** The factory bots create on: the current factory the create page
   *  uses (NEW_MARKET_FACTORY_ADDRESS) when configured, else the main
   *  MarketFactory. */
  private creationFactory(): `0x${string}` {
    return config.contracts.newMarketFactory !== ""
      ? (config.contracts.newMarketFactory as `0x${string}`)
      : config.contracts.marketFactory;
  }

  private async getSchedule(): Promise<ScheduleInfo | null> {
    if (this.scheduleCache && Date.now() - this.scheduleCache.at < SCHEDULE_CACHE_MS) {
      return this.scheduleCache;
    }
    const registry = config.contracts.matchRegistrySeason1;
    const [start, interval, generated] = await Promise.all([
      this.read<bigint>("seasonStartTimestamp", {
        address: registry,
        abi: REGISTRY_READ_ABI,
        functionName: "seasonStartTimestamp",
      }),
      this.read<bigint>("matchdayIntervalSeconds", {
        address: registry,
        abi: REGISTRY_READ_ABI,
        functionName: "matchdayIntervalSeconds",
      }),
      this.read<number>("matchdaysGenerated", {
        address: registry,
        abi: REGISTRY_READ_ABI,
        functionName: "matchdaysGenerated",
      }),
    ]);
    if (start === null || interval === null || generated === null || interval === 0n) return null;
    this.scheduleCache = {
      seasonStartSec: start,
      intervalSec: interval,
      matchdaysGenerated: Number(generated),
      at: Date.now(),
    };
    return this.scheduleCache;
  }

  /** True when the factory has never seen these exact terms and no
   *  market with them is open: the same double check the create page
   *  runs before letting a user create. A failed read means skip. */
  private async isCreatable(
    factory: `0x${string}`,
    templateId: number,
    params: `0x${string}`
  ): Promise<boolean> {
    const [active, created] = await Promise.all([
      this.read<{ exists: boolean } | readonly [boolean, bigint]>("activeMarket", {
        address: factory,
        abi: MARKET_FACTORY_ABI,
        functionName: "activeMarket",
        args: [templateId, params],
      }),
      this.read<{ created: boolean } | readonly [boolean, bigint]>("createdMarket", {
        address: factory,
        abi: MARKET_FACTORY_ABI,
        functionName: "createdMarket",
        args: [templateId, params],
      }),
    ]);
    if (active === null || created === null) return false;
    const activeExists = "exists" in active ? active.exists : Boolean(active[0]);
    const wasCreated = "created" in created ? created.created : Boolean(created[0]);
    return !activeExists && !wasCreated;
  }

  /**
   * Propose creation candidates from live state, mirroring the terms
   * the create page offers users:
   * - TOP_GAINER for the next one or two matchdays whose windows have
   *   not opened yet (the contract requires creation before the
   *   window opens).
   * - TARGET on random league teams, priced off the backend price
   *   feed's validated price (already 1e8-scaled, the oracle's own
   *   scale), a few percent above or below spot, 24 to 48 hours out
   *   (the contract needs at least 1 hour of lead).
   * - SPREAD on the next few unrevealed, unsettled fixtures, with a
   *   small whole-point spread.
   * Every candidate is encoded exactly like the create page encodes
   * it and checked against the factory's createdMarket/activeMarket
   * views, so a duplicate of any existing market (open or historical)
   * is never proposed. Templates can be restricted with HOUSE_BOT_CREATION_TEMPLATES.
   * H2H uses distinct teams and an hourly aligned 24-hour window.
   */
  private creationAbi(surface?: string): Abi {
    return (surface === "stock-market" ? [...STOCK_MARKET_FACTORY_ABI, ...STOCK_CREATION_ABI]
      : surface === "clash" ? [...CLASH_FACTORY_ABI, ...CLASH_CREATION_ABI] : MARKET_FACTORY_ABI) as Abi;
  }

  private creationTerms(surface: string | undefined, params: `0x${string}`): readonly unknown[] {
    if (surface === "stock-market") return decodeAbiParameters(parseAbiParameters("address,string,uint8,uint256,uint64"), params);
    if (surface === "clash") return decodeAbiParameters(parseAbiParameters("address,string,uint8,address,string,uint64,bool"), params);
    return [];
  }

  private creationLookupRequest(rec: Pick<CreationRecord, "factory" | "surface" | "params" | "templateId">, activeOnly = false) {
    const terms = this.creationTerms(rec.surface, rec.params);
    const args = rec.surface === "stock-market" ? [terms[0], terms[2], terms[3], terms[4]]
      : rec.surface === "clash" ? [terms[0], terms[3], terms[5]] : [rec.templateId, rec.params];
    return { address: rec.factory, abi: this.creationAbi(rec.surface), functionName: rec.surface === "clash" ? activeOnly ? "activeClash" : "createdClash" : "createdMarket", args };
  }

  private clashIdFromReceipt(receipt: { logs?: readonly { address: string; data: `0x${string}`; topics: readonly `0x${string}`[] }[] }, factory: string, creator: string) {
    for (const log of receipt.logs ?? []) {
      if (log.address.toLowerCase() !== factory.toLowerCase()) continue;
      try {
        const decoded = decodeEventLog({ abi: CLASH_CREATED_EVENT_ABI, data: log.data, topics: log.topics as [`0x${string}`, ...`0x${string}`[]] });
        if (decoded.args.creator.toLowerCase() === creator.toLowerCase()) return { created: true, marketId: decoded.args.clashId };
      } catch { /* A different event in the same successful receipt. */ }
    }
    return null;
  }

  private async lookupCreation(rec: Pick<CreationRecord, "factory" | "surface" | "params" | "templateId">) {
    return this.read<{ created: boolean; marketId: bigint }>("creation lookup", this.creationLookupRequest(rec));
  }

  private async cachedCreationData<T>(path: string, field: string): Promise<T[]> {
    try {
      const response = await fetch(new URL(path, houseBotConfig.creations.dataApiUrl), { signal: AbortSignal.timeout(5000) });
      if (!response.ok) return [];
      const data = await response.json() as Record<string, unknown>;
      return data.feedHealthy === true && Array.isArray(data[field]) ? data[field] as T[] : [];
    } catch { return []; } // No healthy cache: defer this surface without starting another price poller.
  }

  private async buildCreationCandidates(
    firstOpenFixtureId: bigint | undefined
  ): Promise<CreationCandidate[]> {
    const out: CreationCandidate[] = [];
    const factory = this.creationFactory();
    const templates = houseBotConfig.creations.templates;
    const seasonId = config.seasonId;
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    const push = async (templateId: number, params: `0x${string}`, label: string) => {

      out.push({
        templateId,
        key: `create:${templateId}:${params}`,
        params,
        seedWei: CREATION_SEED_WEI,
        label,
      });
    };

    if (templates.includes(1)) {
      const params = encodeAbiParameters(parseAbiParameters("uint256"), [seasonId]);
      await push(1, params, `CHAMPION season ${seasonId.toString()}`);
    }

    if (templates.includes(0)) {
      const schedule = await this.getSchedule();
      if (schedule && schedule.intervalSec > 0n) {
        const elapsed = nowSec > schedule.seasonStartSec ? nowSec - schedule.seasonStartSec : 0n;
        const firstFuture = Number(elapsed / schedule.intervalSec) + 1;
        for (const md of [firstFuture, firstFuture + 1]) {
          if (md < 0 || md >= schedule.matchdaysGenerated) continue;
          const params = encodeAbiParameters(parseAbiParameters("uint256, uint8"), [seasonId, md]);
          await push(0, params, `TOP_GAINER matchday ${md + 1}`);
        }
      }
    }

    if (templates.includes(2)) {
      const start = ((nowSec / 3600n) + 1n) * 3600n;
      const teamA = Math.floor(Math.random() * 20);
      const teamB = (teamA + 1 + Math.floor(Math.random() * 19)) % 20;
      const params = encodeAbiParameters(parseAbiParameters("uint16,uint16,uint64,uint64"), [teamA, teamB, start, start + 86400n]);
      await push(2, params, `H2H teams ${teamA}/${teamB} 24h`);
    }

    if (templates.includes(3)) {
      const teamIds = Array.from({ length: 20 }, (_, i) => i);
      for (let i = teamIds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [teamIds[i], teamIds[j]] = [teamIds[j], teamIds[i]];
      }
      let made = 0;
      for (const teamId of teamIds.slice(0, 3)) {
        if (made >= 3) break;
        let scaled: bigint;
        try {
          if (this.priceFeed) scaled = this.priceFeed.getValidatedPrice(teamId).scaled;
          else {
            const hour = (nowSec / 3600n) * 3600n;
            const checkpointAbi = [{ type: "function", name: "checkpoints", stateMutability: "view", inputs: [{ type: "uint16" }, { type: "uint64" }], outputs: [{ type: "uint256" }] }] as const;
            const checkpoints = await this.batchRead([hour, hour - 3600n].map(at => ({ address: config.contracts.priceOracle, abi: checkpointAbi, functionName: "checkpoints", args: [teamId, at] })));
            scaled = checkpoints.find(value => typeof value === "bigint" && value > 0n) as bigint ?? 0n;
          }
        } catch {
          continue; // no fresh validated price for this team right now
        }
        if (scaled <= 0n) continue;
        const above = Math.random() < 0.5;
        const pct = BigInt(2 + Math.floor(Math.random() * 5)); // 2..6 percent
        const raw = above ? (scaled * (100n + pct)) / 100n : (scaled * (100n - pct)) / 100n;
        const target = (raw / 1_000_000n) * 1_000_000n; // round to whole cents
        if (target <= 0n) continue;
        const atTime = nowSec + 86_400n + BigInt(Math.floor(Math.random() * 86_400));
        if (atTime > MAX_TARGET_TIME) continue;
        const params = encodeAbiParameters(parseAbiParameters("uint16, uint256, uint64, bool"), [
          teamId,
          target,
          atTime,
          above,
        ]);
        await push(
          3,
          params,
          `TARGET team ${teamId} ${above ? "above" : "below"} ${scaledToPrice(target)} within 48h`
        );
        made++;
      }
    }

    if (templates.includes(4) && firstOpenFixtureId !== undefined) {
      const registry = config.contracts.matchRegistrySeason1;
      const spreads = [-2, -1, 0, 1, 2];
      for (let n = 0; n < 6; n++) {
        const fixtureId = firstOpenFixtureId + BigInt(n);
        const fixture = await this.read<FixtureView>(`getFixture ${fixtureId}`, {
          address: registry,
          abi: REGISTRY_READ_ABI,
          functionName: "getFixture",
          args: [fixtureId],
        });
        if (!fixture || fixture.settled) continue;
        if (fixture.kickoffTimestamp !== 0n && fixture.kickoffTimestamp <= nowSec) continue;
        const spread = spreads[Math.floor(Math.random() * spreads.length)];
        const params = encodeAbiParameters(parseAbiParameters("uint256, uint256, int16"), [
          seasonId,
          fixtureId,
          spread,
        ]);
        await push(4, params, `SPREAD fixture ${fixtureId.toString()} at ${spread}`);
      }
    }

    const cached = this.creationData?.();
    const stocks = cached ? cached.stocks : stockMarketConfigured() || arenaConfigured()
      ? await this.cachedCreationData<StockListEntry>("/api/stocks/list", "stocks") : [];
    const memes = cached ? cached.memes : arenaConfigured() ? await this.cachedCreationData<ArenaRegistryEntry>("/api/arena/registry", "memes") : [];
    out.push(...externalCreationCandidates(stocks, memes,
      stockMarketConfigured() ? stockMarketConfig.factoryAddress : undefined,
      arenaConfigured() ? arenaConfig.factoryAddress : undefined));
    const eligibility = await this.batchRead(out.map(c => this.creationLookupRequest({ ...c, factory: c.factory ?? factory }, true)));
    logger.info("[HouseBots] creation eligibility", { stocks: stocks.length, memes: memes.length, proposed: out.length, eligible: eligibility.filter(value => value && !(value as { created: boolean }).created).length });
    return out.filter((_, i) => eligibility[i] && !(eligibility[i] as { created: boolean }).created);
  }

  // -------------------------------------------------------------- balances

  /** Refresh fleet balances in serial multicalls, cached for an hour.
   *  Allowances are loaded only when a bot is selected to transact.
   *  A selected bot's gas is checked again immediately before sending. */
  private async refreshBalancesAndAllowances(_contracts: `0x${string}`[]): Promise<void> {
    const now = Date.now();
    if (now - (this.lastBalanceRefreshAt ?? 0) < houseBotConfig.balanceRefreshSeconds * 1000) return;
    const multicall = tickrChain().contracts?.multicall3?.address;
    if (!multicall) throw new Error("Multicall is required for bounded bot balance reads");
    const ethAbi = [{ type: "function", name: "getEthBalance", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const;
    const values = await this.batchRead(this.bots.flatMap(bot => [
      { address: config.contracts.tickToken, abi: ERC20_ABI, functionName: "balanceOf", args: [bot.address] },
      { address: multicall, abi: ethAbi, functionName: "getEthBalance", args: [bot.address] },
    ]));
    let unavailable = 0;
    this.bots.forEach((bot, index) => {
      const tick = values[index * 2], eth = values[index * 2 + 1];
      if (typeof tick !== "bigint" || typeof eth !== "bigint") { unavailable++; return; }
      bot.tickBalanceWei = tick;
      bot.ethBalanceWei = eth;
      this.setDormant(bot, bot.ethBalanceWei < houseBotConfig.minGasWei);
    });
    this.lastBalanceRefreshAt = unavailable ? now - houseBotConfig.balanceRefreshSeconds * 1000 + 60000 : now;
    if (unavailable) logger.warn("[HouseBots] incomplete balance refresh; preserving cached balances", { unavailable, retryAfterSeconds: 60 });
    await this.saveState();
  }

  // -------------------------------------------------------------- execution

  private async ensureSession(bot: BotWallet): Promise<boolean> {
    if (!houseBotConfig.requireSession) return true;
    const auth = (this.state.auth ??= { sessions: {}, retryAfter: {} });
    const allowed = await this.sessionGate.ensure(bot.cfg, auth, async () => {
      this.stateDirty = true;
      await this.saveState();
    });
    if (!allowed) logger.warn("[HouseBots] task deferred: no verified user session", { bot: bot.address });
    return allowed;
  }

  private confirmedTask(bot: string, method: string, hash: string, at = Date.now()): void {
    const activity = (this.state.activity ??= { completeSince: at, days: {}, receipts: {} });
    if (recordBotTask(activity, bot, method, hash, at)) this.stateDirty = true;
  }

  private initializeActivity(now: number): void {
    if (this.state.activity) return;
    this.state.activity = { completeSince: now, days: {}, receipts: {} };
    // Existing receipts backfill stake/create history; historical claim times
    // are unknown. completeSince marks when all three task types are covered.
    for (const stake of this.state.stakes) if (stake.txHash) this.confirmedTask(stake.bot, "stake", stake.txHash, stake.at);
    for (const creation of this.state.creations) this.confirmedTask(creation.bot, "createMarket", creation.txHash, creation.at);
    this.stateDirty = true;
  }

  /** Send one call from a bot through Privy and, unless the call was
   *  gas-sponsored (user operation hash, no receipt to poll), wait for
   *  the receipt and require success. Returns the hash or null. */
  private async sendAndConfirm(
    bot: BotWallet,
    call: {
      to: `0x${string}`;
      abi: readonly unknown[];
      functionName: string;
      args: readonly unknown[];
    }
  ): Promise<`0x${string}` | null> {
    return bot.queue.enqueue(async () => {
      try {
        if (this.state.pending) throw new Error("An earlier bot transaction needs reconciliation");
        if (!await this.ensureSession(bot)) return null;
        const gasBalance = await this.pacedRequest(() => this.publicClient.getBalance({ address: bot.address }));
        if (gasBalance < houseBotConfig.minGasWei) { this.setDormant(bot, true); return null; }
        await this.pacedRequest(() => this.publicClient.simulateContract({ address: call.to, abi: call.abi as Abi, functionName: call.functionName, args: call.args, account: bot.address } as never));
        if (!await this.ensureSession(bot)) return null;
        const pending = { bot: bot.address, to: call.to, data: encodeFunctionData({ abi: call.abi as Abi, functionName: call.functionName, args: call.args as never }), requestId: randomUUID(), requestedAt: Date.now(), hash: undefined as `0x${string}` | undefined };
        this.state.pending = pending;
        this.stateDirty = true;
        await this.saveState();
        const result: PrivySendResult = await this.privy.sendContractCall({
          idempotencyKey: pending.requestId,
          walletId: bot.cfg.walletId,
          to: call.to,
          abi: call.abi,
          functionName: call.functionName,
          args: call.args,
        });
        if (result.sponsored) throw new Error("Sponsored transactions are unsupported");
        pending.hash = result.hash;
        this.stateDirty = true;
        await this.saveState();
        const receipt = await this.publicClient.waitForTransactionReceipt({
          hash: result.hash,
          timeout: 90_000,
        });
        if (receipt.status !== "success") {
          delete this.state.pending;
          this.stateDirty = true;
          await this.saveState();
          logger.warn("[HouseBots] transaction reverted on-chain", {
            bot: bot.address,
            to: call.to,
            functionName: call.functionName,
            txHash: result.hash,
          });
          return null;
        }
        this.lastConfirmedReceipt = { hash: result.hash, logs: receipt.logs };
        this.confirmedTask(bot.address, call.functionName, result.hash);
        delete this.state.pending;
        this.stateDirty = true;
        return result.hash;
      } catch (err) {
        logger.warn("[HouseBots] send failed", {
          bot: bot.address,
          to: call.to,
          functionName: call.functionName,
          error: "Bot transaction interrupted; persisted request will be reconciled before more sends",
        });
        return null;
      }
    });
  }

  /** One-time max approval per (bot, contract), sent ahead of the
   *  bot's first call on that contract (createMarket pulls the seed
   *  through the same allowance as stake). */
  private async ensureAllowance(
    bot: BotWallet,
    contract: `0x${string}`,
    amount: bigint
  ): Promise<boolean> {
    const cacheKey = `${bot.address}:${contract}`;
    const cached = this.allowanceCache.get(cacheKey);
    if (cached !== undefined && cached >= amount) return true;
    const onchain = await this.read<bigint>("bot allowance", { address: config.contracts.tickToken, abi: ERC20_ABI, functionName: "allowance", args: [bot.address, contract] });
    if (onchain === null) return false;
    this.allowanceCache.set(cacheKey, onchain);
    if (onchain >= amount) return true;
    const hash = await this.sendAndConfirm(bot, {
      to: config.contracts.tickToken,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [contract, MAX_UINT256],
    });
    if (hash === null) {
      logger.error("[HouseBots] approval failed", { bot: bot.address, contract });
      return false;
    }
    this.allowanceCache.set(cacheKey, MAX_UINT256);
    logger.info("[HouseBots] TICK approval granted", { bot: bot.address, contract, txHash: hash });
    return true;
  }

  private actionsToday(day: string): number {
    return this.state.actionsByDay[day] ?? 0;
  }

  private botActionsToday(day: string, bot: BotWallet): number {
    return this.state.actionsByBotDay[day]?.[bot.address] ?? 0;
  }

  /** Count one attempted action (stake or creation) against the
   *  global and per-bot daily caps. Called BEFORE the send: attempts
   *  count, landed or not. */
  private recordAction(day: string, bot: BotWallet): void {
    this.state.actionsByDay[day] = this.actionsToday(day) + 1;
    const byBot = (this.state.actionsByBotDay[day] ??= {});
    byBot[bot.address] = (byBot[bot.address] ?? 0) + 1;
    this.stateDirty = true;
  }

  private botEligible(day: string, bot: BotWallet, minTickWei: bigint): boolean {
    if (bot.dormant) return false;
    if (bot.tickBalanceWei < minTickWei) return false;
    if (this.botActionsToday(day, bot) >= houseBotConfig.maxActionsPerBotPerDay) return false;
    if (this.actionsToday(day) >= houseBotConfig.maxActionsPerDay) return false;
    return true;
  }

  /** Count confirmed legacy entries until a persisted attempt counter exists. */
  private botTargetAttempts(day: string, key: string, address: string): number {
    return this.state.stakeAttemptsByDay?.[day]?.[key]?.[address] ??
      this.state.stakes.filter(s => s.key === key && s.bot === address && houseDayKey(s.at) === day).length;
  }

  private recordStakeAttempt(day: string, fill: PlannedFill, bot: BotWallet, now: number): void {
    const count = this.botTargetAttempts(day, fill.key, bot.address);
    const byDay = (this.state.stakeAttemptsByDay ??= {});
    const byTarget = (byDay[day] ??= {});
    (byTarget[fill.key] ??= {})[bot.address] = count + 1;
    (this.state.lastStakeAttemptByKey ??= {})[fill.key] = now;
    this.stateDirty = true;
  }

  /** Repeat stakes are bounded per bot and target, including failed attempts. */
  private pickBot(day: string, fill: PlannedFill): BotWallet | null {
    const order = [...this.activeBots()];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const bot of order) {
      if (!this.botEligible(day, bot, fill.amountWei)) continue;
      const already = this.state.stakes.some(
        (s) =>
          s.key === fill.key &&
          s.bot === bot.address &&
          s.outcome === fill.outcome &&
          s.status === "open"
      );
      if (already && !houseBotConfig.allowRepeatStakes) continue;
      if (this.botTargetAttempts(day, fill.key, bot.address) >= houseBotConfig.maxStakesPerBotPerTargetPerDay) continue;
      return bot;
    }
    return null;
  }

  /** Pick a bot for a creation: eligible, funded for the seed plus a
   *  minimum stake (a creator who cannot also stake looks wrong), and
   *  under its daily creation cap. Prefers bots with the fewest
   *  creations today so creations spread across the fleet. */
  private pickCreationBot(day: string, seedWei: bigint): BotWallet | null {
    const creationsByBot = this.state.creationsByBotDay[day] ?? {};
    const order = [...this.activeBots()];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.sort(
      (a, b) => (creationsByBot[a.address] ?? 0) - (creationsByBot[b.address] ?? 0)
    );
    const minTick = seedWei + BigInt(Math.max(houseBotConfig.minStakeTick, 10)) * TICK_WEI;
    for (const bot of order) {
      if (!this.botEligible(day, bot, minTick)) continue;
      if ((creationsByBot[bot.address] ?? 0) >= houseBotConfig.creations.maxCreationsPerBotPerDay) {
        continue;
      }
      return bot;
    }
    return null;
  }

  private async sendStake(
    bot: BotWallet,
    fill: PlannedFill,
    route: TargetRoute
  ): Promise<`0x${string}` | null> {
    if (fill.surface === "crypto-fixture" || fill.surface === "stock-fixture") {
      return this.sendAndConfirm(bot, {
        to: route.contract,
        abi: FIXTURE_POOL_WRITE_ABI,
        functionName: "stake",
        args: [route.seasonId as bigint, fill.targetId, fill.outcome, fill.amountWei],
      });
    }
    if (fill.surface === "crypto-market") {
      return this.sendAndConfirm(bot, {
        to: route.contract,
        abi: MARKET_FACTORY_ABI,
        functionName: "stake",
        args: [fill.targetId, BigInt(fill.outcome), fill.amountWei],
      });
    }
    if (fill.surface === "stock-market") {
      return this.sendAndConfirm(bot, {
        to: route.contract,
        abi: STOCK_MARKET_FACTORY_ABI,
        functionName: "stake",
        args: [fill.targetId, BigInt(fill.outcome), fill.amountWei],
      });
    }
    return this.sendAndConfirm(bot, {
      to: route.contract,
      abi: CLASH_FACTORY_ABI,
      functionName: "stake",
      args: [fill.targetId, BigInt(fill.outcome), fill.amountWei],
    });
  }

  // -------------------------------------------------------------- claim sweep

  /** Resolve one ledger record against its target's current state.
   *  Returns the record's new status, or "open" when nothing is
   *  claimable yet. "claimed"/"refunded" here mean claimable: the
   *  sweep still has to send the claim transaction. */
  private async claimableStatus(rec: StakeRecord): Promise<StakeStatus> {
    if (rec.surface === "crypto-fixture" || rec.surface === "stock-fixture") {
      const pool = await this.read<PoolView>(`claim check ${rec.key}`, {
        address: rec.contract,
        abi: rec.surface === "stock-fixture" ? STOCK_POOL_READ_ABI : CRYPTO_POOL_READ_ABI,
        functionName: "getPool",
        args: [BigInt(rec.seasonId as string), BigInt(rec.targetId)],
      });
      if (!pool) return "open";
      if (pool.voided) return "refunded";
      if (!pool.settled) return "open";
      return pool.winningOutcome === rec.outcome ? "claimed" : "lost";
    }
    const settlement = await this.read<SettlementView>(`claim check ${rec.key}`, {
      address: rec.contract,
      abi:
        rec.surface === "crypto-market"
          ? MARKET_FACTORY_ABI
          : rec.surface === "stock-market"
            ? STOCK_MARKET_FACTORY_ABI
            : CLASH_FACTORY_ABI,
      functionName: rec.surface === "clash" ? "clashSettlement" : "marketSettlement",
      args: [BigInt(rec.targetId)],
    });
    if (!settlement) return "open";
    if (settlement.state === 2) return "refunded";
    if (settlement.state !== 1) return "open";
    const won = ((settlement.winnerBitmap >> BigInt(rec.outcome)) & 1n) === 1n;
    return won ? "claimed" : "lost";
  }

  private async executeClaim(
    bot: BotWallet,
    rec: StakeRecord,
    kind: "claim" | "claimVoid"
  ): Promise<boolean> {
    let call: {
      to: `0x${string}`;
      abi: readonly unknown[];
      functionName: string;
      args: readonly unknown[];
    };
    if (rec.surface === "crypto-fixture" || rec.surface === "stock-fixture") {
      // claimVoid exists only on the crypto pool; the stock pool
      // refunds voided fixtures through claim(). kind is only ever
      // "claimVoid" for crypto records (see claimSweep).
      call = {
        to: rec.contract,
        abi: FIXTURE_POOL_WRITE_ABI,
        functionName: kind,
        args: [BigInt(rec.seasonId as string), BigInt(rec.targetId)],
      };
    } else if (rec.surface === "crypto-market") {
      call = {
        to: rec.contract,
        abi: MARKET_FACTORY_ABI,
        functionName: "claim",
        args: [BigInt(rec.targetId)],
      };
    } else if (rec.surface === "stock-market") {
      call = {
        to: rec.contract,
        abi: STOCK_MARKET_FACTORY_ABI,
        functionName: "claim",
        args: [BigInt(rec.targetId)],
      };
    } else {
      call = {
        to: rec.contract,
        abi: CLASH_FACTORY_ABI,
        functionName: "claim",
        args: [BigInt(rec.targetId)],
      };
    }
    const hash = await this.sendAndConfirm(bot, call);
    if (hash !== null) return true;
    // AlreadyClaimed cannot be distinguished here (sendAndConfirm
    // swallows the error into a null), so a failed claim is retried
    // on a later pass; the per-pass claim cap keeps that bounded.
    return false;
  }

  private async claimSweep(nowMs: number): Promise<void> {
    if (!houseBotConfig.claimsEnabled) return;
    let claims = 0;
    let checked = 0;

    const openStakes = this.state.stakes.filter(
      (s) => s.status === "open" && nowMs - s.at > 30 * 60_000
    ).sort((a, b) => (this.claimCheckedAt.get(a) ?? 0) - (this.claimCheckedAt.get(b) ?? 0));
    for (const rec of openStakes) {
      if (rec.status !== "open") continue;
      if (checked >= CLAIM_CHECKS_PER_PASS || claims >= CLAIMS_PER_PASS) break;
      checked++;
      this.claimCheckedAt.set(rec, nowMs);
      const outcome = await this.claimableStatus(rec);
      if (outcome === "open") continue;
      if (outcome === "lost") {
        rec.status = "lost";
        this.stateDirty = true;
        continue;
      }
      const bot = this.bots.find((b) => b.address === rec.bot);
      if (!bot || bot.dormant) {
        // Wallet no longer registered, or laying low on gas: leave
        // the record open for a later pass rather than burning gas.
        continue;
      }
      const claimId = rec.seasonId === null ? BigInt(rec.targetId) : BigInt(rec.seasonId) * 1_000_000n + BigInt(rec.targetId);
      const alreadyClaimed = await this.read<boolean>("already claimed", {
        address: rec.contract,
        abi: [{ type: "function", name: "claimed", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "bool" }] }],
        functionName: "claimed", args: [claimId, bot.address],
      });
      if (alreadyClaimed === null) continue;
      if (alreadyClaimed) {
        rec.status = outcome;
        this.stateDirty = true;
        continue;
      }
      const kind =
        rec.surface === "crypto-fixture" && outcome === "refunded" ? "claimVoid" : "claim";
      const ok = await this.executeClaim(bot, rec, kind);
      claims++;
      if (ok) {
        for (const stake of this.state.stakes) {
          if (stake.key === rec.key && stake.bot === rec.bot && stake.status === "open") stake.status = outcome;
        }
        this.stateDirty = true;
        logger.info("[HouseBots] claim swept", {
          key: rec.key,
          status: outcome,
          bot: bot.address,
          amountTick: (BigInt(rec.amountWei) / TICK_WEI).toString(),
        });
      }
    }

    // Creation seed recovery: a bot-created market that resolved is
    // done (its seed went into the winners' pool, per the factory
    // economics); one that voided returns its seed to the creator,
    // attempted once through claim().
    const openCreations = this.state.creations.filter(
      (c) => c.status === "open" && nowMs - c.at > 30 * 60_000
    );
    for (const rec of openCreations) {
      if (checked >= CLAIM_CHECKS_PER_PASS || claims >= CLAIMS_PER_PASS) break;
      checked++;
      const created = rec.surface === "clash" && BigInt(rec.expectedMarketId) >= 0n
        ? { created: true, marketId: BigInt(rec.expectedMarketId) } : await this.lookupCreation(rec);
      if (!created?.created) continue;
      rec.expectedMarketId = created.marketId.toString();
      const settlement = await this.read<SettlementView>(`creation check ${rec.key}`, {
        address: rec.factory,
        abi: this.creationAbi(rec.surface),
        functionName: rec.surface === "clash" ? "clashSettlement" : "marketSettlement",
        args: [BigInt(rec.expectedMarketId)],
      });
      if (!settlement || settlement.state === 0) continue;
      if (settlement.state === 1) {
        rec.status = "resolved";
        this.stateDirty = true;
        continue;
      }
      // finalizeVoid returns creator seed directly; there is no separate seed claim.
      rec.status = "seed-recovered";
      this.stateDirty = true;
      continue;
    }
    await this.saveState();
  }

  // -------------------------------------------------------------- the pass

  private async reconcilePending(): Promise<boolean> {
    const pending = this.state.pending;
    if (!pending) return true;
    const bot = this.bots.find((entry) => entry.address === pending.bot);
    if (!bot) throw new Error("Pending bot wallet missing from registry");
    if (!pending.hash) {
      if (!pending.requestedAt || Date.now() - pending.requestedAt > 23 * 3_600_000) throw new Error("Pending Privy request needs manual reconciliation before its 24-hour idempotency protection expires");
      if (!await this.ensureSession(bot)) return false;
      const result = await this.privy.sendEncodedCall({ walletId: bot.cfg.walletId, to: pending.to, data: pending.data, idempotencyKey: pending.requestId });
      pending.hash = result.hash;
      this.stateDirty = true;
      await this.saveState();
    }
    const receipt = await this.publicClient.getTransactionReceipt({ hash: pending.hash });
    if (receipt.status === "success") {
      const address = pending.to.toLowerCase();
      const fixture = address === config.contracts.predictionPool.toLowerCase() || address === stockConfig.contracts.predictionPool.toLowerCase();
      const surface: HouseSurface = fixture
        ? address === config.contracts.predictionPool.toLowerCase() ? "crypto-fixture" : "stock-fixture"
        : address === arenaConfig.factoryAddress.toLowerCase() ? "clash"
        : address === stockMarketConfig.factoryAddress.toLowerCase() ? "stock-market" : "crypto-market";
      const abi = address === config.contracts.tickToken.toLowerCase() ? ERC20_ABI : fixture ? FIXTURE_POOL_WRITE_ABI : this.creationAbi(surface);
      const decoded = decodeFunctionData({ abi: abi as Abi, data: pending.data });
      this.confirmedTask(pending.bot, decoded.functionName, pending.hash);
      if (decoded.functionName === "stake") {
        const values = decoded.args as readonly bigint[];
        const seasonId = fixture ? values[0].toString() : null;
        const targetId = values[fixture ? 1 : 0];
        if (!this.state.stakes.some((record) => record.txHash === pending.hash)) {
          this.state.stakes.push({ key: targetKey(surface, fixture ? seasonId! : surface === "clash" ? "" : address, targetId), surface, contract: pending.to, seasonId, targetId: targetId.toString(), outcome: Number(values[fixture ? 2 : 1]), amountWei: values[fixture ? 3 : 2].toString(), bot: pending.bot, at: Date.now(), status: "open", txHash: pending.hash });
        }
      } else if (decoded.functionName === "createMarket" || decoded.functionName === "createClash") {
        const values = decoded.args as readonly unknown[];
        const templateId = surface === "clash" ? -1 : surface === "stock-market" ? 3 : Number(values[0]);
        const params = surface === "clash" ? encodeAbiParameters(parseAbiParameters("address,string,uint8,address,string,uint64,bool"), values.slice(0, 7) as any)
          : surface === "stock-market" ? encodeAbiParameters(parseAbiParameters("address,string,uint8,uint256,uint64"), values.slice(0, 5) as any) : values[1] as `0x${string}`;
        const creationSurface = surface as "crypto-market" | "stock-market" | "clash";
        const created = surface === "clash" ? this.clashIdFromReceipt(receipt, pending.to, pending.bot)
          : await this.lookupCreation({ factory: pending.to, surface: creationSurface, templateId, params });
        if (!created?.created) return false;
        if (!this.state.creations.some((record) => record.txHash === pending.hash)) this.state.creations.push({ surface: creationSurface, key: `create:${surface}:${templateId}:${params}`, factory: pending.to, templateId, params, expectedMarketId: created.marketId.toString(), bot: pending.bot, seedWei: CREATION_SEED_WEI.toString(), at: Date.now(), txHash: pending.hash, status: "open" });
      }
    }
    delete this.state.pending;
    this.stateDirty = true;
    await this.saveState();
    return true;
  }

  private async pass(): Promise<void> {
    this.initializeActivity(Date.now());
    if (this.state.activity) pruneBotActivity(this.state.activity, Date.now());
    if (!(await this.reconcilePending())) return;
    const nowMs = Date.now();
    await sleep(Math.floor(Math.random() * 10_000)); // pass-level timing jitter
    this.pruneState(nowMs);
    const day = houseDayKey(nowMs);
    const fillsToday = new Map<string, number>(Object.entries(this.state.fillsByDay[day] ?? {}));
    const lastAttempts = new Map<string, number>(Object.entries(this.state.lastStakeAttemptByKey ?? {}));
    for (const stake of this.state.stakes) lastAttempts.set(stake.key, Math.max(lastAttempts.get(stake.key) ?? 0, stake.at));
    let spentTodayWei = BigInt(this.state.spentByDay[day] ?? "0");
    let actionsLeft = Math.min(
      houseBotConfig.maxActionsPerPass,
      houseBotConfig.maxActionsPerDay - this.actionsToday(day)
    );
    const creationDue = nowMs - (this.state.lastCreationCheckAt ?? 0) >= houseBotConfig.creations.intervalSeconds * 1000;
    const creationReserve = creationDue && houseBotConfig.creations.enabled && (this.state.creationsByDay[day] ?? 0) < houseBotConfig.creations.maxCreationsPerDay ? 1 : 0;

    const minStakeWei = BigInt(Math.max(houseBotConfig.minStakeTick, 10)) * TICK_WEI;
    const maxStakeWei =
      BigInt(Math.max(houseBotConfig.maxStakeTick, houseBotConfig.minStakeTick)) * TICK_WEI;

    // Scan in urgency order; collect routes for execution.
    const groups: ScanGroup[] = [];
    const contracts = new Set<`0x${string}`>();
    let firstOpenFixtureId = this.state.firstOpenCryptoFixture?.season === String(config.seasonId)
      ? BigInt(this.state.firstOpenCryptoFixture.id) : undefined;

    const scanSafely = async (label: string, scan: () => Promise<ScanGroup>): Promise<ScanGroup> => {
      try { return await scan(); }
      catch (error) { logger.warn("[HouseBots] scan unavailable", { surface: label, error: error instanceof Error ? error.name : "RPC unavailable" }); return { candidates: [], routes: new Map() }; }
    };
    const family = (this.state.scanTurn ?? 0) % 3;
    this.state.scanTurn = family + 1;
    this.stateDirty = true;
    const scanAllowed = actionsLeft > 0 && spentTodayWei + minStakeWei <= BigInt(houseBotConfig.dailyBudgetTick) * TICK_WEI;
    if (scanAllowed && houseBotConfig.surfaces.clashes && arenaConfigured()) {
      groups.push(await scanSafely("clash", () => this.scanClashes()));
      contracts.add(arenaConfig.factoryAddress);
    }
    if (scanAllowed && houseBotConfig.surfaces.fixtures) {
      const cryptoFixtures = await scanSafely("crypto-fixture", () => this.scanFixtures({
        surface: "crypto-fixture",
        registry: config.contracts.matchRegistrySeason1,
        pool: config.contracts.predictionPool,
        seasonId: config.seasonId,
        stock: false,
      }));
      groups.push(cryptoFixtures);
      firstOpenFixtureId = cryptoFixtures.firstOpenFixtureId;
      if (firstOpenFixtureId !== undefined) {
        this.state.firstOpenCryptoFixture = { season: String(config.seasonId), id: String(firstOpenFixtureId) };
      }
      contracts.add(config.contracts.predictionPool);
      if (stockConfigured()) {
        groups.push(
          await scanSafely("stock-fixture", () => this.scanFixtures({
            surface: "stock-fixture",
            registry: stockConfig.contracts.matchRegistry,
            pool: stockConfig.contracts.predictionPool,
            seasonId: stockConfig.seasonId,
            stock: true,
          }))
        );
        contracts.add(stockConfig.contracts.predictionPool);
      }
    }
    if (scanAllowed && family === 2 && houseBotConfig.surfaces.markets) {
      const mainFactory = config.contracts.marketFactory;
      groups.push(await scanSafely("crypto-market", () => this.scanMarketsViaCache(mainFactory)));
      contracts.add(mainFactory);
      const extraFactories = [config.contracts.previousMarketFactory, config.contracts.newMarketFactory]
        .filter(
          (f, i, arr): f is `0x${string}` =>
            f !== "" && f !== mainFactory && arr.indexOf(f) === i
        );
      for (const factory of extraFactories) {
        groups.push(await scanSafely("crypto-market", () => this.scanMarkets({ surface: "crypto-market", factory, stock: false })));
        contracts.add(factory);
      }
      if (stockMarketConfigured()) {
        groups.push(
          await scanSafely("stock-market", () => this.scanMarkets({
            surface: "stock-market",
            factory: stockMarketConfig.factoryAddress,
            stock: true,
          }))
        );
        contracts.add(stockMarketConfig.factoryAddress);
      }
    }
    if (houseBotConfig.creations.enabled) {
      contracts.add(this.creationFactory());
    }

    await this.refreshBalancesAndAllowances([...contracts]);
    logger.info("[HouseBots] pass opportunities", { groups: groups.map(g => ({ surface: g.candidates[0]?.surface ?? "empty", candidates: g.candidates.length })), eligibleBots: this.activeBots().filter(b => this.botEligible(day, b, minStakeWei)).length, actionsLeft, creationDue });

    // Pacing: the first send of the pass goes immediately; every
    // later send waits the configured gap plus jitter, so a pass
    // never lands as a burst.
    let sendsThisPass = 0;
    const pace = async (): Promise<void> => {
      if (sendsThisPass > 0) {
        await sleep(
          nextActionDelayMs(
            houseBotConfig.minActionGapMs,
            houseBotConfig.actionJitterMs,
            Math.random
          )
        );
      }
      sendsThisPass++;
    };

    // Persist a separate turn per scan family so crypto factories/fixtures
    // cannot consume every pass before stock opportunities are considered.
    const turns = (this.state.fillGroupTurns ??= {});
    const turn = groups.length ? (turns.all ?? 0) % groups.length : 0;
    const orderedGroups = [...groups.slice(turn), ...groups.slice(0, turn)];
    if (groups.length) { turns.all = (turn + 1) % groups.length; this.stateDirty = true; }
    for (const [groupIndex, group] of orderedGroups.entries()) {
      if (actionsLeft <= 0) break;
      const budgetLeft = BigInt(houseBotConfig.dailyBudgetTick) * TICK_WEI - spentTodayWei - (creationReserve ? CREATION_SEED_WEI : 0n);
      if (budgetLeft < minStakeWei) break;
      const fills = planFills(
        // Empty targets first, then partly funded targets, then covered pools.
        // Fixture groups retain their existing rotation against other surfaces.
        [...group.candidates].sort((a, b) => {
          const priority = (c: FillCandidate) => c.totals.every(t => t === 0n) ? 0 : c.totals.some(t => t === 0n) ? 1 : 2;
          return priority(a) - priority(b);
        }),
        { fillsTodayByKey: fillsToday, lastAttemptAtByKey: lastAttempts, nowMs: Date.now(), targetCooldownMs: houseBotConfig.targetCooldownSeconds * 1000 },
        {
          maxActions: Math.max(0, Math.ceil((actionsLeft - creationReserve) / (orderedGroups.length - groupIndex))),
          maxFillsPerTargetPerDay: houseBotConfig.maxFillsPerTargetPerDay,
          allowRepeatStakes: houseBotConfig.allowRepeatStakes,
          favouriteWeightPercent: houseBotConfig.favouriteWeightPercent,
          dailyBudgetWei: budgetLeft,
          minStakeWei,
          maxStakeWei,
        },
        Math.random
      );
      for (const fill of fills) {
        const route = group.routes.get(fill.key);
        if (!route) continue;
        const bot = this.pickBot(day, fill);
        if (!bot) {
          // No eligible bot (balance, dormancy or per-bot cap). Do
          // not count the attempt: nothing was sent, and another bot
          // may be eligible next pass.
          logger.warn("[HouseBots] no eligible bot for fill, skipping", { key: fill.key });
          continue;
        }
        // Attempts count against the caps and the budget from here,
        // landed or not: a target whose stake keeps reverting must
        // not loop.
        if (!await this.ensureSession(bot)) continue;
        actionsLeft--;
        fillsToday.set(fill.key, (fillsToday.get(fill.key) ?? 0) + 1);
        spentTodayWei += fill.amountWei;
        this.state.fillsByDay[day] = Object.fromEntries(fillsToday);
        this.state.spentByDay[day] = spentTodayWei.toString();
        this.recordAction(day, bot);
        this.recordStakeAttempt(day, fill, bot, Date.now());
        lastAttempts.set(fill.key, this.state.lastStakeAttemptByKey![fill.key]);
        this.stateDirty = true;
        await this.saveState();

        if (!(await this.ensureAllowance(bot, route.contract, fill.amountWei))) {
          await this.saveState();
          continue;
        }
        await pace();
        const hash = await this.sendStake(bot, fill, route);
        if (hash) {
          bot.tickBalanceWei -= fill.amountWei;
          this.state.stakes.push({
            key: fill.key,
            surface: fill.surface,
            contract: route.contract,
            seasonId: route.seasonId !== null ? route.seasonId.toString() : null,
            targetId: fill.targetId.toString(),
            outcome: fill.outcome,
            bot: bot.address,
            amountWei: fill.amountWei.toString(),
            at: Date.now(),
            status: "open",
            txHash: hash,
          });
          this.stateDirty = true;
          logger.info("[HouseBots] fill placed", {
            key: fill.key,
            outcome: fill.outcome,
            amountTick: (fill.amountWei / TICK_WEI).toString(),
            bot: bot.address,
            username: bot.cfg.username,
            txHash: hash,
          });
        }
        await this.saveState();
      }
    }

    // Market creations, after fills, with whatever pass actions and
    // daily budget remain.
    if (creationDue && houseBotConfig.creations.enabled && actionsLeft > 0 && (this.state.creationsByDay[day] ?? 0) < houseBotConfig.creations.maxCreationsPerDay) {
      this.state.lastCreationCheckAt = nowMs;
      this.stateDirty = true;
      const budgetLeft = BigInt(houseBotConfig.dailyBudgetTick) * TICK_WEI - spentTodayWei;
      const candidates = await this.buildCreationCandidates(firstOpenFixtureId);
      const attemptedKeysToday = new Set(
        Object.keys(this.state.creationAttempts)
          .filter((k) => k.startsWith(`${day}:`))
          .map((k) => k.slice(day.length + 1))
      );
      const creations = planCreations(
        rotateCreations(candidates, this.state.lastCreationGroup),
        {
          creationsToday: this.state.creationsByDay[day] ?? 0,
          attemptedKeysToday,
        },
        {
          maxCreations: Math.min(1, actionsLeft),
          maxCreationsPerDay: houseBotConfig.creations.maxCreationsPerDay,
          dailyBudgetWei: budgetLeft,
        },
        Math.random
      );
      for (const creation of creations) {
        const bot = this.pickCreationBot(day, creation.seedWei);
        if (!bot) {
          logger.warn("[HouseBots] no eligible bot for creation, skipping", {
            key: creation.key,
            label: creation.label,
            activeBots: this.activeBots().length,
            dormantBots: this.activeBots().filter(b => b.dormant).length,
          });
          continue;
        }
        if (!await this.ensureSession(bot)) continue;
        actionsLeft--;
        spentTodayWei += creation.seedWei;
        this.state.spentByDay[day] = spentTodayWei.toString();
        this.state.creationsByDay[day] = (this.state.creationsByDay[day] ?? 0) + 1;
        const creationsByBot = (this.state.creationsByBotDay[day] ??= {});
        creationsByBot[bot.address] = (creationsByBot[bot.address] ?? 0) + 1;
        this.state.creationAttempts[`${day}:${creation.key}`] = 1;
        this.recordAction(day, bot);
        this.stateDirty = true;
        await this.saveState();

        const factory = creation.factory ?? this.creationFactory();
        this.state.lastCreationGroup = creation.group ?? `crypto:${creation.templateId}`;
        this.stateDirty = true;
        await this.saveState();
        if (!(await this.ensureAllowance(bot, factory, creation.seedWei))) continue;
        await pace();
        const hash = await this.sendAndConfirm(bot, {
          to: factory,
          abi: this.creationAbi(creation.surface),
          functionName: creation.surface === "clash" ? "createClash" : "createMarket",
          args: [...(creation.terms ?? [creation.templateId, creation.params]), bot.cfg.username.slice(0, 32)],
        });
        if (hash) {
          bot.tickBalanceWei -= creation.seedWei;
          const created = creation.surface === "clash" && this.lastConfirmedReceipt?.hash === hash
            ? this.clashIdFromReceipt(this.lastConfirmedReceipt, factory, bot.address) : await this.lookupCreation({ ...creation, factory });
          const expectedId = created?.created ? created.marketId : -1n;
          this.state.creations.push({
            surface: creation.surface,
            key: creation.key,
            factory,
            templateId: creation.templateId,
            params: creation.params,
            expectedMarketId: expectedId.toString(),
            bot: bot.address,
            seedWei: creation.seedWei.toString(),
            at: Date.now(),
            txHash: hash,
            status: "open",
          });
          this.stateDirty = true;
          logger.info("[HouseBots] market created", {
            key: creation.key,
            label: creation.label,
            templateId: creation.templateId,
            expectedMarketId: expectedId.toString(),
            bot: bot.address,
            username: bot.cfg.username,
            txHash: hash,
          });
        }
        await this.saveState();
      }
    }

    await this.claimSweep(Date.now());
    await this.saveState();
  }
}

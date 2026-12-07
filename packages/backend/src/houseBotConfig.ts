/** Automated, identified TICKR house participants on Base Sepolia. */

import { config as loadDotenv, parse } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEther } from "viem";
import { config } from "./config.js";

// Same env resolution as config.ts: the package .env, independent of cwd.
loadDotenv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../.env") });
const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const botSecretsPath = resolve(backendRoot, "house-bots-privy.env");
if (existsSync(botSecretsPath)) {
  const values = parse(readFileSync(botSecretsPath));
  for (const name of ["PRIVY_AUTHORIZATION_PRIVATE_KEY", "PRIVY_AUTHORIZATION_PUBLIC_KEY"]) {
    if (!process.env[name]?.trim() && values[name]) process.env[name] = values[name];
  }
}
const registryPath = resolve(backendRoot, "house-bots-privy.json");
if (!process.env.HOUSE_BOT_WALLETS_JSON?.trim() && existsSync(registryPath)) {
  const registry = JSON.parse(readFileSync(registryPath, "utf8"));
  process.env.HOUSE_BOT_WALLETS_JSON = JSON.stringify(registry.bots);
}

function optional(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : fallback;
}

function optionalInt(name: string, fallback: number): number {
  const raw = optional(name, String(fallback));
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`[houseBotConfig] Env var ${name} must be a positive integer, got: ${raw}`);
  }
  return n;
}

function optionalBool(name: string, fallback: boolean): boolean {
  return optional(name, fallback ? "true" : "false") === "true";
}

/** One registered bot wallet, as produced by scripts/house-bots-setup.mjs
 *  and pasted into HOUSE_BOT_WALLETS_JSON. Contains no secrets: a Privy
 *  wallet id is an identifier, not a key. The wallet's private key never
 *  leaves Privy's secure enclave. */
export interface HouseBotWalletConfig {
  /** Privy wallet id (the id returned by wallets().create). */
  walletId: string;
  /** Optional user record linked to this wallet; not proof of an active session. */
  privyUserId?: string;
  displayName?: string;
  address: `0x${string}`;
  /** Profile username: canonical lowercase, same rules as real users
   *  (^[a-z0-9_]{3,20}$, unique across the profiles table). */
  username: string;
  /** Favourite coin team id, 0..19, same range as real profiles. */
  favouriteTeamId: number;
  /** Profile bio, max 160 chars like real profiles. May be empty. */
  bio: string;
}

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

/** Hard fleet ceiling from the product spec: at most 150 bots. */
export const MAX_HOUSE_BOTS = 150;

function parseWallets(name: string): HouseBotWalletConfig[] {
  const raw = optional(name, "");
  if (raw === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`[houseBotConfig] Env var ${name} is not valid JSON`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`[houseBotConfig] Env var ${name} must be a JSON array of wallet entries`);
  }
  if (parsed.length > MAX_HOUSE_BOTS) {
    throw new Error(
      `[houseBotConfig] Env var ${name} registers ${parsed.length} wallets; the fleet cap is ${MAX_HOUSE_BOTS}`
    );
  }
  const seenAddresses = new Set<string>();
  const seenWalletIds = new Set<string>();
  const seenUsernames = new Set<string>();
  return parsed.map((entry, i) => {
    const e = entry as Partial<HouseBotWalletConfig>;
    if (typeof e.walletId !== "string" || e.walletId.trim() === "") {
      throw new Error(`[houseBotConfig] ${name}[${i}] is missing a walletId`);
    }
    if (seenWalletIds.has(e.walletId.trim())) throw new Error("Duplicate bot wallet id");
    seenWalletIds.add(e.walletId.trim());
    if (typeof e.address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(e.address)) {
      throw new Error(`[houseBotConfig] ${name}[${i}] has an invalid address: ${String(e.address)}`);
    }
    const address = e.address.toLowerCase() as `0x${string}`;
    if (seenAddresses.has(address)) {
      throw new Error(`[houseBotConfig] ${name} registers address ${address} twice`);
    }
    seenAddresses.add(address);
    if (typeof e.username !== "string" || !USERNAME_RE.test(e.username)) {
      throw new Error(
        `[houseBotConfig] ${name}[${i}] has an invalid username (^[a-z0-9_]{3,20}$): ${String(e.username)}`
      );
    }
    if (seenUsernames.has(e.username)) {
      throw new Error(`[houseBotConfig] ${name} registers username ${e.username} twice`);
    }
    seenUsernames.add(e.username);
    if (
      typeof e.favouriteTeamId !== "number" ||
      !Number.isInteger(e.favouriteTeamId) ||
      e.favouriteTeamId < 0 ||
      e.favouriteTeamId > 19
    ) {
      throw new Error(`[houseBotConfig] ${name}[${i}] favouriteTeamId must be an integer in 0..19`);
    }
    const bio = typeof e.bio === "string" ? e.bio : "";
    if (bio.length > 160) {
      throw new Error(`[houseBotConfig] ${name}[${i}] bio exceeds 160 characters`);
    }
    return {
      walletId: e.walletId.trim(),
      privyUserId: e.privyUserId,
      displayName: e.displayName,
      address,
      username: e.username,
      favouriteTeamId: e.favouriteTeamId,
      bio,
    };
  });
}

function parseTemplateList(name: string, fallback: number[]): number[] {
  const raw = optional(name, fallback.join(","));
  const ids = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 4);
  return [...new Set(ids)];
}

function parseGasFloorWei(name: string, fallbackEth: string): bigint {
  const raw = optional(name, fallbackEth);
  try {
    return parseEther(raw as `${number}`);
  } catch {
    throw new Error(`[houseBotConfig] Env var ${name} must be an ETH amount like 0.002, got: ${raw}`);
  }
}

const wallets = parseWallets("HOUSE_BOT_WALLETS_JSON");

export const houseBotConfig = {
  /** Master switch. Default OFF: deploying the code never starts the
   *  bots; activity begins only when this is explicitly set true. */
  enabled: optionalBool("HOUSE_BOTS_ENABLED", false),

  /** Privy server-wallet credentials. The app secret and the
   *  authorization private key are secrets: .env only, never committed,
   *  never logged. The authorization key is the P-256 key created in
   *  the Privy dashboard (Wallets > Authorization keys) or by the
   *  setup script; its public half owns the bot wallets, and the SDK
   *  signs every wallet request with the private half. Bot wallet keys
   *  themselves never exist outside Privy's enclave. */
  privy: {
    appId: optional("PRIVY_APP_ID", ""),
    appSecret: optional("PRIVY_APP_SECRET", ""),
    authorizationPrivateKey: optional("PRIVY_AUTHORIZATION_PRIVATE_KEY", ""),
  },

  /** The registered bot wallets (see HouseBotWalletConfig). Produced
   *  by scripts/house-bots-setup.mjs; paste the printed line into .env. */
  wallets,

  /** Phased activation: only the first N registered wallets act. Raise
   *  it (and restart) to grow the fleet, e.g. 25 today, 150 later, with
   *  no code change. 0 (or unset) means all registered wallets. */
  activeBotCount: (() => {
    const raw = optional("HOUSE_BOT_ACTIVE_COUNT", "0");
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) {
      throw new Error(`[houseBotConfig] Env var HOUSE_BOT_ACTIVE_COUNT must be an integer >= 0, got: ${raw}`);
    }
    return n;
  })(),

  /** How often the service runs its central scan pass. One scan serves
   *  the whole fleet; bots never poll individually. */
  tickSeconds: optionalInt("HOUSE_BOT_TICK_SECONDS", 120),
  scanPageSize: optionalInt("HOUSE_BOT_SCAN_PAGE_SIZE", 40),
  balanceRefreshSeconds: optionalInt("HOUSE_BOT_BALANCE_REFRESH_SECONDS", 1800),
  rpcGapMs: optionalInt("HOUSE_BOT_RPC_GAP_MS", 1000),
  requireSession: optionalBool("HOUSE_BOT_REQUIRE_SESSION", true),
  sessionOrigin: (() => { const value = optional("HOUSE_BOT_SESSION_ORIGIN", ""); return value ? new URL(value).origin : ""; })(),
  sessionRequestGapMs: optionalInt("HOUSE_BOT_SESSION_REQUEST_GAP_MS", 5000),

  /** Stake size band, whole TICK. Every fill is a uniform random whole
   *  number in [minStakeTick, maxStakeTick]. Both are clamped to the
   *  contracts' 10 TICK MIN_STAKE by the service. */
  minStakeTick: optionalInt("HOUSE_BOT_MIN_STAKE_TICK", 25),
  maxStakeTick: optionalInt("HOUSE_BOT_MAX_STAKE_TICK", 100),

  /** Anti-spam pacing: the executor sends actions one at a time and
   *  waits at least minActionGapMs plus a uniform random jitter of up
   *  to actionJitterMs between sends, so the fleet never bursts. */
  minActionGapMs: optionalInt("HOUSE_BOT_MIN_ACTION_GAP_MS", 10_000),
  actionJitterMs: optionalInt("HOUSE_BOT_ACTION_JITTER_MS", 5_000),

  /** Work caps. maxActionsPerPass bounds one scan pass; the daily caps
   *  bound the fleet per UTC day. An "action" is a stake or a market
   *  creation (claims are housekeeping, capped separately per pass).
   *  Attempts count against every cap whether they land or revert, so
   *  a broken target cannot loop. */
  maxActionsPerPass: optionalInt("HOUSE_BOT_MAX_ACTIONS_PER_PASS", 8),
  maxActionsPerBotPerDay: optionalInt("HOUSE_BOT_MAX_ACTIONS_PER_BOT_PER_DAY", 24),
  maxActionsPerDay: optionalInt("HOUSE_BOT_MAX_ACTIONS_PER_DAY", 2000),
  maxFillsPerTargetPerDay: optionalInt("HOUSE_BOT_MAX_FILLS_PER_TARGET_PER_DAY", 6),
  allowRepeatStakes: optionalBool("HOUSE_BOT_ALLOW_REPEAT_STAKES", true),
  favouriteWeightPercent: (() => {
    const n = Number(optional("HOUSE_BOT_FAVOURITE_WEIGHT_PERCENT", "70"));
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error("HOUSE_BOT_FAVOURITE_WEIGHT_PERCENT must be an integer from 0 to 100");
    return n;
  })(),
  targetCooldownSeconds: optionalInt("HOUSE_BOT_TARGET_COOLDOWN_SECONDS", 900),
  maxStakesPerBotPerTargetPerDay: optionalInt("HOUSE_BOT_MAX_STAKES_PER_BOT_PER_TARGET_PER_DAY", 3),

  /** Total TICK committed per UTC day across all bots and surfaces:
   *  stake amounts plus the 250 TICK creation seed per created market. */
  dailyBudgetTick: optionalInt("HOUSE_BOT_DAILY_BUDGET_TICK", 125_000),

  /** Creation across configured crypto, stock and clash factories.
   * Seeds share the daily TICK budget; one creation per interval rotates types.
   * Crypto template ids: 0 TOP_GAINER, 1 CHAMPION, 2 H2H, 3 TARGET, 4 SPREAD. */
  creations: {
    enabled: optionalBool("HOUSE_BOTS_CREATE_MARKETS", true),
    intervalSeconds: optionalInt("HOUSE_BOT_CREATION_INTERVAL_SECONDS", 300),
    dataApiUrl: optional("HOUSE_BOT_DATA_API_URL", `http://127.0.0.1:${config.port}`),
    maxCreationsPerBotPerDay: optionalInt("HOUSE_BOT_MAX_CREATIONS_PER_BOT_PER_DAY", 1),
    maxCreationsPerDay: optionalInt("HOUSE_BOT_MAX_CREATIONS_PER_DAY", 100),
    templates: parseTemplateList("HOUSE_BOT_CREATION_TEMPLATES", [0, 1, 2, 3, 4]),
  },

  /** Gas-aware dormancy: a bot whose ETH balance falls below
   *  minGasEth stops acting (it lays low) until it is topped up. The
   *  balance refresh wakes topped-up bots within an hour by default.
   *  Gas is checked again before sending. Ignored with sponsorship. */
  minGasWei: parseGasFloorWei("HOUSE_BOT_MIN_GAS_ETH", "0.00001"),

  /** Privy gas sponsorship for bot transactions (sponsor: true on
   *  eth_sendTransaction). Requires gas sponsorship to be configured
   *  for the app in the Privy dashboard. Default OFF: bot wallets pay
   *  their own gas and dormancy applies. */
  sponsorGas: optionalBool("HOUSE_BOT_SPONSOR_GAS", false),

  /** Surface toggles. Fixtures = crypto league + stock league pools,
   *  markets = MarketFactory + StockMarketFactory staking, clashes =
   *  MemeClashFactory. A surface whose stack is not configured (no
   *  factory address in env) is skipped automatically. */
  surfaces: {
    fixtures: optionalBool("HOUSE_BOTS_FIXTURES", true),
    markets: optionalBool("HOUSE_BOTS_MARKETS", true),
    clashes: optionalBool("HOUSE_BOTS_CLASHES", true),
  },

  /** Claim sweep: after settlement, bots claim their winnings (and
   *  void refunds) back so bot TICK recycles instead of stranding in
   *  the pools. Disable to leave claims to a manual process. */
  claimsEnabled: optionalBool("HOUSE_BOTS_CLAIMS", true),

  /** Profile sync: at boot, every registered bot gets a row in the
   *  Supabase profiles table, written with the exact shape and rules
   *  the frontend profile route uses for real users (see
   *  services/houseBotProfiles.ts). Needs the social layer configured
   *  (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY); without it the sync
   *  is skipped and the metadata still lives in the state file. */
  profilesEnabled: optionalBool("HOUSE_BOTS_PROFILES", true),

  /** Where the service persists its operations registry, counters and
   *  stake/creation ledger (needed across restarts for the daily caps,
   *  dormancy and the claim sweep). Empty = the default
   *  packages/backend/data/house-bots-state.json. */
  statePath: optional("HOUSE_BOT_STATE_PATH", ""),
  stateStorage: (() => {
    const value = optional("HOUSE_BOT_STATE_STORAGE", process.env.RENDER === "true" ? "supabase" : "file");
    if (value !== "file" && value !== "supabase") throw new Error("HOUSE_BOT_STATE_STORAGE must be file or supabase");
    return value;
  })(),
  fleetId: optional("HOUSE_BOT_FLEET_ID", "base-sepolia-house-bots"),
} as const;

/** How many registered wallets are active under phased activation. */
export function activeBotLimit(): number {
  const n = houseBotConfig.activeBotCount;
  if (n <= 0) return houseBotConfig.wallets.length;
  return Math.min(n, houseBotConfig.wallets.length);
}

/** The single gate, mirroring stockMarketConfigured()/arenaConfigured(). */
export function houseBotsConfigured(): boolean {
  return (
    (process.env.TICKR_CHAIN_ENV ?? "testnet") === "testnet" &&
    houseBotConfig.enabled &&
    houseBotConfig.privy.appId !== "" &&
    houseBotConfig.privy.appSecret !== "" &&
    houseBotConfig.privy.authorizationPrivateKey !== "" &&
    houseBotConfig.wallets.length > 0
  );
}

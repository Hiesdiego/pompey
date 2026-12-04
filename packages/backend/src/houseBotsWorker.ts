/** Standalone house bots: no duplicate price-feed polling or oracle jobs. */
import { houseBotConfig, houseBotsConfigured } from "./houseBotConfig.js";
import { createSocialDb } from "./lib/supabase.js";
import { logger } from "./lib/logger.js";
import { installOutboundMeter } from "./lib/outboundMeter.js";
import { HouseBotService } from "./services/houseBotService.js";
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { baseSepolia } from "viem/chains";
import { config } from "./config.js";

if (!houseBotsConfigured()) throw new Error("House bot credentials, registry and HOUSE_BOTS_ENABLED=true are required");
installOutboundMeter();
const endpoints = [...new Set([config.baseSepoliaRpcUrl, config.fallbackRpcUrls[0], "https://base-sepolia-rpc.publicnode.com"].filter(Boolean))].slice(0, 2);
const client = createPublicClient({ chain: baseSepolia, pollingInterval: 10_000, transport: fallback(endpoints.map(url => http(url, { retryCount: 0, timeout: 10_000 })), { retryCount: 0 }) }) as PublicClient;
const service = new HouseBotService({ publicClient: client, db: createSocialDb(), chainCache: null, priceFeed: null });
service.start();
const keepAlive = setInterval(() => {}, 60_000);
const stop = () => {
  service.stop();
  clearInterval(keepAlive);
  setTimeout(() => process.exit(0), 5_000).unref();
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
logger.info("[HouseBotsWorker] running with bounded scans and no price pollers", {
  bots: service.addresses.length, tickSeconds: houseBotConfig.tickSeconds,
  scanPageSize: houseBotConfig.scanPageSize, balanceRefreshSeconds: houseBotConfig.balanceRefreshSeconds,
  rpcGapMs: houseBotConfig.rpcGapMs, maxActionsPerPass: houseBotConfig.maxActionsPerPass,
  minActionGapMs: houseBotConfig.minActionGapMs,
});

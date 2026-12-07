/** Standalone house bots: no duplicate price-feed polling or oracle jobs. */
import { houseBotConfig, houseBotsConfigured } from "./houseBotConfig.js";
import { createSocialDb } from "./lib/supabase.js";
import { logger } from "./lib/logger.js";
import { installOutboundMeter } from "./lib/outboundMeter.js";
import { HouseBotService } from "./services/houseBotService.js";
import { createHouseBotPublicClient } from "./services/houseBotRpc.js";
import { config } from "./config.js";

if (!houseBotsConfigured()) throw new Error("House bot credentials, registry and HOUSE_BOTS_ENABLED=true are required");
installOutboundMeter();
const client = createHouseBotPublicClient(config.baseSepoliaRpcUrl, config.fallbackRpcUrls);
const service = new HouseBotService({ publicClient: client, db: createSocialDb(), chainCache: null, priceFeed: null });
service.start();
const keepAlive = setInterval(() => {}, 60_000);
const stop = async () => {
  setTimeout(() => process.exit(1), 10000).unref();
  await service.stop();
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

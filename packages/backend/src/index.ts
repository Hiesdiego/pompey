























import express from "express";
import { HouseBotService } from "./services/houseBotService.js";
import { houseBotsConfigured } from "./houseBotConfig.js";
import { PerformanceIndexer, type PerformanceSource } from "./services/performanceIndexer.js";
import { arenaConfig } from "./arenaConfig.js";
import { stockMarketConfig } from "./stockMarketConfig.js";
import { buildResearchRouter } from "./api/researchRoutes.js";
import { createServer } from "node:http";
import { TICKR_TEAMS } from "@tickr/shared";
import { config } from "./config.js";
import { logger } from "./lib/logger.js";
import { installProcessGuards, meter } from "./lib/net.js";
import { installOutboundMeter } from "./lib/outboundMeter.js";
import { getBlockNumberSafe } from "./lib/rpc.js";
import { PriceHeartbeat } from "./services/priceHeartbeat.js";
import { CoinbasePoller } from "./services/coinbase.js";
import { CoingeckoPoller } from "./services/coingecko.js";
import { PriceFeed, type TeamPriceMap } from "./services/priceFeed.js";
import { SnapshotSubmitter } from "./services/snapshotSubmitter.js";
import { MatchLifecycle } from "./services/matchLifecycle.js";
import { CUP_TEAM_PRICE_MAP } from "./services/cupTeams.js";
import { CupSubmitter } from "./services/cupSubmitter.js";
import { CupLifecycle } from "./services/cupLifecycle.js";
import { CupCommentary } from "./services/cupCommentary.js";
import { CheckpointSubmitter } from "./services/checkpointSubmitter.js";
import { FactoryKeeper } from "./services/factoryKeeper.js";
import { ChainCache } from "./services/chainCache.js";
import { ChainReader } from "./api/readClient.js";
import { buildRouter, type HealthReport } from "./api/routes.js";
import { LiveWsServer } from "./api/wsServer.js";
import { createSocialDb } from "./lib/supabase.js";
import { SocialIndexer } from "./services/socialIndexer.js";
import { CupLeaderboardIndexer } from "./services/cupLeaderboardIndexer.js";
import { stockConfigured, stockConfig } from "./stockConfig.js";
import { LeagueCommentary } from "./services/leagueCommentary.js";
import { LeagueNews, leagueContextProvider, newsFeeds, type PastMatch } from "./services/leagueCommentaryContext.js";
import { publicClient } from "./lib/rpc.js";
import { createStockPublicClient } from "./services/stockSnapshotSubmitter.js";
import { STOCK_TEAMS } from "./services/stockTeams.js";
import { StockNavPoller } from "./services/stockNavPoller.js";
import { StockPriceFeed } from "./services/stockPriceFeed.js";
import { StockSnapshotSubmitter } from "./services/stockSnapshotSubmitter.js";
import { StockMatchLifecycle } from "./services/stockMatchLifecycle.js";
import { StockCheckpointSubmitter } from "./services/stockCheckpointSubmitter.js";
import { StockChainReader } from "./api/stockReadClient.js";
import { StockTpAggregator } from "./services/stockTpAggregator.js";
import { buildStockRouter } from "./api/stockRoutes.js";
import { stockMarketConfigured } from "./stockMarketConfig.js";
import { StockListService } from "./services/stockListService.js";
import { StockMarketReader } from "./services/stockMarketReader.js";
import { StockMarketKeeper } from "./services/stockMarketKeeper.js";
import { StockMarketIndexer } from "./services/stockMarketIndexer.js";
import { buildStockMarketRouter } from "./api/stockMarketRoutes.js";
import { arenaConfigured } from "./arenaConfig.js";
import { basestonkLogoUrl, ArenaRegistryService } from "./services/arenaRegistryService.js";
import { ArenaClashReader } from "./services/arenaClashReader.js";
import { ArenaKeeper } from "./services/arenaKeeper.js";
import { ArenaCupService } from "./services/arenaCupService.js";
import { ArenaRatings } from "./services/arenaRatings.js";
import { ArenaCommentary } from "./services/arenaCommentary.js";
import { buildArenaRouter } from "./api/arenaRoutes.js";
import { jackpotScope } from "@tickr/shared/jackpot";
import { JackpotCampaign, type CampaignFixture } from "./services/jackpotCampaign.js";

async function main(): Promise<void> {

  installProcessGuards();
  installOutboundMeter();

  logger.info("[backend] booting TICKR engine (optimized)", {
    chainEnv: config.chainEnv,
    seasonId: config.seasonId.toString(),
    matchDurationMin: config.leagues.main.matchDurationMinutes,
    fallbackRpcCount: config.fallbackRpcUrls.length,
  });


  const teamMaps: TeamPriceMap[] = TICKR_TEAMS.map((t) => ({
    teamId: t.teamId,
    coinbasePair: t.coinbasePair ?? "",
    binanceSymbol: t.binanceSymbol,
    coingeckoId: t.coingeckoId,
  }));

  const cupConfigured = config.cup.enabled && Boolean(config.cup.registry);
  if (cupConfigured && (!config.cup.engine || !config.cup.ballot)) {
    throw new Error("[config] CUP_ENGINE_ADDRESS and CUP_BALLOT_ADDRESS are required when the cup is enabled");
  }
  const cupTeamMaps: TeamPriceMap[] = CUP_TEAM_PRICE_MAP;
  const allTeamMaps = [...teamMaps, ...cupTeamMaps];
  const coinbasePairs = [...new Set(allTeamMaps.map((t) => t.coinbasePair).filter(Boolean))];
  const binanceSymbols = [...new Set(allTeamMaps.map((t) => t.binanceSymbol).filter(Boolean))];
  const coingeckoIds = [...new Set(allTeamMaps.map((t) => t.coingeckoId).filter(Boolean))];







  let lifecycle!: MatchLifecycle;
  const coinbase = new CoinbasePoller(coinbasePairs, config.coinbase.baseUrl, config.coinbase.pollMs);
  const priceHeartbeat = new PriceHeartbeat(
    binanceSymbols,
    config.binance.restBaseUrl,
    () => lifecycle.isHotWindow()
  );
  const coingecko = new CoingeckoPoller(
    coingeckoIds,
    config.coingecko.baseUrl,
    config.coingecko.apiKey
  );
  const priceFeed = new PriceFeed(coinbase, [priceHeartbeat], coingecko, teamMaps, {
    maxDeviationBps: config.priceValidation.maxDeviationBps,
    coinbaseStaleAfterMs: config.priceValidation.coinbaseStaleAfterMs,
    binanceStaleAfterMs: config.priceValidation.binanceStaleAfterMs,
    coingeckoStaleAfterMs: config.priceValidation.coingeckoStaleAfterMs,
  });
  const cupPriceFeed = new PriceFeed(coinbase, [priceHeartbeat], coingecko, cupTeamMaps, {
    maxDeviationBps: config.priceValidation.maxDeviationBps,
    coinbaseStaleAfterMs: config.priceValidation.coinbaseStaleAfterMs,
    binanceStaleAfterMs: config.priceValidation.binanceStaleAfterMs,
    coingeckoStaleAfterMs: config.priceValidation.coingeckoStaleAfterMs,
  });

  coingecko.on("error", (err) =>
    logger.warn("[backend] coingecko poller error", { error: err.message })
  );

  coinbase.start();
  priceHeartbeat.start();
  coingecko.start();


  const submitter = new SnapshotSubmitter();
  lifecycle = new MatchLifecycle(priceFeed, submitter);
  const cupLifecycle = cupConfigured ? new CupLifecycle(cupPriceFeed, new CupSubmitter()) : null;
  const checkpointSubmitter = new CheckpointSubmitter(priceFeed, cupPriceFeed);
  const db = createSocialDb();
  const performanceStart = BigInt(process.env.PERFORMANCE_SCAN_START_BLOCK || config.social.marketFactoryDeployBlock || config.results.scanStartBlock);
  const performanceSources: PerformanceSource[] = [];
  const addPerformance = (address: string, league: PerformanceSource["league"], kind: PerformanceSource["kind"], from = performanceStart) => {
    if (/^0x[0-9a-f]{40}$/i.test(address) && !performanceSources.some((s) => s.address.toLowerCase() === address.toLowerCase())) performanceSources.push({ address: address as `0x${string}`, league, kind, fromBlock: from > 0n ? from : performanceStart });
  };
  for (const address of [config.contracts.marketFactory,config.contracts.previousMarketFactory,config.contracts.newMarketFactory]) addPerformance(address, "crypto", "market");
  addPerformance(config.contracts.predictionPool, "crypto", "fixture");
  addPerformance(stockConfig.contracts.predictionPool, "stocks", "fixture", stockConfig.leaderboard.scanStartBlock);
  addPerformance(stockMarketConfig.factoryAddress, "stocks", "market", stockMarketConfig.factoryDeployBlock);
  addPerformance(arenaConfig.factoryAddress, "memes", "clash", arenaConfig.factoryDeployBlock);
  if (config.cup.enabled) {
    for (const address of new Set([config.cup.pool, config.cup.matchPool])) {
      if (/^0x[0-9a-f]{40}$/i.test(address)) performanceSources.push({ address, league: "cup", kind: "cup", fromBlock: 0n, registry: config.cup.registry });
    }
  }
  const performanceIndexer = new PerformanceIndexer(db, publicClient, config.chainEnv === "mainnet" ? 8453 : 84532, performanceSources);

  const cupCommentary = cupLifecycle ? new CupCommentary(cupLifecycle, cupPriceFeed, db) : null;
  const factoryKeeper = new FactoryKeeper(db);
  const previousFactoryKeeper = config.contracts.previousMarketFactory &&
    config.contracts.previousMarketFactory.toLowerCase() !== config.contracts.marketFactory.toLowerCase()
    ? new FactoryKeeper(null, config.contracts.previousMarketFactory)
    : null;
  const newFactoryKeeper = config.contracts.newMarketFactory &&
    ![config.contracts.marketFactory, config.contracts.previousMarketFactory].some(
      (factory) => factory && factory.toLowerCase() === config.contracts.newMarketFactory.toLowerCase()
    )
    ? new FactoryKeeper(null, config.contracts.newMarketFactory)
    : null;
  const reader = new ChainReader();
  const chainCache = new ChainCache();
  let houseBots: HouseBotService | null = null;
  if (houseBotsConfigured()) {
    try { houseBots = new HouseBotService({ db, chainCache, priceFeed, creationData: () => ({
      stocks: stockListService?.isFeedHealthy() ? stockListService.getStocks() : [],
      memes: arenaRegistry?.isFeedHealthy() ? arenaRegistry.getMemes() : [],
    }) }); }
    catch (error) { logger.error("[HouseBots] disabled: initialization failed", { error: String(error) }); }
  }
  const socialIndexer = new SocialIndexer(db, (marketId) => chainCache.markMarketDirty(marketId));
  const cupLeaderboardIndexer = new CupLeaderboardIndexer(db);
  const liveCupLeaderboardIndexer = config.cup.matchPool.toLowerCase() !== config.cup.pool.toLowerCase()
    ? new CupLeaderboardIndexer(db, config.cup.matchPool) : null;
  const stockEnabled = stockConfigured();
  const stockNavPoller = stockEnabled ? new StockNavPoller() : null;
  const stockPriceFeed = stockNavPoller ? new StockPriceFeed(stockNavPoller) : null;
  const stockSnapshotSubmitter = stockEnabled ? new StockSnapshotSubmitter() : null;
  const stockLifecycle = stockEnabled && stockPriceFeed && stockSnapshotSubmitter && stockNavPoller
    ? new StockMatchLifecycle(stockPriceFeed, stockSnapshotSubmitter, stockNavPoller)
    : null;
  const stockCheckpointSubmitter = stockPriceFeed && stockEnabled
    ? new StockCheckpointSubmitter(stockPriceFeed)
    : null;
  const stockReader = stockEnabled ? new StockChainReader() : null;
  const jackpotCampaign = new JackpotCampaign(db, {
    scope: jackpotScope(config.chainEnv, config.contracts.matchRegistrySeason1, String(config.seasonId), stockConfig.contracts.matchRegistry, String(stockConfig.seasonId)),
    fixtures: () => {
      const cryptoSlots = lifecycle.getScheduledKickoffs();
      const stockSlots = stockLifecycle?.getScheduledKickoffs();
      const crypto: CampaignFixture[] = lifecycle.getFixtures().flatMap((f) => {
        const home = TICKR_TEAMS.find((t) => t.teamId === f.homeTeamId);
        const away = TICKR_TEAMS.find((t) => t.teamId === f.awayTeamId);
        const kickoff = f.kickoffMs || cryptoSlots.get(f.fixtureId);
        if (!home || !away || !kickoff) return [];
        return [{ league: "crypto", seasonId: String(config.seasonId), fixtureId: String(f.fixtureId),
          home: { teamId: home.teamId, name: home.name, symbol: home.symbol },
          away: { teamId: away.teamId, name: away.name, symbol: away.symbol },
          kickoff: new Date(kickoff).toISOString(), settled: f.settled, voided: f.voided, outcome: null }];
      });
      const stocks: CampaignFixture[] = (stockLifecycle?.getFixtures() ?? []).flatMap((f) => {
        const home = STOCK_TEAMS.find((t) => t.teamId === f.homeTeamId);
        const away = STOCK_TEAMS.find((t) => t.teamId === f.awayTeamId);
        const kickoff = f.kickoffMs || stockSlots?.get(f.fixtureId);
        if (!home || !away || !kickoff) return [];
        return [{ league: "stocks", seasonId: String(stockConfig.seasonId), fixtureId: String(f.fixtureId),
          home: { teamId: home.teamId, name: home.name, symbol: home.tokenSymbol },
          away: { teamId: away.teamId, name: away.name, symbol: away.tokenSymbol },
          kickoff: new Date(kickoff).toISOString(), settled: f.settled, voided: f.voided ?? false, outcome: null }];
      });
      return [...crypto, ...stocks];
    },
    pool: (f) => f.league === "stocks"
      ? stockReader!.getStockPool(BigInt(f.seasonId), BigInt(f.fixtureId))
      : reader.getPool(BigInt(f.seasonId), BigInt(f.fixtureId)),
  });
  const cryptoCommentaryNews = new LeagueNews(newsFeeds("crypto"));
  const stockCommentaryNews = new LeagueNews(newsFeeds("stocks"));
  const cryptoName = (id: number) => TICKR_TEAMS.find((t) => t.teamId === id)?.name ?? `Team ${id}`;
  const stockName = (id: number) => STOCK_TEAMS.find((t) => t.teamId === id)?.name ?? `Team ${id}`;
  const cryptoCommentary = new LeagueCommentary(db, {
    scope: `${config.chainEnv}:crypto:${config.contracts.matchRegistrySeason1}:${config.seasonId}`,
    league: "crypto", seasonId: config.seasonId, oracle: config.contracts.priceOracle, client: publicClient,
    fixtures: () => lifecycle.getFixtures(), scheduled: () => lifecycle.getScheduledKickoffs(),
    symbol: (id) => TICKR_TEAMS.find((t) => t.teamId === id)?.symbol ?? `Team ${id}`,
    name: cryptoName,
    news: () => cryptoCommentaryNews.get(),
    context: leagueContextProvider({ league: "crypto", name: cryptoName, standings: () => reader.getLeagueTable(config.seasonId),
      form: async (home, away, fixtureId) => {
        const form = await reader.getRecentForm(config.seasonId, home, away, lifecycle.getFixtures().filter((f) => f.fixtureId !== fixtureId));
        return form.ready ? form : null;
      } }),
    price: (id) => priceFeed.getValidatedPrice(id).scaled,
  });
  const stockCommentary = stockLifecycle && stockPriceFeed && stockReader ? new LeagueCommentary(db, {
    scope: `${stockConfig.chainEnv}:stocks:${stockConfig.contracts.matchRegistry}:${stockConfig.seasonId}`,
    league: "stocks", seasonId: stockConfig.seasonId, oracle: stockConfig.contracts.priceOracle, client: createStockPublicClient(),
    fixtures: () => stockLifecycle.getFixtures(), scheduled: () => stockLifecycle.getScheduledKickoffs(),
    symbol: (id) => STOCK_TEAMS.find((t) => t.teamId === id)?.ticker ?? `Team ${id}`,
    name: stockName,
    news: () => stockCommentaryNews.get(),
    context: leagueContextProvider({ league: "stocks", name: stockName, standings: () => stockReader.getStockLeagueTable(stockConfig.seasonId),
      form: async (home, away, fixtureId) => {
        const recent = async (team: number): Promise<PastMatch[]> => {
          const fixtures = stockLifecycle.getFixtures().filter((f) => f.fixtureId !== fixtureId && f.settled && !f.voided && (f.homeTeamId === team || f.awayTeamId === team))
            .sort((a, b) => b.kickoffMs - a.kickoffMs).slice(0, 5);
          const results = await Promise.all(fixtures.map(async (f) => {
            const result = await stockReader.getStockFixtureResult(stockConfig.seasonId, f.fixtureId);
            if (!result || result.voided) return null;
            const homeSide = f.homeTeamId === team, gf = homeSide ? result.homeGoals : result.awayGoals, ga = homeSide ? result.awayGoals : result.homeGoals;
            return { opponentTeamId: homeSide ? f.awayTeamId : f.homeTeamId, goalsFor: gf, goalsAgainst: ga, result: gf === ga ? "D" : gf > ga ? "W" : "L" } satisfies PastMatch;
          }));
          return results.filter((r): r is PastMatch => r !== null);
        };
        const [h, a] = await Promise.all([recent(home), recent(away)]);
        return { home: h, away: a };
      } }),
    price: (id) => stockPriceFeed.getValidatedPrice(id).scaled,
    result: async (id) => {
      const result = await stockReader.getStockFixtureResult(stockConfig.seasonId, id);
      return result && !result.voided ? { score: [result.homeGoals, result.awayGoals], forfeit: !!result.forfeit } : null;
    },
  }) : null;
  const stockTpAggregator = stockEnabled ? new StockTpAggregator() : null;
  const stockMarketEnabled = stockMarketConfigured();
  const stockListService = stockMarketEnabled ? new StockListService() : null;
  const stockMarketReader = stockMarketEnabled
    ? new StockMarketReader({
        nameLookup: (tokenAddress) => stockListService?.getStockByAddress(tokenAddress)?.name ?? null,
        iconLookup: (tokenAddress) => stockListService?.getStockByAddress(tokenAddress)?.iconUrl ?? null,
      })
    : null;
  const stockMarketKeeper = stockMarketEnabled && stockListService && stockMarketReader
    ? new StockMarketKeeper(stockListService, stockMarketReader, stockPriceFeed ?? undefined)
    : null;
  const stockMarketIndexer = stockMarketEnabled && stockMarketReader
    ? new StockMarketIndexer(db, (marketId) => stockMarketReader?.markMarketDirty(marketId))
    : null;
  const arenaEnabled = arenaConfigured();
  const arenaRegistry = arenaEnabled
    ? new ArenaRegistryService({ stockList: stockListService, db })
    : null;
  const arenaRatings = arenaEnabled ? new ArenaRatings(db) : null;
  const arenaCupService = arenaEnabled
    ? new ArenaCupService({
        db,
        ratings: arenaRatings,
        getMemes: () => arenaRegistry?.getMemes() ?? [],
        onTieChanged: (tie) => {
          if (tie.clashId !== null) arenaReader?.markClashDirty(BigInt(tie.clashId));
        },
      })
    : null;
  const arenaCommentary = arenaEnabled ? new ArenaCommentary(db, arenaCupService) : null;
  let arenaKeeper: ArenaKeeper | null = null;
  const arenaReader = arenaEnabled
    ? new ArenaClashReader({
        memeNameLookup: (tokenAddress) => arenaRegistry?.getMemeByAddress(tokenAddress)?.name ?? null,
        memeLogoLookup: (tokenAddress) => arenaRegistry?.getMemeByAddress(tokenAddress)?.imageUrl || arenaRegistry?.getMemeByAddress(tokenAddress)?.logoUrl || basestonkLogoUrl(tokenAddress),
        stockNameLookup: (tokenAddress) => stockListService?.getStockByAddress(tokenAddress)?.name ?? null,
        stockLogoLookup: (tokenAddress) => stockListService?.getStockByAddress(tokenAddress)?.iconUrl ?? null,
        store: arenaCupService
          ? {
              getTieForClash: async (clashId) => {
                const tie = await arenaCupService.getTieForClash(clashId);
                return tie ? { cupId: tie.cupId, round: tie.round, tieIndex: tie.tieIndex } : null;
              },
              getFeaturedClashIds: () => arenaCupService.getFeaturedClashIds(),
            }
          : null,
        livePrices: {
          getStartSnapshots: (clashId) =>
            arenaKeeper ? arenaKeeper.getStartSnapshots(clashId) : Promise.resolve(null),
          getMemePriceUsd: (tokenAddress) => arenaRegistry?.getPriceUsd(tokenAddress) ?? null,
          getStockNavUsd: (tokenAddress) => {
            const stock = stockListService?.getStockByAddress(tokenAddress);
            return stock && stock.hasNav && stock.navPrice !== null ? Number(stock.navPrice) : null;
          },
        },
      })
    : null;
  arenaKeeper = arenaEnabled && arenaRegistry && arenaReader
    ? new ArenaKeeper({
        registry: arenaRegistry,
        reader: arenaReader,
        stockList: stockListService,
        db,
        cupService: arenaCupService,
        commentary: arenaCommentary,
      })
    : null;
  chainCache.startWarmer();


  const calculateHealth = async (): Promise<HealthReport> => {
    const rpcStart = Date.now();
    const latestBlock = await getBlockNumberSafe();
    const rpcLatencyMs = Date.now() - rpcStart;

    const watermark = await socialIndexer.getWatermarkBlock();
    const lagBlocks =
      latestBlock !== null && watermark !== null
        ? Math.max(0, Number(latestBlock - watermark))
        : null;

    const feedAges = [coinbase.stalenessSec(), priceHeartbeat.stalenessSec()].filter((age): age is number => age !== null);
    const stalenessSec = feedAges.length > 0 ? Math.min(...feedAges) : null;

    let supabaseOk = false;
    if (db) {
      try {
        const { error } = await db.from("indexer_state").select("key").limit(1);
        supabaseOk = !error;
      } catch {
        supabaseOk = false;
      }
    }

    const bandwidth = meter.snapshot();
    meter.checkBudget();

    const degraded =
      latestBlock === null ||
      (lagBlocks !== null && lagBlocks > 1_000) ||
      (stalenessSec !== null && stalenessSec > 900);

    return {
      status: degraded ? "degraded" : "ok",
      uptimeSec: Math.round(process.uptime()),
      houseBots: houseBots?.status() ?? { running: false, configured: houseBotsConfigured() },
      chainEnv: config.chainEnv,
      seasonId: config.seasonId.toString(),
      signer: "configured",
      subsystems: {
        rpc: { ok: latestBlock !== null, latencyMs: rpcLatencyMs, latestBlock: latestBlock?.toString() ?? null },
        indexer: { ok: lagBlocks === null || lagBlocks <= 1_000, lagBlocks },
        priceFeed: { ok: stalenessSec === null || stalenessSec <= 900, stalenessSec },
        supabase: { ok: !db || supabaseOk, configured: db !== null },
      },
      bandwidth,
    };
  };

  let cachedHealth: { at: number; report: HealthReport } | null = null;
  let healthInFlight: Promise<HealthReport> | null = null;
  const buildHealth = async (): Promise<HealthReport> => {
    if (cachedHealth && Date.now() - cachedHealth.at < 30_000) {
      return {
        ...cachedHealth.report,
        uptimeSec: Math.round(process.uptime()),
        houseBots: houseBots?.status() ?? { running: false, configured: houseBotsConfigured() },
        bandwidth: meter.snapshot(),
      };
    }
    healthInFlight ??= calculateHealth();
    try {
      const report = await healthInFlight;
      cachedHealth = { at: Date.now(), report };
      return report;
    } finally {
      healthInFlight = null;
    }
  };


  const app = express();
  if (process.env.RENDER === "true") app.set("trust proxy", 1);
  const allowedOrigins = new Set(config.corsOrigins);
  app.use((req, res, next) => {
    const origin = req.header("Origin");
    if (origin && allowedOrigins.has(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
    }
    res.header("Access-Control-Allow-Methods", "GET,OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json());
  app.use(buildResearchRouter());
  app.use(buildRouter({ reader, lifecycle, priceFeed, cupPriceFeed, coingecko, chainCache, commentary: cryptoCommentary, health: buildHealth }));
  if (stockEnabled && stockLifecycle && stockPriceFeed && stockNavPoller && stockReader && stockTpAggregator) {
    app.use(buildStockRouter({
      reader: stockReader,
      lifecycle: stockLifecycle,
      priceFeed: stockPriceFeed,
      navPoller: stockNavPoller,
      tpAggregator: stockTpAggregator,
      commentary: stockCommentary,
    }));
  }
  if (stockMarketEnabled && stockListService && stockMarketReader) {
    app.use(buildStockMarketRouter({ listService: stockListService, reader: stockMarketReader }));
  }
  if (arenaEnabled && arenaRegistry && arenaReader) {
    app.use(buildArenaRouter({
      registry: arenaRegistry,
      reader: arenaReader,
      ratings: arenaRatings,
      cupService: arenaCupService,
      commentary: arenaCommentary,
    }));
  }
  app.get("/api/cup/matches/:id/commentary", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 0 || id > 62) { res.status(400).json({ error: "Invalid World Cup match" }); return; }
    if (!cupCommentary || !db) { res.status(503).json({ error: "World Cup commentary unavailable" }); return; }
    try {
      const lines = await cupCommentary.getLines(id);
      const tag = `W/"${id}-${lines.length}-${lines.at(-1)?.id ?? "empty"}"`;
      res.setHeader("ETag", tag);
      res.setHeader("Cache-Control", lines.some((line) => line.eventType === "ft") ? "public, max-age=3600" : "public, max-age=5, must-revalidate");
      if (req.headers["if-none-match"] === tag) { res.status(304).end(); return; }
      res.json({ lines });
    }
    catch (error) { logger.error("[CupCommentary] read failed", { id, error: String(error) }); res.status(503).json({ error: "Commentary temporarily unavailable" }); }
  });
  app.get("/api/cup/matches/:id/momentum", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 0 || id > 62) { res.status(400).json({ error: "Invalid World Cup match" }); return; }
    if (!cupCommentary || !db) { res.status(503).json({ error: "World Cup momentum unavailable" }); return; }
    try {
      const samples = await cupCommentary.getMomentum(id);
      res.setHeader("Cache-Control", "public, max-age=15, must-revalidate");
      res.json({ samples });
    } catch (error) {
      logger.error("[CupCommentary] momentum read failed", { id, error: String(error) });
      res.status(503).json({ error: "World Cup momentum temporarily unavailable" });
    }
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      logger.error("[api] unhandled route error", { error: String(err) });
      res
        .status(500)
        .json({ ok: false, code: "INTERNAL", message: "Something hiccuped on our side." });
    }
  );

  const httpServer = createServer(app);
  const liveWs = new LiveWsServer(lifecycle);
  liveWs.attach(httpServer, "/ws");


  httpServer.listen(config.port, async () => {
    houseBots?.start();
    logger.info(`[backend] listening on :${config.port}`);
    try {
      await lifecycle.start();
    } catch (err) {
      logger.error("[backend] lifecycle failed to start", { error: String(err) });
    }
    if (stockEnabled && stockNavPoller && stockLifecycle && stockCheckpointSubmitter) {
      stockNavPoller.start();
      try { await stockLifecycle.start(); }
      catch (err) { logger.error("[backend] stock lifecycle failed to start", { error: String(err) }); }
      try { stockCheckpointSubmitter.start(); }
      catch (err) { logger.error("[backend] stock checkpoint submitter failed to start", { error: String(err) }); }
    }
    if (stockMarketEnabled && stockListService) {
      stockListService.start();
      if (stockNavPoller) {
        stockNavPoller.on("status", (status) => stockListService.setHot(status === "polling"));
      }
    }
    jackpotCampaign.start();
    if (cupLifecycle) {
      try {
        await cupLifecycle.start();
      } catch (err) {
        logger.error("[backend] cup lifecycle failed to start", { error: String(err) });
      }
    }
    if (cupCommentary) {
      try { await cupCommentary.start(); }
      catch (err) { logger.error("[backend] cup commentary failed to start", { error: String(err) }); }
    }
    for (const commentary of [cryptoCommentary, stockCommentary]) {
      try { await commentary?.start(); }
      catch (err) { logger.error("[backend] league commentary failed to start", { error: String(err) }); }
    }
    try {
      checkpointSubmitter.start();
    } catch (err) {
      logger.error("[backend] checkpoint submitter failed to start", { error: String(err) });
    }
    try {
      factoryKeeper.start();
      previousFactoryKeeper?.start();
      newFactoryKeeper?.start();
    } catch (err) {
      logger.error("[backend] factory keeper failed to start", { error: String(err) });
    }
    try {
      stockMarketKeeper?.start();
    } catch (err) {
      logger.error("[backend] stock market keeper failed to start", { error: String(err) });
    }
    try {
      await stockMarketIndexer?.start();
    } catch (err) {
      logger.error("[backend] stock market indexer failed to start", { error: String(err) });
    }
    if (arenaEnabled && arenaRegistry) {
      arenaRegistry.start();
    }
    try {
      await arenaCommentary?.start();
    } catch (err) {
      logger.error("[backend] arena commentary failed to start", { error: String(err) });
    }
    try {
      arenaKeeper?.start();
    } catch (err) {
      logger.error("[backend] arena keeper failed to start", { error: String(err) });
    }
    try {
      performanceIndexer.start();
      await socialIndexer.start();
    } catch (err) {
      logger.error("[backend] social indexer failed to start", { error: String(err) });
    }
    try {
      await cupLeaderboardIndexer.start();
      await liveCupLeaderboardIndexer?.start();
    } catch (err) {
      logger.error("[backend] cup leaderboard indexer failed to start", { error: String(err) });
    }
  });


  const shutdown = async (signal: string) => {
    logger.info("[backend] shutting down", { signal });
    setTimeout(() => process.exit(1), 10_000).unref();
    liveWs.stop();
    await houseBots?.stop().catch(() => logger.error("[HouseBots] shutdown journal flush failed; lease will expire"));
    jackpotCampaign.stop();
    stockLifecycle?.stop();
    stockNavPoller?.stop();
    stockCheckpointSubmitter?.stop();
    stockMarketKeeper?.stop();
    stockMarketIndexer?.stop();
    stockListService?.stop();
    arenaKeeper?.stop();
    arenaRegistry?.stop();
    arenaCommentary?.stop();
    lifecycle.stop();
    cupLifecycle?.stop();
    cupCommentary?.stop();
    cryptoCommentary.stop();
    stockCommentary?.stop();
    checkpointSubmitter.stop();
    factoryKeeper.stop();
    previousFactoryKeeper?.stop();
    newFactoryKeeper?.stop();
    performanceIndexer.stop();
    socialIndexer.stop();
    cupLeaderboardIndexer.stop();
    liveCupLeaderboardIndexer?.stop();
    chainCache.stop();
    coinbase.stop();
    priceHeartbeat.stop();
    coingecko.stop();
    httpServer.close(() => {
      logger.info("[backend] shutdown complete");
      process.exit(0);
    });

  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error("[backend] fatal boot error", { error: String(err) });
  process.exit(1);
});

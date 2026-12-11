/** Stock League documentation. Scoring revised Nov 27 2026; page updated Nov 28. */

export interface DocsSection {
  slug: string;
  title: string;
  group: "stock-league";
  updated: string;
  body: string;
}

export interface StockTeam {
  teamId: number;
  name: string;
  ticker: string;
  symbol: string;
  sector: string;
}

export interface ScoringBand {
  minMoveBps: number;
  maxMoveBps: number;
  goals: number;
}

export const STOCK_GOAL_BAND_EDGES_BPS = [10, 25, 75, 150, 300, 600] as const;
export const STOCK_GOAL_TAIL_STEP_BPS = 300;
/** Raw volatile cap: 3% = 300 bps. Above this, circuit breaker review. */
export const STOCK_VOLATILE_CAP_BPS = 300;
/** Hard circuit breaker, same as crypto: plus or minus 30%. */
export const STOCK_CIRCUIT_BREAKER_SPIKE_BPS = 3000;
/** Points for a win, a draw, a loss. */
export const STOCK_POINTS_WIN = 3;
export const STOCK_POINTS_DRAW = 1;
export const STOCK_POINTS_LOSS = 0;
/** Forfeit scoreline when one team has no performance. */
export const STOCK_FORFEIT_HOME_GOALS = 0;
export const STOCK_FORFEIT_AWAY_GOALS = 3;
/** Pool economics, same as the crypto league. */
export const STOCK_POOL_FEE_BPS = 700;
export const STOCK_FIXTURE_SEED_TICK = 250;
export const STOCK_MIN_STAKE_TICK = 10;
/** Season window. */
export const STOCK_SEASON_START = "2026-11-26";
export const STOCK_SEASON_END = "2026-12-16";
export const STOCK_TEAM_COUNT = 12;
export const STOCK_ROUND_COUNT = 22;
export const STOCK_FIXTURES_PER_ROUND = 6;
export const STOCK_FIXTURE_COUNT = 132;
export const STOCK_MATCHDAY_COUNT = 21;
/** Dec 16 finale hosts rounds 21 and 22 in two waves, 12 fixtures. */
export const STOCK_FINALE_DATE = "2026-12-16";
export const STOCK_FINALE_FIXTURES = 12;
/** Last-NAV fallback: a pre-kickoff NAV no older than the configured 24h
 * bound measured at full time, with a healthy but quiet feed. The grace
 * for an in-window NAV is separate; every carried-over NAV use is logged.
 * The rule never fabricates a price and does not fix a team with no NAV. */
export const STOCK_LAST_NAV_MAX_AGE_HOURS = 24;
/** Price feed. */
export const STOCK_NAV_ORACLE_REGISTRY =
  "0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD";
export const STOCK_TICK_TOKEN =
  "0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b";
/** Deployed 22-team StockMatchRegistry, fixtureCount 231. Superseded, it
 * CANNOT be reused for the 12-team season. Kept here so no one wires the
 * new season to it by mistake. */
export const STOCK_LEGACY_22_TEAM_MATCH_REGISTRY =
  "0xc3a04de16ec15947d39ac1c27914c67e480ba019";
/** Table tiebreak order, same as the crypto league. */
export const STOCK_TIEBREAK_ORDER = [
  "points",
  "goal difference",
  "goals scored",
  "wins",
  "fewest losses",
] as const;

/**
 * Season 1 roster, teamId 0 to 11, in locked order. All Coinbase B20,
 * symbol is the ticker plus `c`. All 12 verified with a live NAV on
 * Nov 18 2026. INTC, SNDK, and SPCX are new, not in the 22-team roster.
 */
export const STOCK_ROSTER: StockTeam[] = [
  { teamId: 0, name: "NVIDIA", ticker: "NVDA", symbol: "NVDAc", sector: "Semiconductors" },
  { teamId: 1, name: "Apple", ticker: "AAPL", symbol: "AAPLc", sector: "Consumer electronics" },
  { teamId: 2, name: "Microsoft", ticker: "MSFT", symbol: "MSFTc", sector: "Software" },
  { teamId: 3, name: "Amazon", ticker: "AMZN", symbol: "AMZNc", sector: "E-commerce and cloud" },
  { teamId: 4, name: "Alphabet", ticker: "GOOGL", symbol: "GOOGLc", sector: "Internet" },
  { teamId: 5, name: "Meta", ticker: "META", symbol: "METAc", sector: "Social media" },
  { teamId: 6, name: "Tesla", ticker: "TSLA", symbol: "TSLAc", sector: "Electric vehicles" },
  { teamId: 7, name: "Strategy", ticker: "MSTR", symbol: "MSTRc", sector: "Bitcoin treasury" },
  { teamId: 8, name: "Circle", ticker: "CRCL", symbol: "CRCLc", sector: "Stablecoins" },
  { teamId: 9, name: "Intel", ticker: "INTC", symbol: "INTCc", sector: "Semiconductors" },
  { teamId: 10, name: "SanDisk", ticker: "SNDK", symbol: "SNDKc", sector: "Data storage" },
  { teamId: 11, name: "SpaceX", ticker: "SPCX", symbol: "SPCXc", sector: "Space exploration" },
];

/**
 * The 13 sidelined teams from the superseded 22-team plan. They return for
 * Season 2. GameStop and AMC headline the Meme Arena later. Recorded here
 * so the Season 2 roster and the future price-target market list (all 22
 * stocks, not just the 12 league teams) start from one list.
 */
export const STOCK_SIDELINED_TEAMS: StockTeam[] = [
  { teamId: -1, name: "AMD", ticker: "AMD", symbol: "AMDc", sector: "Semiconductors" },
  { teamId: -1, name: "Netflix", ticker: "NFLX", symbol: "NFLXc", sector: "Streaming" },
  { teamId: -1, name: "Broadcom", ticker: "AVGO", symbol: "AVGOc", sector: "Semiconductors" },
  { teamId: -1, name: "Palantir", ticker: "PLTR", symbol: "PLTRc", sector: "Software" },
  { teamId: -1, name: "Oracle", ticker: "ORCL", symbol: "ORCLc", sector: "Software" },
  { teamId: -1, name: "Salesforce", ticker: "CRM", symbol: "CRMc", sector: "Software" },
  { teamId: -1, name: "JPMorgan", ticker: "JPM", symbol: "JPMc", sector: "Banking" },
  { teamId: -1, name: "Visa", ticker: "V", symbol: "Vc", sector: "Payments" },
  { teamId: -1, name: "Eli Lilly", ticker: "LLY", symbol: "LLYc", sector: "Pharmaceuticals" },
  { teamId: -1, name: "Disney", ticker: "DIS", symbol: "DISc", sector: "Entertainment" },
  { teamId: -1, name: "Robinhood", ticker: "HOOD", symbol: "HOODc", sector: "Brokerage" },
  { teamId: -1, name: "GameStop", ticker: "GME", symbol: "GMEc", sector: "Retail, meme" },
  { teamId: -1, name: "AMC", ticker: "AMC", symbol: "AMCc", sector: "Cinemas, meme" },
];

/** Absolute move bands; the last band continues with 300-bps steps. */
export const STOCK_SCORING_BANDS: ScoringBand[] = [
  { minMoveBps: 0, maxMoveBps: 9, goals: 0 },
  { minMoveBps: 10, maxMoveBps: 24, goals: 1 },
  { minMoveBps: 25, maxMoveBps: 74, goals: 2 },
  { minMoveBps: 75, maxMoveBps: 149, goals: 3 },
  { minMoveBps: 150, maxMoveBps: 299, goals: 4 },
  { minMoveBps: 300, maxMoveBps: 599, goals: 5 },
  { minMoveBps: 600, maxMoveBps: 899, goals: 6 },
];

/** Signed integer basis points to goals, matching StockPriceOracle. */
export function stockRawGoals(moveBps: number): number {
  const bps = Math.trunc(moveBps);
  const magnitude = Math.abs(bps);
  const band = STOCK_GOAL_BAND_EDGES_BPS.findIndex(edge => magnitude < edge);
  const goals = band >= 0 ? band : 6 + Math.floor((magnitude - 600) / STOCK_GOAL_TAIL_STEP_BPS);
  return bps < 0 ? -goals : goals;
}

/** Negative raw goals transfer to the opponent, without a cap. */
export function stockScoreline(rawHome: number, rawAway: number): [number, number] {
  return [Math.max(0, rawHome) + Math.max(0, -rawAway), Math.max(0, rawAway) + Math.max(0, -rawHome)];
}

/** Points for a result: "W" win, "D" draw, "L" loss. */
export function stockPoints(result: "W" | "D" | "L"): number {
  if (result === "W") return STOCK_POINTS_WIN;
  if (result === "D") return STOCK_POINTS_DRAW;
  return STOCK_POINTS_LOSS;
}

export const STOCK_SCORING_SECTION: DocsSection = {
  slug: "stock-league/scoring",
  title: "Stock League scoring",
  group: "stock-league",
  updated: "2026-12-11",
  body: [
    "A stock league match lasts 1 hour. Stock goals use bands over the absolute price move, after truncation to integer basis points: under 0.10% scores 0; 0.10% scores 1, 0.25% scores 2, 0.75% scores 3, 1.50% scores 4, 3.00% scores 5, and 6.00% scores 6. Beyond 6.00%, each full extra 3.00% adds one goal. There is no goal cap.",
    "",
    "Moves truncate to signed integer basis points before band selection. Negative goals transfer to the opponent. No half-up rounding is applied.",
    "",
    "No-negative scorelines, exactly like the crypto league: G_home = max(0, r_h) + max(0, -r_a), G_away = max(0, r_a) + max(0, -r_h). A team's fall counts as goals for its opponent, so no scoreline ever goes below zero.",
    "",
    "No goal cap applies. A raw move above 3% is flagged for review, while the separate hard circuit breaker can pause settlement for plus or minus 30% raw moves.",
    "",
    "Points: 3 for a win, 1 for a draw, 0 for a loss. Table tiebreak, in order: points, then goal difference, then goals scored, then wins, then fewest losses.",
    "",
    "Forfeit: if a stock has no performance for the match period, that team forfeits and the opponent wins 3-0, marked FORFEIT. If both teams have no performance, the match is void and stakes are refunded 1:1 in full.",
    "",
    "Last-NAV rule, approved Nov 18 2026: when the feed is healthy but quiet, the backend accepts the last NAV as the end price, as long as that NAV is no older than the configured 24-hour fallback bound measured at full time, with a NAV published at or before kickoff. The backend never fabricates a price, it only reuses a real, published NAV, and every use of a carried-over NAV is logged. The rule does not fix a team with no NAV at all, which is why the roster shrank from 22 teams to 12.",
    "",
    "Price feed: Chainlink NAV via the Base Tokenized Stocks API, oracle registry 0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD. If the last NAV is older than the configured 24-hour age bound at full time, or the feed is unhealthy, the snapshot is blocked, exactly like the crypto league. CoinGecko is the last resort only, and only if it has a price. Dinari is not a fallback: its API is enterprise and key-gated, and it is used only if the user supplies a DINARI_API_KEY_ID.",
    "",
    "Season 1: 12 teams, double round-robin, 22 rounds, 6 fixtures per round, 132 fixtures, 21 matchdays, Nov 26 to Dec 16 2026. The Dec 16 finale hosts rounds 21 and 22 in two waves (morning and evening), 12 fixtures that day. 1-hour matches, staggered randomly across each matchday.",
    "",
    "Season 1 uses a dedicated 12-team registry and a 132-fixture schedule. Historical 22-team registries are separate deployments; use the current contract directory when verifying a result.",
    "",
    "Crypto uses a fixed 0.5% per goal with half-up rounding. Stocks use bands over integer basis points and no goal cap.",
  ].join("\n"),
};

export const STOCK_HOW_TO_PLAY_SECTION: DocsSection = {
  slug: "stock-league/how-to-play",
  title: "Stock League: how to play",
  group: "stock-league",
  updated: "2026-12-11",
  body: [
    "If you already play the crypto league, you already know this game. The stock league is the same game with different teams: tokenized stocks on Base instead of cryptocurrencies.",
    "",
    "1. Sign in and get TICK. TICK is the same ERC-20 staking token used across all of TICKR, and your balance is shared between the crypto league and the stock league. Minimum stake is 10 TICK.",
    "",
    "2. Open /stocks, or filter Fixtures to Stocks. Choose a match before betting closes. /stock redirects to /stocks.",
    "",
    "3. Choose your outcome, home win, draw, or away win, enter your TICK amount, and confirm. Every match pool is seeded with 250 TICK.",
    "",
    "4. Watch the match live. Price moves select goal bands; goals can appear or disappear before settlement. Reference NAV can remain unchanged between updates.",
    "",
    "5. Claim after settlement. At full time the backend submits the end prices on chain and the match settles. Winners share the total pool minus a 7% fee, in proportion to stake. If nobody backed the winning outcome, the whole pool goes to the Tickr treasury.",
    "",
    "Forfeit and void: if one stock has no performance for the match period, that team forfeits and the opponent wins 3-0, marked FORFEIT. If both stocks have no performance, the match is void and every stake is refunded 1:1 in full.",
    "",
    "Stale prices and the last-NAV rule: when the feed is healthy but quiet, the backend accepts the last NAV as the end price, as long as that NAV is no older than the configured 24-hour fallback bound measured at full time, with a NAV published at or before kickoff. The backend never fabricates a price, and every use of a carried-over NAV is logged. The rule does not fix a team with no NAV at all, which is why the roster shrank from 22 teams to 12.",
    "",
    "TickrPoints (TP): one unified leaderboard for all of TICKR. Stock league results count toward the same TP total as crypto league results. There is no separate stock leaderboard, because the crypto PlayerStats contract has a one-time setter for its prediction pool and it is already set to the crypto pool, so the stock pool cannot write to it. The backend aggregates crypto and stock results off chain into one unified TP total.",
  ].join("\n"),
};

export const STOCK_FAQ_SECTION: DocsSection = {
  slug: "stock-league/faq",
  title: "Stock League FAQ",
  group: "stock-league",
  updated: "2026-12-11",
  body: [
    "How are stock goals calculated? Stock goals use bands over the absolute price move, after truncation to integer basis points: under 0.10% scores 0; 0.10% scores 1, 0.25% scores 2, 0.75% scores 3, 1.50% scores 4, 3.00% scores 5, and 6.00% scores 6. Beyond 6.00%, each full extra 3.00% adds one goal. There is no goal cap.",
    "",
    "Why are stock matches 1 hour? They share the crypto league match duration, with stock-specific banded scoring.",
    "",
    "Why 12 teams? The Nov 16 plan had 22 teams, but on Nov 17 the Coinbase tokenized stocks API returned far fewer live NAV prices, and 13 of the 22 rostered teams had no usable NAV at all. The roster was cut on Nov 18 to the 12 teams with a live NAV. 12 teams gives a double round-robin, 22 rounds, 6 fixtures per round, 132 fixtures, Nov 26 to Dec 16 2026. Nov 26 to Dec 16 inclusive is 21 days, so the Dec 16 finale hosts rounds 21 and 22 in two waves (morning and evening), 12 fixtures that day.",
    "",
    "What is NAV? Net Asset Value: the reference value of the tokenized stock, based on the underlying share price. The Base Tokenized Stocks API returns nav_price, nav_price_updated_at, and the current multiplier per token. The on-chain oracle registry is 0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD.",
    "",
    "What happens if the NAV is stale? Under the last-NAV rule, approved Nov 18 2026, when the feed is healthy but quiet the backend accepts the last NAV as the end price, as long as that NAV is no older than the configured 24-hour fallback bound measured at full time, with a NAV published at or before kickoff. The backend never fabricates a price, and every use of a carried-over NAV is logged. If the last NAV is older than the configured 24-hour age bound at full time, or the feed is unhealthy, the snapshot is blocked. The rule does not fix a team with no NAV at all, which is why the roster shrank from 22 teams to 12.",
    "",
    "What is a forfeit? If a stock has no performance for the match period, that team forfeits and the opponent wins 3-0, marked FORFEIT. If both teams have no performance, the match is void and stakes are refunded 1:1 in full. A stock that falls hard still played the match. Only a missing price, not a bad price, causes a forfeit.",
    "",
    "Where can I verify the deployment? Use the Contracts page for the active 12-team stock stack and the How to verify guide to compare a fixture with its recorded snapshots and result. Historical 22-team registries are separate deployments.",
    "",
    "What is Dinari? The other issuer of tokenized stocks on Base, issuing dShares with plain ticker symbols. Its API is enterprise and key-gated, not a free public price feed, so it is not a drop-in fallback. It is used only if the user supplies a DINARI_API_KEY_ID. Dinari-only stocks sit out Season 1.",
    "",
    "Can stocks outside the league appear in price-target markets? Yes. Permissionless stock price-target markets are available, including supported stocks outside the 12-team league roster. Check the current creation list and NAV availability; the supported list can change. Above wins strictly above the target, and equal or lower resolves Below. Creation requires a 250 TICK seed; stake fees total 6% (3% treasury, 2% creator, 1% resolver).",
    "",
    "Why is there no separate stock leaderboard? The crypto PlayerStats contract has a one-time setter for its prediction pool, and it is already set to the crypto pool, so the stock pool cannot write to it. The backend aggregates crypto and stock results off chain into one unified TP leaderboard.",
    "",
    "Are the stock contracts upgradeable? Yes. The stock stack uses the UUPS upgradeable pattern, so logic contracts can be upgraded through the proxy without redeploying the whole stack or losing state. That is a change from the crypto league and cup, where one-time setters forced a full fresh stack redeploy for any scoring or logic change.",
    "",
    "How does the stock league use data? Price loops poll the NAV feed and use cached hot/idle paths. Actual bandwidth depends on deployment settings, traffic and provider responses; it is not guaranteed to equal crypto-league usage.",
  ].join("\n"),
};

export const STOCK_GLOSSARY_SECTION: DocsSection = {
  slug: "stock-league/glossary",
  title: "Stock League glossary",
  group: "stock-league",
  updated: "2026-12-11",
  body: [
    "NAV: the tokenized stock reference value. Basis point: 0.01%; 100 bps equals 1%. Snapshot: an accepted price recorded for kickoff or full time. Checkpoint: a scheduled price observation; it does not settle a match.\n\nLast-NAV rule: at full time, a healthy quiet feed may reuse a NAV published at or before kickoff and no older than the configured 24-hour age bound at full time. A missing NAV or an outage does not qualify.\n\nForfeit: a settled 0-3 loss when only one team lacks usable performance. Void: no match outcome; stakes can be claimed back 1:1. A large fall by itself is not a forfeit.\n\nDouble round robin: every team plays every other team twice. Twelve teams produce 22 rounds and 132 fixtures. A round has six fixtures; a calendar matchday may contain more than one round.\n\nParimutuel: winners share a distributable pool in proportion to their winning stake. League fixture fees and market fees differ. TICK: the testnet ERC-20 staking token, with no monetary value. TP: offchain leaderboard points, separate from TICK.\n\nStaking window: the period when a contract accepts stakes. League fixtures close five minutes before full time; Arena clashes close at window start. Check the actual market deadline.\n\nUUPS: an upgradeable proxy pattern used by the stock stack. Proxy state persists across authorized logic upgrades; the upgrade authority is part of the trust model. B20: Coinbase tokenized stocks used for the league roster. Dinari: a separate issuer whose price API is not assumed to be an available fallback.",
  ].join("\n"),
};

/** All stock league docs sections, in navigation order. */
export const STOCK_DOCS_SECTIONS: DocsSection[] = [
  STOCK_SCORING_SECTION,
  STOCK_HOW_TO_PLAY_SECTION,
  STOCK_FAQ_SECTION,
  STOCK_GLOSSARY_SECTION,
];

/**
 * Stock league versus crypto league, for the docs comparison table.
 * Only the goal threshold, the feed, the goal cap, the volatile cap, and the
 * forfeit and void rules differ. Everything else is the same game.
 */
export const STOCK_VS_CRYPTO = [
  { label: "Goal threshold", crypto: "1 goal = 0.5% (50 bps)", stock: "Banded: first goal at 0.10%, then 0.25%, 0.75%, 1.50%, 3.00%, 6.00%" },
  { label: "Match window", crypto: "1 hour", stock: "1 hour" },
  { label: "Price feed", crypto: "Coinbase, Binance, CoinGecko", stock: "Chainlink NAV via Base API, CoinGecko last resort" },
  { label: "Rounding", crypto: "Half-up", stock: "Truncate to integer bps, then select band" },
  { label: "No-negative scorelines", crypto: "Yes", stock: "Yes, same formula" },
  { label: "Points", crypto: "3 / 1 / 0", stock: "3 / 1 / 0" },
  { label: "Table tiebreak", crypto: "Points, GD, GF, wins, fewest losses", stock: "Same order" },
  { label: "Goal cap", crypto: "None stated", stock: "None" },
  { label: "Volatile cap", crypto: "None stated", stock: "3% raw, plus circuit breaker review" },
  { label: "Circuit breaker", crypto: "Plus or minus 30% raw spike", stock: "Same" },
  { label: "Forfeit", crypto: "None stated", stock: "No performance, 0-3, marked FORFEIT" },
  { label: "Void", crypto: "None stated", stock: "Both no performance, stakes refunded 1:1" },
  { label: "Pool fee", crypto: "7%", stock: "7%" },
  { label: "Fixture seed", crypto: "250 TICK", stock: "250 TICK" },
  { label: "Minimum stake", crypto: "10 TICK", stock: "10 TICK" },
  { label: "Staking token", crypto: "TICK", stock: "TICK, same token" },
  { label: "TP leaderboard", crypto: "Unified", stock: "Unified, same leaderboard" },
] as const;

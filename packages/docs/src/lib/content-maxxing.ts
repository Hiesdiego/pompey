import type { Doc, DocSection } from "./content-types";

const APP = "https://tickrbase.top";
const API = "https://tickr-backend-ke9k.onrender.com";
const reviewed = "2026-12-11";

// Historical receipts supplied with the campaign pack, not a live API cache.
// Keep stake volume and open-market seed separate; this is not platform volume.
export const campaignSnapshot = {
  asOf: "2026-12-11T18:30:00+01:00",
  label: "December 11, 2026, 18:30 WAT (17:30 UTC)",
  markets: { created: 122, resolved: 96, open: 26 },
  fixtures: { scheduled: 132, settled: 67, voided: 25, forfeited: 0 },
  tick: { picks: 53958, openMarketSeed: 6500, combined: 60458 },
  testers: { active: 128, newSinceCampaign: 126, reportedOn: "2026-12-10" },
} as const;

export const stockScoringTable = {
  caption: "Stock goals from each team's absolute move, after truncating to integer basis points",
  headers: ["Absolute move", "Raw goals"],
  rows: [
    ["Under 0.10%", "0"],
    ["0.10% to under 0.25%", "1"],
    ["0.25% to under 0.75%", "2"],
    ["0.75% to under 1.50%", "3"],
    ["1.50% to under 3.00%", "4"],
    ["3.00% to under 6.00%", "5"],
    ["6.00% and above", "6 + one per full extra 3.00%; no goal cap"],
  ],
};

export const contractSections: DocSection[] = [
  {
    id: "network", title: "Network and trust", paragraphs: [
      "These are Base Sepolia testnet deployments (chain ID 84532), recorded for the December 11, 2026 campaign documentation. Confirm the active app configuration before transacting. Testnet TICK has no monetary value.",
      "Explorer links identify the relevant contracts. An address listing is not an audit or a guarantee that explorer source verification is available. Stock proxy logic can change after this snapshot; inspect the proxy's current implementation on the explorer.",
    ],
  },
  {
    id: "stock-league", title: "Stock league", paragraphs: [
      "The stock stack uses UUPS proxies: authorized upgrades can replace logic while retaining proxy addresses and state. This makes the upgrade authority part of the trust model. Fixture scheduling is separate from price submission and settlement.",
    ], links: [
      { label: "StockTeamRegistry", address: "0x7c506a895d84363af3a63e730cbf4fa0b956cf1b", description: "Stock team identities" },
      { label: "StockMatchRegistry", address: "0x1f5be62901e7cb2981ef70ede824c34a303aedbe", description: "Fixture windows and settlement state" },
      { label: "StockPriceOracle", address: "0xd0620e22ef3063d31067e23d11c4436b36952615", description: "Recorded prices and banded score calculation" },
      { label: "StockResultEngine", address: "0x6dd6131a02dfebc211cadacd1f15324a841d7d55", description: "Official results and league table" },
      { label: "StockPredictionPool", address: "0xd36fc87d56fb838e7c48cc22a761f7ec76401a49", description: "Fixture stakes, payouts and refund claims" },
    ],
  },
  {
    id: "stock-markets", title: "Stock price-target markets", paragraphs: [
      "The campaign pack records deployment block 61011943. Markets receive a 250 TICK creation seed. Stake fees are 3% treasury, 2% creator and 1% resolver. If nobody backed the winning outcome, the pool is swept to the treasury.",
    ], links: [
      { label: "StockMarketFactory — proxy", address: "0x8b7673bb0f04bc52b3f7f8b622969b6be5df3e0c", description: "Use this address for market state and transactions" },
      { label: "StockMarketFactory — recorded implementation", address: "0x1acebd39109cabf02bdcbc616c1d191d8c1b92bd", description: "Campaign snapshot of logic; verify the current implementation through the proxy" },
    ],
  },
  {
    id: "meme-arena", title: "Meme Arena", paragraphs: [
      "The campaign pack records deployment block 61843347. Clash creation pulls the 250 TICK seed from the caller; system-created clashes therefore require the backend signer to have TICK and allowance. User-created clashes use the creator's funds.",
      "BaseStonk owns its stock-paired trading pools. TICKR reads their market data and does not own those pools.",
    ], links: [
      { label: "MemeClashFactory", address: "0x9aad32a641c96b745f12374e2e8db0cbd61b53a5", description: "Clash windows, snapshots, stakes and claims" },
    ],
  },
  {
    id: "tick", title: "TICK", paragraphs: [
      "TICK is the shared ERC-20 staking token for the crypto league, stock league and Arena. This testnet deployment date is not a mainnet token launch date.",
    ], links: [
      { label: "TICK — Base Sepolia", address: "0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b", description: "Testnet staking token; no monetary value" },
    ],
  },
  {
    id: "crypto-league", title: "Crypto league — Season 2", paragraphs: [
      "The campaign pack records Season 2 from October 2, 2026, deployment block 47568821. This stack uses one-time wiring setters. A changed oracle or result engine can require redeploying dependent contracts and regenerating fixtures; it does not share the stock stack's proxy upgrade path.",
    ], links: [
      { label: "MatchRegistry", address: "0xd5b0d27bb9c523ed777f355191a9dd2dcbee0c62", description: "Season 2 fixtures" },
      { label: "TeamRegistry", address: "0x352e6fce9c07de4bf3e187ce93a0120db05d2ea8", description: "Crypto team identities" },
      { label: "MarketFactory", address: "0x915c36ffb6fe3cd65780fcafa2b489ce6eafdca1", description: "Crypto market templates" },
      { label: "PriceOracle", address: "0x2814bd64f7774eccd5dc11a792f15fecdfebdf90", description: "Crypto price snapshots" },
      { label: "ResultEngine", address: "0x82e00f543ddf320eec4447fd16810852bda4ec12", description: "Official crypto results" },
      { label: "PredictionPool", address: "0xc47358e69d145f94728796a337ec14401641700f", description: "League stakes, settlement, payouts and void claims" },
    ],
  },
  {
    id: "crypto-cup", title: "Crypto Price World Cup", paragraphs: [
      "The Crypto Price World Cup is separate from the Arena's Weekly Meme Cup. Use the relevant cup contract and market type when checking a result or claim.",
    ], links: [
      { label: "CupRegistry", address: "0x45b8f0ef96b919184659bee98c7503834d167238", description: "Crypto Cup bracket and fixtures" },
      { label: "CupEngine", address: "0xe22c3b9bd80ae591d8ef3da6f208b05b2913752f", description: "Crypto Cup result engine" },
      { label: "DisputeBallot", address: "0x5649588288c98abdca6bcb7eb767a1611ca32179", description: "Crypto Cup dispute component" },
      { label: "CupPool", address: "0x9b2527c88f806fe34c166edb4784f60483b0864b", description: "Crypto Cup prediction markets" },
      { label: "CupMatchPool", address: "0x871d9d44296f1bd09db0c096e69a130c33d7bc48", description: "Dedicated Crypto Cup match staking pool" },
    ],
  },
  { id: "verify", title: "Verify a result", paragraphs: ["Record the fixture ID, season and network, then compare the oracle snapshots, settlement events and pool state."], resources: [{ label: "Step-by-step verification guide", href: "/how-to-verify" }] },
];

export const CONTRACTS_DOC: Doc = {
  slug: "contracts", title: "Smart contracts", description: "Base Sepolia deployment directory for the stock league, markets, Arena and crypto competitions.",
  group: "Developers", readTime: "6 min", updatedAt: reviewed, sections: contractSections,
};

const marketReceipts = (): DocSection => ({
  id: "campaign-snapshot", title: "Campaign snapshot", paragraphs: [
    `Snapshot: ${campaignSnapshot.label}. These are dated figures supplied with the campaign pack, rather than counters refreshed on each visit.`,
  ], table: {
    caption: "Stocks Maxxing — supplied historical snapshot",
    headers: ["Measure", "Recorded value"],
    rows: [
      ["Stock markets created / resolved / open", `${campaignSnapshot.markets.created} / ${campaignSnapshot.markets.resolved} / ${campaignSnapshot.markets.open}`],
      ["Stock fixtures settled / voided / forfeited", `${campaignSnapshot.fixtures.settled} / ${campaignSnapshot.fixtures.voided} / ${campaignSnapshot.fixtures.forfeited} of ${campaignSnapshot.fixtures.scheduled} scheduled`],
      ["Stock-market picks", `${campaignSnapshot.tick.picks.toLocaleString("en-US")} TICK`],
      ["Seed on open stock markets", `${campaignSnapshot.tick.openMarketSeed.toLocaleString("en-US")} TICK`],
      ["Combined stock-market amount", `${campaignSnapshot.tick.combined.toLocaleString("en-US")} TICK`],
      ["Active testers (reported December 10)", `${campaignSnapshot.testers.active} total; ${campaignSnapshot.testers.newSinceCampaign} new since the campaign began`],
    ],
  }, note: "Active testers is a user-reported combined account count, including automated house accounts, without a separate breakdown. The combined TICK amount includes creation seed and excludes league fixture stakes. It is not total platform volume or revenue. Automated house accounts also create markets and place stakes; this snapshot does not separate their activity.",
  resources: [{ label: "Metric definitions and sources", href: "/metrics" }],
});

export const MAXXING_DOCS: Doc[] = [
  {
    slug: "stocks-maxxing", title: "Stocks Maxxing: start here", group: "Start here", readTime: "5 min", updatedAt: reviewed,
    description: "A judge's guide to the stock league, permissionless markets and Meme Arena, with routes to verify the results.",
    sections: [
      { id: "what-is-tickr", title: "Tokenized stocks meet a football league", paragraphs: [
        "TICKR is a prediction game on Base where tokenized stocks play a football-style league and players predict their next move. Price performance becomes goals; TICK stakes form onchain prediction pools.",
        "The current build runs on Base Sepolia testnet. Testnet TICK has no monetary value. Mainnet is planned for H1 2027; this is a roadmap target, not a confirmed token launch date.",
      ], resources: [
        { label: "Play the stock league", href: `${APP}/stocks` },
        { label: "Watch the campaign demo on X", href: "https://x.com/tickrbase/status/2131185747801862313" },
        { label: "Follow TICKR", href: "https://x.com/tickrbase" },
      ] },
      { id: "what-shipped", title: "What shipped during Stocks Maxxing", paragraphs: [
        "Before the campaign, TICK was used to back crypto teams. Stocks Maxxing added the stock league, permissionless stock price-target markets, and a Meme Arena for BaseStonk memes and their paired stocks.",
      ], bullets: [
        "Stock League: 12 teams, 132 fixtures, 22 rounds and six fixtures per round; double round robin. Season 1 runs November 26 to December 16, 2026.",
        "Stock price-target markets: anyone can create and seed a Yes/No prediction, including stocks beyond the league roster.",
        "Stock Meme Arena: open outperform clashes, a Weekly Meme Cup and rankings from cup advancement.",
      ] },
      marketReceipts(),
      { id: "play", title: "How the stock league works", paragraphs: [
        "The teams are NVDA, AAPL, MSFT, AMZN, GOOGL, META, TSLA, MSTR, CRCL, INTC, SNDK and SPCX. Fixtures run for one hour. Kickoffs are revealed within the matchday window shortly before play.",
        "Sign in, get testnet TICK, then choose home win, draw or away win on an open fixture. The minimum stake is 10 TICK and each match pool has a 250 TICK seed. Check the displayed staking deadline; league staking closes five minutes before full time.",
        "Winners claim their proportional share after the configured fixture fee (7% in the documented stock setup). If nobody backed the winning outcome, the pool goes to the treasury. A void uses a separate 1:1 refund claim.",
      ], resources: [{ label: "Stock League: how to play", href: "/stock-league/how-to-play" }, { label: "Stock League FAQ", href: "/stock-league/faq" }] },
      { id: "scoring-and-prices", title: "Scoring and price sources", paragraphs: [
        "Stock scoring uses bands rather than the crypto league's linear goal scale. Positive raw goals stay with the team; negative raw goals become goals for the opponent. The recorded oracle settlement is the official result.",
        "The stock league uses Coinbase NAV. A healthy but quiet feed can reuse a real pre-kickoff NAV at full time when it is within the configured 24-hour age bound at full time. Missing performance can produce a forfeit or void; a quiet feed is different from an outage.",
      ], table: stockScoringTable, resources: [{ label: "Scoring with worked examples", href: "/scoring" }, { label: "Price sources and settlement", href: "/price-sources-settlement" }] },
      { id: "verify", title: "Verify the build", paragraphs: ["Follow a settled fixture from the live product to its oracle snapshots, result and pool on Base Sepolia. The public docs and chain records provide a verification path without repository access."], resources: [
        { label: "Verify a result in three steps", href: "/how-to-verify" },
        { label: "Contract addresses and explorer links", href: "/contracts" },
        { label: "Markets and Meme Arena", href: "/markets-and-arena" },
        { label: "Architecture and trust model", href: "/architecture" },
        { label: "TICK and roadmap", href: "/tick-and-roadmap" },
      ] },
    ],
  },
  {
    slug: "scoring", title: "Scoring", description: "Crypto rounding, stock goal bands and the distinction between an Arena display score and its winner.", group: "Stocks Maxxing", readTime: "5 min", updatedAt: reviewed,
    sections: [
      { id: "crypto", title: "Crypto league: 50 basis points per goal", paragraphs: [
        "The contract first computes signed integer basis points: (end − start) × 10,000 / start, truncating toward zero. It then converts those basis points to goal units at 50 bps (0.5%) per goal, rounding halves away from zero. The first rounding boundary is therefore 25 integer bps.",
        "For example, a +24.88 bps move becomes +24 integer bps, then zero goals. Rounding the price move to 25 bps before goal conversion would incorrectly produce one goal. Use the recorded oracle result for a settled match.",
      ], code: "home = max(0, homeRawGoals) + max(0, -awayRawGoals)\naway = max(0, awayRawGoals) + max(0, -homeRawGoals)", note: "The normalization preserves the score margin and outcome. It avoids displaying negative goals." },
      { id: "stocks", title: "Stock league: banded scoring", paragraphs: [
        "Compute each team's move in integer basis points, truncating toward zero. Apply the bands to its absolute magnitude, restore the sign, then use the same no-negative normalization. There is no goal cap.",
      ], table: stockScoringTable, resources: [{ label: "Detailed stock scoring rules", href: "/stock-league/scoring" }] },
      { id: "examples", title: "Worked stock examples", paragraphs: ["These examples were supplied as settled-game checks dated December 4, 2026. They also reproduce with the checked-in banded scoring rules."], table: {
        caption: "From signed movement to final score", headers: ["Fixture", "Moves", "Raw goals", "Final score"], rows: [
          ["GOOGL vs NVDA", "+0.50% / −0.43%", "+2 / −2", "4–0"],
          ["CRCL vs TSLA", "+1.30% / 0.00%", "+3 / 0", "3–0"],
        ],
      } },
      { id: "table", title: "League points and table order", paragraphs: ["A win earns three points, a draw one and a loss zero. Display table tiebreaks use points, goal difference, goals scored, wins, then fewest losses. A market's encoded resolution rule remains authoritative for its payout; display sorting is not a substitute for that rule."] },
      { id: "arena", title: "Meme Arena: display scores do not settle clashes", paragraphs: [
        "Arena display scorelines show one goal per 0.5% of movement. Open-clash Yes wins only if the meme's percent move is strictly greater than the opponent's. An exact tie is No, even when the displayed goals are level.",
        "An exactly tied cup clash uses higher window volume, then higher original seed. The resolver records that explicit winner through resolveCupTie, which sets the onchain payout outcome. Advancement after a confirmed void is different: stakes are refundable, rather than paid out as a winning result.",
      ], resources: [{ label: "Weekly Meme Cup rules", href: "/stock-meme-arena/weekly-cup" }] },
    ],
  },
  {
    slug: "price-sources-settlement", title: "Price sources and settlement", description: "NAV freshness, quiet-feed fallback, forfeits, voids and the separate fee rules for fixtures and markets.", group: "Stocks Maxxing", readTime: "5 min", updatedAt: reviewed,
    sections: [
      { id: "nav", title: "Stock league: Coinbase NAV", paragraphs: [
        "NAV means net asset value, the tokenized stock's reference value based on its underlying share price. The Base Tokenized Stocks API supplies nav_price, nav_price_updated_at and the token multiplier.",
        "The NAV poller accounts for a 0.5% deviation threshold and a 24-hour heartbeat, rather than assuming a new quote every second. Stock scores can remain quiet between NAV updates. The accepted snapshots determine the official result.",
      ] },
      { id: "last-nav", title: "Full-time last-NAV fallback", paragraphs: [
        "For a healthy but quiet feed, the backend can use a real NAV published at or before kickoff as the end snapshot. Its age must be within the configured 24-hour fallback bound measured at full time. A separate general freshness guard also applies when the snapshot is processed.",
        "Every fallback is flagged and logged. This rule applies at full time, does not invent prices and does not cover a stock with no NAV. A recent successful feed poll is required; an outage does not qualify as a quiet feed.",
      ], note: "The grace period for a NAV published during the match window is a separate check. It does not extend the 24-hour age bound for a pre-kickoff NAV." },
      { id: "exceptional", title: "Forfeit and void", paragraphs: [
        "If only one team has usable performance data, the team without it forfeits 0–3 and the result is marked FORFEIT. If neither team has usable performance, the fixture is void and stakes are refundable 1:1.",
        "Weekend and US-holiday stock matchdays are voided in advance with stake refunds. A forfeit is a settled result, whereas a void uses the refund claim path.",
      ] },
      { id: "crypto", title: "Crypto feed priority", paragraphs: ["The crypto league uses Coinbase Exchange first, Binance as a per-coin fallback and cross-check, then CoinGecko. Freshness and cross-feed deviation guards can block snapshots."], resources: [{ label: "Detailed crypto source policy", href: "/price-sources" }] },
      { id: "fees", title: "Settlement and fee boundaries", paragraphs: [
        "The backend submits accepted end snapshots to the oracle; the result engine records the fixture outcome and settles its pool. A frontend price chart does not settle a prediction.",
        "League winners share the pool after the configured fee (7% in the documented stock setup). If nobody backed the winning outcome, the pool goes to the treasury. Stock price-target markets and Arena clashes instead charge 3% treasury, 2% creator and 1% resolver on stakes.",
      ] },
      { id: "arena", title: "Meme Arena snapshots", paragraphs: [
        "Meme prices come from BaseStonk priceUsd; stock opponents use Coinbase NAV. The backend submits resolver snapshots onchain. TICKR reads BaseStonk pools without owning them.",
        "A raw move beyond +30% or −30% on either side voids a clash. Missing required prices also lead to a void. Stakers claim a 1:1 refund with no stake fee; the creation seed returns to the creator.",
      ], resources: [{ label: "BaseStonk documentation", href: "https://docs.basestonk.io" }, { label: "Arena clash rules", href: "/stock-meme-arena/clashes" }] },
    ],
  },
  {
    slug: "how-to-verify", title: "How to verify a result", description: "Trace a settled fixture from the app to recorded prices, scoring and pool state without repository access.", group: "Stocks Maxxing", readTime: "4 min", updatedAt: reviewed,
    sections: [
      { id: "three-steps", title: "A settled stock fixture in three steps", paragraphs: [], steps: [
        "Open a settled fixture on the stock league page. Record its fixture ID and season ID, teams, full-time result and network. IDs must match throughout the check.",
        "Open StockPriceOracle on Base Sepolia Basescan. If available, use Read as Proxy and getSnapshot(seasonId, fixtureId) or getFixtureEndPrices(seasonId, fixtureId) to inspect accepted prices. The EndPriceSubmitted event records prices and final goals; the contract's recorded result is authoritative.",
        "Open StockMatchRegistry for the same fixture and StockPredictionPool for its pool state, outcome and claims. Compare settlement events and any void/forfeit markers with the app. Inspect the same season and fixture, not merely a matching team name.",
      ], resources: [{ label: "Open the stock league", href: `${APP}/stocks` }, { label: "Open the contract directory", href: "/contracts#stock-league" }], note: "Explorer read panels depend on verified source and proxy support. If a panel is unavailable, inspect transaction logs or use the public read API as a convenient projection; the API does not independently prove its own data." },
      { id: "recompute", title: "Recompute the stock score", paragraphs: [
        "Use the recorded start and end prices: truncate (end − start) × 10,000 / start toward zero, apply the stock goal bands, then transfer each team's negative goals to the opponent. Do not use today's quote or round fractional basis points first.",
        "GOOGL +0.50% and NVDA −0.43% produce raw +2 and −2, then 4–0. CRCL +1.30% and TSLA 0.00% produce 3–0.",
      ], resources: [{ label: "Scoring bands and examples", href: "/scoring" }] },
      { id: "read-api", title: "Public data for cross-checks", paragraphs: ["API responses are cached projections and may lag settlement. Match their IDs and timestamps with chain records."], resources: [
        { label: "Stock fixtures API", href: `${API}/api/stocks/fixtures` },
        { label: "Stock markets API", href: `${API}/api/stocks/markets` },
        { label: "Backend health", href: `${API}/health` },
      ] },
      { id: "arena", title: "Verify an Arena clash", paragraphs: [
        "Open the clash in the app and note its ID, window and opponent. Compare the four recorded snapshots in MemeClashFactory. Yes requires a strictly greater meme percent move; an exact tie is No. Check void status before treating either side as a winner.",
        "For an exactly tied Weekly Meme Cup clash, check the explicit winner submitted through resolveCupTie: window volume, then original seed, determines its payout outcome. Also inspect the bracket. A seed or deadline advance after a confirmed void refunds stakes instead of producing a normal winning payout.",
      ], resources: [{ label: "Arena rules and claims", href: "/stock-meme-arena/faq" }] },
    ],
  },
  {
    slug: "markets-and-arena", title: "Markets and Meme Arena", description: "Permissionless stock targets, outperform clashes, weekly cups and cup-only rankings.", group: "Stocks Maxxing", readTime: "5 min", updatedAt: reviewed,
    sections: [
      { id: "stock-targets", title: "Stock price-target markets", paragraphs: [
        "Anyone can create and seed a stock price-target market: for example, ‘Will NVDAc be above $180.00 by December 20, 2026?’ This is an example question, not a recommendation. Market creation can include supported stocks outside the 12-team league roster; the supported list can change.",
        "Above wins only when the final price is strictly greater than the target; equal or lower resolves Below. Creation contributes a 250 TICK seed to the winners' distributable pool. Stake fees are 3% treasury, 2% creator and 1% resolver. If the winning side has no stakers, the treasury receives the pool.",
      ] },
      { id: "clashes", title: "Open outperform clashes", paragraphs: [
        "The Arena has open markets and a Weekly Meme Cup, rather than a fixed league roster or season table. An open clash asks whether a meme will outperform its opponent. The default opponent is its BaseStonk paired stock; another meme on the same stock creates a derby.",
        "Open-clash windows start one hour after creation and last 24 hours, or one hour for blitz. Staking closes at window start. The default creation liquidity floor is $5,000. A raw move beyond ±30% on either side, or a missing required price, voids the clash with 1:1 stake refunds.",
      ], resources: [{ label: "Full clash rules and payout examples", href: "/stock-meme-arena/clashes" }] },
      { id: "cup", title: "Weekly Meme Cup", paragraphs: [
        "The automatic seeder runs Mondays at 00:00 UTC. Qualification uses age of at least 48 hours, the liquidity floor, and trailing seven-day volume. The field is at most 32, shrinking to 16 or 8; there is no cup below eight qualifiers and no padding with invented entrants.",
        "Rules are frozen at the draw. Legacy cups retain their original 24-hour matches. Version 2 cups use 12-hour main matches and at most one five-hour replay, with minimum staking windows and daily deadlines. A deadline or repeated void advances the original higher seed only after the market is confirmed void and stakes are refundable.",
        "An exact performance tie is resolved to the meme with higher window volume, then higher seed. The resolver submits that explicit winner onchain for the payout. A void or deadline advance instead leaves the market refundable. Commentary focuses on semi-finals, the final and featured clashes.",
      ], resources: [{ label: "Versioned cup rules", href: "/stock-meme-arena/weekly-cup" }] },
      { id: "rankings", title: "Cup rankings", paragraphs: [
        "Ratings start at 1000 and update using Elo-style, zero-sum changes. K is 20 / 25 / 30 / 40 / 60 from Round of 32 through the final, with no monthly decay. Rankings reflect decided contested cup pairings, including seed and deadline advances; open clashes do not count.",
        "Rankings never determine qualification or seeding. Those remain based on age, liquidity and trailing volume.",
      ], resources: [{ label: "Ranking formulas and examples", href: "/stock-meme-arena/rankings" }] },
      { id: "launch", title: "From launch to prediction", paragraphs: ["Launch a stock-based meme on BaseStonk, then create a supported clash on TICKR once it meets the creation checks. BaseStonk provides launch and trading infrastructure; TICKR provides the prediction market."], resources: [{ label: "BaseStonk documentation", href: "https://docs.basestonk.io" }] },
    ],
  },
  {
    slug: "metrics", title: "Campaign metrics", description: "A dated Stocks Maxxing snapshot with clear scope, source links and limits on what the numbers establish.", group: "Stocks Maxxing", readTime: "3 min", updatedAt: reviewed,
    sections: [
      marketReceipts(),
      { id: "scope", title: "Scope and definitions", paragraphs: [
        "The supplied campaign period is November 5–December 12, 2026; the stock league snapshot covers November 26–December 11. Counts describe the stock product, not every TICKR competition.",
        "The combined stock-market amount is 53,958 TICK in picks plus 6,500 TICK seed on open markets. It excludes league fixture stakes and must not be labeled total trading volume or revenue. Testnet TICK has no monetary value.",
        "Settled, voided and open are distinct states. A forfeit is a settled fixture result, not a separate extra fixture. No independently verified human tester count, human DAU/WAU/MAU, or bot-versus-human volume split is asserted by these receipts.",
      ] },
      { id: "sources", title: "Sources and reproducibility", paragraphs: [
        "The figures above come from the supplied December 11 campaign pack. The linked APIs expose the product's current state and will change after the snapshot; they are not an immutable archive of these totals. Use chain events when reconstructing historical state.",
      ], resources: [{ label: "Stock markets API", href: `${API}/api/stocks/markets` }, { label: "Stock fixtures API", href: `${API}/api/stocks/fixtures` }, { label: "Verify onchain results", href: "/how-to-verify" }] },
      { id: "user-counts", title: "Users and automation", paragraphs: [
        "House workers are automated accounts that can create markets, stake and claim. Account or authentication counts that include them do not establish the number of human users. Public user metrics need an explicit source, time window and treatment of automated and mock accounts.",
        "Older November user counts are not current December figures. Social follower and impression claims are omitted here because a dated source export was not supplied.",
      ] },
    ],
  },
  {
    slug: "architecture", title: "Architecture", description: "How a prediction moves through Privy, the read API, token allowances, oracle settlement and onchain claims.", group: "Stocks Maxxing", readTime: "4 min", updatedAt: reviewed,
    sections: [
      { id: "flow", title: "From sign-in to claim", paragraphs: [], steps: [
        "Sign in through Privy. The app connects an account and wallet, and reads fixtures, markets and tables from the backend API.",
        "Choose an open outcome and a TICK amount. Approve token spending if needed, then submit the stake transaction. The relevant pool or market contract holds the tokens; an API record alone is not a funded stake.",
        "At kickoff, the backend submits accepted start snapshots. Crypto uses validated exchange prices, stocks use NAV and memes use BaseStonk data.",
        "The app shows indicative scores during play. At full time, accepted end snapshots go to the oracle and the result engine records the official fixture outcome. Price-target markets and clashes use their own resolver paths.",
        "After settlement, winners claim from the contract. Voided markets use a refund claim. If nobody backed the winning outcome, the applicable sweep rule sends the pool to the treasury.",
      ] },
      { id: "components", title: "Components and responsibilities", paragraphs: [], table: {
        caption: "The public application's main components", headers: ["Component", "Responsibility"], rows: [
          ["Frontend", "Fixtures, predictions, market creation and wallet transaction prompts"],
          ["Backend on Render", "Cached read APIs, scheduling lifecycle, price validation and authorized submissions"],
          ["Base Sepolia contracts", "Token custody, market state, accepted snapshots, results and claims"],
          ["Supabase", "Offchain projections, commentary and worker coordination"],
          ["Commentary", "Read-only analysis and entertainment; never the settlement authority"],
        ],
      } },
      { id: "trust", title: "Trust and upgrade boundaries", paragraphs: [
        "The backend selects and submits prices; this oracle role remains a trust assumption even when accepted prices and payouts are inspectable onchain. Stock UUPS deployments also depend on authorized upgrade control. Crypto one-time wiring has different redeployment constraints.",
        "Season fixture scheduling is an owner-key operation. The routine backend signer handles authorized lifecycle submissions and should not require registry ownership. Contract transfers and user claims determine payouts.",
        "Price loops use polling and cached hot/idle paths. Actual bandwidth depends on deployment settings and load; a hosting allowance is not a guarantee of usage.",
      ], resources: [{ label: "Price selection and settlement", href: "/price-sources-settlement" }, { label: "Deployment directory", href: "/contracts" }, { label: "Read API", href: "/api" }] },
    ],
  },
  {
    slug: "tick-and-roadmap", title: "TICK and roadmap", description: "The testnet staking token, the H1 2027 mainnet target and the work needed before a public launch.", group: "Stocks Maxxing", readTime: "3 min", updatedAt: reviewed,
    sections: [
      { id: "tick", title: "One staking token across TICKR", paragraphs: [
        "TICK is the ERC-20 staking token shared across crypto, stock and Arena predictions. The current token is on Base Sepolia and has no monetary value. Its deployment date is not a mainnet launch date.",
        "The roadmap keeps TICK as the main staking token, with possible support for other staking tokens later. No mainnet token launch date is confirmed here.",
      ], links: [{ label: "Testnet TICK", address: "0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b", description: "Base Sepolia ERC-20" }] },
      { id: "phases", title: "Mainnet target: H1 2027", paragraphs: ["The campaign roadmap proposes four phases. Timing depends on security review, oracle hardening and operational readiness."], steps: ["Beta on testnet", "Testnet hardening", "Mainnet alpha", "Stable mainnet"], note: "These are plans, not features already shipped or guaranteed release dates." },
      { id: "direction", title: "What comes next", paragraphs: [
        "The product direction is a continuing league built around price action, with seasons, teams and permissionless markets. Proposed work after mainnet includes expanded creator revenue features, a mobile app, more league formats and governance.",
        "Stock-target and Arena contracts already define creator stake fees. Future creator revenue work should not be read as a claim that those existing fee rules are absent.",
      ] },
      { id: "support", title: "Support needed to scale", paragraphs: [], bullets: [
        "Security audits and oracle hardening across the stock league, price-target markets and Arena.",
        "Distribution through Base ecosystem and builder channels.",
        "Liquidity and gas support for initial mainnet markets and players.",
      ], resources: [{ label: "Follow TICKR updates", href: "https://x.com/tickrbase" }] },
    ],
  },
];

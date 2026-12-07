<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="packages/frontend/public/tickr-logo/v2-rising-t/png/tickr-word-light.png" />
  <img src="packages/frontend/public/tickr-logo/v2-rising-t/png/tickr-word-dark.png" alt="TICKR" width="280" />
</picture>

### Crypto has a league table now.

**TICKR is a decentralized prediction market built like a football season.**
Coins are the teams. Price moves are the goals. You call the result, stake TICK, and chase the table.

[![Live](https://img.shields.io/badge/▶_Live-tickrbase.top-2E7CF6?style=for-the-badge)](https://tickrbase.top)
[![Base Sepolia](https://img.shields.io/badge/Network-Base_Sepolia-0052FF?style=for-the-badge&logo=coinbase&logoColor=white)](https://sepolia.basescan.org)
[![Season 2](https://img.shields.io/badge/Season_2-CTF_Season_1-00C853?style=for-the-badge)](https://tickrbase.top)

![TICKR in action — home, fixtures, staking, markets, leaderboard](packages/frontend/public/tickr-gif/tickr-showoff.gif)

[🎮 Open the app](https://tickrbase.top) · [📚 Documentation](https://docs.tickrbase.top) · [📖 How to play](https://tickrbase.top/how-to-play) · [🧠 How it works](https://tickrbase.top/about) · [🗺 Roadmap](https://tickrbase.top/roadmap)

</div>

---

## 📊 Community snapshot · 31 October 2026

| Metric | Today |
|:--|--:|
| **Testers (TU)** | **147** |
| **Daily active users (DAU)** | **16** |

---

## Documentation

Read the [Tickr documentation](https://docs.tickrbase.top) for the rules, price sources, settlement and contracts. Its source lives in [`packages/docs`](packages/docs); run it locally with `pnpm --filter @tickr/docs dev`.

## ⚡ The 10-second version

1. **20 cryptocurrencies** play a full football-style season — 380 fixtures, league table, the works.
2. Each **fixture is a match**: the two coins' price performance over the match window becomes the **scoreline** — every 0.5% of price move scores a goal.
3. You **predict Home / Draw / Away**, stake **TICK**, and winners split the pool. Results settle **on-chain**, verifiable by anyone.

No casino vibes. No isolated yes/no questions. A season you can belong to.

## 🆚 Why TICKR, not Polymarket?

| | TICKR | Typical prediction markets |
|---|---|---|
| **Format** | Season-long league: fixtures, table, rivalries | Disconnected one-off questions |
| **What's being predicted** | Relative crypto performance, turned into scores | Anything, no shared narrative |
| **Social layer** | Profiles, pick records, predictor leaderboards | Mostly anonymous betting |
| **Market creation** | Permissionless — 5 templates, anyone can list | Curated / gated |
| **Settlement** | Deterministic scoring rules, recomputable from on-chain events | Often subjective resolution |
| **Onboarding** | Email login, smart wallet, gasless txs | Wallet + gas required |

## 🎮 How a match works

```mermaid
flowchart LR
    A[Coinbase prices - primary] --> B[📸 Snapshots at kickoff & FT]
    B --> C[⚽ Price moves → goals]
    C --> D[⛓️ Result settled on-chain]
    D --> E[🏆 League table updates]
    D --> F[💰 Winners claim from pool]
    G[🎯 Your prediction + TICK stake] --> F
```

1. **Two coins face off.** Every fixture has a scheduled kickoff and a fixed match window.
2. **Price moves become goals.** Each coin's % price change over the window is converted to goals (0.5% = 1 goal), with a no-negative rule so scorelines always read like football.
3. **You call it.** Stake TICK on Home, Draw, or Away in the fixture's pool — odds move live with the stakes.
4. **It settles on-chain.** The ResultEngine records the score; winners claim their share of the pool minus a small treasury fee.
5. **The table moves.** 3 points for a win, 1 for a draw — just like football.

Full scoring math, worked examples, and the audit guide live on the [About page](https://tickrbase.top/about).

## Price data: Coinbase first

Coinbase Exchange is the primary price source for configured teams. The default order is **Coinbase, then Binance, then CoinGecko**. Binance supplies a fallback when a fresh Coinbase quote is unavailable or the team has no configured Coinbase pair; CoinGecko is the final fallback. The current backend polls Coinbase and Binance through REST.

Every candidate must pass its freshness limit. The selected price is checked against every other fresh source, including Binance as a cross-check; excessive disagreement blocks the snapshot. If no fresh price is available, the backend retries rather than inventing one. League end snapshots can prefer the source used at kickoff for consistency, falling back to the default order if that source is unavailable.

See [Price sources](https://docs.tickrbase.top/price-sources) and the [feed implementation](packages/backend/src/services/priceFeed.ts).

## AI agentic commentators: DEE and REKT

The Crypto Price World Cup has an automated two-voice commentary booth. **DEE** leads with match analysis; **REKT** brings blunt verdicts, crypto humour, and self-roasts. Both use supplied match facts, full coin names or nicknames, and the same standards for either team.

- **Before kickoff:** previews begin within the final five minutes. DEE sets up the encounter and asks REKT for his take. They can weigh tournament form and offer tentative predictions.
- **During play:** kickoff, goals, score reversals, pressure, near misses, half-time, and full-time follow validated prices and snapshot-based scores.
- **After settlement:** DEE and REKT review the result against their actual earlier previews. They recognize each round from the Round of 64 through the Final, where the winner becomes champion.
- **News context:** an optional trusted editorial feed supplies recent headlines with source links. Without a configured feed, previews use tournament form. Possible price effects are discussed conditionally.
- **Share the booth:** individual lines have permanent links and downloadable PNG cards, with sharing to X. Post-match commentary also promotes TICKR on X.

Commentary is entertainment and analysis; official results and payouts come from the contracts. Language-model generation uses separate voice settings, token budgets, timeouts, and provider backoff. Templates keep commentary running when generation is disabled or unavailable, provided the commentary database is configured.

For setup, apply [cup-commentary.sql](packages/backend/sql/cup-commentary.sql), configure Supabase and the `COMMENTARY_*` variables in [the backend environment example](packages/backend/.env.example), and restart the backend. Existing databases also need the SQL update permitting longer previews and verdicts. See [AI commentators](https://docs.tickrbase.top/ai-commentators) and [Commentary setup](https://docs.tickrbase.top/commentary-setup).

Stock and crypto league rounds also draw 1–3 games for Dee, Rekt and Ora. Apply [league-commentary.sql](packages/backend/sql/league-commentary.sql) and restart the backend to enable saved broadcast rights and commentary feeds. The backend draws upcoming games once per league, registry, season and round; completed rounds are not backfilled. Selected cards display a TV badge, and the match page carries the booth feed. A voided stock game's rights move to the next unselected game with a future kickoff in the same round; if none remains, the slot closes. Forfeits keep their rights. Live scores use each league's oracle rules, and final calls wait for confirmed results. League models reuse `COMMENTARY_LLM_*`; optional `LEAGUE_COMMENTARY_*` settings override those values. Daily and match token limits apply separately to each league, with template commentary when models are disabled or the allowance is exhausted.

The league producer directs a conversation with a saved topic, mood and speaking order. Dee introduces the matchup and calls stable score changes; Rekt answers the actual previous speaker with event-specific reactions, performance roasts and self-deprecation; Ora supplies evidence they can discuss. The booth records minute observations and accepted score swings across restarts. `LEAGUE_COMMENTARY_GOAL_HOLD_SECONDS` (60 seconds by default) requires stable provisional scores before a goal call; reversals, sampling gaps and restarts require a fresh hold. The booth discusses measured momentum while waiting, and settlement bypasses the hold.

League context comes from existing chain readers with a one-minute cache: recent winning, losing and unbeaten runs, the latest head-to-head available in recent form, the points gap and conditional points at stake. Quiet discussions rotate through fresh evidence from the saved feed and slow down for longer fixtures. Independent news desks use [CoinDesk's official RSS](https://www.coindesk.com/coindesk-news/2021/09/17/coindesk-rss) for crypto and [CNBC feeds](https://www.cnbc.com/rss-feeds/) for stocks. `LEAGUE_COMMENTARY_CRYPTO_NEWS_URLS` and `LEAGUE_COMMENTARY_STOCKS_NEWS_URLS` accept up to four comma-separated HTTPS RSS, Atom or JSON feeds. The shared `LEAGUE_COMMENTARY_NEWS_URL` / `COMMENTARY_NEWS_URL` overrides still work. Each desk refreshes at most every two minutes; a failed feed does not discard working sources, and tracking-link duplicates are merged. News discussions are spaced at least ten match minutes apart. Headlines must be relevant, no older than 24 hours and not future-dated. Source links and publication times appear with bulletins. Headlines supply attributed context, not proof of price causation or unsourced speculation. Failure leaves the booth on match facts.

Direct team headlines take priority over relevant market-wide reports about rates, inflation, jobs or tariffs. Models arrange their delivery around a verified fact placeholder instead of always appending an aside to the same sentence. Facts remain backend-authored. Validation rejects extra numeric, team, news or history claims, invented dialogue and repeated delivery. Provider failures and exhausted budgets use varied booth scripts. Model keys, enabled flags and existing token budgets still determine whether original model colour is available; `LEAGUE_COMMENTARY_LLM_API_KEY` can provide a shared key for otherwise unconfigured voices.

Full-time is followed by a match verdict and a separate league discussion: Ora reviews the evidence, Rekt gives his final take, and Dee signs off last. Eight closing turns have reserved capacity and remain available after a live-feed cap is reached or reduced. Interrupted exchanges resume after restart. The feed polls until the actual sign-off, shows conversational replies, and offers All commentary, Key moments and Post-match filters. It follows new entries while the reader stays at the bottom; scrolling back pauses that behavior, and Jump to latest resumes it. Older entries remain readable. Deployments without observations and line metadata must **re-run league-commentary.sql before restarting**. The new rundown uses the existing facts JSON, so deployments that already applied that schema need no additional columns.

Stock final-score reads query each settled fixture's own result events, independently of historical league indexing. They preserve the recorded goals across scoring upgrades, verify the pool outcome and settlement transaction's forfeit flag, and resume bounded lookups after RPC failures. The historical index also saves each completed chunk. Set `STOCK_LEADERBOARD_SCAN_START_BLOCK` to your StockResultEngine creation block to avoid scanning genesis; the checked-in Base Sepolia proxy starts at block `60531553`. There is no separate post-match enable flag: disabled models or exhausted token budgets still produce fallback closing commentary.

## 🏟 Markets beyond fixtures

Anyone can create a prediction market from five on-chain templates:

- 🏆 **Season champion** — who lifts the trophy
- 📈 **Top gainer** — biggest % move in a matchday
- ⚔️ **Head-to-head** — coin A vs coin B, who gains more
- 🎯 **Price target** — does a coin finish above/below a price
- 📏 **Fixture spread** — win by / avoid losing by a goal margin

Market creators earn a **revenue share** of their markets' fees.

## 🔴 Live right now — Season 2

**CTF Season 1** · 380 fixtures · Base Sepolia · all pools seeded

### League contracts

| Contract | Address |
|---|---|
| MatchRegistry | [`0xd5b0d27bb9c523ed777f355191a9dd2dcbee0c62`](https://sepolia.basescan.org/address/0xd5b0d27bb9c523ed777f355191a9dd2dcbee0c62) |
| TeamRegistry | [`0x352e6fce9c07de4bf3e187ce93a0120db05d2ea8`](https://sepolia.basescan.org/address/0x352e6fce9c07de4bf3e187ce93a0120db05d2ea8) |
| PlayerStats | [`0x6d48c38c2036b3d31328b48bd8b72785ab2d15a9`](https://sepolia.basescan.org/address/0x6d48c38c2036b3d31328b48bd8b72785ab2d15a9) |
| MarketFactory (existing markets) | [`0x915c36ffb6fe3cd65780fcafa2b489ce6eafdca1`](https://sepolia.basescan.org/address/0x915c36ffb6fe3cd65780fcafa2b489ce6eafdca1) |
| MarketFactory (previous markets) | [`0xac04f4ff8b2e71984cb25e75456915c81075acdc`](https://sepolia.basescan.org/address/0xac04f4ff8b2e71984cb25e75456915c81075acdc) |
| MarketFactory (new markets) | [`0x7ead4c6b3cc884adb82b60e9c34ef2d59604bfc2`](https://sepolia.basescan.org/address/0x7ead4c6b3cc884adb82b60e9c34ef2d59604bfc2) |
| ResultEngine | [`0x82e00f543ddf320eec4447fd16810852bda4ec12`](https://sepolia.basescan.org/address/0x82e00f543ddf320eec4447fd16810852bda4ec12) |
| PredictionPool | [`0xc47358e69d145f94728796a337ec14401641700f`](https://sepolia.basescan.org/address/0xc47358e69d145f94728796a337ec14401641700f) |
| PriceOracle | [`0x2814bd64f7774eccd5dc11a792f15fecdfebdf90`](https://sepolia.basescan.org/address/0x2814bd64f7774eccd5dc11a792f15fecdfebdf90) |
| TickToken (TICK) | [`0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b`](https://sepolia.basescan.org/address/0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b) |
| SeasonRegistry | [`0xe6f2c8a55a3f4f34a7abd833afece63d9789c260`](https://sepolia.basescan.org/address/0xe6f2c8a55a3f4f34a7abd833afece63d9789c260) |

### World Cup contracts

The World Cup uses the same TICK token and its own registry, scoring engine, dispute ballot, and staking pool on Base Sepolia.

| Contract | Address |
|---|---|
| CupRegistry | [`0x45b8f0ef96b919184659bee98c7503834d167238`](https://sepolia.basescan.org/address/0x45b8f0ef96b919184659bee98c7503834d167238) |
| CupEngine | [`0xe22c3b9bd80ae591d8ef3da6f208b05b2913752f`](https://sepolia.basescan.org/address/0xe22c3b9bd80ae591d8ef3da6f208b05b2913752f) |
| DisputeBallot | [`0x5649588288c98abdca6bcb7eb767a1611ca32179`](https://sepolia.basescan.org/address/0x5649588288c98abdca6bcb7eb767a1611ca32179) |
| CupPool | [`0x9b2527c88f806fe34c166edb4784f60483b0864b`](https://sepolia.basescan.org/address/0x9b2527c88f806fe34c166edb4784f60483b0864b) |

Every settlement emits on-chain events — anyone can recompute any scoreline independently. That's the point.

## 🏗 The stack

```mermaid
flowchart TB
    subgraph chain[⛓️ Base Sepolia]
        MR[MatchRegistry<br/>fixtures]
        RE[ResultEngine<br/>scoring]
        PP[PredictionPool<br/>stakes & payouts]
        MF[MarketFactory<br/>community markets]
    end
    subgraph offchain[🖥️ Off-chain]
        BE[Backend<br/>price snapshots · settlement bot]
        FE[Frontend<br/>Next.js · Privy smart wallets]
    end
    BE -->|submits prices| chain
    FE -->|reads & writes| chain
    FE -->|cached reads| BE
```

| Package | What it is |
|---|---|
| [`packages/frontend`](packages/frontend) | Next.js app — fixtures, staking, markets, profiles, leaderboards. Privy embedded wallets, gasless transactions. |
| [`packages/backend`](packages/backend) | Price engine, settlement bot, and AI agentic Cup commentators. Coinbase primary, Binance fallback, then CoinGecko. Submits kickoff/FT snapshots and settles fixtures. |
| [`packages/contracts`](packages/contracts) | Solidity — registries, scoring engine, pools, market factory. Hardhat + Ignition. |
| [`packages/docs`](packages/docs) | Documentation app covering rules, price sources, settlement, World Cup, and AI commentary. |
| [`packages/shared`](packages/shared) | Team lists, chain config, constants shared across the monorepo. |

## 🚀 Run it locally

Requirements: Node.js `22.10+` (below `25`), `pnpm` `10`.

```bash
pnpm install
pnpm dev
```

Copy the env templates first — never commit secrets:

```bash
cp packages/frontend/.env.example packages/frontend/.env
cp packages/backend/.env.example packages/backend/.env
```

| Command | Does what |
|---|---|
| `pnpm dev` | All packages in dev mode |
| `pnpm build` | Production build |
| `pnpm lint` | Lint everything |
| `pnpm test` | Contract + unit tests |

## 🗺 Roadmap

| Phase | Status | What's in it |
|---|---|---|
| **1 · Beta launch** | ✅ Live | Testnet season, 380 fixtures, 5 market templates, social layer |
| **2 · Testnet hardening** | 🔄 Now | Settlement verification, full auditability, load hardening |
| **3 · Mainnet Alpha** | 📅 H1 2027 | Base mainnet + real TICK token launch, creator revenue share, flexible staking (TICK + Base-native + wrapped coins) |
| **4 · Stable mainnet** | 🔭 Next | More leagues, sponsored league campaigns, mobile app, governance |

Full whitepaper version: [tickrbase.top/roadmap](https://tickrbase.top/roadmap)

## 📚 Docs

Contact: [contact@tickrbase.top](mailto:contact@tickrbase.top)

- [Price sources](https://docs.tickrbase.top/price-sources) - Coinbase priority, fallbacks, and validation
- [AI commentators](https://docs.tickrbase.top/ai-commentators) - DEE and REKT, previews, verdicts, and sharing
- [Commentary setup](https://docs.tickrbase.top/commentary-setup) - database, models, budgets, and news feed
- [How to play](https://tickrbase.top/how-to-play) — the player's guide
- [About TICKR](https://tickrbase.top/about) — scoring math, leaderboards, audits, decentralization
- [Build spec](tickr-build-spec%20(1).md) — the original v0.1 spec
- [Social setup](SOCIAL_SETUP.md) — social layer integration notes

<details>
<summary><strong>⚠️ Disclaimers</strong></summary>

<br />

TICKR is software for making predictions — not financial advice, not a promise of returns. Crypto prices move sharply, stakes can be lost, and blockchain transactions may be irreversible. Understand the market rules, the token, the network, and the contracts before participating.

**Decentralization, honestly:** fixtures, scoring, pools, and payouts live in smart contracts, and every settlement is recomputable from public on-chain events. The price-feed service that submits observations, plus the website and its hosting, are operated by the team — those parts are centralized. No fake decentralization claims here.

</details>

<details>
<summary><strong>© Rights</strong></summary>

<br />

**All rights reserved.** No license is granted to use, copy, modify, distribute, sublicense, or create derivative works from this repository or its contents without prior written permission from the rights holder. The absence of a license file does not grant permission.

</details>

### Stock League hub

The `/stocks` route provides live and upcoming stock fixtures, recent results, compact standings, reference NAV timestamps, and scoring guidance. `/stock` redirects to `/stocks`; unified fixtures and standings retain their Stocks filters. Stock scoring uses the Nov 27 banded scale with no goal cap, not a fixed percentage per goal. See [stock scoring](packages/docs/stock-scoring.md).


## UI upgrades, account controls, and performance analytics

Apply `packages/backend/sql/spending-controls.sql` and `packages/backend/sql/performance-analytics.sql` in Supabase **before deploying the updated frontend/backend**. Spending checks fail closed if the controls service is unavailable; claims do not require a spending check. Both services use the existing service-role database connection and Privy authentication. No contract redeployment is required.

- `/settings` manages rolling 24-hour and 7-day gross-stake limits across the account's linked wallets. Lower limits apply immediately; increases/removals wait 24 hours. Cooling-off periods cannot be shortened. Pending or interrupted submissions stay reserved until a confirmed reverted transaction releases them or they leave the rolling window. These controls cover app submissions from this release, not direct contract calls or earlier activity.
- Cross-league analytics use the new `PerformanceIndexer` and separate contract/season identities. Set deployment blocks accurately (`MARKET_FACTORY_DEPLOY_BLOCK`, `STOCK_LEADERBOARD_SCAN_START_BLOCK`, `STOCK_MARKET_FACTORY_DEPLOY_BLOCK`, `ARENA_CLASH_FACTORY_DEPLOY_BLOCK`). `PERFORMANCE_SCAN_START_BLOCK` optionally supplies the common starting block for crypto sources. Backfill is bounded and resumable; the UI reports indexing progress. Historical settlement reads require an RPC endpoint that supports the indexed blocks. Winning fixture positions enter net results once their actual claim payout is indexed, avoiding historical fee guesses. Fees shown are deductions from gross winning-pool entitlement, including integer rounding, and are already reflected in P&L.
- Match research reuses the existing configured news feeds. Set backend-only `FINNHUB_API_KEY` to enable upcoming earnings dates; missing calendar data is displayed explicitly. Stock NAV history collects validated publications in memory (up to seven days) and starts again after a backend restart. No price samples or earnings dates are invented.
- Market, fixture, and team watches use wallet-scoped browser storage. Alerts run while the app is open; browser notifications are optional. The jackpot announcement dismissal persists on that browser/device.
- Documentation now uses a catch-all route so nested stock and arena guides build and serve normally.

Focused checks (from `packages/backend`):

```powershell
./node_modules/.bin/tsx.cmd --test ../frontend/src/lib/performanceMetrics.test.ts ../frontend/src/lib/watchTargets.test.ts ../frontend/src/lib/priceTargetOutcomes.test.ts ../frontend/src/lib/marketOdds.test.ts ../frontend/src/lib/priceTargetQuestion.test.ts ../docs/tests/routes.test.mjs ../docs/tests/stock-scoring.test.mjs
./node_modules/.bin/tsx.cmd --test src/services/performanceIndexer.test.ts src/services/stockMarketIndexer.test.ts src/services/leagueCommentaryContext.test.ts
```

Build the docs before running its generated-route check. `packages/backend/sql/spending-controls.test.sql` is a rollback-only database check for limits, delayed increases and non-cancellable cooling off; run it against a disposable database after applying the spending migration.

## Automated Base Sepolia house participants

The optional house-bot service supports up to 150 identified automated Privy wallets, staking on crypto/stock fixtures, crypto/stock markets and clashes, creating supported markets, and claiming winnings or void refunds. Empty targets and empty outcomes take priority; fully funded pools remain eligible when repeat staking is enabled. The fleet operates within caps; it does not guarantee that every wallet acts each day.

Fill `PRIVY_APP_ID` and `PRIVY_APP_SECRET` under `#PRIVY CRED` in `packages/backend/.env`. Keep credentials local. The authorization key can be generated by setup and is loaded automatically from ignored `house-bots-privy.env`; back up that file securely. Wallet metadata is saved in ignored `house-bots-privy.json`, recovered using [Privy external IDs](https://docs.privy.io/wallets/wallets/external-ids), and loaded automatically by the service.

Run these from `packages/backend` after stopping any backend instance that uses the funding signer, to avoid competing signer nonces:

```powershell
node scripts/house-bots-setup.mjs --count 150
node scripts/house-bots-setup.mjs --mint --mint-amount 65000 --transfer-only
node scripts/house-bots-setup.mjs --fund-gas
```

Mint and funding commands above only show the plan. Add `--execute` to each after reviewing it. The approved token target is **65,000 existing TICK per wallet**, or **9,750,000 TICK for 150 wallets**. Setup transfers from the signer by default; minting is disabled unless explicitly requested with `--allow-mint`. It uses `TICK_OWNER_PRIVATE_KEY` when configured, otherwise the backend signer. No faucet configuration is changed. Funding targets **0.0006 ETH per wallet**, reserving **0.09 ETH for all 150 wallets**. Setup reserves transaction values, maximum L2 execution fees, and a fourfold estimate of total Base fees against a shared **0.1 ETH** budget. These conservative reservations persist and are never refunded by the helper. L1/operator fees are estimates and can change at inclusion. Setup stops rather than replenishing the fleet indefinitely. Bot activity spends the balances already allocated; the runtime never transfers additional ETH or mints TICK. Both setup and runtime reject mainnet.

After funding, set `HOUSE_BOTS_ENABLED=true` and restart one backend instance. `HOUSE_BOT_ACTIVE_COUNT=25` enables a smaller initial fleet; `150` enables the full registry. Default caps are 150 fleet actions/day, 12 actions/bot/day, 8 creations/day, and 5,000 TICK committed/day. Each bot stops sending when below `HOUSE_BOT_MIN_GAS_ETH` (default 0.00001). Claims remain enabled independently of action/stake budgets, with three sends per pass. Claims on old wallets remain eligible if the active count is lowered.

Persist `packages/backend/data/house-bots-state.json`, the wallet registry and authorization file across deployments. Set `HOUSE_BOT_STATE_PATH` for a persistent volume. Run only one bot worker per registry/state file. Daily limits are written before signing; transaction requests use persisted idempotency keys and reconcile receipts after interruptions. Claim state is checked onchain to avoid duplicate payouts. Keep unresolved transaction journals; deleting them can discard recovery information. A setup process crash can leave `house-bots-privy.json.lock`: remove it only after verifying the setup process has stopped. Back up registry and runtime state before moving hosts.

Checks: `pnpm --filter @tickr/backend build` and `pnpm --filter @tickr/backend bots:test`. Wallet creation, mint authorization, real gas use and actual claim receipts still require live testnet verification with configured credentials and balances.
For a standalone bot worker, use `pnpm --filter @tickr/backend bots:start`. It has no price-feed pollers or full chain-cache scanner; TARGET creation uses recent onchain price checkpoints when available. Run either this worker or the integrated backend bot service, never both against the same state. An existing `PRIVY_AUTHORIZATION_ID` quorum is supported; setup checks that the supplied authorization key belongs to it and that one signature suffices.

Low-traffic defaults run a pass every ten minutes, rotate discovery across clashes, fixtures and markets, and scan at most 20 IDs per contract. All 150 wallets refresh balances hourly in eight serial multicalls; allowances are read only for selected wallets. RPC reads are spaced by at least one second, with no individual-read fallback if a batch fails. At most two staking/creation actions run per pass, spaced by at least 60 seconds plus jitter. Creation discovery runs at most hourly. Claims remain enabled with their separate limits. Slower discovery and claims are the tradeoff; traffic is reduced, not eliminated. Configure these limits with the `HOUSE_BOT_*` settings in `.env.example`. Outbound-meter logs report request counts and request bytes, not complete response bandwidth or provider billing.

To give the existing bots ordinary fictional names and register their wallet addresses in Privy's Users list, run `pnpm --filter @tickr/backend bots:identities` to review the plan, then add `--execute` to apply it. `--limit 1` checks the first account before completing the fleet. The migration retains the original funded wallets and authorization quorum, updates app usernames and Privy wallet labels, and stores the resulting Privy user IDs in the ignored registry. Automation remains recorded in the profile bio and user metadata. Calls are paced; progress survives reruns. If Privy returns `max_accounts_reached`, stop registration and make user capacity available in the dashboard; `--execute --rename-only` completes names independently without retrying registration. Restart the single worker afterward to reload names. Registration does not create authenticated sessions or establish DAU/MAU; this command never simulates login activity. See [Privy's user import API](https://docs.privy.io/user-management/migrating-users-to-privy/create-or-import-a-user) and [MAU definition](https://www.privy.io/pricing).

Use `bots:identities --verify` to check app usernames, wallet labels, wallet ownership and existing bot user links through read-only API calls. Its report is saved to the ignored `packages/backend/data/house-bots-identities-report.json` file, including the number of user registrations still pending.

Set `HOUSE_BOT_PRIVY_USER_LIMIT` to the operator's app registration ceiling before adding users; this is separate from the pricing plan's MAU allowance. `HOUSE_BOT_PRIVY_RESERVED_USER_SLOTS` defaults to 10 and cannot be lower. The migration recounts users before each creation and stops at the configured ceiling minus the reserve. The public settings API does not disclose the app's actual registration limit, so confirm the chosen ceiling in the dashboard. Lower `HOUSE_BOT_ACTIVE_COUNT` to the registered fleet size and restart the worker; inactive wallets retain their funds and remain eligible for claims.

`pnpm --filter @tickr/backend bots:sessions` previews sign-in for registered active bots. Add `--execute --limit 1` to test one bot, then `--execute` for the rest. It signs a fresh Privy SIWE challenge with each bot's existing wallet, uses login-only mode to prevent new accounts, and verifies the issued token's signature, app, user, session and expiry. `HOUSE_BOT_SESSION_ORIGIN` must already be an allowed app origin; wallet login must be enabled. The command stops if CAPTCHA is enabled and does not change app security settings. Requests are serial and paced. This uses the SIWE client-auth routes shipped in Privy's SDK packages; changes to those routes may require updating the helper.

Access tokens are stored only in ignored `packages/backend/data/house-bots-sessions.json`; treat this file as secret. A separate `house-bots-sessions-report.json` contains counts without tokens. Valid saved sessions are reused. This is a one-time sign-in command: it adds no recurring login/refresh timer to the staking worker, and tokens expire normally. These are identified automated-account sessions, not human engagement. Confirm their treatment in Privy's AU/DAU/MAU dashboard rather than assuming a particular count.

On HTTP 429, session setup saves its progress and stops. It honors `Retry-After`, or applies a five-minute cooldown when that header is absent; reruns during the stored cooldown send no new login requests. The report records the remaining sessions and earliest retry time. Do not change origins, disable CAPTCHA or rotate IP addresses to work around authentication limits.

Session setup defaults to a five-second gap between requests (`HOUSE_BOT_SESSION_REQUEST_GAP_MS=5000`) to reduce shared authentication traffic; the staking worker's separate one-second RPC pacing is unchanged.


House bots create all crypto templates (0-4), stock targets, and eligible meme vs
stock and meme derbies in 1-hour and 24-hour windows. Creation rotates types;
cup ties remain managed by the cup service. Betting covers both leagues'
fixtures, configured crypto/stock factories, and meme clashes.
Stock and meme creation reads the existing backend cache at
`HOUSE_BOT_DATA_API_URL` (default `http://127.0.0.1:4000`). The backend API must
run this version to provide feed health flags. Missing, unhealthy, or stale data
is skipped without starting extra upstream price pollers.

Defaults: 4 stake/create attempts per pass, 300 per UTC day, 16 creations per
UTC day, and 15,000 TICK per UTC day including seeds. Creation checks run every
1,800 seconds, with one creation per check and persistent rotation between
eligible types. Attempts count even when reverted. Existing per-bot limits,
request pacing, gas floor, and separate claim limits apply. These are maximum
allowances, not promised volumes; funding and supply are unchanged.
Wallet authorization signs transactions without requiring user login sessions.
Automated participants remain identified and separate from human activity metrics.


Repeat staking uses `HOUSE_BOT_ALLOW_REPEAT_STAKES=true`. Empty outcomes are filled
first; in fully funded pools `HOUSE_BOT_FAVOURITE_WEIGHT_PERCENT=70` gives the
most-backed outcome(s) a 70% selection probability and other outcomes the remaining
30%. Tied pools are sampled uniformly. This uses existing pool totals, not a
prediction model or a promise of profitable odds, and adds no price-feed polling.
Set repeat staking to `false` to restore empty-outcome-only staking.

`HOUSE_BOT_TARGET_COOLDOWN_SECONDS=900` spaces fleet attempts on each target.
`HOUSE_BOT_MAX_FILLS_PER_TARGET_PER_DAY=6` caps fleet attempts per target and UTC day;
`HOUSE_BOT_MAX_STAKES_PER_BOT_PER_TARGET_PER_DAY=3` bounds each bot on that target.
Counters and cooldown timestamps persist before sending, including failed attempts,
and survive restarts. Existing ledger entries count toward the per-bot limit during
migration. One target receives at most one planned stake per pass. Global daily
budgets, gas floors, per-bot daily limits, closed-market checks and claims remain in
force. Restart the single worker after changing these settings.


Hosted house-bot operation uses Supabase for its durable journal and an expiring
single-worker lease (`HOUSE_BOT_STATE_STORAGE=supabase`, automatically selected on
Render). This preserves pending Privy request IDs, budgets and claims across
restarts. A process that loses its lease cannot persist authorization or send new
transactions. Apply `packages/backend/sql/house-bots-runtime.sql` and seed the
existing journal before enabling the hosted worker; missing storage fails closed.
Only the Supabase service role can access this table or its lease functions.

For the existing funded fleet, stop the local worker with no pending transaction,
then run `pnpm --filter @tickr/backend bots:deploy-export`. This writes two ignored
files under `packages/backend/data/`: `house-bots-hosted-handoff.sql` (migration
plus the current journal) and PRIVATE `house-bots-render.env` (existing Privy
credentials, funded-wallet registry and activity settings). Apply the SQL in the
same Supabase project used by the backend, import the env file into the existing
Render service, and deploy. The export starts with `HOUSE_BOTS_ENABLED=false`;
verify the new `/health` fields and seeded journal, then enable it. The import leaves an already-existing hosted journal
unchanged. Do not restart the local file-backed worker after handoff.

The hosted profile allows 100 creation attempts and 2,000 stake/create attempts
per UTC day, with a 125,000 TICK shared budget, a five-minute minimum creation
interval, and an eight-action pass every two minutes plus execution time. Claims
are separate. These are ceilings, not a daily guarantee. Creation does not wait
for older markets to settle. A 24/7 process, healthy feeds/RPC, sufficient balances
and eligible terms are still required. The backend reads shared price caches
in process, without duplicate upstream polling. Fixtures and recent clashes are
checked each pass; older clashes still receive bounded rotating backfill.

Inspect `/health` -> `houseBots` for worker/lease status, last successful pass,
eligible bot count, daily attempts and confirmed creations. Logs report candidate
counts and partial balance failures without RPC credential URLs. Unknown balance
results preserve previous balances and trigger an earlier retry; they never count
as a confirmed zero gas balance. Closed clash windows cannot accept new stakes;
the worker prioritizes recent clashes before their staking deadline.

House bots now require a verified Privy user session before submitting approvals,
stakes, creations, claims or an unsigned pending request (`HOUSE_BOT_REQUIRE_SESSION=true`,
the default). Set `HOUSE_BOT_SESSION_ORIGIN` to an already allowlisted HTTPS origin.
Existing registered bot ownership is checked; login never signs up accounts or
bypasses CAPTCHA. Login failure defers the task, while existing budgets and pacing
remain in force. Requests use `HOUSE_BOT_SESSION_REQUEST_GAP_MS=5000`; HTTP 429
persists a shared cooldown. Valid sessions are reused. Tokens are encrypted with
a key derived from the existing authorization secret and stored in the private
journal, so restarts do not require signing everyone in again. Key rotation makes
old encrypted sessions unusable and causes a verified login when next needed.

Read `/health` -> `houseBots.activity` for distinct automated workers with a
confirmed stake, creation or claim: `today`, `weekToDate` (Monday UTC),
`monthToDate`, `last7Days` and `last30Days`. Each period includes task totals.
Approvals, failed attempts and sessions without completed work are excluded.
`houseBots.sessions` reports recorded unexpired sessions and authentication cooldowns.
The existing stake/creation ledger backfills available history; `completeSince`
marks when claim activity also becomes complete. These are worker metrics kept
separate from human-user metrics; a login is not counted as completed work.

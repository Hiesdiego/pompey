# TICKR Stock League: FAQ

Updated Nov 28 2026. Scoring revised Nov 27 2026. 12-team revision, supersedes the Nov 16 2026
22-team spec. Season 1 runs Nov 26 to Dec 16 2026.

## Scoring

### How are stock matches scored?

Stock goals use bands over the absolute price move, after truncation to integer basis points: under 0.10% scores 0; 0.10% scores 1, 0.25% scores 2, 0.75% scores 3, 1.50% scores 4, 3.00% scores 5, and 6.00% scores 6. Beyond 6.00%, each full extra 3.00% adds one goal. There is no goal cap.

Negative raw goals become goals for the opponent. For example, home +1.68% and away +0.50% finish 4-2; home -0.57% and away 0% finish 0-2. See stock-scoring.md for the formula and worked examples.

### Why did the old rule change?

The Nov 27 revision replaced 0.05% per goal and the 10-goal cap because routine moves could saturate both teams at 10-10. Historical settled scores are not rewritten.

### What is the smallest scoring move?

0.10%, or 10 integer basis points. A move of 0.09% scores zero. The calculation truncates to integer basis points before band selection.

### Does the 3% flag cap the score?

No. A raw move above 3% is flagged for review, while the goal scale continues without a cap. The separate hard circuit breaker can pause settlement for plus or minus 30% raw moves.

### How are points decided?

3 for a win, 1 for a draw, 0 for a loss. Tiebreak: points, goal difference, goals scored, wins, fewest losses.

## Match timing

### Why are stock matches 1 hour and not 24 hours?

Two reasons. First, the crypto league already proved the 1-hour format works,
and the stock league is built to look and feel exactly like the crypto league,
with the banded scoring difference clear to users. Keeping 1-hour matches means one
match engine shape, one staking flow, and one live experience across both
leagues. The current stock-specific goal bands keep that 1-hour format
without using the crypto league's linear scoring conversion.

### When do matches kick off?

Kickoffs are staggered randomly across the matchday, like the crypto league.
A matchday lasts 1 day, has 6 fixtures, and all of them end the same day.
Fixtures are spread across the day rather than all starting at once. The
exception is the Dec 16 finale, which hosts rounds 21 and 22 in two waves
(morning and evening), 12 fixtures that day.

### Do stock matches pause when the stock market is closed?

No. Tokenized stocks on Base trade 24/7, so there is no market-hours gating.
The NAV reference feed can go quiet outside traditional market hours, and that
is handled by the staleness rule and the last-NAV rule, not by pausing matches.
If the last NAV is older than 24 hours measured at full time, or the feed is unhealthy,
the snapshot is blocked.

## Teams and format

### Why 12 teams?

The Nov 16 plan had 22 teams. On Nov 17 the Coinbase tokenized stocks API
returned far fewer live NAV prices than the day before, and 13 of the 22
rostered teams had no usable NAV at all. Under the forfeit rule, most
matchdays would have been decided by forfeits, not by price. The roster was
cut on Nov 18 to the 12 teams that had a live NAV: NVIDIA, Apple, Microsoft,
Amazon, Alphabet, Meta, Tesla, Strategy, Circle, Intel, SanDisk, and SpaceX.
12 teams gives a double round-robin, home and away, 22 rounds, 6 fixtures per
round, 132 fixtures, running Nov 26 to Dec 16 2026, ending the same day as
the crypto league season. Nov 26 to Dec 16 inclusive is 21 days, so 22 rounds
need one double-header day: the Dec 16 finale hosts rounds 21 and 22 in two
waves (morning and evening), 12 fixtures that day.

### Who are the 12 teams?

NVIDIA, Apple, Microsoft, Amazon, Alphabet, Meta, Tesla, Strategy, Circle,
Intel, SanDisk, and SpaceX. All Coinbase B20 tokenized stocks, symbols with a
`c` suffix (NVDAc, AAPLc). Intel, SanDisk, and SpaceX are new to the roster:
they were not in the 22-team plan.

### What happened to the other 10 teams from the 22-team plan?

Thirteen teams sit out Season 1 and return for Season 2: AMD, Netflix,
Broadcom, Palantir, Oracle, Salesforce, JPMorgan, Visa, Eli Lilly, Disney,
Robinhood, GameStop, and AMC. They had no usable NAV when the roster was
finalised on Nov 18. GameStop and AMC headline the Meme Arena later.

### Why only Coinbase B20 stocks in Season 1?

A team needs exactly one price feed. Season 1 runs on one issuer and one feed,
Chainlink NAV via the Base Tokenized Stocks API, so every team is priced the
same way. Dinari-only stocks (SPY, QQQ, BABA, TSM, ASML, COST, COIN and the
rest) sit out Season 1. They are Season 2 material, when a second feed is
wired in.

### Is this Season 3 of the crypto league?

No. The stock league is a separate, parallel league with its own fresh contract
stack, cup-style. It is not Season 3 of the crypto league, and the crypto
league is untouched. The two leagues run side by side and share TICK and the
TP leaderboard.

### Can every stock appear in price-target markets?

Yes. Permissionless stock price-target markets are available for supported
stocks beyond the 12-team league roster. Check the current market creation
list and NAV availability. Creation requires a 250 TICK seed; stake fees are
3% treasury, 2% creator and 1% resolver. Above wins strictly above the target;
equal or lower resolves Below.

## Price feed

### What is NAV?

NAV is Net Asset Value: the reference value of the tokenized stock, based on
the underlying share price. The Base Tokenized Stocks API returns `nav_price`,
the most recent Chainlink-based NAV, plus `nav_price_updated_at` and the
current `multiplier` per token. The on-chain oracle registry, a single contract
at `0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD`, returns the multiplier and a
pause flag per token in one call. TICKR reads NAV prices for kickoff and
full-time snapshots. TICKR never holds the stock tokens, it only reads their
prices and stakes TICK.

### What happens if the NAV is stale?

It depends on how stale, and whether the feed is healthy. NAV feeds update on
deviation or heartbeat and can hold their last value for a stretch, so every
snapshot checks `nav_price_updated_at` before trusting a price.

Under the last-NAV rule, approved Nov 18 2026: when the feed is healthy but
quiet, the backend accepts the last NAV published at or before kickoff as the end price, as long as that NAV
is no older than 24 hours measured at full time (the 24-hour heartbeat).
A stock that barely moved, so Chainlink published no fresh NAV during the
hour, still gets a price, the most recent NAV, and the match plays on. The
backend never fabricates a price. It only reuses a real, published NAV, and
every use of a carried-over NAV is logged.

If the last NAV is older than 24 hours measured at full time, or the feed is unhealthy,
the snapshot is blocked, exactly like the crypto league blocks on a stale
price. TICKR never settles a match on a guessed price. If a blocked snapshot
leaves a team with no performance for the period, the forfeit rule applies.

### Does the last-NAV rule fix a team with no NAV at all?

No. That is exactly why the roster shrank from 22 teams to 12. The last-NAV
rule only carries over a real, published NAV for a team that has one. A stock
with no NAV at all has nothing to carry over, so it still has no price and the
forfeit rule applies.

### What is the fallback if NAV fails?

CoinGecko is the last resort, and only if it has a price for that token. A
snapshot pair prefers the same source for both teams. There is no other
automatic fallback.

### What is Dinari, and why is it not the fallback?

Dinari is the other issuer of tokenized stocks on Base, issuing dShares with
plain ticker symbols (NVDA, AAPL). Its API is enterprise and key-gated, not a
free public price feed, so it is not 100% worthy as a drop-in fallback. It is
used only if the user supplies a `DINARI_API_KEY_ID`. It is never used
automatically. Dinari-only tickers are not in the Season 1 roster at all.

### Can I buy the actual stocks on TICKR?

No. TICKR is a prediction league, not a brokerage. You stake TICK on which
stock will outperform, you never hold the stock tokens.

## Forfeit and void

### What is a forfeit?

If a stock has no performance for the match period, meaning no usable price at
kickoff or at full time, or no NAV update inside the window, that team
forfeits. The opponent wins 3-0 automatically, and the result is marked
FORFEIT wherever it appears. If you backed the opponent, you win. If you backed
the forfeiting team or the draw, you lose.

### What is the difference between a forfeit and a void?

A forfeit is one team with no performance: the other team wins 3-0. A void is
both teams with no performance: no winner, no points, no goals, and every stake
is refunded 1:1 in full. A void is the only case where stakes come back.

### Does a stock crashing count as a forfeit?

No. A stock that falls hard still played the match and loses on goals. Only a
missing price, not a bad price, causes a forfeit.

## Staking, pools, and payouts

### What do I stake?

TICK, the same ERC-20 staking token used across all of TICKR. Your TICK balance
is shared between the crypto league and the stock league. Minimum stake is 10
TICK per match.

### What are the fees?

7% of the total pool, taken before winners are paid. Winners share the
remaining 93% in proportion to what they staked. Every match pool is seeded
with 250 TICK by the protocol.

### What happens if nobody backed the winner?

The entire pool goes to the Tickr treasury. That is the treasury rule, and it
is the same in every TICKR pool. No refunds in that case.

### When can I stake, and when does staking close?

Staking opens when the fixture is listed and closes five minutes before full
time. Check the deadline shown on the match page. The outright champion pool stays open until the season's final
matchday kicks off.

### How do I claim winnings?

After a match settles on chain, claim from the match page or your Claims page.
Winnings are TICK, paid to your wallet when you claim.

## TickrPoints and the leaderboard

### Why is there no separate stock leaderboard?

Because the crypto PlayerStats contract cannot take the stock pool. Its
`setPredictionPool` is a one-time setter and it is already set to the crypto
pool, so the stock pool cannot write to it. Rather than build a second
leaderboard, the backend aggregates crypto and stock results off chain into
one unified TP total. Every correct call, in either league, counts toward the
same score.

### Do stock results count toward my TP?

Yes. Stock league play counts toward the same unified TP total as crypto league
play. There is one TP leaderboard for all of TICKR.

## Contracts

### Are the stock league contracts new?

Yes. A separate, fresh stack, built cup-style and parallel to the crypto
league. The crypto contracts are untouched. TICK is reused: same token,
`0xD7DAd21d5e61f398c88dA6d15b5CD03f6bBc499b`.

### Can the deployed 22-team StockMatchRegistry be reused for 12 teams?

No. The deployed StockMatchRegistry at
`0xc3a04de16ec15947d39ac1c27914c67e480ba019` already has fixtureCount 231 for
the 22-team season and cannot be reused. The redo path is a fresh
StockTeamRegistry with the 12 teams (teamIds 0 to 11), plus a fresh
StockMatchRegistry, then generate the 22-round schedule (132 fixtures) and
seed it.

### What does upgradeable mean here?

The stock stack uses the UUPS upgradeable pattern, so the logic contracts can
be upgraded by the owner through the proxy without redeploying the whole stack
or losing state. That is a change from the crypto league and cup, where
one-time setters forced a full fresh stack redeploy for any scoring or logic
change. Upgradeability is for maintenance and fixes. It does not change the
game rules mid-season: scoring changes still need a proper decision and
announcement, they just no longer need a full redeploy ceremony.

### Why a separate stack instead of adding stocks to the crypto league?

The crypto league's one-time setters make that impossible without breaking the
live season. A new PriceOracle forces a new ResultEngine, which forces a new
PredictionPool and a new PlayerStats, and the MatchRegistry holding the
380-fixture crypto schedule can never pair with a new engine. A parallel stack
is the only clean path, and it is the same approach the cup already proved.

## App and bandwidth

### Where do I find the stock league in the app?

Open /stocks from the Stocks navigation link. /stock redirects there. The hub shows live and upcoming matches, results, standings, reference NAV timestamps, scoring, and access to winnings and refunds. Fixtures and Standings still support all leagues with a Stocks filter.

### Will the stock league use more data or battery?

No more than the crypto league does. The backend runs on a hard cap of 1GB of
bandwidth per month, and the stock loop follows the same pattern as crypto:
live polling with a hot/idle pattern, no backend WebSocket price feed. The
stock addition was designed inside that cap, not on top of it.

### Do stocks trade 24/7 on Base?

Yes. Tokenized stocks on Base trade around the clock. That is why there is no
market-hours gating on stock matches. The NAV reference feed can still go
stale outside traditional market hours, and the staleness rule covers that.

## Season

### When does Season 1 run?

Nov 26 to Dec 16 2026. 12 teams, double round-robin, 22 rounds, 6 fixtures
per round, 132 fixtures, 21 matchdays. 1-hour matches, staggered randomly
across each matchday. The Dec 16 finale hosts rounds 21 and 22 in two waves
(morning and evening), 12 fixtures that day.

### What happens after Season 1?

Season 2 brings back the 13 sidelined teams: AMD, Netflix, Broadcom, Palantir,
Oracle, Salesforce, JPMorgan, Visa, Eli Lilly, Disney, Robinhood, GameStop,
and AMC, with GameStop and AMC headlining the Meme Arena. Dinari-only stocks
(SPY, QQQ, BABA, TSM, ASML, COST, COIN) are also Season 2 material, once a
second feed is wired in. Any Season 2 decision will be announced before it is
built.

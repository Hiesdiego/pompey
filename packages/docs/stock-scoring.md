# TICKR Stock League: Scoring Explained

Updated Nov 28 2026. Scoring revised Nov 27 2026. 12-team revision, supersedes the Nov 16 2026
22-team spec. Season 1 runs Nov 26 to Dec 16 2026.
Applies to: the TICKR Stock League only. Crypto league scoring is unchanged.

## The one line version

A stock match lasts 1 hour. Stock goals use bands over the absolute price move, after truncation to integer basis points: under 0.10% scores 0; 0.10% scores 1, 0.25% scores 2, 0.75% scores 3, 1.50% scores 4, 3.00% scores 5, and 6.00% scores 6. Beyond 6.00%, each full extra 3.00% adds one goal. There is no goal cap.

## The season at a glance

- 12 teams, double round-robin, home and away. Every team plays every other
  team twice, once at home and once away.
- 22 rounds, 6 fixtures per round, 132 fixtures in total.
- 21 matchdays, Nov 26 to Dec 16 2026 inclusive. 22 rounds in 21 days need one
  double-header day: the Dec 16 finale hosts rounds 21 and 22 in two waves
  (morning and evening), 12 fixtures that day. Every other matchday hosts one
  round of 6 fixtures.
- Season dates: Nov 26 to Dec 16 2026, ending the same day as the crypto
  league season.
- Matches last 1 hour, staggered randomly across the matchday, exactly like the
  crypto league. A matchday lasts 1 day and all of its matches end the same day.
- Points: 3 for a win, 1 for a draw, 0 for a loss.
- League table tiebreak, in order: points, then goal difference, then goals
  scored, then wins, then fewest losses.

## The roster

Team IDs 0 to 11, in this order:

| Team ID | Team | Token |
| --- | --- | --- |
| 0 | NVIDIA | NVDAc |
| 1 | Apple | AAPLc |
| 2 | Microsoft | MSFTc |
| 3 | Amazon | AMZNc |
| 4 | Alphabet | GOOGLc |
| 5 | Meta | METAc |
| 6 | Tesla | TSLAc |
| 7 | Strategy | MSTRc |
| 8 | Circle | CRCLc |
| 9 | Intel | INTCc |
| 10 | SanDisk | SNDKc |
| 11 | SpaceX | SPCXc |

All 12 are Coinbase B20 tokenized stocks on Base. The symbol is the ticker plus
`c`. Season 1 is Coinbase B20 only. Dinari-only stocks (SPY, QQQ, BABA, TSM,
ASML, COST, COIN and the rest) sit out Season 1.

All 12 teams were verified with a live NAV on Nov 18 2026. Intel, SanDisk, and
SpaceX are new to the roster: they were not in the 22-team roster.

## Why 12 teams, not 22

The Nov 16 spec had 22 teams. On Nov 17 the Coinbase tokenized stocks API
returned far fewer live NAV prices than the day before, and 13 of the 22
rostered teams had no usable NAV at all. Under the forfeit rule, fixtures
involving those teams would have been decided by forfeit, not by price, on
most matchdays. The roster was cut to the 12 teams that had a live NAV on
Nov 18.

The 13 sidelined teams (AMD, NFLX, AVGO, PLTR, ORCL, CRM, JPM, V, LLY, DIS,
HOOD, GME, AMC) return for Season 2. GameStop and AMC headline the Meme Arena
later. The last-NAV rule below does not fix teams with no NAV at all, which is
why the roster shrank from 22 to 12.

## The goal rule: banded scoring

Revised Nov 27 2026. This replaces the original fixed 0.05%-per-goal rule and 10-goal cap. The former scale could turn unequal moves into capped draws. Existing settled matches retain their recorded results.

Stock goals use bands over the absolute price move, after truncation to integer basis points: under 0.10% scores 0; 0.10% scores 1, 0.25% scores 2, 0.75% scores 3, 1.50% scores 4, 3.00% scores 5, and 6.00% scores 6. Beyond 6.00%, each full extra 3.00% adds one goal. There is no goal cap.

## Step 1: the raw move

Compute signed integer basis points from the kickoff and full-time reference prices:

```
move_bps = trunc((end_price - start_price) * 10,000 / start_price)
```

Use the absolute value to find the goal band, then restore the sign. There is no half-up rounding.

| Absolute move in integer basis points | Raw goal magnitude |
| --- | --- |
| 0–9 | 0 |
| 10–24 | 1 |
| 25–74 | 2 |
| 75–149 | 3 |
| 150–299 | 4 |
| 300–599 | 5 |
| 600–899 | 6 |
| 900–1199 | 7 |
| 1200–1499 | 8 |

Each full extra 300 bps beyond 600 adds a goal. Negative moves use the same magnitude with a negative sign.

## Step 2: no-negative scorelines

A football scoreline never shows negative goals. The raw goals are converted
with the exact same no-negative formula as the crypto league:

```
G_home = max(0, r_h) + max(0, -r_a)
G_away = max(0, r_a) + max(0, -r_h)
```

Where `r_h` and `r_a` are the home and away raw goals. A team's fall counts as
goals for its opponent. This is margin-preserving: the goal difference and the
winner are the same as they would be with raw signed goals, but no scoreline
ever goes below zero.

## Worked examples

| Home move | Away move | Raw goals | Final score |
| --- | --- | --- | --- |
| +0.09% | 0.00% | 0 vs 0 | 0-0 |
| +0.10% | 0.00% | 1 vs 0 | 1-0 |
| +1.68% | +0.50% | 4 vs 2 | 4-2 |
| -0.57% | 0.00% | -2 vs 0 | 0-2 |
| +0.30% | +0.30% | 2 vs 2 | 2-2 |
| +1.50% | -1.50% | 4 vs -4 | 8-0 |
| +12.00% | 0.00% | 8 vs 0 | 8-0 |

Different moves can land in the same band and draw. A larger percentage move does not always produce an extra goal.

## No goal cap and volatile moves

Neither raw goals nor the normalized scoreline is capped. A raw move above 3% is flagged for review; the flag does not itself change the score. The separate hard circuit breaker can pause settlement for a raw move of plus or minus 30%.

## Forfeit: no performance means 0-3

If a stock has no performance for the match period, meaning no usable price at
kickoff or at full time, that team forfeits. The opponent wins 3-0
automatically. The result is marked FORFEIT on the fixture, the table, and the
match page, so a forfeit win is always visible as a forfeit, never mistaken for
a played 3-0.

- One team with no performance: the other team wins 3-0, 3 points to the
  winner, 0 to the forfeiting team, goal difference plus 3 and minus 3.
- Both teams with no performance: the match is void. No winner, no points, no
  goals on the table. Stakes are refunded 1:1, every staker gets their full
  stake back.

A forfeit is a data failure, not a price move. A stock that falls 2% still
played the match and loses on goals. Only a missing price, not a bad price,
causes a forfeit.

## Points and the table

- Win: 3 points. Draw: 1 point. Loss: 0 points.
- Table tiebreak, in order: points, then goal difference, then goals scored,
  then wins, then fewest losses.
- Goal difference and goals scored include forfeit results (3-0) but never void
  matches. A void match leaves no trace on the table.

## The 1-hour window

Each match is a 1-hour window. The kickoff price is snapshotted at the start of
the hour and the full-time price at the end. Only movement inside that hour
counts. What the stock did before kickoff or after full time is irrelevant.

Kickoffs are staggered randomly across the matchday, like the crypto league, so
fixtures are spread across the day rather than all starting at once. A matchday
lasts 1 day and all 6 of its matches end the same day. On the Dec 16 finale,
the two waves (rounds 21 and 22) each end the same day.

## The price feed and staleness

Primary feed: Chainlink NAV via the Base Tokenized Stocks API. The API returns
`nav_price` (the most recent Chainlink-based NAV/reference value),
`nav_price_updated_at`, and the current `multiplier` per token. The on-chain
oracle registry is a single contract at
`0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD`, which returns the multiplier and a
pause flag per token in one call.

NAV feeds update only on price deviation or heartbeat, and can hold their last
value for a stretch. Every snapshot checks staleness against
`nav_price_updated_at` before trusting a price.

### The last-NAV rule

Approved Nov 18 2026. When the feed is healthy but quiet, the backend accepts
the last NAV published at or before kickoff as the end price, as long as that NAV is no older than 24 hours
measured at full time. In plain language: a
stock that barely moved, so Chainlink published no fresh NAV during the hour,
still gets a price, the most recent NAV, and the match plays on. The backend
never fabricates a price. It only reuses a real, published NAV, and every use
of a carried-over NAV is logged.

What this rule does not do: it does not fix a team with no NAV at all. A stock
that has never published a NAV, or whose feed is down rather than quiet, still
has no price, and the forfeit rule above applies. That is why the roster
shrank from 22 teams to 12: the 13 sidelined teams had no NAV to carry over.

- If the last NAV is older than 24 hours measured at full time, or the feed is unhealthy,
  the snapshot is BLOCKED, exactly like the crypto league blocks on a stale
  price. No snapshot, no settlement, no guessed price.
- If a blocked snapshot leaves a team with no performance for the period, the
  forfeit rule above applies.
- CoinGecko is the last resort only, and only if it has a price for that token.
  A snapshot pair prefers the same source for both teams.
- Dinari is NOT a fallback. The Dinari API is enterprise and key-gated, not a
  free public price feed, so it is not 100% worthy as a drop-in fallback. It is
  used only if the user supplies a `DINARI_API_KEY_ID`. It is never used
  automatically.

B20 tokens are native precompiles on Base, not separately deployed contracts.
There is no per-token bytecode on Basescan. That does not block the league: the
league only reads prices and stakes TICK, it never holds the stock tokens.

## Season setup: the 22-team schedule cannot be reused

The deployed StockMatchRegistry at
`0xc3a04de16ec15947d39ac1c27914c67e480ba019` already has fixtureCount 231 for
the 22-team season and CANNOT be reused for the 12-team season. A 22-team
single round-robin schedule does not become a 12-team double round-robin
schedule. The redo path is:

1. Deploy a FRESH StockTeamRegistry with the 12 teams above, teamIds 0 to 11.
2. Deploy a FRESH StockMatchRegistry.
3. Generate the 22-round schedule (132 fixtures) and seed it.

Do not pretend the old schedule works for 12 teams. The old registry stays as
the record of the superseded 22-team plan.

## How stock scoring differs from crypto scoring

Crypto uses a fixed 0.5% per goal with half-up rounding. Stocks use the band table above with integer-bps truncation and no goal cap. Both use no-negative normalization and 3/1/0 league points.

## Find the Stock League

Open /stocks for live and upcoming matches, recent results, reference NAV timestamps, compact standings, and scoring. /stock redirects to /stocks. The unified fixtures and standings pages remain available with the Stocks filter.

## Source of truth

See StockConstants.sol and StockPriceOracle.sol in packages/contracts/contracts, mirrored by packages/frontend/src/lib/stockFormat.ts. The website's live scores are provisional; settled fixtures show their recorded scores.

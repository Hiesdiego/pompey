# Your 2026 on TICKR

The campaign opens **December 4, 2026 at 00:00 UTC / 01:00 WAT** and closes **January 8, 2027 at 00:00 WAT / January 7 at 23:00 UTC**. `packages/frontend/src/lib/yearWrap.ts` defines the schedule. The public, uncached `/api/social/wrap/status` endpoint supplies server time and visibility; the private recap API independently enforces the window. No scheduled job is needed for visibility.

## Release steps

1. Apply `packages/backend/sql/performance-analytics.sql` if not already applied, then **`packages/backend/sql/year-wrap.sql`**, using the database service role. The latter permits Cup records, adds scan provenance, and creates private snapshots. Deploying before this migration makes the recap unavailable rather than returning fake empty records.
2. Deploy/restart the backend. The performance indexer discovers each configured contract's actual deployment block, including legacy factories and both Cup pools. Existing checkpoints without provenance replay from deployment once; idempotent writes preserve counts. Allow this bounded backfill to complete. A newer factory's configured start block no longer truncates an older pool's history.
3. Keep the frontend's configured contract addresses and active chain aligned with the backend. The recap lists each expected contract source and reports missing or stale checkpoints. A removed or incorrectly configured source remains unavailable until corrected; it is not silently treated as empty.
4. Deploy the frontend. Test a populated wallet, a wallet active only in fixtures or Cup, a truly empty wallet, incomplete scans, expired authentication, and logout/account switching. Check cards on mobile, file sharing on supported devices, keyboard navigation, close/focus restoration, reduced motion, and Save card. Verify production does not honor `WRAP_PREVIEW`.

The migrations and deployments are operator steps; source changes alone do not apply them to the hosted services. No contract deployment, balance change or transaction signing is involved.

## Card viewer and login badge

The circular badge appears at the right edge for **30 seconds per login session**, only during the campaign. Hover or keyboard focus reveals “View your 2026 recap.” Its expiry survives route changes and reloads within a tab. Logout resets the session; a new login gets a new window. Clicking opens the viewer and hides the badge. Storage-disabled browsers retain an in-memory expiry. The account menu offers a persistent campaign entry after the badge expires.

The native dialog opens over the current screen, locks background scrolling, traps focus, closes with Escape, and restores focus. Swipes, Previous/Next, progress controls and keyboard arrows navigate one card at a time. Navigation position is stored in session storage per wallet, without storing recap content. Content fits normal phone viewports; internal overflow remains available at enlarged text sizes or very short windows. `/your-season` opens the same viewer for direct links. It is not a scrolling recap page.

## Activity, accuracy and source freshness

The recap reads `performance_stakes` and `performance_results` across recorded seasons on the active chain. Supported sources are configured crypto factories, crypto fixture pools, stock fixtures and markets, Meme Arena, and Cup match/spread/outright pools. Cup records use block timestamps and separate `cup:match`, `cup:spread` and `cup:outright` namespaces. No timestamps are guessed from legacy leaderboard rows.

Identity includes contract address, season and contest ID, so different factories cannot merge equal IDs. Replayed events are deduplicated by transaction hash and log index. Top-ups on one outcome count once. Accuracy and longest settled-pick runs use only single-outcome contests with recorded, dated settlements before the cutoff. Hedges, voids, pending and undated results are excluded. Activity days and annual boundaries use WAT: January 1, 2026 inclusive through January 1, 2027 exclusive. January settlements are excluded as well as January stakes.

Every configured source reports Ready, Syncing or Unavailable, with the oldest available scan timestamp shown in Data status. A live source needs deployment provenance, a scan within two minutes of the request cutoff and a recent heartbeat. Final readiness requires a proven scan through the exact year-end cutoff. Unknown history never becomes a “new user” conclusion.

Named metadata comes from bounded public backend requests and legacy factory/Cup multicalls. The backend chain must match the frontend. Metadata failures retain generic labels without changing counts. Favourite team/asset means most frequently featured among **named** picks, with the named-pick denominator displayed. Draws and picks without identifiable teams do not enter that preference. Ties use name order. The replay moment is the latest correct settled single-outcome pick, not a financial best-win claim. Dee and Rekt use varied deterministic scripts tied to actual participation, league preference and settled runs; there are no per-open LLM calls or invented rankings.

## Editions, snapshots and privacy

December is “Your 2026 so far.” Reopening or refreshing updates the recap, subject to a five-minute private server snapshot cache. After year end, the first request with all configured sources through the cutoff saves the immutable final edition. A unique database index resolves concurrent final-generation requests; later requests reuse that final record. Final generation happens on opening the recap, not through a cron job. Every draft is saved too, with a snapshot UUID and calculation version, preserving the facts behind downloaded cards. Changing calculation rules requires increasing `RECAP_VERSION`.

Privy linked-wallet authorization and legal acceptance are checked **before** reading cached snapshots. RLS and revoked client grants keep snapshots service-role only. Responses use private/no-store headers; the page is noindex. Per-instance burst limits and snapshot caching reduce repeated generation. Histories over 100,000 events fail explicitly instead of being silently truncated. Public metadata is separate from private wallet data and is cached briefly.

Each card can be saved as a PNG or shared through the native file share sheet after `navigator.canShare` succeeds. File generation happens before the share gesture to preserve browser user activation. Unsupported devices fall back to text sharing or copying. The overview and summary include the profile username and **truncated** wallet, chosen favourite crypto and predictor rank. Full wallet addresses, balances and financial amounts never appear on cards. Private recap payloads are never exposed through public share links.

## Overview identity and annual percentile

Calculation version 3 adds the profile username, truncated wallet (`0x1234…abcd`) and **profile-selected** favourite cryptocurrency to the overview and summary, including exported PNG/text shares. This is distinct from the most-featured asset calculated from named picks. Missing profiles show no invented username; a selected team whose metadata is unavailable is labelled unavailable, rather than “not selected.” Identity is captured when that edition is generated.

Re-run `year-wrap.sql` if an earlier version was already applied: it now creates the service-role-only `year_wrap_predictor_rank` function. The rank cohort is wallets on the active chain with at least one eligible settled single-outcome contest in the same annual period and configured source set. It is ranked by **correct predictions won**, not profit, staking volume or accuracy. Top-ups count once; hedges, voids, undated results, January settlements and unconfigured contracts are excluded, matching the recap's accuracy rules.

Ties share a competition rank. Percentiles use the ending position of the tie group, with integer ceiling, so a tiny cohort cannot generate an exaggerated Top 1% badge. Display tiers round upward to 1%, 5%, 10%, 20%, 25%, 50% or 75%; lower placements and zero-win records show their numerical rank instead. Exact rank, cohort size, win count and tie context appear on the ranking card. Unready history displays “history syncing”; no eligible settled picks means “not yet ranked.” No other wallets or profiles are returned to the caller. Rankings are saved with each private edition. Ready personal statistics and the whole cohort use the oldest proven source-scan cutoff, capped at year end; mismatched win counts fail explicitly for a retry instead of displaying contradictory results.

Vercel Analytics receives only event names, calculation version, edition and card ID: opened, card viewed, completed, download clicked, share attempted, share-sheet resolved, cancelled, failed, or summary copied. No wallet, username, snapshot ID, financial amount or personal statistic is sent. A resolved share sheet is not reported as a published post or verified delivery.

For local preview, set `WRAP_PREVIEW=true` in the frontend environment and restart development, then open `/your-season`. Production ignores this flag. Preview uses real owner authentication and the same migrated database; it is not a sample-data bypass.

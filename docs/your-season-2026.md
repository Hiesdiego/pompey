# Your 2026 on TICKR

The `/your-season` campaign opens automatically on **December 15, 2026 at 00:00 WAT** and closes on **January 8, 2027 at 00:00 WAT**. Users can view it throughout January 7. Dates live in `packages/frontend/src/lib/yearWrap.ts`; no cron job or migration is required. Deploy the frontend before launch for the schedule to take effect.

Authenticated users see a banner across the app during this window. The page and private API enforce the same window. Before and after it, the page displays the campaign dates and the API returns 404. A page already open checks the window every 30 seconds. The API always uses the server clock.

The recap covers indexed prediction-market stakes across recorded seasons on the configured active network, from January 1, 2026 in WAT through the current request time, capped at January 1, 2027 in WAT. During December, reopening the recap refreshes the numbers. In January, new stakes and January settlements are excluded. Historical corrections or indexer backfills can still change the recap; this is a bounded live query, not a persisted snapshot.

Coverage does **not** include league fixture pools, Cup or Meme Arena activity. The page and exported image identify the scope. An empty index result means no indexed prediction-market activity was found, not no activity anywhere on TICKR. This first version uses market-format preference instead of a favourite coin because the available indexed records do not consistently supply team history. It does not expose financial amounts, invent rankings, or claim cross-league completeness.

Top-ups on the same outcome in the same market and season count once. Accuracy counts only single-outcome markets resolved before the cutoff with a recorded winner bitmap and settlement date. Hedged markets, voids, unresolved results and missing metadata do not enter the denominator. Active days use WAT. The replay moment is the latest recorded correct settled pick, not a claim about the user's biggest financial win. Personality rules appear in the final card. Dee and Rekt use deterministic, stat-based scripts without LLM calls.

The owner-only API reuses Privy linked-wallet authorization and legal acceptance checks. Responses are private and not cached. No personal recap is exposed through a public URL. Share sends only the displayed summary; the PNG is generated in the browser without financial details or wallet identifiers. The page is marked noindex.

For local QA before launch, add `WRAP_PREVIEW=true` to the frontend's local environment and restart the development server, then open `/your-season`. Preview still requires a real signed-in linked wallet and the existing Supabase / Privy configuration. This flag is ignored in production. Remove it after QA. Verify a populated wallet, an empty wallet, failed authentication, retry behavior, mobile navigation, and PNG download before release.

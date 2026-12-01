# Season Jackpot

The free campaign lives at `/campaign`. It uses the existing Privy login,
Supabase service-role clients and backend lifecycle caches. No token transfer
or contract deployment is required. No automatic rewards are paid.

## Deployment

1. Apply `packages/backend/sql/jackpot-campaign.sql` in Supabase as the database
   owner/service role before deploying the app. The migration is rerunnable.
2. Deploy the backend and frontend using the same Supabase database, chain,
   crypto and stock registry addresses, and season IDs. Existing
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, Privy credentials and league
   configuration are sufficient. Keep service keys server-only.
3. The backend starts its jackpot producer after both league lifecycles.
   Every minute it saves upcoming draws and confirms pool results. No external
   cron is required. If the schema is missing, the job logs the failure and
   retries; other backend services continue running.
4. Open `/campaign` to verify the shared upcoming rounds. Sign in, save seven
   picks, reload, edit and save again, and check My history.

## Rules and timing

Windows follow UTC kickoff dates, anchored to the stock season start,
November 26, 2026. They are November 26–27, November 28–29, November 30–December
1, December 2–3, December 4–5, December 6–7, December 8–9, December 10–11,
December 12–13, December 14–15, and December 16 only. The campaign ends at
December 17, 00:00 UTC (December 17, 01:00 WAT), after the final season day.

The producer only creates windows that have not started. Deploying on
December 1 therefore starts participation with December 2–3, provided its
fixtures are loaded and its deadline has not passed. It never creates a late
partial window or backfills entries. It saves all eligible upcoming windows
in advance, so users can enter them before the deadline.

Each draw has seven unique fixtures from the window, includes both stocks
and crypto, uses server-side cryptographic randomness, and is persisted
under a unique campaign/window key. A window needs seven eligible fixtures
from both leagues; otherwise the producer waits and eventually skips it.
Concurrent producers cannot replace the winning inserted draw. League,
season and deployment IDs keep fixture IDs separate.

Pick home win (0), draw (1) or away win (2). One entry per Privy account,
regardless of linked-wallet changes. All seven picks are required. Users can
edit and resave until exactly one hour before the earliest selected kickoff.
The database clock and a locked round row enforce this atomically, including
requests queued across the deadline. An entry records the verified linked
wallet supplied on its last save as its reward wallet.

Only a confirmed prediction-pool result counts, including forfeits. Unknown
or unavailable results remain pending. An incorrect pick fails an entry;
winning requires all seven confirmed outcomes. Any selected voided fixture
voids the entire round, overriding an earlier failed entry. To keep deadlines
fair, a fixture brought forward or moved outside its window also voids the
round. Delaying a kickoff within its window never extends or reopens entry.

Settlement writes the round and entry statuses in one database transaction,
with a revision check for concurrent workers. Results remain available after
the campaign ends. Private history is authenticated and paginated; public
round responses contain no entries, user IDs or wallet addresses.

## Manual rewards

Use the owner/service-role-only `public.jackpot_winners` view to export
confirmed winners. It includes the entry ID, campaign scope, window, Privy
user ID, saved reward wallet, seven picks, correct count and settlement
timestamp. Use `entry_id` as an idempotent reward reference in your manual
payment records. The view contains only entries with seven correct picks in
settled rounds. It does not track whether an operator has already paid them.
No prize amount or automatic claim is advertised on the campaign page.

```sql
select entry_id, scope, window_start, wallet_address, settled_at
from public.jackpot_winners
order by window_start, entry_id;
```

## Validation

```powershell
pnpm --filter @tickr/backend exec tsx --test src/services/jackpotCampaign.test.ts
pnpm --filter @tickr/backend build
pnpm --filter @tickr/frontend exec tsc --noEmit
```

For a disposable PostgreSQL database with Supabase roles, apply the migration
then run `packages/backend/sql/jackpot-campaign.test.sql`. The SQL checks
rollback their test records and cover edits, identity uniqueness, validation,
deadline enforcement, partial results, confirmed winners, revision races and
void precedence. Never modify campaign dates or real fixture results in the
production database to exercise test cases.

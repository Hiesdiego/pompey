# Advancement-based rankings rollout

Every decided contested cup pairing records exactly one win, one loss and an
Elo transfer. This includes seed/deadline advances and replay wins. Pending
originals and byes contribute no results. Round K remains 20/25/30/40/60.
Payout and refund code is unchanged; results reference the tie's current,
deciding clash, which may be a replay or null for an unregistered deadline.

## Deployment order

1. Stop all old backend keeper instances. They write ratings incrementally and
   must not run after installing the projection triggers.
2. Apply `packages/backend/sql/arena-schema.sql` and `arena-cup-v2.sql` if they
   have not already been installed.
3. Apply `packages/backend/sql/arena-rankings-advancement.sql` as the database
   owner in the Supabase SQL editor. It transactionally rebuilds all historical
   cups, including Cups 1-3, and installs the triggers and service-role read RPC.
4. Deploy this backend and frontend, then resume the keepers.

If the code deploys before the migration, the endpoint derives the corrected
board from a single joined cup/bracket read. It does not use the old rating
table. This compatibility path keeps the board available while the migration
is pending; install the migration to rebuild persistent ratings and audit rows.

The migration is repeatable. No chain transactions or payout updates are needed.
The TEST exclusion is the verified historical address
`0x13939985e2595e8a518143bacc5aba928afaf222`; symbols never determine exclusions.
Its result remains in the internal calculation so its opponent receives the
correct win and the Elo transfer stays zero-sum.

## Verification

Run `pnpm --filter @tickr/backend arena:test` for bracket, API and PostgreSQL
regressions. Run `pnpm --filter @tickr/backend rankings:audit` to read the
configured database and simulate the migration locally without writing to it.

After deployment, the following queries should return no rows:

```sql
-- Each decided contested tie supplies exactly two audited result entries.
select t.id
from arena_cup_ties t
left join arena_rating_history h on h.tie_id = t.id and h.kind = 'result'
where t.status in ('won', 'advanced_double_void', 'advanced_deadline')
group by t.id having count(h.id) <> 2;

-- Global accounting includes excluded fixtures internally.
select 1 from arena_ratings
having sum(wins) <> sum(losses)
  or abs(sum(points) - count(*) * 1000) > 0.001;

-- The public board contains only eligible, non-excluded addresses.
select r.address from arena_get_rankings() r
where r.wins + r.losses = 0
  or exists (select 1 from arena_rating_exclusions x where x.address = r.address);
```

For an intentional bracket correction, update the authoritative tie as the
database owner; its transaction also recomputes later results. To verify a
rebuild explicitly, call `select arena_rebuild_ratings();`. Never edit rating
rows directly. History rows are a derived audit projection and their UUIDs are
not stable across rebuilds; identify results by `(tie_id, meme_address)`.

The projection rebuilds the retained cup history on bracket writes. This favors
correctness for the current small weekly field; monitor write latency as history
grows before introducing incremental checkpoints. No claim of universal or
exhaustive correctness is implied by the regression suite.

-- Apply after performance-analytics.sql, before deploying the updated indexer.
alter table public.performance_stakes drop constraint if exists performance_stakes_league_check;
alter table public.performance_stakes add constraint performance_stakes_league_check check (league in ('crypto','stocks','memes','cup'));
alter table public.performance_watermarks add column if not exists history_complete boolean not null default false;
alter table public.performance_watermarks add column if not exists scanned_through timestamptz;
alter table public.performance_watermarks add column if not exists scan_from_block numeric(78,0);

create table if not exists public.year_wrap_snapshots (
  id uuid primary key,
  chain_id bigint not null,
  wallet text not null,
  year integer not null,
  version integer not null,
  edition text not null check (edition in ('live','final')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists year_wrap_snapshots_owner on public.year_wrap_snapshots(chain_id,wallet,year,version,created_at desc);
create unique index if not exists year_wrap_one_final on public.year_wrap_snapshots(chain_id,wallet,year,version) where edition='final';
alter table public.year_wrap_snapshots enable row level security;
revoke all on public.year_wrap_snapshots from anon,authenticated;

-- Private annual ranking by correct settled single-outcome contests. The whole
-- cohort shares the same source set and time bounds as the owner's recap.
create index if not exists performance_stakes_recap_period on public.performance_stakes(chain_id,created_at,contract_address);
create or replace function public.year_wrap_predictor_rank(
  p_chain_id bigint, p_wallet text, p_start timestamptz, p_cutoff timestamptz, p_sources text[]
) returns table(place bigint, cohort_size bigint, correct bigint, settled bigint, tied bigint, top_percent integer)
language sql stable security definer set search_path = public as $$
  with selections as (
    select s.wallet,s.contract_address,s.season_id,s.market_id,min(s.outcome) as outcome
    from public.performance_stakes s
    where s.chain_id=p_chain_id and s.created_at>=p_start and s.created_at<p_cutoff
      and s.contract_address=any(p_sources)
    group by s.wallet,s.contract_address,s.season_id,s.market_id
    having count(distinct s.outcome)=1 and min(s.outcome) between 0 and 255
  ), eligible as (
    select s.wallet,case when r.winner_bitmap ~ '^[0-9]+$' then
      mod(r.winner_bitmap::numeric,power(2::numeric,s.outcome+1))>=power(2::numeric,s.outcome) else false end as won
    from selections s join public.performance_results r
      on r.chain_id=p_chain_id and r.contract_address=s.contract_address
      and r.season_id=s.season_id and r.market_id=s.market_id
    where r.state='resolved' and r.resolved_at<p_cutoff and r.winner_bitmap ~ '^[0-9]+$'
  ), scores as (
    select wallet,count(*) filter(where won) as wins,count(*) as played from eligible group by wallet
  ), ranked as (
    select wallet,wins,played,rank() over(order by wins desc) as position,
      count(*) over() as population,count(*) over(partition by wins) as ties
    from scores
  ) select position,population,wins,played,ties,
      -- Integer ceiling of the tie group's ending position / cohort size.
      -- This avoids floating-point rounding and exaggerated tiny-cohort badges.
      (((position+ties-1)*100+population-1)/population)::integer
    from ranked where wallet=lower(p_wallet);
$$;
revoke all on function public.year_wrap_predictor_rank(bigint,text,timestamptz,timestamptz,text[]) from public,anon,authenticated;
grant execute on function public.year_wrap_predictor_rank(bigint,text,timestamptz,timestamptz,text[]) to service_role;

-- Existing checkpoints are replayed from deployment once by the updated indexer.
-- Their history_complete=false default triggers this automatically. Stakes/results
-- are idempotent upserts; balances, contracts and leaderboard points are unchanged.

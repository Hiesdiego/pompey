-- Apply with the Supabase service role before deploying the Jackpot Campaign.
-- All access goes through the authenticated server API; no browser DB policies.
begin;

create table if not exists public.jackpot_rounds (
  scope text not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  closes_at timestamptz not null,
  fixtures jsonb not null check (jsonb_typeof(fixtures) = 'array' and jsonb_array_length(fixtures) = 7),
  state text not null default 'active' check (state in ('active', 'settled', 'void')),
  revision integer not null default 0,
  reason text,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (scope, window_start),
  check (window_end > window_start)
);
alter table public.jackpot_rounds enable row level security;

create table if not exists public.jackpot_entries (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  window_start timestamptz not null,
  user_id text not null,
  wallet_address text not null check (wallet_address ~ '^0x[0-9a-f]{40}$'),
  picks jsonb not null check (jsonb_typeof(picks) = 'array' and jsonb_array_length(picks) = 7),
  status text not null default 'pending' check (status in ('pending', 'won', 'failed', 'void')),
  correct_picks integer not null default 0 check (correct_picks between 0 and 7),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (scope, window_start, user_id),
  foreign key (scope, window_start) references public.jackpot_rounds(scope, window_start)
);
create index if not exists jackpot_entries_history_idx on public.jackpot_entries(user_id, scope, window_start desc);
alter table public.jackpot_entries enable row level security;
revoke all on public.jackpot_rounds, public.jackpot_entries from public, anon, authenticated;
grant all on public.jackpot_rounds, public.jackpot_entries to service_role;

-- The round row lock serializes submission, edits and settlement. Use the
-- database clock AFTER acquiring it, including when a request waited in a queue.
create or replace function public.save_jackpot_entry(
  p_scope text, p_window_start timestamptz, p_user_id text, p_wallet text, p_picks jsonb
) returns public.jackpot_entries
language plpgsql security definer set search_path = public as $$
declare
  r public.jackpot_rounds;
  e public.jackpot_entries;
begin
  select * into r from public.jackpot_rounds
    where scope = p_scope and window_start = p_window_start for update;
  if not found then raise exception 'round_not_found'; end if;
  if r.state <> 'active' or clock_timestamp() >= r.closes_at then raise exception 'round_closed'; end if;
  if p_user_id is null or length(p_user_id) = 0 or p_wallet is null or p_wallet !~ '^0x[0-9a-f]{40}$' then
    raise exception 'invalid_identity';
  end if;
  if p_picks is null or jsonb_typeof(p_picks) <> 'array' then raise exception 'invalid_picks'; end if;
  if jsonb_array_length(p_picks) <> 7 or exists (
    select 1 from jsonb_array_elements(p_picks) x where x not in ('0'::jsonb, '1'::jsonb, '2'::jsonb)
  ) then raise exception 'invalid_picks'; end if;
  insert into public.jackpot_entries(scope, window_start, user_id, wallet_address, picks)
    values(p_scope, p_window_start, p_user_id, p_wallet, p_picks)
    on conflict (scope, window_start, user_id) do update set
      picks = excluded.picks, wallet_address = excluded.wallet_address, updated_at = clock_timestamp()
    returning * into e;
  return e;
end;
$$;

-- Optimistic revision protects against overlapping producers on two instances.
-- Final round results and all entry/winner records are committed together.
create or replace function public.record_jackpot_round(
  p_scope text, p_window_start timestamptz, p_revision integer,
  p_fixtures jsonb, p_closes_at timestamptz, p_void_reason text default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  r public.jackpot_rounds;
  next_state text;
  finished timestamptz;
begin
  select * into r from public.jackpot_rounds
    where scope = p_scope and window_start = p_window_start for update;
  if not found or r.revision <> p_revision or r.state <> 'active' then return false; end if;
  if jsonb_typeof(p_fixtures) <> 'array' or jsonb_array_length(p_fixtures) <> 7 then raise exception 'invalid_fixtures'; end if;
  next_state := case
    when p_void_reason is not null or exists (select 1 from jsonb_array_elements(p_fixtures) f where f->>'voided' = 'true') then 'void'
    when (select count(*) from jsonb_array_elements(p_fixtures) f where f->'outcome' in ('0'::jsonb, '1'::jsonb, '2'::jsonb)) = 7 then 'settled'
    else 'active' end;
  if next_state <> 'active' then finished := clock_timestamp(); end if;
  update public.jackpot_rounds set fixtures = p_fixtures, closes_at = least(closes_at, p_closes_at),
    state = next_state, reason = p_void_reason, revision = revision + 1, settled_at = finished
    where scope = p_scope and window_start = p_window_start;
  update public.jackpot_entries e set
    correct_picks = (select count(*) from jsonb_array_elements(p_fixtures) with ordinality f(value, n)
      where f.value->'outcome' = e.picks->((f.n - 1)::integer) and f.value->>'voided' <> 'true'),
    status = case
      when next_state = 'void' then 'void'
      when exists (select 1 from jsonb_array_elements(p_fixtures) with ordinality f(value, n)
        where f.value->'outcome' in ('0'::jsonb, '1'::jsonb, '2'::jsonb) and f.value->'outcome' <> e.picks->((f.n - 1)::integer)) then 'failed'
      when next_state = 'settled' then 'won'
      else 'pending' end,
    settled_at = finished
    where e.scope = p_scope and e.window_start = p_window_start;
  return true;
end;
$$;
revoke all on function public.save_jackpot_entry(text, timestamptz, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.record_jackpot_round(text, timestamptz, integer, jsonb, timestamptz, text) from public, anon, authenticated;
grant execute on function public.save_jackpot_entry(text, timestamptz, text, text, jsonb) to service_role;
grant execute on function public.record_jackpot_round(text, timestamptz, integer, jsonb, timestamptz, text) to service_role;

-- Owner-only export for manual rewards. The entry id is the reward reference.
create or replace view public.jackpot_winners with (security_invoker = true) as
  select e.id as entry_id, e.scope, e.window_start, e.user_id, e.wallet_address,
    e.correct_picks, e.picks, e.created_at, e.updated_at, e.settled_at
  from public.jackpot_entries e join public.jackpot_rounds r using (scope, window_start)
  where e.status = 'won' and r.state = 'settled' and e.correct_picks = 7;
revoke all on public.jackpot_winners from public, anon, authenticated;
grant select on public.jackpot_winners to service_role;
commit;

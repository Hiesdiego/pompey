-- Stop old backend keepers before applying; deploy the new backend afterwards.
-- Rebuilds ALL cup history, including Cups 1-3, without touching any payouts.
begin;
lock table arena_cup_ties in share row exclusive mode;

-- These are display exclusions by identity, never by a potentially shared symbol.
create table if not exists arena_rating_exclusions (
  address text primary key check (address = lower(address)),
  reason text not null
);
alter table arena_rating_exclusions enable row level security;

-- Exclude the verified historical test fixture's identity. Do not exclude future
-- legitimate tokens merely because they use the same symbol.
insert into arena_rating_exclusions (address, reason)
values ('0x13939985e2595e8a518143bacc5aba928afaf222', 'Historical TEST fixture')
on conflict (address) do nothing;

alter table arena_rating_history add column if not exists tie_id uuid references arena_cup_ties(id) on delete cascade;

-- A projection, not increment-on-callback accounting. Every run starts from
-- 1000, so corrections and retries cannot accumulate duplicate wins or Elo.
create or replace function arena_rebuild_ratings() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cup_record record;
  decision record;
  p record;
  winner_address text;
  loser_address text;
  winner_points numeric;
  loser_points numeric;
  gain numeric;
  k integer;
begin
  perform pg_advisory_xact_lock(164832, 1);
  delete from arena_rating_history;
  delete from arena_ratings;

  for cup_record in select id from arena_cups order by week_key, id loop
  -- Qualification is a cup appearance, even when a match is still pending.
  -- Public rankings require a decided, contested tie as well.
  for p in
    select cup_id, address, (array_agg(symbol order by created_at, id))[1] symbol,
      min(appearance_at) appearance_at
    from (
      select t.id, t.cup_id, lower(t.meme_a) address, coalesce(t.symbol_a, '') symbol,
        t.created_at, coalesce(c.seeded_at, c.created_at) appearance_at
      from arena_cup_ties t join arena_cups c on c.id = t.cup_id
      where t.meme_a is not null and t.cup_id = cup_record.id
      union all
      select t.id, t.cup_id, lower(t.meme_b), coalesce(t.symbol_b, ''),
        t.created_at, coalesce(c.seeded_at, c.created_at)
      from arena_cup_ties t join arena_cups c on c.id = t.cup_id
      where t.meme_b is not null and t.cup_id = cup_record.id
    ) participants
    group by cup_id, address
    order by min(appearance_at), cup_id, address
  loop
    insert into arena_ratings (address, symbol, appearances, first_appearance_at)
      values (p.address, p.symbol, 1, p.appearance_at)
    on conflict (address) do update set appearances = arena_ratings.appearances + 1,
      symbol = excluded.symbol;
    insert into arena_rating_history (cup_id, kind, meme_address, delta, points_after, created_at)
      select p.cup_id, 'appearance', p.address, 0, points, p.appearance_at
      from arena_ratings where address = p.address;
  end loop;

  -- Canonical cup/round/slot order makes live updates and backfills identical,
  -- regardless of the order keeper callbacks arrive within a round.
  for decision in
    select t.*, coalesce(c.seeded_at, c.created_at) appearance_at
    from arena_cup_ties t join arena_cups c on c.id = t.cup_id
    where t.cup_id = cup_record.id and t.winner is not null and t.status in ('won', 'advanced_double_void', 'advanced_deadline')
    order by c.week_key, c.id,
      case t.round when 'R32' then 1 when 'R16' then 2 when 'QF' then 3 when 'SF' then 4 when 'F' then 5 end,
      t.tie_index, t.id
  loop
    if decision.meme_a is null or decision.meme_b is null or lower(decision.meme_a) = lower(decision.meme_b)
      or lower(decision.winner) not in (lower(decision.meme_a), lower(decision.meme_b)) then
      raise exception 'Invalid decided cup tie: %', decision.id;
    end if;
    winner_address := lower(decision.winner);
    loser_address := case when winner_address = lower(decision.meme_a) then lower(decision.meme_b) else lower(decision.meme_a) end;
    select points::numeric into strict winner_points from arena_ratings where address = winner_address;
    select points::numeric into strict loser_points from arena_ratings where address = loser_address;
    k := case decision.round when 'R32' then 20 when 'R16' then 25 when 'QF' then 30 when 'SF' then 40 when 'F' then 60 end;
    -- Round the transferred amount once: the stored update stays zero-sum.
    gain := round(k * (1 - 1 / (1 + power(10::numeric, (loser_points - winner_points) / 400))), 2);
    update arena_ratings set points = winner_points + gain, wins = wins + 1 where address = winner_address;
    update arena_ratings set points = loser_points - gain, losses = losses + 1 where address = loser_address;
    insert into arena_rating_history
      (cup_id, tie_id, clash_id, round, kind, meme_address, opponent_address, delta, points_after, created_at)
    values
      (decision.cup_id, decision.id, decision.clash_id, decision.round, 'result', winner_address, loser_address, gain, winner_points + gain, decision.created_at),
      (decision.cup_id, decision.id, decision.clash_id, decision.round, 'result', loser_address, winner_address, -gain, loser_points - gain, decision.created_at);
  end loop;
  end loop;
end;
$$;

-- Serialize bracket writers BEFORE they write and rebuild in the same
-- transaction. Readers see either the complete old board or complete new board.
create or replace function arena_lock_ratings() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(164832, 1);
  return null;
end;
$$;
create or replace function arena_refresh_ratings() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform arena_rebuild_ratings();
  return null;
end;
$$;
drop trigger if exists arena_lock_ratings on arena_cup_ties;
create trigger arena_lock_ratings before insert or update or delete on arena_cup_ties
  for each statement execute function arena_lock_ratings();
drop trigger if exists arena_refresh_ratings on arena_cup_ties;
create trigger arena_refresh_ratings after insert or update or delete on arena_cup_ties
  for each statement execute function arena_refresh_ratings();

revoke all on function arena_rebuild_ratings() from public, anon, authenticated;
revoke all on function arena_lock_ratings() from public, anon, authenticated;
revoke all on function arena_refresh_ratings() from public, anon, authenticated;
grant execute on function arena_rebuild_ratings() to service_role;

create or replace function arena_get_rankings(board_limit integer default 140)
returns table (address text, symbol text, points double precision, wins integer,
  losses integer, appearances integer, first_appearance_at timestamptz,
  titles bigint, runner_ups bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.address, r.symbol, r.points, r.wins, r.losses, r.appearances,
    r.first_appearance_at,
    (select count(*) from arena_cups c where c.status = 'completed' and lower(c.champion) = r.address),
    (select count(*) from arena_cups c where c.status = 'completed' and lower(c.runner_up) = r.address)
  from arena_ratings r
  where r.appearances > 0 and r.wins + r.losses > 0
    and not exists (select 1 from arena_rating_exclusions x where x.address = r.address)
  order by r.points desc, r.wins desc, r.first_appearance_at asc nulls last, r.address
  limit greatest(0, least(coalesce(board_limit, 140), 140));
$$;
revoke all on function arena_get_rankings(integer) from public, anon, authenticated;
grant execute on function arena_get_rankings(integer) to service_role;

-- Only the owner-backed projection functions may write derived accounting.
revoke insert, update, delete, truncate on arena_ratings, arena_rating_history
  from public, anon, authenticated, service_role;

select arena_rebuild_ratings();
create unique index if not exists arena_rating_history_tie_meme_idx
  on arena_rating_history (tie_id, meme_address) where kind = 'result';
create unique index if not exists arena_rating_history_appearance_idx
  on arena_rating_history (cup_id, meme_address) where kind = 'appearance';
commit;

-- Apply before deploying spending controls. Amounts are integer TICK base units.
-- Limits apply to every linked wallet of the same Privy account, across devices.
create table if not exists public.spending_controls (
  owner_id text primary key,
  daily_limit numeric(78,0) check (daily_limit > 0),
  weekly_limit numeric(78,0) check (weekly_limit > 0),
  next_daily_limit numeric(78,0),
  next_weekly_limit numeric(78,0),
  change_at timestamptz,
  cooling_until timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists public.spending_reservations (
  id uuid primary key,
  owner_id text not null references public.spending_controls(owner_id),
  wallet text not null,
  amount numeric(78,0) not null check (amount > 0),
  created_at timestamptz not null default now(),
  tx_hash text,
  released boolean not null default false
);
create index if not exists spending_reservations_owner_time on public.spending_reservations(owner_id,created_at);
alter table public.spending_controls enable row level security;
alter table public.spending_reservations enable row level security;
revoke all on public.spending_controls, public.spending_reservations from anon, authenticated;

-- All mutations lock the same account row: parallel tabs cannot overspend.
create or replace function public.tickr_spending_control(p_owner text, p_action text, p_wallet text default '',
  p_daily numeric default null, p_weekly numeric default null, p_pause_hours integer default 0,
  p_amount numeric default null, p_id uuid default null, p_tx text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c spending_controls; day_used numeric; week_used numeric; relaxing boolean;
begin
  insert into spending_controls(owner_id) values(p_owner) on conflict do nothing;
  select * into c from spending_controls where owner_id=p_owner for update;
  if c.change_at is not null and c.change_at <= now() then
    update spending_controls set daily_limit=next_daily_limit, weekly_limit=next_weekly_limit,
      next_daily_limit=null,next_weekly_limit=null,change_at=null where owner_id=p_owner returning * into c;
  end if;
  if p_action='configure' then
    if (p_daily is not null and (p_daily <= 0 or p_daily <> trunc(p_daily))) or
       (p_weekly is not null and (p_weekly <= 0 or p_weekly <> trunc(p_weekly))) or
       p_pause_hours not in (0,24,168,720) then raise exception 'Invalid spending controls'; end if;
    relaxing := (c.daily_limit is not null and (p_daily is null or p_daily>c.daily_limit)) or
                (c.weekly_limit is not null and (p_weekly is null or p_weekly>c.weekly_limit));
    update spending_controls set
      daily_limit=case when relaxing and c.daily_limit is not null then least(c.daily_limit,coalesce(p_daily,c.daily_limit)) else p_daily end,
      weekly_limit=case when relaxing and c.weekly_limit is not null then least(c.weekly_limit,coalesce(p_weekly,c.weekly_limit)) else p_weekly end,
      next_daily_limit=case when relaxing then p_daily else null end,
      next_weekly_limit=case when relaxing then p_weekly else null end,
      change_at=case when relaxing then now()+interval '24 hours' else null end,
      cooling_until=case when p_pause_hours>0 then greatest(coalesce(c.cooling_until,now()),now()+make_interval(hours=>p_pause_hours)) else c.cooling_until end,
      updated_at=now() where owner_id=p_owner returning * into c;
  end if;
  select coalesce(sum(amount) filter(where created_at>now()-interval '24 hours'),0),coalesce(sum(amount),0)
    into day_used,week_used from spending_reservations
    where owner_id=p_owner and not released and created_at>now()-interval '7 days';
  if p_action='reserve' then
    if p_amount is null or p_amount<=0 or p_amount<>trunc(p_amount) or p_id is null then raise exception 'Invalid stake amount'; end if;
    if c.cooling_until>now() then raise exception 'Your cooling-off period is active'; end if;
    if c.daily_limit is not null and day_used+p_amount>c.daily_limit then raise exception 'Your rolling 24-hour spending limit would be exceeded'; end if;
    if c.weekly_limit is not null and week_used+p_amount>c.weekly_limit then raise exception 'Your rolling 7-day spending limit would be exceeded'; end if;
    insert into spending_reservations(id,owner_id,wallet,amount) values(p_id,p_owner,p_wallet,p_amount);
    day_used:=day_used+p_amount; week_used:=week_used+p_amount;
  elsif p_action='broadcast' then
    update spending_reservations set tx_hash=p_tx where id=p_id and owner_id=p_owner and not released;
  elsif p_action='release' then
    -- The server verifies failed receipts when a hash is present.
    update spending_reservations set released=true where id=p_id and owner_id=p_owner;
  elsif p_action not in ('read','configure') then raise exception 'Unknown spending action';
  end if;
  return jsonb_build_object('dailyLimit',c.daily_limit::text,'weeklyLimit',c.weekly_limit::text,
    'dailyUsed',day_used::text,'weeklyUsed',week_used::text,'coolingUntil',c.cooling_until,
    'changeAt',c.change_at,'nextDailyLimit',c.next_daily_limit::text,'nextWeeklyLimit',c.next_weekly_limit::text);
end $$;
revoke all on function public.tickr_spending_control(text,text,text,numeric,numeric,integer,numeric,uuid,text) from public,anon,authenticated;
grant execute on function public.tickr_spending_control(text,text,text,numeric,numeric,integer,numeric,uuid,text) to service_role;

-- Apply before deploying the v2 backend. Existing cups stay on rules version 1.
begin;
alter table arena_cups add column if not exists rules_version integer not null default 1
  check (rules_version in (1, 2));
alter table arena_cups add column if not exists draw jsonb;

create or replace function arena_keep_cup_rules() returns trigger language plpgsql as $$
begin
  if new.rules_version <> old.rules_version then
    raise exception 'Cup rules are frozen at the draw';
  end if;
  return new;
end;
$$;
drop trigger if exists arena_keep_cup_rules on arena_cups;
create trigger arena_keep_cup_rules before update on arena_cups
  for each row execute function arena_keep_cup_rules();

alter table arena_cup_ties drop constraint if exists arena_cup_ties_status_check;
alter table arena_cup_ties add constraint arena_cup_ties_status_check
  check (status in ('pending','live','won','bye','void_replay','advanced_double_void','advanced_deadline'));

-- Preserve original and replay links even after the current clash_id changes.
create table if not exists arena_cup_clashes (
  clash_id bigint primary key,
  tie_id uuid not null references arena_cup_ties(id),
  attempt integer not null check (attempt in (0,1)),
  unique(tie_id, attempt)
);
alter table arena_cup_clashes enable row level security;
commit;

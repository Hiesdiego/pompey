-- Private durable bot journal. Seed the existing journal before enabling the
-- hosted worker. Never reset this row to bypass budgets or discard pending txs.
create table if not exists public.house_bot_runtime (
  fleet text primary key,
  state jsonb not null check (state->>'version' = '2'),
  owner uuid,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.house_bot_runtime enable row level security;
revoke all on public.house_bot_runtime from anon, authenticated;
grant all on public.house_bot_runtime to service_role;

create or replace function public.house_bot_runtime_acquire(p_fleet text, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare row_data public.house_bot_runtime;
begin
  select * into row_data from public.house_bot_runtime where fleet = p_fleet for update;
  if not found then raise exception 'Import existing house bot journal before enabling hosted worker'; end if;
  if row_data.owner is not null and row_data.owner <> p_owner and row_data.lease_until > clock_timestamp() then return null; end if;
  update public.house_bot_runtime set owner = p_owner, lease_until = clock_timestamp() + interval '180 seconds' where fleet = p_fleet;
  return row_data.state;
end $$;

create or replace function public.house_bot_runtime_renew(p_fleet text, p_owner uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.house_bot_runtime set lease_until = clock_timestamp() + interval '180 seconds'
    where fleet = p_fleet and owner = p_owner and lease_until > clock_timestamp();
  return found;
end $$;

create or replace function public.house_bot_runtime_save_patch(p_fleet text, p_owner uuid, p_patch jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare next_state jsonb; operation jsonb; field_path text[];
begin
  select state into next_state from public.house_bot_runtime
    where fleet = p_fleet and owner = p_owner and lease_until > clock_timestamp() for update;
  if not found then return false; end if;
  if jsonb_typeof(p_patch) <> 'array' or jsonb_array_length(p_patch) > 10000 then raise exception 'Invalid journal patch'; end if;
  for operation in select value from jsonb_array_elements(p_patch) loop
    field_path := array(select jsonb_array_elements_text(operation->'path'));
    if cardinality(field_path) = 0 then raise exception 'Root replacement is forbidden'; end if;
    if operation->>'remove' = 'true' then next_state := next_state #- field_path;
    else next_state := jsonb_set(next_state, field_path, operation->'value', true); end if;
  end loop;
  update public.house_bot_runtime set state = next_state, updated_at = clock_timestamp(), lease_until = clock_timestamp() + interval '180 seconds'
    where fleet = p_fleet and owner = p_owner;
  return found;
end $$;

create or replace function public.house_bot_runtime_release(p_fleet text, p_owner uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.house_bot_runtime set owner = null, lease_until = null where fleet = p_fleet and owner = p_owner;
  return found;
end $$;

revoke all on function public.house_bot_runtime_acquire(text,uuid) from public, anon, authenticated;
revoke all on function public.house_bot_runtime_renew(text,uuid) from public, anon, authenticated;
revoke all on function public.house_bot_runtime_save_patch(text,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.house_bot_runtime_release(text,uuid) from public, anon, authenticated;
grant execute on function public.house_bot_runtime_acquire(text,uuid) to service_role;
grant execute on function public.house_bot_runtime_renew(text,uuid) to service_role;
grant execute on function public.house_bot_runtime_save_patch(text,uuid,jsonb) to service_role;
grant execute on function public.house_bot_runtime_release(text,uuid) to service_role;

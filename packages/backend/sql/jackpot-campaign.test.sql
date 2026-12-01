-- Run after jackpot-campaign.sql in a disposable PostgreSQL/Supabase database.
-- All test records are rolled back. No production campaign data is touched.
begin;
do $$
declare
  test_scope text := 'jackpot-integration-test-' || gen_random_uuid();
  window_at timestamptz := date_trunc('day', now()) + interval '1 day';
  initial jsonb;
  partial jsonb;
  final_results jsonb;
  entry public.jackpot_entries;
  original_id uuid;
  rejected boolean;
  applied boolean;
begin
  select jsonb_agg(jsonb_build_object('league', case when n % 2 = 0 then 'stocks' else 'crypto' end,
    'seasonId', '1', 'fixtureId', n::text, 'outcome', null, 'voided', false))
    into initial from generate_series(0, 6) n;
  insert into public.jackpot_rounds(scope, window_start, window_end, closes_at, fixtures)
    values (test_scope, window_at, window_at + interval '2 days', clock_timestamp() + interval '1 hour', initial);

  entry := public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000001', '[0,0,0,0,0,0,0]');
  original_id := entry.id;
  entry := public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000002', '[1,1,1,1,1,1,1]');
  assert entry.id = original_id, 'edits must preserve the entry/reward reference';
  assert entry.wallet_address = '0x0000000000000000000000000000000000000002', 'last linked wallet should be recorded';
  assert (select count(*) from public.jackpot_entries where scope = test_scope and user_id = 'owner') = 1, 'one entry per account even after changing wallets';
  entry := public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000002', '[0,0,0,0,0,0,0]');
  perform public.save_jackpot_entry(test_scope, window_at, 'other-owner', '0x0000000000000000000000000000000000000003', '[1,1,1,1,1,1,1]');

  rejected := false;
  begin
    perform public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000002', '[0,0,0,0,0,0,"1"]');
  exception when others then
    if sqlerrm = 'invalid_picks' then rejected := true; else raise; end if;
  end;
  assert rejected, 'string outcomes must be rejected';
  rejected := false;
  begin
    perform public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000002', '[0,0,0]');
  exception when others then
    if sqlerrm = 'invalid_picks' then rejected := true; else raise; end if;
  end;
  assert rejected, 'incomplete slips must be rejected';

  update public.jackpot_rounds set closes_at = clock_timestamp() - interval '1 second'
    where scope = test_scope;
  rejected := false;
  begin
    perform public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000002', '[2,2,2,2,2,2,2]');
  exception when others then
    if sqlerrm = 'round_closed' then rejected := true; else raise; end if;
  end;
  assert rejected, 'closed rounds must reject edits';
  assert (select picks from public.jackpot_entries where id = original_id) = '[0,0,0,0,0,0,0]'::jsonb, 'failed edits must preserve saved picks';

  partial := jsonb_set(initial, '{0,outcome}', '0');
  applied := public.record_jackpot_round(test_scope, window_at, 0, partial, clock_timestamp() + interval '1 day');
  assert applied, 'first revision must apply';
  assert (select closes_at < clock_timestamp() from public.jackpot_rounds where scope = test_scope), 'settlement must never extend the deadline';
  assert (select status = 'pending' and correct_picks = 1 from public.jackpot_entries where id = original_id), 'six unknown results cannot win';
  assert (select status = 'failed' from public.jackpot_entries where scope = test_scope and user_id = 'other-owner'), 'one wrong pick fails';
  assert not exists(select 1 from public.jackpot_winners where scope = test_scope), 'partial results must not produce winners';
  assert not public.record_jackpot_round(test_scope, window_at, 0, initial, clock_timestamp()), 'stale revisions cannot overwrite results';

  select jsonb_agg(jsonb_set(value, '{outcome}', '0') order by n) into final_results
    from jsonb_array_elements(initial) with ordinality f(value, n);
  applied := public.record_jackpot_round(test_scope, window_at, 1, final_results, clock_timestamp());
  assert applied;
  assert (select state = 'settled' and settled_at is not null from public.jackpot_rounds where scope = test_scope), 'seven final results settle the round';
  assert (select status = 'won' and correct_picks = 7 and settled_at is not null from public.jackpot_entries where id = original_id), 'seven correct picks win';
  assert (select count(*) from public.jackpot_winners where scope = test_scope) = 1, 'winner export must contain only the seven-correct entry';
  assert not public.record_jackpot_round(test_scope, window_at, 2, initial, clock_timestamp()), 'finalized rounds are immutable';

  -- Another round starts with a failed entry, then a selected fixture is voided.
  window_at := window_at + interval '2 days';
  insert into public.jackpot_rounds(scope, window_start, window_end, closes_at, fixtures)
    values (test_scope, window_at, window_at + interval '2 days', clock_timestamp() + interval '1 hour', initial);
  entry := public.save_jackpot_entry(test_scope, window_at, 'owner', '0x0000000000000000000000000000000000000002', '[1,1,1,1,1,1,1]');
  perform public.record_jackpot_round(test_scope, window_at, 0, partial, clock_timestamp() - interval '1 second');
  assert (select status = 'failed' from public.jackpot_entries where id = entry.id);
  perform public.record_jackpot_round(test_scope, window_at, 1, jsonb_set(partial, '{1,voided}', 'true'), clock_timestamp(), 'Selected fixture voided');
  assert (select status = 'void' from public.jackpot_entries where id = entry.id), 'void must override an earlier failed status';
  assert (select state = 'void' from public.jackpot_rounds where scope = test_scope and window_start = window_at), 'one voided fixture voids the entire jackpot';
  assert not exists(select 1 from public.jackpot_winners where scope = test_scope and window_start = window_at), 'void rounds never produce winners';
  assert not has_function_privilege('anon', 'public.save_jackpot_entry(text,timestamptz,text,text,jsonb)', 'EXECUTE'), 'anonymous callers cannot submit through SQL';
  assert not has_function_privilege('authenticated', 'public.record_jackpot_round(text,timestamptz,integer,jsonb,timestamptz,text)', 'EXECUTE'), 'browser clients cannot settle rounds';
  assert not has_table_privilege('anon', 'public.jackpot_entries', 'SELECT'), 'anonymous callers cannot read private entries';
end;
$$;
rollback;

-- Run in a disposable database after spending-controls.sql. Rolls back all test data.
begin;
do $$
declare v jsonb; caught boolean := false;
begin
  perform tickr_spending_control('test-spending-account','configure',p_daily=>100,p_weekly=>200);
  perform tickr_spending_control('test-spending-account','reserve',p_amount=>60,p_id=>'00000000-0000-4000-8000-000000000001');
  begin
    perform tickr_spending_control('test-spending-account','reserve',p_amount=>41,p_id=>'00000000-0000-4000-8000-000000000002');
  exception when others then caught:=position('24-hour spending limit' in sqlerrm)>0; end;
  if not caught then raise exception 'Daily limit failed'; end if;
  v:=tickr_spending_control('test-spending-account','configure',p_daily=>150,p_weekly=>200);
  if (v->>'dailyLimit')::numeric<>100 or v->>'changeAt' is null then raise exception 'Increase must wait 24 hours'; end if;
  v:=tickr_spending_control('test-spending-account','configure',p_daily=>50,p_weekly=>200,p_pause_hours=>24);
  if (v->>'dailyLimit')::numeric<>50 then raise exception 'Reduction must apply immediately'; end if;
  caught:=false;
  begin
    perform tickr_spending_control('test-spending-account','reserve',p_amount=>1,p_id=>'00000000-0000-4000-8000-000000000003');
  exception when others then caught:=position('cooling-off period' in sqlerrm)>0; end;
  if not caught then raise exception 'Cooling off failed'; end if;
  v:=tickr_spending_control('test-spending-account','configure',p_daily=>50,p_weekly=>200,p_pause_hours=>0);
  if (v->>'coolingUntil')::timestamptz<=now() then raise exception 'Cooling period was cancelled'; end if;
end $$;
rollback;

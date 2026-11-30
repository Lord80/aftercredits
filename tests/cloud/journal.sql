-- Run only in the disposable stack. Both upgrades and all fixture writes roll back.
begin;
set local role authenticated;
set local request.jwt.claim.sub='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"}';
do $$
declare data jsonb:='[{"id":"later","entry":{"id":"later","tmdbId":null,"mediaType":"tv","title":"Next","added":"2024-01-02","rating":null,"cinemaJournal":{"version":1,"status":"planned"}}}]';
begin
  if public.ac_journal_protocol()<>1 then raise exception 'Rollout must begin closed'; end if;
  begin perform public.ac_apply_v2(0,gen_random_uuid(),data);raise exception 'Closed rollout accepted journal';
  exception when sqlstate 'PT426' then null;end;
  begin perform public.ac_apply(0,gen_random_uuid(),data);raise exception 'Legacy route accepted journal';
  exception when sqlstate 'PT426' then null;end;
end $$;
reset role;
update aftercredits_private.journal_rollout set enabled=true where singleton;
set local role authenticated;
do $$
declare e jsonb:='{"id":"later","tmdbId":null,"mediaType":"tv","title":"Next","added":"2024-01-02","rating":null,"cinemaJournal":{"version":1,"status":"planned"}}';
data jsonb; bad jsonb; op uuid:=gen_random_uuid();
begin
  if public.ac_journal_protocol()<>2 then raise exception 'Upgrade failed'; end if;
  data:=jsonb_build_array(jsonb_build_object('id','later','entry',e));
  if public.ac_apply_v2(0,op,data)->>'head'<>'1' or public.ac_apply_v2(0,op,data)->>'head'<>'1' then raise exception 'Receipt failed';end if;
  if public.ac_pull_v2(0,null)#>'{rows,0,entry}'<>e then raise exception 'Planned record lost';end if;
  foreach bad in array array[e||'{"rating":7}',e-'cinemaJournal',e#-'{rating}',jsonb_set(e,'{cinemaJournal,favorite}','true'),jsonb_set(e,'{cinemaJournal,watchedOn}','"2026-11-01"'),
    e||'{"rating":8,"cinemaJournal":{"version":1,"status":"watched","watchedOn":"2025-02-29"}}',jsonb_set(e,'{cinemaJournal,notes}',to_jsonb(repeat('a',12001)))] loop
    begin perform public.ac_apply_v2(1,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','later','entry',bad)));raise exception 'Accepted invalid journal';
    exception when raise_exception then if sqlerrm<>'Invalid collection change' then raise;end if;end;
  end loop;
  begin perform public.ac_pull(0,null);raise exception 'Old reader accepted';exception when sqlstate 'PT426' then null;end;
  begin perform public.ac_apply(1,gen_random_uuid(),'[{"id":"later","entry":null}]');raise exception 'Old deletion accepted';exception when sqlstate 'PT426' then null;end;
end $$;
set local request.jwt.claim.sub='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
set local request.jwt.claims='{"sub":"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"}';
do $$ begin
  perform public.ac_journal_protocol();
  if public.ac_pull_v2(0,null)->'rows'<>'[]' then raise exception 'Cross-account records exposed'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.ac_journal_protocol();raise exception 'Anonymous access accepted';exception when insufficient_privilege then null;end;
  begin perform public.ac_pull_v2(0,null);raise exception 'Anonymous read accepted';exception when insufficient_privilege then null;end;
end $$;
rollback;

-- Phase 6A: disposable stack only. All grants, writes and rollout changes roll back.
begin;
update aftercredits_private.journal_rollout set enabled=true where singleton;
set local role authenticated;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"}';
do $$
declare body jsonb:='[{"id":"private","entry":{"id":"private","title":"Owner A","rating":8.5,"mediaType":"tv","tmdbId":null,"metadata":null,"added":"2024-01-01","cinemaJournal":{"version":1,"status":"watched","notes":"Private note"}}}]';
 first_result jsonb;
begin
 perform public.ac_journal_protocol();
 first_result:=public.ac_apply_v2(0,'66666666-6666-4666-8666-666666666666',body);
 if public.ac_apply_v2(0,'66666666-6666-4666-8666-666666666666',body)<>first_result then raise exception 'Lost-ack replay changed result'; end if;
 begin
  perform public.ac_apply_v2(1,gen_random_uuid(),body||'[{"id":"invalid","entry":{"id":"invalid"}}]'::jsonb);
  raise exception 'Partially invalid batch accepted';
 exception when raise_exception then if sqlerrm<>'Invalid collection change' then raise;end if;end;
 if public.ac_pull_v2(0,null)->>'head'<>'1' then raise exception 'Rejected batch changed revision';end if;
end $$;
-- User-editable profile metadata cannot assert another owner's identity or privileges.
set local request.jwt.claims='{"sub":"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb","user_metadata":{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa","owner_id":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa","role":"service_role"}}';
do $$ begin
 perform public.ac_journal_protocol();
 if public.ac_pull_v2(0,null)->'rows'<>'[]' then raise exception 'Profile metadata granted cross-owner access'; end if;
 perform public.ac_apply_v2(0,gen_random_uuid(),'[{"id":"private","entry":null}]');
end $$;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"}';
do $$ begin
 if public.ac_pull_v2(0,null)#>>'{rows,0,entry,cinemaJournal,notes}'<>'Private note' then raise exception 'Cross-owner deletion affected original';end if;
end $$;
reset role;
-- Verify the policy, independently from the normal absence of table grants.
grant usage on schema aftercredits_private to authenticated;
grant select on aftercredits_private.entries,aftercredits_private.heads,aftercredits_private.operations to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"}';
do $$ begin
 if exists(select from aftercredits_private.entries where owner_id<>auth.uid()) or
    exists(select from aftercredits_private.heads where owner_id<>auth.uid()) or
    exists(select from aftercredits_private.operations where owner_id<>auth.uid()) then
  raise exception 'RLS exposed another owner';
 end if;
 begin update aftercredits_private.heads set revision=999;raise exception 'Direct head write allowed';
 exception when insufficient_privilege then null;end;
 begin perform aftercredits_private.ac_pull(0,null);raise exception 'Private core accessible';
 exception when insufficient_privilege then null;end;
end $$;
set local request.jwt.claims='{}';
do $$ begin
 begin perform public.ac_pull_v2(0,null);raise exception 'Missing subject accepted';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.ac_apply_v2(0,gen_random_uuid(),'[{"id":"private","entry":null}]');raise exception 'Anonymous journal write accepted';
 exception when insufficient_privilege then null;end;
end $$;
rollback;

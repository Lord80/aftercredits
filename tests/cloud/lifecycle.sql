-- Disposable fixtures only; restore all rows, enrollment flags and grants at the end.
begin;
update aftercredits_private.journal_rollout set enabled=true where singleton;
set local role authenticated;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"}';
do $$ begin
 if public.ac_journal_protocol()<>2 or public.ac_lifecycle_protocol()<>2 then raise exception 'Closed gate enrolled owner';end if;
 begin perform public.ac_pull_v3(0,null);raise exception 'Unenrolled v3 read';exception when sqlstate 'PT426' then null;end;
 begin perform public.ac_apply_v2(0,gen_random_uuid(),'[{"id":"new","entry":{"cinemaJournal":{"version":2,"status":"watched"}}}]');raise exception 'Old protocol accepted new journal';exception when sqlstate 'PT426' then null;end;
 perform public.ac_apply_v2(0,'88888888-8888-4888-8888-888888888888','[{"id":"series","entry":{"id":"series","title":"Personal title","rating":null,"mediaType":"tv","tmdbId":55,"metadata":{"title":"Catalog A"},"added":"2024-01-01","cinemaJournal":{"version":1,"status":"planned","notes":"Private note"}}}]');
end $$;
reset role;
update aftercredits_private.lifecycle_rollout set enabled=true where singleton;
set local role authenticated;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"}';
do $$ declare e jsonb; old_result jsonb;begin
 if public.ac_lifecycle_protocol()<>3 then raise exception 'Gate failed';end if;
 perform public.ac_journal_protocol(); -- legacy handshake must never downgrade owner
 begin perform public.ac_pull_v2(0,null);raise exception 'Older client read new archive';exception when sqlstate 'PT426' then null;end;
 begin perform public.ac_apply_v2(1,gen_random_uuid(),'[{"id":"series","entry":null}]');raise exception 'Older client deleted record';exception when sqlstate 'PT426' then null;end;
 begin perform public.ac_apply(1,gen_random_uuid(),'[{"id":"series","entry":null}]');raise exception 'Oldest client deleted record';exception when sqlstate 'PT426' then null;end;
 -- An operation committed under v2 may replay byte-for-byte through v3.
 old_result:=public.ac_apply_v3(0,'88888888-8888-4888-8888-888888888888','[{"id":"series","entry":{"id":"series","title":"Personal title","rating":null,"mediaType":"tv","tmdbId":55,"metadata":{"title":"Catalog A"},"added":"2024-01-01","cinemaJournal":{"version":1,"status":"planned","notes":"Private note"}}}]');
 if old_result->>'head'<>'1' then raise exception 'Receipt lost across protocol upgrade';end if;
 e:=public.ac_pull_v3(0,null)#>'{rows,0,entry}';
 e:=jsonb_set(jsonb_set(e,'{cinemaJournal,status}','"watching"'),'{cinemaJournal,version}','2');
 perform public.ac_apply_v3(1,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','series','entry',e)));
 begin perform public.ac_apply_v3(2,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','series','entry',jsonb_set(e,'{rating}','7'))));raise exception 'Watching received a rating';exception when raise_exception then if sqlerrm<>'Invalid collection change' then raise;end if;end;
 begin perform public.ac_apply_v3(2,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','series','entry',jsonb_set(e,'{mediaType}','"movie"'))));raise exception 'Movie accepted watching';exception when raise_exception then if sqlerrm<>'Invalid collection change' then raise;end if;end;
 begin perform public.ac_apply_v3(2,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','series','entry',e||'{"owner_id":"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"}')));raise exception 'Owner injection accepted';exception when raise_exception then if sqlerrm<>'Invalid collection change' then raise;end if;end;
 if public.ac_pull_v3(0,null)->>'head'<>'2' then raise exception 'Invalid changes advanced revision';end if;
 e:=jsonb_set(e,'{tmdbId}','66');
 e:=jsonb_set(e,'{metadata}','{"title":"Catalog B","seasonCount":2,"episodeCount":24,"releaseStatus":"Ended"}');
 perform public.ac_apply_v3(2,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','series','entry',e)));
 if public.ac_pull_v3(0,null)#>>'{rows,0,entry,cinemaJournal,notes}'<>'Private note' then raise exception 'Correction lost notes';end if;
 begin perform public.ac_apply_v3(3,gen_random_uuid(),jsonb_build_array(jsonb_build_object('id','duplicate','entry',jsonb_set(e,'{id}','"duplicate"'))));raise exception 'Duplicate identity accepted';exception when unique_violation then null;end;
end $$;
set local request.jwt.claims='{"sub":"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb","user_metadata":{"owner_id":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa","role":"service_role"}}';
do $$ begin
 perform public.ac_lifecycle_protocol();
 if public.ac_pull_v3(0,null)->'rows'<>'[]' then raise exception 'Other owner exposed';end if;
 perform public.ac_apply_v3(0,gen_random_uuid(),'[{"id":"series","entry":null}]');
end $$;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa"}';
do $$ begin if public.ac_pull_v3(0,null)#>>'{rows,0,entry,tmdbId}'<>'66' then raise exception 'Cross-owner write affected record';end if;end $$;
reset role;
grant usage on schema aftercredits_private to authenticated;
grant select on aftercredits_private.entries,aftercredits_private.heads,aftercredits_private.operations to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb"}';
do $$ begin
 if exists(select from aftercredits_private.entries where owner_id<>auth.uid()) or exists(select from aftercredits_private.operations where owner_id<>auth.uid()) then raise exception 'RLS leaked account';end if;
 begin perform aftercredits_private.ac_apply(1,gen_random_uuid(),'[]');raise exception 'Private RPC accessible';exception when insufficient_privilege then null;end;
end $$;
set local request.jwt.claims='{}';
do $$ begin
 begin perform public.ac_lifecycle_protocol();raise exception 'Unauthenticated enrollment';exception when insufficient_privilege then null;end;
 begin perform public.ac_pull_v3(0,null);raise exception 'Missing owner accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;set local role anon;
do $$ begin
 begin perform public.ac_lifecycle_protocol();raise exception 'Anonymous enrollment';exception when insufficient_privilege then null;end;
 begin perform public.ac_apply_v3(0,gen_random_uuid(),'[]');raise exception 'Anonymous write';exception when insufficient_privilege then null;end;
end $$;
rollback;

-- Phase 6A.2B. Apply after 002; no records, revisions or receipts are rewritten.
-- Enrollment is closed by default. Review the staged rollout before enabling it.
begin;
create table if not exists aftercredits_private.lifecycle_rollout (
  singleton boolean primary key check(singleton), enabled boolean not null default false
);
insert into aftercredits_private.lifecycle_rollout(singleton) values(true) on conflict do nothing;
revoke all on aftercredits_private.lifecycle_rollout from public,anon,authenticated,service_role;
alter table aftercredits_private.lifecycle_rollout enable row level security;
alter table aftercredits_private.heads drop constraint if exists heads_journal_protocol_check;
do $$ begin
  if not exists(select 1 from pg_constraint where conrelid='aftercredits_private.heads'::regclass and conname='heads_lifecycle_protocol_check') then
    alter table aftercredits_private.heads add constraint heads_lifecycle_protocol_check check(journal_protocol in (1,2,3));
  end if;
end $$;

create or replace function aftercredits_private.valid_print(j jsonb) returns boolean
language plpgsql stable set search_path=pg_catalog as $$
declare m jsonb; k text; g jsonb;
begin
  if (jsonb_typeof(j)='object' and j ?& array['id','title','mediaType','tmdbId','rating','added']
    and not (j ?| array['owner','owner_id','ownerId','revision','updated_at','deleted_at'])
    and jsonb_typeof(j->'id')='string' and aftercredits_private.units(j->>'id') between 1 and 512
    and aftercredits_private.title_key(j->>'id')<>'' and (j->>'id') !~ U&'[\0001-\001F\007F]'
    and jsonb_typeof(j->'title')='string' and aftercredits_private.units(j->>'title')<=65536
    and aftercredits_private.title_key(j->>'title')<>'' and j->>'mediaType' in ('movie','tv')
    and (j->'tmdbId'='null'::jsonb or aftercredits_private.positive_id(j->'tmdbId'))
    and jsonb_typeof(j->'added')='string'
    and aftercredits_private.good_date(j->>'added',false) and aftercredits_private.safe_tree(j,0)) is not true then return false; end if;
  if j ? 'cinemaJournal' then
    m:=j->'cinemaJournal';
    if (jsonb_typeof(m)='object' and m->'version' in ('1'::jsonb,'2'::jsonb) and m->>'status' in ('planned','watched','watching')
      and (not (m?'favorite') or jsonb_typeof(m->'favorite')='boolean')
      and (not (m?'notes') or (jsonb_typeof(m->'notes')='string' and aftercredits_private.units(m->>'notes')<=12000))
      and (not (m?'watchedOn') or (jsonb_typeof(m->'watchedOn')='string' and aftercredits_private.good_date(m->>'watchedOn',true)))
    ) is not true then return false; end if;
  end if;
  if m->>'status'='watching' and (j->>'mediaType'<>'tv' or m->'version'<>'2'::jsonb) then return false; end if;
  if m->>'status' in ('planned','watching') then
    if j->'rating'<>'null'::jsonb or m?'watchedOn' or m->'favorite'='true'::jsonb then return false; end if;
  else
    if jsonb_typeof(j->'rating')<>'number' then return false; end if;
    if (j->>'rating')::numeric not between 1 and 10 or mod((j->>'rating')::numeric,0.5)<>0 then return false; end if;
  end if;
  m:=j->'metadata';
  if m is null or m='null'::jsonb then return true; end if;
  if jsonb_typeof(m)<>'object' then return false; end if;
  foreach k in array array['title','originalTitle','overview','originalLanguage','releaseDate'] loop
    if m?k and jsonb_typeof(m->k)<>'string' then return false; end if;
  end loop;
  if aftercredits_private.units(m->>'title')>65536 or aftercredits_private.units(m->>'originalTitle')>65536
    or (m->>'originalLanguage') !~ '^([a-zA-Z]{2,3})?$' or
    ((m->>'releaseDate')<>'' and not aftercredits_private.good_date(m->>'releaseDate',true)) then return false; end if;
  foreach k in array array['posterPath','backdropPath'] loop
    if m?k and m->k<>'null'::jsonb and (jsonb_typeof(m->k)<>'string' or length(m->>k)>512 or
      (m->>k) !~* '^/[a-zA-Z0-9_.-]+[.](jpg|png|webp)$') then return false; end if;
  end loop;
  if m?'genres' then
    if jsonb_typeof(m->'genres')<>'array' then return false; end if;
    if jsonb_array_length(m->'genres')>128 then return false; end if;
    for g in select value from jsonb_array_elements(m->'genres') loop
      if jsonb_typeof(g)<>'object' or not aftercredits_private.positive_id(g->'id')
        or (g?'name' and (jsonb_typeof(g->'name')<>'string' or aftercredits_private.units(g->>'name')>512)) then return false; end if;
    end loop;
  end if;
  return true;
end $$;



-- The legacy handshake must never downgrade an already enrolled owner.
create or replace function public.ac_journal_protocol() returns integer
language plpgsql security definer set search_path=pg_catalog as $$
declare who uuid:=auth.uid(); current_protocol integer;
begin
  if who is null then raise insufficient_privilege; end if;
  insert into aftercredits_private.heads(owner_id) values(who) on conflict do nothing;
  select journal_protocol into current_protocol from aftercredits_private.heads where owner_id=who for update;
  if current_protocol>=2 then return 2; end if;
  if not (select enabled from aftercredits_private.journal_rollout where singleton) then return 1; end if;
  update aftercredits_private.heads set journal_protocol=2 where owner_id=who;
  return 2;
end $$;
create or replace function public.ac_lifecycle_protocol() returns integer
language plpgsql security definer set search_path=pg_catalog as $$
declare who uuid:=auth.uid(); current_protocol integer;
begin
  if who is null then raise insufficient_privilege; end if;
  insert into aftercredits_private.heads(owner_id) values(who) on conflict do nothing;
  select journal_protocol into current_protocol from aftercredits_private.heads where owner_id=who for update;
  if current_protocol=3 then return 3; end if;
  if not (select enabled from aftercredits_private.lifecycle_rollout where singleton) then return current_protocol; end if;
  update aftercredits_private.heads set journal_protocol=3 where owner_id=who;
  return 3;
end $$;

-- Serialize the protocol check with enrollment and transaction writes. Old clients
-- cannot pass a protocol-2 check, wait behind enrollment, then overwrite newer data.
create or replace function public.ac_apply_v2(expected bigint,operation_id uuid,changes jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  insert into aftercredits_private.heads(owner_id) values(auth.uid()) on conflict do nothing;
  perform 1 from aftercredits_private.heads where owner_id=auth.uid() for update;
  perform aftercredits_private.require_protocol(2);
  if exists(select 1 from jsonb_array_elements(changes) c where c->'entry'->'cinemaJournal'->'version'='2'::jsonb or c->'entry'->'cinemaJournal'->>'status'='watching') then
    raise sqlstate 'PT426' using message='Currently watching requires the upgraded archive.';
  end if;
  return aftercredits_private.ac_apply(expected,operation_id,changes);
end $$;
create or replace function public.ac_pull_v3(after_revision bigint,pinned_head bigint) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  perform aftercredits_private.require_protocol(3);
  return aftercredits_private.ac_pull(after_revision,pinned_head);
end $$;
create or replace function public.ac_apply_v3(expected bigint,operation_id uuid,changes jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  insert into aftercredits_private.heads(owner_id) values(auth.uid()) on conflict do nothing;
  perform 1 from aftercredits_private.heads where owner_id=auth.uid() for update;
  perform aftercredits_private.require_protocol(3);
  return aftercredits_private.ac_apply(expected,operation_id,changes);
end $$;
revoke all on function aftercredits_private.valid_print(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.ac_journal_protocol(),public.ac_lifecycle_protocol(),public.ac_apply_v2(bigint,uuid,jsonb),public.ac_pull_v3(bigint,bigint),public.ac_apply_v3(bigint,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.ac_journal_protocol(),public.ac_lifecycle_protocol(),public.ac_apply_v2(bigint,uuid,jsonb),public.ac_pull_v3(bigint,bigint),public.ac_apply_v3(bigint,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

-- READ ONLY. Run manually as the project operator in Supabase's SQL editor.
-- These checks inspect permissions/configuration and aggregate storage sizes,
-- never titles, notes, emails, tokens or individual collections.

-- Expected: all three archive tables have RLS enabled.
select n.nspname as schema, c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='aftercredits_private' and c.relname in ('heads','entries','operations')
order by c.relname;

-- Expected: SELECT ownership policies use auth.uid(); no client-write policy.
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname='aftercredits_private' order by tablename,policyname;

-- Expected: false for all direct archive-table privileges below.
select r.role_name,t.table_name,
 has_table_privilege(r.role_name,'aftercredits_private.'||t.table_name,'SELECT') as can_read,
 has_table_privilege(r.role_name,'aftercredits_private.'||t.table_name,'INSERT') as can_insert,
 has_table_privilege(r.role_name,'aftercredits_private.'||t.table_name,'UPDATE') as can_update,
 has_table_privilege(r.role_name,'aftercredits_private.'||t.table_name,'DELETE') as can_delete
from (values ('anon'),('authenticated')) r(role_name)
cross join (values ('heads'),('entries'),('operations')) t(table_name);

-- Expected: five public RPCs, security_definer=true, search_path=pg_catalog,
-- authenticated_execute=true, anonymous_execute=false.
select p.oid::regprocedure as rpc,p.prosecdef as security_definer,p.proconfig,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
 ('ac_pull','ac_apply','ac_pull_v2','ac_apply_v2','ac_journal_protocol') order by p.proname;

-- Expected: false for client access to every private helper/core function.
select p.oid::regprocedure as private_function,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='aftercredits_private' order by p.proname;

-- Phase 4B is already enabled; verify, do not change it during this release.
select enabled from aftercredits_private.journal_rollout where singleton;

-- Operational size checks. Receipts and tombstones are required for offline
-- replay/reconciliation; never truncate them to reduce usage.
select pg_size_pretty(pg_database_size(current_database())) as database_size;
select relname,pg_size_pretty(pg_total_relation_size(relid)) as total_size
from pg_stat_user_tables where schemaname='aftercredits_private' order by relname;

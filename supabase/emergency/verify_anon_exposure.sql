-- ==============================================================================
-- READ-ONLY anonymous-exposure verification. Changes nothing. Safe to run in production
-- by an approved DBA (SQL editor as postgres, or read-only role with catalog access).
-- Run BEFORE deciding on containment and AFTER containment to confirm.
-- ==============================================================================
BEGIN READ ONLY;

-- 1. Tables anon can SELECT that have an anon/PUBLIC policy with a fail-open predicate
SELECT c.relname AS table_name,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema='public' AND table_name=c.relname AND column_name='facility_id') AS tenant_data,
       string_agg(p.policyname || ' [' || p.cmd || '] ' || coalesce(p.qual, '<no USING>'), ' | ') AS exposing_policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
WHERE c.relkind = 'r'
  AND has_table_privilege('anon', c.oid, 'SELECT')
  AND (p.roles && ARRAY['anon','public']::name[])
  AND (coalesce(p.qual, 'true') ~* '(is null|^true$)' OR coalesce(p.with_check, '') ~* '(is null|^true$)')
GROUP BY c.relname
ORDER BY tenant_data DESC, c.relname;

-- 2. Tables anon can INSERT / UPDATE / DELETE
SELECT c.relname,
       has_table_privilege('anon', c.oid, 'INSERT') AS can_insert,
       has_table_privilege('anon', c.oid, 'UPDATE') AS can_update,
       has_table_privilege('anon', c.oid, 'DELETE') AS can_delete
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
WHERE c.relkind = 'r'
  AND (has_table_privilege('anon', c.oid, 'INSERT') OR has_table_privilege('anon', c.oid, 'UPDATE')
       OR has_table_privilege('anon', c.oid, 'DELETE'))
ORDER BY 1;

-- 3. SECURITY DEFINER functions anon can execute (bypass RLS when called)
SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS function_signature
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
WHERE p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY 1;

-- 4. Views without security_invoker (run with owner privileges)
SELECT c.relname AS view_name
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
WHERE c.relkind = 'v' AND NOT coalesce(c.reloptions::text, '') ILIKE '%security_invoker=true%'
ORDER BY 1;

-- 5. Migration history (which hardening migrations are recorded)
SELECT version, name FROM supabase_migrations.schema_migrations
WHERE version IN ('176','177','178','179','180') ORDER BY 1;

ROLLBACK;

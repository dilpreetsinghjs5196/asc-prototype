-- ==============================================================================
-- EMERGENCY CONTAINMENT: remove anonymous (anon / PUBLIC) access to the public schema.
-- Phase 1C. Standalone: NOT part of the migration chain and independent of 176-179.
-- Purpose: close the verified anonymous REST exposure quickly, before the full 176 hardening
-- is approved, without changing any policy, table, column, row or authenticated grant.
--
-- What it does
--   1. Revokes every table/view/sequence privilege from anon.
--   2. For tables and functions that are reachable through PUBLIC, grants the same privilege
--      explicitly to authenticated and service_role first, then revokes it from PUBLIC, so
--      signed-in users and integrations keep exactly the access they had.
--   3. Revokes default privileges for future objects from anon.
-- What it does NOT do
--   * Fix the 426 broken/fail-open RLS policies or cross-tenant read issues (that is 176).
--   * Touch storage/realtime/auth schemas.
-- Requires explicit production approval. Execute as the database owner (postgres).
-- Rollback: do NOT blanket re-grant anon. If a pre-login screen breaks, grant SELECT on that
-- single, non-PHI reference table to anon after review (see SECURITY_EMERGENCY_CONTAINMENT_PLAN.md).
-- ==============================================================================
BEGIN;

DO $$
DECLARE
    r RECORD;
BEGIN
    -- Tables, views, materialized views, partitioned tables
    FOR r IN
        SELECT c.oid, c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p', 'f')
    LOOP
        IF has_table_privilege('public', r.oid, 'SELECT') OR has_table_privilege('public', r.oid, 'INSERT')
           OR has_table_privilege('public', r.oid, 'UPDATE') OR has_table_privilege('public', r.oid, 'DELETE') THEN
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', r.relname);
            EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', r.relname);
        END IF;
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', r.relname);
    END LOOP;

    -- Functions: keep authenticated/service_role execute, remove PUBLIC/anon
    FOR r IN
        SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
    LOOP
        IF has_function_privilege('public', r.oid, 'EXECUTE') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role', r.proname, r.args);
            EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC', r.proname, r.args);
        END IF;
        EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM anon', r.proname, r.args);
    END LOOP;
END $$;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, PUBLIC;

COMMIT;

-- Verification (expect 0 rows each):
-- SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--   WHERE n.nspname='public' AND c.relkind IN ('r','v','m','p') AND has_table_privilege('anon', c.oid, 'SELECT');
-- SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
--   WHERE n.nspname='public' AND has_function_privilege('anon', p.oid, 'EXECUTE');

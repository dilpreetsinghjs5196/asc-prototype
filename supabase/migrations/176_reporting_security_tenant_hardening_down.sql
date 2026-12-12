-- ==============================================================================
-- ROLLBACK: 176_reporting_security_tenant_hardening_down.sql
-- Restores policies captured in public.security_policy_backup_176 and removes rls176_*
-- policies. Phase 1C: policies that granted anonymous or fail-open access are NOT restored:
-- (a) "current_setting(...) IS NULL" / "auth.uid() IS NULL" fail-open predicates, (b) USING/WITH
-- CHECK (true) writes, (c) unconditional reads to anon/PUBLIC. Tables that had any such policy keep
-- their hardened rls176 policies; all other tables get their original (fail-closed) policies back.
-- Rollback therefore returns to the pre-176 fail-closed behaviour without re-opening the
-- verified anonymous-access exposure. Skipped policies stay in the backup table for review.
-- Function grants and security_invoker view options are intentionally NOT re-opened to anon;
-- re-granting anon EXECUTE on SECURITY DEFINER functions must be an explicit, reviewed decision.
-- ==============================================================================
BEGIN;

DO $$
DECLARE
    p RECORD;
    b RECORD;
    v_roles TEXT;
BEGIN
    -- Tables whose pre-176 policies include any fail-open/anonymous policy keep their hardened
    -- rls176 policies; restoring only the safe subset could leave them policy-less or partially
    -- open, and dropping rls176 there would re-open the verified exposure.
    CREATE TEMP TABLE tmp_176_keep ON COMMIT DROP AS
    SELECT DISTINCT bk.tablename
    FROM public.security_policy_backup_176 bk
    WHERE (
        -- (a) fail-open predicates: unset tenant setting or missing JWT grants access
        COALESCE(bk.qual, '') || ' ' || COALESCE(bk.with_check, '')
            ~* '(current_setting\([^)]*\)[^)]*\)?[[:space:]]+is[[:space:]]+null|auth\.uid\(\)[[:space:]]+is[[:space:]]+null|auth\.role\(\)[[:space:]]+is[[:space:]]+null)'
        -- (b) unconditional writes (USING/WITH CHECK true) for any role
        OR (bk.cmd <> 'SELECT' AND (lower(btrim(COALESCE(bk.qual, ''))) = 'true' OR lower(btrim(COALESCE(bk.with_check, ''))) = 'true'))
        -- (c) unconditional reads granted to anon/PUBLIC
        OR ((bk.roles && ARRAY['anon','public']::text[]) AND lower(btrim(COALESCE(bk.qual, 'true'))) = 'true')
      );

    FOR p IN SELECT tablename, policyname FROM pg_policies
             WHERE schemaname = 'public' AND policyname LIKE 'rls176\_%'
               AND tablename NOT IN (SELECT tablename FROM tmp_176_keep)
    LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    END LOOP;

    FOR b IN SELECT * FROM public.security_policy_backup_176
             WHERE tablename NOT IN (SELECT tablename FROM tmp_176_keep)
             ORDER BY id
    LOOP
        CONTINUE WHEN to_regclass('public.' || quote_ident(b.tablename)) IS NULL;
        CONTINUE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                              AND tablename = b.tablename AND policyname = b.policyname);
        SELECT string_agg(CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END, ', ')
          INTO v_roles FROM unnest(b.roles) AS r;
        EXECUTE format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
            b.policyname, b.tablename, b.permissive, b.cmd, v_roles,
            CASE WHEN b.qual IS NOT NULL THEN ' USING (' || b.qual || ')' ELSE '' END,
            CASE WHEN b.with_check IS NOT NULL THEN ' WITH CHECK (' || b.with_check || ')' ELSE '' END);
    END LOOP;
END $$;

DO $$
BEGIN
    IF to_regprocedure('public.fn_calculate_case_reimbursement_unguarded_176(bigint)') IS NOT NULL THEN
        DROP FUNCTION IF EXISTS public.fn_calculate_case_reimbursement(BIGINT);
        ALTER FUNCTION public.fn_calculate_case_reimbursement_unguarded_176(BIGINT) RENAME TO fn_calculate_case_reimbursement;
        GRANT EXECUTE ON FUNCTION public.fn_calculate_case_reimbursement(BIGINT) TO authenticated, service_role;
    END IF;
    IF to_regprocedure('public.fn_generate_claim_from_encounter_unguarded_176(bigint, uuid)') IS NOT NULL THEN
        DROP FUNCTION IF EXISTS public.fn_generate_claim_from_encounter(BIGINT, UUID);
        ALTER FUNCTION public.fn_generate_claim_from_encounter_unguarded_176(BIGINT, UUID) RENAME TO fn_generate_claim_from_encounter;
        GRANT EXECUTE ON FUNCTION public.fn_generate_claim_from_encounter(BIGINT, UUID) TO authenticated, service_role;
    END IF;
END $$;
DROP FUNCTION IF EXISTS public.fn_assert_surgery_access(BIGINT, BOOLEAN);
-- The fn_rls_* helpers back the rls176 policies kept on previously fail-open tables; drop them
-- only when no such policy remains.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND policyname LIKE 'rls176\_%') THEN
        DROP FUNCTION IF EXISTS public.fn_rls_is_any_facility_admin();
        DROP FUNCTION IF EXISTS public.fn_rls_can_admin_facility(UUID);
        DROP FUNCTION IF EXISTS public.fn_rls_can_write_facility(UUID);
        DROP FUNCTION IF EXISTS public.fn_rls_can_read_facility(UUID);
    END IF;
END $$;
-- Backup table kept (service-role only) so skipped fail-open policies remain reviewable.

COMMIT;

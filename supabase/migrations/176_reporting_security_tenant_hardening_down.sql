-- ==============================================================================
-- ROLLBACK: 176_reporting_security_tenant_hardening_down.sql
-- Restores every policy captured in public.security_policy_backup_176 and removes rls176_*
-- policies. WARNING: restoring re-opens the verified fail-open / anon-bypass exposures.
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
    FOR p IN SELECT tablename, policyname FROM pg_policies
             WHERE schemaname = 'public' AND policyname LIKE 'rls176\_%'
    LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    END LOOP;

    IF to_regclass('public.security_policy_backup_176') IS NOT NULL THEN
        FOR b IN SELECT * FROM public.security_policy_backup_176 ORDER BY id LOOP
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
    END IF;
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
DROP FUNCTION IF EXISTS public.fn_rls_is_any_facility_admin();
DROP FUNCTION IF EXISTS public.fn_rls_can_admin_facility(UUID);
DROP FUNCTION IF EXISTS public.fn_rls_can_write_facility(UUID);
DROP FUNCTION IF EXISTS public.fn_rls_can_read_facility(UUID);
DROP TABLE IF EXISTS public.security_policy_backup_176;

COMMIT;

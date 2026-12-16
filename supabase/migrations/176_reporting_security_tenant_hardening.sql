-- ==============================================================================
-- Migration: 176_reporting_security_tenant_hardening.sql
-- Phase 1A reporting security remediation (ADDITIVE + REVERSIBLE).
--
-- Verified on a real local PostgreSQL (PGlite 0.6 / PG19) after applying 001-175:
--   * 426 RLS policies depend on current_setting('app.current_facility_id'), which no client
--     or RPC ever sets. 409 fail CLOSED (tables unreadable under JWT auth) and 17 fail OPEN
--     ("... OR current_setting(...) IS NULL") on excel_import_*, sis_*, hst_* tables, granting
--     every role, including anon, ALL commands on every facility's rows.
--     (Production HEAD probe: anon can count rows in public.sis_sync_batches.)
--   * Cross-tenant USING (TRUE) write policies on preference_card_items/_substitutions/_procedures
--     and ALL-to-PUBLIC policies on ai_evidence_sources / ai_hallucination_guardrails /
--     ai_unknown_handling_templates.
--   * Residual "auth.uid() IS NULL" anon write policies on implant catalog tables.
--   * 97 of 101 SECURITY DEFINER functions executable by anon (incl. fn_delete_or_archive_surgery,
--     fn_update_or_override_cpt_code, fn_admin_*), several granting full access when auth.uid() IS NULL.
--   * 182 views are NOT security_invoker, so they execute as owner and bypass RLS.
--   * fn_log_export_audit_event inserts columns that do not exist on public.audit_logs.
--
-- Every replaced policy is copied into public.security_policy_backup_176 so the _down migration
-- restores the exact prior state. No table, column or row is dropped.
-- Do NOT apply to production without separate approval.
-- ==============================================================================

BEGIN;

-- Lockout guard: stop before changing anything if user accounts exist but nobody could administer.
DO $$
DECLARE
    v_without INTEGER;
BEGIN
    IF EXISTS (SELECT 1 FROM auth.users) AND NOT EXISTS (
        SELECT 1 FROM public.facility_memberships
        WHERE is_active = TRUE AND role IN ('super_admin', 'org_admin', 'facility_admin')
    ) THEN
        RAISE EXCEPTION '176 stopped: no active administrator in facility_memberships. Add one, then re-run.';
    END IF;
    SELECT COUNT(*) INTO v_without FROM auth.users u
    WHERE NOT EXISTS (SELECT 1 FROM public.facility_memberships m WHERE m.user_id = u.id AND m.is_active = TRUE);
    IF v_without > 0 THEN
        RAISE WARNING '176: % user account(s) have no active facility membership and will see no facility data', v_without;
    END IF;
END $$;

-- 0. Backup store for replaced policies (service-role only)
CREATE TABLE IF NOT EXISTS public.security_policy_backup_176 (
    id BIGSERIAL PRIMARY KEY,
    tablename TEXT NOT NULL,
    policyname TEXT NOT NULL,
    permissive TEXT NOT NULL,
    roles TEXT[] NOT NULL,
    cmd TEXT NOT NULL,
    qual TEXT,
    with_check TEXT,
    reason TEXT NOT NULL,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.security_policy_backup_176 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_policy_backup_176 FROM PUBLIC, anon, authenticated;

-- 1. Server-side authorization helpers (membership + role based)
CREATE OR REPLACE FUNCTION public.fn_rls_can_read_facility(p_facility_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_facility_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.facility_memberships fm
        WHERE fm.user_id = auth.uid() AND fm.facility_id = p_facility_id AND fm.is_active = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION public.fn_rls_can_write_facility(p_facility_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_facility_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.facility_memberships fm
        WHERE fm.user_id = auth.uid() AND fm.facility_id = p_facility_id AND fm.is_active = TRUE
          AND fm.role NOT IN ('viewer', 'read_only')
    );
$$;

CREATE OR REPLACE FUNCTION public.fn_rls_can_admin_facility(p_facility_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_facility_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.facility_memberships fm
        WHERE fm.user_id = auth.uid() AND fm.facility_id = p_facility_id AND fm.is_active = TRUE
          AND fm.role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo')
    );
$$;

-- True when the caller administers ANY facility (shared, non-tenant catalogs only)
CREATE OR REPLACE FUNCTION public.fn_rls_is_any_facility_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.facility_memberships fm
        WHERE fm.user_id = auth.uid() AND fm.is_active = TRUE
          AND fm.role IN ('super_admin', 'org_admin', 'facility_admin')
    );
$$;

REVOKE ALL ON FUNCTION public.fn_rls_can_read_facility(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_rls_can_write_facility(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_rls_can_admin_facility(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_rls_is_any_facility_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_rls_can_read_facility(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_rls_can_write_facility(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_rls_can_admin_facility(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_rls_is_any_facility_admin() TO anon, authenticated, service_role;

-- 2. Replace every app.current_facility_id policy with membership-based policies.
DO $$
DECLARE
    t RECORD;
    p RECORD;
    fk RECORD;
    v_has_fac BOOLEAN;
    v_expr_read TEXT;
    v_expr_write TEXT;
    v_expr_admin TEXT;
BEGIN
    FOR t IN
        SELECT DISTINCT tablename FROM pg_policies
        WHERE schemaname = 'public'
          AND (COALESCE(qual, '') ILIKE '%current_facility_id%' OR COALESCE(with_check, '') ILIKE '%current_facility_id%')
    LOOP
        FOR p IN
            SELECT * FROM pg_policies
            WHERE schemaname = 'public' AND tablename = t.tablename
              AND (COALESCE(qual, '') ILIKE '%current_facility_id%' OR COALESCE(with_check, '') ILIKE '%current_facility_id%')
        LOOP
            INSERT INTO public.security_policy_backup_176 (tablename, policyname, permissive, roles, cmd, qual, with_check, reason)
            VALUES (p.tablename, p.policyname, p.permissive, p.roles::text[], p.cmd, p.qual, p.with_check, 'app.current_facility_id');
            EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
        END LOOP;

        SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = t.tablename AND column_name = 'facility_id'
        ) INTO v_has_fac;

        v_expr_read := NULL;
        IF v_has_fac THEN
            v_expr_read  := 'public.fn_rls_can_read_facility(facility_id)';
            v_expr_write := 'public.fn_rls_can_write_facility(facility_id)';
            v_expr_admin := 'public.fn_rls_can_admin_facility(facility_id)';
        ELSE
            -- Child table: scope through the first single-column FK whose parent carries facility_id.
            SELECT a.attname AS child_col, pc.relname AS parent_table, pa.attname AS parent_col
            INTO fk
            FROM pg_constraint c
            JOIN pg_class cc ON cc.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = cc.relnamespace
            JOIN pg_class pc ON pc.oid = c.confrelid
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
            WHERE c.contype = 'f' AND n.nspname = 'public' AND cc.relname = t.tablename
              AND array_length(c.conkey, 1) = 1
              AND EXISTS (SELECT 1 FROM information_schema.columns ic
                          WHERE ic.table_schema = 'public' AND ic.table_name = pc.relname AND ic.column_name = 'facility_id')
            ORDER BY c.conname
            LIMIT 1;
            IF FOUND THEN
                v_expr_read  := format('EXISTS (SELECT 1 FROM public.%I par WHERE par.%I = %I.%I AND public.fn_rls_can_read_facility(par.facility_id))',
                                       fk.parent_table, fk.parent_col, t.tablename, fk.child_col);
                v_expr_write := format('EXISTS (SELECT 1 FROM public.%I par WHERE par.%I = %I.%I AND public.fn_rls_can_write_facility(par.facility_id))',
                                       fk.parent_table, fk.parent_col, t.tablename, fk.child_col);
                v_expr_admin := format('EXISTS (SELECT 1 FROM public.%I par WHERE par.%I = %I.%I AND public.fn_rls_can_admin_facility(par.facility_id))',
                                       fk.parent_table, fk.parent_col, t.tablename, fk.child_col);
            END IF;
        END IF;

        IF v_expr_read IS NOT NULL THEN
            EXECUTE format('CREATE POLICY rls176_select ON public.%I FOR SELECT TO authenticated USING (%s)', t.tablename, v_expr_read);
            EXECUTE format('CREATE POLICY rls176_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', t.tablename, v_expr_write);
            EXECUTE format('CREATE POLICY rls176_update ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', t.tablename, v_expr_write, v_expr_write);
            EXECUTE format('CREATE POLICY rls176_delete ON public.%I FOR DELETE TO authenticated USING (%s)', t.tablename, v_expr_admin);
        ELSE
            -- Shared catalog without tenant key: authenticated read, admin-only write.
            EXECUTE format('CREATE POLICY rls176_select ON public.%I FOR SELECT TO authenticated USING (TRUE)', t.tablename);
            EXECUTE format('CREATE POLICY rls176_write ON public.%I FOR ALL TO authenticated USING (public.fn_rls_is_any_facility_admin()) WITH CHECK (public.fn_rls_is_any_facility_admin())', t.tablename);
        END IF;
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    END LOOP;
END $$;

-- 3. Remove cross-tenant TRUE write policies and auth.uid() IS NULL anon-bypass policies
DO $$
DECLARE
    p RECORD;
BEGIN
    FOR p IN
        SELECT * FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename <> 'security_policy_backup_176'
          AND (
                (cmd IN ('ALL', 'INSERT', 'UPDATE', 'DELETE')
                 AND (TRIM(COALESCE(qual, '')) = 'true' OR TRIM(COALESCE(with_check, '')) = 'true'))
             OR COALESCE(qual, '') ILIKE '%auth.uid() IS NULL%'
             OR COALESCE(with_check, '') ILIKE '%auth.uid() IS NULL%'
          )
    LOOP
        INSERT INTO public.security_policy_backup_176 (tablename, policyname, permissive, roles, cmd, qual, with_check, reason)
        VALUES (p.tablename, p.policyname, p.permissive, p.roles::text[], p.cmd, p.qual, p.with_check, 'true_or_anon_bypass');
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    END LOOP;
END $$;

-- 3a. Preference card children scoped through their revision's facility
DO $$
BEGIN
    IF to_regclass('public.preference_card_items') IS NOT NULL
       AND to_regclass('public.surgeon_preference_card_revisions') IS NOT NULL THEN
        DROP POLICY IF EXISTS pci_select ON public.preference_card_items;
        DROP POLICY IF EXISTS rls176_pci_select ON public.preference_card_items;  -- idempotent re-apply after rollback (Phase 1C)
        CREATE POLICY rls176_pci_select ON public.preference_card_items FOR SELECT TO authenticated
            USING (EXISTS (SELECT 1 FROM public.surgeon_preference_card_revisions r
                           WHERE r.id = preference_card_items.revision_id AND public.fn_rls_can_read_facility(r.facility_id)));
        DROP POLICY IF EXISTS rls176_pci_write ON public.preference_card_items;  -- idempotent re-apply after rollback (Phase 1C)
        CREATE POLICY rls176_pci_write ON public.preference_card_items FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.surgeon_preference_card_revisions r
                           WHERE r.id = preference_card_items.revision_id AND public.fn_rls_can_write_facility(r.facility_id)))
            WITH CHECK (EXISTS (SELECT 1 FROM public.surgeon_preference_card_revisions r
                           WHERE r.id = preference_card_items.revision_id AND public.fn_rls_can_write_facility(r.facility_id)));
    END IF;
    IF to_regclass('public.preference_card_procedures') IS NOT NULL
       AND to_regclass('public.surgeon_preference_card_revisions') IS NOT NULL THEN
        DROP POLICY IF EXISTS pcp_select ON public.preference_card_procedures;
        DROP POLICY IF EXISTS rls176_pcp_select ON public.preference_card_procedures;  -- idempotent re-apply after rollback (Phase 1C)
        CREATE POLICY rls176_pcp_select ON public.preference_card_procedures FOR SELECT TO authenticated
            USING (EXISTS (SELECT 1 FROM public.surgeon_preference_card_revisions r
                           WHERE r.id = preference_card_procedures.revision_id AND public.fn_rls_can_read_facility(r.facility_id)));
        DROP POLICY IF EXISTS rls176_pcp_write ON public.preference_card_procedures;  -- idempotent re-apply after rollback (Phase 1C)
        CREATE POLICY rls176_pcp_write ON public.preference_card_procedures FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.surgeon_preference_card_revisions r
                           WHERE r.id = preference_card_procedures.revision_id AND public.fn_rls_can_write_facility(r.facility_id)))
            WITH CHECK (EXISTS (SELECT 1 FROM public.surgeon_preference_card_revisions r
                           WHERE r.id = preference_card_procedures.revision_id AND public.fn_rls_can_write_facility(r.facility_id)));
    END IF;
    IF to_regclass('public.preference_card_substitutions') IS NOT NULL
       AND to_regclass('public.surgeon_preference_card_revisions') IS NOT NULL THEN
        DROP POLICY IF EXISTS pcs_select ON public.preference_card_substitutions;
        DROP POLICY IF EXISTS rls176_pcs_select ON public.preference_card_substitutions;  -- idempotent re-apply after rollback (Phase 1C)
        CREATE POLICY rls176_pcs_select ON public.preference_card_substitutions FOR SELECT TO authenticated
            USING (EXISTS (SELECT 1 FROM public.preference_card_items i
                           JOIN public.surgeon_preference_card_revisions r ON r.id = i.revision_id
                           WHERE i.id = preference_card_substitutions.preference_card_item_id
                             AND public.fn_rls_can_read_facility(r.facility_id)));
        DROP POLICY IF EXISTS rls176_pcs_write ON public.preference_card_substitutions;  -- idempotent re-apply after rollback (Phase 1C)
        CREATE POLICY rls176_pcs_write ON public.preference_card_substitutions FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.preference_card_items i
                           JOIN public.surgeon_preference_card_revisions r ON r.id = i.revision_id
                           WHERE i.id = preference_card_substitutions.preference_card_item_id
                             AND public.fn_rls_can_write_facility(r.facility_id)))
            WITH CHECK (EXISTS (SELECT 1 FROM public.preference_card_items i
                           JOIN public.surgeon_preference_card_revisions r ON r.id = i.revision_id
                           WHERE i.id = preference_card_substitutions.preference_card_item_id
                             AND public.fn_rls_can_write_facility(r.facility_id)));
    END IF;
END $$;

-- 3b. Other tables whose policies were removed in step 3 get scoped replacements.
DO $$
DECLARE
    t RECORD;
    v_has_fac BOOLEAN;
BEGIN
    FOR t IN
        SELECT DISTINCT tablename FROM public.security_policy_backup_176
        WHERE reason = 'true_or_anon_bypass'
          AND tablename NOT IN ('preference_card_items', 'preference_card_procedures', 'preference_card_substitutions')
    LOOP
        CONTINUE WHEN to_regclass('public.' || quote_ident(t.tablename)) IS NULL;
        SELECT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = t.tablename AND column_name = 'facility_id')
        INTO v_has_fac;
        EXECUTE format('DROP POLICY IF EXISTS rls176_b_select ON public.%I', t.tablename);
        EXECUTE format('DROP POLICY IF EXISTS rls176_b_write ON public.%I', t.tablename);
        IF v_has_fac THEN
            -- facility_id IS NULL rows are shared catalog entries: readable, admin-writable.
            EXECUTE format('CREATE POLICY rls176_b_select ON public.%I FOR SELECT TO authenticated USING (facility_id IS NULL OR public.fn_rls_can_read_facility(facility_id))', t.tablename);
            EXECUTE format('CREATE POLICY rls176_b_write ON public.%I FOR ALL TO authenticated USING ((facility_id IS NULL AND public.fn_rls_is_any_facility_admin()) OR public.fn_rls_can_write_facility(facility_id)) WITH CHECK ((facility_id IS NULL AND public.fn_rls_is_any_facility_admin()) OR public.fn_rls_can_write_facility(facility_id))', t.tablename);
        ELSE
            EXECUTE format('CREATE POLICY rls176_b_select ON public.%I FOR SELECT TO authenticated USING (TRUE)', t.tablename);
            EXECUTE format('CREATE POLICY rls176_b_write ON public.%I FOR ALL TO authenticated USING (public.fn_rls_is_any_facility_admin()) WITH CHECK (public.fn_rls_is_any_facility_admin())', t.tablename);
        END IF;
    END LOOP;
END $$;

-- 4. Views execute with the caller's privileges so underlying RLS applies.
DO $$
DECLARE
    v RECORD;
BEGIN
    FOR v IN
        SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'v'
    LOOP
        EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v.relname);
    END LOOP;
END $$;

-- 5. SECURITY DEFINER functions: pin search_path, revoke anon/PUBLIC execute.
--    RLS helpers stay callable (they return empty/false when auth.uid() IS NULL).
--    With anon revoked, the legacy "auth.uid() IS NULL => allowed" branches in 008/149/151
--    are reachable only from trusted service_role contexts.
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args, p.proconfig,
               (p.prorettype = 'trigger'::regtype) AS is_trigger
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosecdef
    LOOP
        IF NOT COALESCE(array_to_string(f.proconfig, ',') ILIKE '%search_path%', FALSE) THEN
            EXECUTE format('ALTER FUNCTION public.%I(%s) SET search_path = public', f.proname, f.args);
        END IF;
        CONTINUE WHEN f.proname IN (
            'get_auth_user_facilities', 'get_auth_user_organizations', 'get_auth_user_role',
            'get_auth_user_permissions', 'user_has_facility_role', 'has_permission', 'is_facility_accessible',
            'fn_rls_can_read_facility', 'fn_rls_can_write_facility', 'fn_rls_can_admin_facility',
            'fn_rls_is_any_facility_admin'
        );
        EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon', f.proname, f.args);
        IF NOT f.is_trigger THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role', f.proname, f.args);
        END IF;
    END LOOP;
END $$;

-- 5b. Tenant guard for case-scoped definer RPCs that never verified facility membership
--     (018 fn_calculate_case_reimbursement, 024 fn_generate_claim_from_encounter).
--     Original bodies are preserved untouched under *_unguarded_176; the public name becomes a
--     guarded wrapper. The _down migration reverses the rename.
CREATE OR REPLACE FUNCTION public.fn_assert_surgery_access(p_surgery_id BIGINT, p_write BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_fac UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        IF COALESCE(auth.role(), '') <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
            RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
        END IF;
        RETURN;
    END IF;
    SELECT facility_id INTO v_fac FROM public.surgeries WHERE id = p_surgery_id;
    IF v_fac IS NULL THEN
        RAISE EXCEPTION 'NOT_FOUND: surgery %', p_surgery_id USING ERRCODE = 'P0002';
    END IF;
    IF (p_write AND NOT public.fn_rls_can_write_facility(v_fac))
       OR (NOT p_write AND NOT public.fn_rls_can_read_facility(v_fac)) THEN
        RAISE EXCEPTION 'FORBIDDEN: no access to surgery %', p_surgery_id USING ERRCODE = '42501';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_assert_surgery_access(BIGINT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_assert_surgery_access(BIGINT, BOOLEAN) TO authenticated, service_role;

DO $$
BEGIN
    IF to_regprocedure('public.fn_calculate_case_reimbursement(bigint)') IS NOT NULL
       AND to_regprocedure('public.fn_calculate_case_reimbursement_unguarded_176(bigint)') IS NULL THEN
        ALTER FUNCTION public.fn_calculate_case_reimbursement(BIGINT) RENAME TO fn_calculate_case_reimbursement_unguarded_176;
        REVOKE EXECUTE ON FUNCTION public.fn_calculate_case_reimbursement_unguarded_176(BIGINT) FROM PUBLIC, anon, authenticated;
        EXECUTE $f$
        CREATE FUNCTION public.fn_calculate_case_reimbursement(p_surgery_id BIGINT)
        RETURNS TABLE(surgery_id bigint, total_reimbursement numeric, total_gross_charge numeric,
                      line_item_count integer, has_device_intensive boolean)
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$
        BEGIN
            PERFORM public.fn_assert_surgery_access(p_surgery_id, TRUE);
            RETURN QUERY SELECT * FROM public.fn_calculate_case_reimbursement_unguarded_176(p_surgery_id);
        END;
        $b$;
        $f$;
        REVOKE ALL ON FUNCTION public.fn_calculate_case_reimbursement(BIGINT) FROM PUBLIC, anon;
        GRANT EXECUTE ON FUNCTION public.fn_calculate_case_reimbursement(BIGINT) TO authenticated, service_role;
    END IF;

    IF to_regprocedure('public.fn_generate_claim_from_encounter(bigint, uuid)') IS NOT NULL
       AND to_regprocedure('public.fn_generate_claim_from_encounter_unguarded_176(bigint, uuid)') IS NULL THEN
        ALTER FUNCTION public.fn_generate_claim_from_encounter(BIGINT, UUID) RENAME TO fn_generate_claim_from_encounter_unguarded_176;
        REVOKE EXECUTE ON FUNCTION public.fn_generate_claim_from_encounter_unguarded_176(BIGINT, UUID) FROM PUBLIC, anon, authenticated;
        EXECUTE $f$
        CREATE FUNCTION public.fn_generate_claim_from_encounter(p_surgery_id BIGINT, p_user_id UUID DEFAULT NULL)
        RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$
        BEGIN
            PERFORM public.fn_assert_surgery_access(p_surgery_id, TRUE);
            -- Never trust a caller-supplied actor id from an authenticated session.
            RETURN public.fn_generate_claim_from_encounter_unguarded_176(p_surgery_id, COALESCE(auth.uid(), p_user_id));
        END;
        $b$;
        $f$;
        REVOKE ALL ON FUNCTION public.fn_generate_claim_from_encounter(BIGINT, UUID) FROM PUBLIC, anon;
        GRANT EXECUTE ON FUNCTION public.fn_generate_claim_from_encounter(BIGINT, UUID) TO authenticated, service_role;
    END IF;
END $$;

-- 6. Repair fn_log_export_audit_event: insert only columns that exist on public.audit_logs.
CREATE OR REPLACE FUNCTION public.fn_log_export_audit_event(
    p_export_type TEXT,
    p_table_name TEXT,
    p_record_count INT,
    p_facility_id UUID DEFAULT NULL,
    p_filter_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor_email TEXT := auth.jwt() ->> 'email';
    v_facility_id UUID := p_facility_id;
    v_role TEXT;
    v_id UUID;
    v_filters JSONB := COALESCE(p_filter_metadata, '{}'::jsonb);
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: authentication required for export audit' USING ERRCODE = '42501';
    END IF;
    IF v_facility_id IS NULL THEN
        SELECT facility_id INTO v_facility_id FROM public.facility_memberships
        WHERE user_id = v_actor_id AND is_active = TRUE ORDER BY created_at ASC LIMIT 1;
    END IF;
    SELECT role INTO v_role FROM public.facility_memberships
    WHERE user_id = v_actor_id AND facility_id = v_facility_id AND is_active = TRUE LIMIT 1;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: actor lacks active membership in facility %', v_facility_id USING ERRCODE = '42501';
    END IF;
    IF to_regprocedure('public.fn_sanitize_audit_jsonb(jsonb)') IS NOT NULL THEN
        EXECUTE 'SELECT public.fn_sanitize_audit_jsonb($1)' INTO v_filters USING v_filters;
    END IF;

    INSERT INTO public.audit_logs (facility_id, table_name, record_id, action, actor_id, actor_email,
                                   change_reason, source, correlation_id, metadata)
    VALUES (
        v_facility_id,
        COALESCE(NULLIF(p_table_name, ''), 'unknown'),
        'export-' || COALESCE(p_export_type, 'csv') || '-' || COALESCE(p_record_count, 0)::text,
        'EXPORT',
        v_actor_id,
        v_actor_email,
        'Export of ' || COALESCE(p_record_count, 0)::text || ' records from ' || COALESCE(p_table_name, 'unknown'),
        'UI',
        'EXPORT-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS'),
        jsonb_build_object('export_type', p_export_type, 'record_count', COALESCE(p_record_count, 0),
                           'actor_role', v_role, 'filters', v_filters)
    )
    RETURNING id INTO v_id;

    RETURN jsonb_build_object('success', TRUE, 'event_id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_log_export_audit_event(TEXT, TEXT, INT, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_log_export_audit_event(TEXT, TEXT, INT, UUID, JSONB) TO authenticated;

COMMIT;

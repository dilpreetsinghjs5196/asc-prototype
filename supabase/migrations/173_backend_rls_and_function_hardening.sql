-- ==============================================================================
-- Migration: 173_backend_rls_and_function_hardening.sql
-- Purpose: Non-destructive backend security & data-integrity hardening.
--          - Fixes user_has_facility_role(NULL, ...) for org/super-admin checks
--          - Restores version/updated_by/search_path in fn_validate_case_status_transition
--          - Removes OR auth.uid() IS NULL anon RLS bypasses on claims & implant tables
--          - Drops legacy public dev policies on agent_* tables
--          - Revokes anon execution on fn_get_public_tables()
-- Safety: ZERO DELETE/TRUNCATE/DROP TABLE operations; preserves all case rows.
-- ==============================================================================

-- 1. Fix user_has_facility_role(p_facility_id NULL) evaluation
CREATE OR REPLACE FUNCTION public.user_has_facility_role(p_facility_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.facility_memberships fm
        WHERE fm.user_id = auth.uid()
          AND (p_facility_id IS NULL OR fm.facility_id = p_facility_id)
          AND fm.role = ANY(p_roles)
          AND fm.is_active = TRUE
    );
$$;

-- 2. Restore version, updated_by, search_path & safe text time assignment on case status transitions
CREATE OR REPLACE FUNCTION public.fn_validate_case_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_status TEXT;
    v_new_status TEXT;
    v_is_valid BOOLEAN := false;
BEGIN
    v_old_status := OLD.status;
    v_new_status := NEW.status;

    IF v_old_status IS DISTINCT FROM v_new_status THEN
        CASE v_old_status
            WHEN 'Draft' THEN
                v_is_valid := v_new_status IN ('Scheduled', 'Cancelled');
            WHEN 'Scheduled' THEN
                v_is_valid := v_new_status IN ('Pre-Op', 'Completed', 'Cancelled');
            WHEN 'Pre-Op' THEN
                v_is_valid := v_new_status IN ('In-OR', 'Cancelled');
            WHEN 'In-OR' THEN
                v_is_valid := v_new_status IN ('Closing', 'PACU');
            WHEN 'Closing' THEN
                v_is_valid := v_new_status IN ('PACU');
            WHEN 'PACU' THEN
                v_is_valid := v_new_status IN ('Completed');
            WHEN 'Completed' THEN
                v_is_valid := v_new_status IN ('Billed', 'Void');
            WHEN 'Billed' THEN
                v_is_valid := v_new_status IN ('Void');
            WHEN 'Cancelled' THEN
                v_is_valid := v_new_status IN ('Scheduled', 'Draft');
            WHEN 'Void' THEN
                v_is_valid := false;
            ELSE
                v_is_valid := false;
        END CASE;

        IF NOT v_is_valid THEN
            IF EXISTS (
                SELECT 1 FROM public.facility_memberships fm
                WHERE fm.user_id = auth.uid()
                  AND fm.facility_id = NEW.facility_id
                  AND fm.role = 'super_admin'
                  AND fm.is_active = true
            ) THEN
                v_is_valid := true;
            END IF;
        END IF;

        IF NOT v_is_valid THEN
            RAISE EXCEPTION 'Invalid case status transition from % to % for surgical case %',
                v_old_status, v_new_status, NEW.id;
        END IF;

        IF v_new_status = 'Cancelled' AND NEW.cancelled_at IS NULL THEN
            NEW.cancelled_at := NOW();
            NEW.cancelled_by := auth.uid();
        END IF;

        IF v_new_status = 'Completed' AND NEW.actual_end_time IS NULL THEN
            NEW.actual_end_time := TO_CHAR(NOW(), 'HH24:MI:SS');
        END IF;
    END IF;

    NEW.version := COALESCE(OLD.version, 1) + 1;
    NEW.updated_by := auth.uid();

    RETURN NEW;
END;
$$;

-- 3. Harden search_path on fn_validate_case_child_tenancy if present
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'fn_validate_case_child_tenancy'
    ) THEN
        EXECUTE 'ALTER FUNCTION public.fn_validate_case_child_tenancy() SET search_path = public';
    END IF;
END $$;

-- 4. Revoke anonymous execution on schema introspection helper if present
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'fn_get_public_tables'
    ) THEN
        REVOKE EXECUTE ON FUNCTION public.fn_get_public_tables() FROM anon;
    END IF;
END $$;

-- 5. Drop legacy unauthenticated PUBLIC policies on agent_* tables
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['agent_runs', 'agent_tasks', 'agent_events', 'agent_context', 'agent_approvals']
    LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            EXECUTE format('DROP POLICY IF EXISTS "Allow public read/write access for development" ON public.%I', tbl);
        END IF;
    END LOOP;
END $$;

-- 6. Remove OR auth.uid() IS NULL anonymous RLS bypasses on claims tables
DO $$
BEGIN
    IF to_regclass('public.claims') IS NOT NULL THEN
        DROP POLICY IF EXISTS "claims_facility_isolation" ON public.claims;
        CREATE POLICY "claims_facility_isolation" ON public.claims
            FOR ALL TO authenticated
            USING (facility_id IN (SELECT public.get_auth_user_facilities()))
            WITH CHECK (facility_id IN (SELECT public.get_auth_user_facilities()));
    END IF;

    IF to_regclass('public.claim_lines') IS NOT NULL THEN
        DROP POLICY IF EXISTS "claim_lines_facility_isolation" ON public.claim_lines;
        CREATE POLICY "claim_lines_facility_isolation" ON public.claim_lines
            FOR ALL TO authenticated
            USING (facility_id IN (SELECT public.get_auth_user_facilities()))
            WITH CHECK (facility_id IN (SELECT public.get_auth_user_facilities()));
    END IF;

    IF to_regclass('public.claim_scrub_runs') IS NOT NULL THEN
        DROP POLICY IF EXISTS "claim_scrub_runs_facility_isolation" ON public.claim_scrub_runs;
        CREATE POLICY "claim_scrub_runs_facility_isolation" ON public.claim_scrub_runs
            FOR ALL TO authenticated
            USING (facility_id IN (SELECT public.get_auth_user_facilities()))
            WITH CHECK (facility_id IN (SELECT public.get_auth_user_facilities()));
    END IF;

    IF to_regclass('public.claim_scrub_findings') IS NOT NULL AND to_regclass('public.claims') IS NOT NULL THEN
        DROP POLICY IF EXISTS "claim_scrub_findings_facility_isolation" ON public.claim_scrub_findings;
        CREATE POLICY "claim_scrub_findings_facility_isolation" ON public.claim_scrub_findings
            FOR ALL TO authenticated
            USING (claim_id IN (SELECT id FROM public.claims WHERE facility_id IN (SELECT public.get_auth_user_facilities())))
            WITH CHECK (claim_id IN (SELECT id FROM public.claims WHERE facility_id IN (SELECT public.get_auth_user_facilities())));
    END IF;

    IF to_regclass('public.claim_scrub_edits') IS NOT NULL AND to_regclass('public.claims') IS NOT NULL THEN
        DROP POLICY IF EXISTS "claim_scrub_edits_facility_isolation" ON public.claim_scrub_edits;
        CREATE POLICY "claim_scrub_edits_facility_isolation" ON public.claim_scrub_edits
            FOR ALL TO authenticated
            USING (claim_id IN (SELECT id FROM public.claims WHERE facility_id IN (SELECT public.get_auth_user_facilities())))
            WITH CHECK (claim_id IN (SELECT id FROM public.claims WHERE facility_id IN (SELECT public.get_auth_user_facilities())));
    END IF;
END $$;

-- 7. Remove OR auth.uid() IS NULL anonymous RLS bypasses on implant tables (026-028)
DO $$
BEGIN
    IF to_regclass('public.implant_categories') IS NOT NULL THEN
        DROP POLICY IF EXISTS "implant_categories_facility_isolation" ON public.implant_categories;
        CREATE POLICY "implant_categories_facility_isolation" ON public.implant_categories
            FOR ALL TO authenticated
            USING (facility_id IS NULL OR facility_id IN (SELECT public.get_auth_user_facilities()))
            WITH CHECK (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin', 'org_admin']))
                OR facility_id IN (SELECT public.get_auth_user_facilities())
            );
    END IF;

    IF to_regclass('public.implant_components') IS NOT NULL THEN
        DROP POLICY IF EXISTS "implant_components_facility_isolation" ON public.implant_components;
        CREATE POLICY "implant_components_facility_isolation" ON public.implant_components
            FOR ALL TO authenticated
            USING (facility_id IS NULL OR facility_id IN (SELECT public.get_auth_user_facilities()))
            WITH CHECK (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin', 'org_admin']))
                OR facility_id IN (SELECT public.get_auth_user_facilities())
            );
    END IF;

    IF to_regclass('public.cpt_implant_mappings') IS NOT NULL THEN
        DROP POLICY IF EXISTS "cpt_implant_mappings_facility_isolation" ON public.cpt_implant_mappings;
        CREATE POLICY "cpt_implant_mappings_facility_isolation" ON public.cpt_implant_mappings
            FOR ALL TO authenticated
            USING (facility_id IS NULL OR facility_id IN (SELECT public.get_auth_user_facilities()))
            WITH CHECK (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin', 'org_admin']))
                OR facility_id IN (SELECT public.get_auth_user_facilities())
            );
    END IF;

    IF to_regclass('public.cpt_implant_mapping_reviews') IS NOT NULL AND to_regclass('public.cpt_implant_mappings') IS NOT NULL THEN
        DROP POLICY IF EXISTS "cpt_implant_mapping_reviews_isolation" ON public.cpt_implant_mapping_reviews;
        CREATE POLICY "cpt_implant_mapping_reviews_isolation" ON public.cpt_implant_mapping_reviews
            FOR ALL TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.cpt_implant_mappings m
                WHERE m.id = mapping_id AND (m.facility_id IS NULL OR m.facility_id IN (SELECT public.get_auth_user_facilities()))
            ));
    END IF;

    IF to_regclass('public.implant_vendors') IS NOT NULL THEN
        DROP POLICY IF EXISTS "implant_vendors_select_policy" ON public.implant_vendors;
        CREATE POLICY "implant_vendors_select_policy" ON public.implant_vendors
            FOR SELECT TO authenticated
            USING (facility_id IS NULL OR facility_id IN (SELECT public.get_auth_user_facilities()));

        DROP POLICY IF EXISTS "implant_vendors_insert_policy" ON public.implant_vendors;
        CREATE POLICY "implant_vendors_insert_policy" ON public.implant_vendors
            FOR INSERT TO authenticated
            WITH CHECK (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin'])) OR
                (
                    facility_id IS NOT NULL AND
                    facility_id IN (SELECT public.get_auth_user_facilities()) AND
                    public.user_has_facility_role(facility_id, ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo'])
                )
            );

        DROP POLICY IF EXISTS "implant_vendors_update_policy" ON public.implant_vendors;
        CREATE POLICY "implant_vendors_update_policy" ON public.implant_vendors
            FOR UPDATE TO authenticated
            USING (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin'])) OR
                (
                    facility_id IS NOT NULL AND
                    facility_id IN (SELECT public.get_auth_user_facilities()) AND
                    public.user_has_facility_role(facility_id, ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo'])
                )
            )
            WITH CHECK (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin'])) OR
                (
                    facility_id IS NOT NULL AND
                    facility_id IN (SELECT public.get_auth_user_facilities()) AND
                    public.user_has_facility_role(facility_id, ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo'])
                )
            );

        DROP POLICY IF EXISTS "implant_vendors_delete_policy" ON public.implant_vendors;
        CREATE POLICY "implant_vendors_delete_policy" ON public.implant_vendors
            FOR DELETE TO authenticated
            USING (public.user_has_facility_role(NULL, ARRAY['super_admin']) AND status = 'pending_verification');
    END IF;

    IF to_regclass('public.implant_vendor_relationships') IS NOT NULL THEN
        DROP POLICY IF EXISTS "implant_vendor_relationships_select" ON public.implant_vendor_relationships;
        CREATE POLICY "implant_vendor_relationships_select" ON public.implant_vendor_relationships
            FOR SELECT TO authenticated
            USING (facility_id IS NULL OR facility_id IN (SELECT public.get_auth_user_facilities()));

        DROP POLICY IF EXISTS "implant_vendor_relationships_modify" ON public.implant_vendor_relationships;
        CREATE POLICY "implant_vendor_relationships_modify" ON public.implant_vendor_relationships
            FOR ALL TO authenticated
            USING (
                (facility_id IS NULL AND public.user_has_facility_role(NULL, ARRAY['super_admin'])) OR
                (
                    facility_id IS NOT NULL AND
                    facility_id IN (SELECT public.get_auth_user_facilities()) AND
                    public.user_has_facility_role(facility_id, ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo'])
                )
            );
    END IF;
END $$;

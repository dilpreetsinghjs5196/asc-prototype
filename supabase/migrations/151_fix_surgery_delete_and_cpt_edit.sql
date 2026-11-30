-- ==============================================================================
-- Migration: 151_fix_surgery_delete_and_cpt_edit.sql
-- Fixes:
--   1. Case Deletion SECURITY_VIOLATION (ERRCODE 55000 from FOR EACH STATEMENT
--      immutability triggers on mppr_calculation_snapshots &
--      medicare_device_calculation_ledgers during ON DELETE CASCADE on surgeries).
--      Hardens public.fn_delete_or_archive_surgery to catch 55000 & P0001
--      alongside 23503 foreign_key_violation and cleanly soft-archive cases.
--   2. CPT Price Edits on shared CMS codes (facility_id IS NULL):
--      Provides atomic SECURITY DEFINER RPC fn_update_or_override_cpt_code that
--      verifies facility RBAC, creates/updates a tenant-scoped facility override
--      row without mutating other tenants, and synchronizes cpt_code_versions.
-- ==============================================================================

-- 1. Ensure soft-archive columns & partial index exist on public.surgeries (idempotent with 149)
ALTER TABLE public.surgeries
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_surgeries_facility_active
    ON public.surgeries (facility_id, is_active, date DESC)
    WHERE is_active = TRUE AND deleted_at IS NULL;

-- 2. Harden fn_delete_or_archive_surgery to catch ERRCODE 55000 (SECURITY_VIOLATION
--    cascade triggers) & P0001 in addition to 23503 (foreign_key_violation).
CREATE OR REPLACE FUNCTION public.fn_delete_or_archive_surgery(
    p_surgery_id BIGINT,
    p_reason TEXT DEFAULT '[SOFT_DELETED] Removed from Surgical Case Log'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_surg RECORD;
    v_can_modify BOOLEAN := FALSE;
BEGIN
    SELECT id, facility_id, notes
    INTO v_surg
    FROM public.surgeries
    WHERE id = p_surgery_id;

    IF v_surg.id IS NULL THEN
        RETURN jsonb_build_object(
            'deleted', false,
            'error', 'SURGERY_NOT_FOUND',
            'id', p_surgery_id
        );
    END IF;

    IF auth.uid() IS NULL THEN
        v_can_modify := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.facility_memberships fm
            WHERE fm.user_id = auth.uid()
              AND (fm.facility_id = v_surg.facility_id OR fm.facility_id IS NULL)
              AND fm.is_active = TRUE
              AND fm.role IN (
                  'super_admin', 'org_admin', 'facility_admin',
                  'clinical_manager', 'clinical_director', 'scheduler'
              )
        ) INTO v_can_modify;
    END IF;

    IF NOT v_can_modify THEN
        RAISE EXCEPTION 'ERR_SURGERY_DELETE_FORBIDDEN: Insufficient facility role to remove case %', p_surgery_id;
    END IF;

    BEGIN
        DELETE FROM public.surgeries WHERE id = p_surgery_id;
        RETURN jsonb_build_object(
            'deleted', true,
            'action', 'HARD_DELETED',
            'id', p_surgery_id
        );
    EXCEPTION
        WHEN foreign_key_violation
          OR object_not_in_prerequisite_state
          OR raise_exception THEN
            UPDATE public.surgeries
            SET
                is_active = FALSE,
                deleted_at = NOW(),
                deleted_by = auth.uid(),
                updated_at = NOW(),
                cancellation_reason_text = COALESCE(p_reason, '[SOFT_DELETED] Removed from Surgical Case Log')
            WHERE id = p_surgery_id;

            RETURN jsonb_build_object(
                'deleted', true,
                'action', 'SOFT_ARCHIVED',
                'id', p_surgery_id
            );
    END;
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_delete_or_archive_surgery(BIGINT, TEXT) TO authenticated;

-- 3. Atomic CPT Update / Tenant-Scoped CMS Override RPC
CREATE OR REPLACE FUNCTION public.fn_update_or_override_cpt_code(
    p_cpt_id BIGINT,
    p_facility_id UUID,
    p_updates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing RECORD;
    v_target_id BIGINT;
    v_target_fac UUID;
    v_can_edit BOOLEAN := FALSE;
    v_reimbursement NUMERIC(12,2);
    v_gross_charge NUMERIC(12,2);
    v_master_id UUID;
    v_result RECORD;
BEGIN
    SELECT * INTO v_existing
    FROM public.cpt_codes
    WHERE id = p_cpt_id;

    IF v_existing.id IS NULL THEN
        RAISE EXCEPTION 'ERR_CPT_NOT_FOUND: CPT code id % not found', p_cpt_id;
    END IF;

    v_target_fac := COALESCE(p_facility_id, v_existing.facility_id);

    IF auth.uid() IS NULL THEN
        v_can_edit := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.facility_memberships fm
            WHERE fm.user_id = auth.uid()
              AND fm.is_active = TRUE
              AND (fm.facility_id = v_target_fac OR fm.facility_id IS NULL)
              AND fm.role IN (
                  'super_admin', 'org_admin', 'facility_admin',
                  'cfo', 'biller', 'billing_rcm', 'coder'
              )
        ) INTO v_can_edit;
    END IF;

    IF NOT v_can_edit THEN
        RAISE EXCEPTION 'ERR_CPT_EDIT_FORBIDDEN: Insufficient facility role to edit CPT pricing';
    END IF;

    v_reimbursement := COALESCE((p_updates->>'reimbursement')::NUMERIC(12,2), v_existing.reimbursement, 0.00);
    v_gross_charge := COALESCE((p_updates->>'gross_charge')::NUMERIC(12,2), 0.00);
    IF v_gross_charge <= 0 THEN
        v_gross_charge := ROUND(v_reimbursement * 3.50, 0);
    END IF;

    -- Shared global CMS code (facility_id IS NULL) edited within a facility context:
    -- create or update a facility-scoped override row instead of mutating other facilities.
    IF v_existing.facility_id IS NULL AND v_target_fac IS NOT NULL THEN
        SELECT id INTO v_target_id
        FROM public.cpt_codes
        WHERE code = v_existing.code
          AND facility_id = v_target_fac
          AND effective_date IS NOT DISTINCT FROM v_existing.effective_date
          AND termination_date IS NOT DISTINCT FROM v_existing.termination_date
        LIMIT 1;

        IF v_target_id IS NULL THEN
            SELECT COALESCE(MAX(id), 0) + 1 INTO v_target_id FROM public.cpt_codes;
            INSERT INTO public.cpt_codes (
                id, facility_id, code, description, category, body_part, procedure_group,
                procedure_indicator, payment_indicator, is_device_intensive,
                device_offset_percentage, coverage_status, reimbursement, cost,
                average_duration, turnover_time, gross_charge, is_active,
                effective_date, termination_date, version_year, original_filename
            ) VALUES (
                v_target_id,
                v_target_fac,
                v_existing.code,
                COALESCE(p_updates->>'description', v_existing.description),
                COALESCE(p_updates->>'category', v_existing.category),
                COALESCE(p_updates->>'body_part', v_existing.body_part),
                COALESCE(p_updates->>'procedure_group', v_existing.procedure_group),
                COALESCE(p_updates->>'procedure_indicator', v_existing.procedure_indicator),
                COALESCE(p_updates->>'payment_indicator', v_existing.payment_indicator),
                COALESCE((p_updates->>'is_device_intensive')::BOOLEAN, v_existing.is_device_intensive, FALSE),
                COALESCE((p_updates->>'device_offset_percentage')::NUMERIC(5,4), v_existing.device_offset_percentage, 0.0000),
                COALESCE(p_updates->>'coverage_status', v_existing.coverage_status, 'Covered_Surgical'),
                v_reimbursement,
                COALESCE((p_updates->>'cost')::NUMERIC(12,2), v_existing.cost, 0.00),
                COALESCE((p_updates->>'average_duration')::INTEGER, v_existing.average_duration, 60),
                COALESCE((p_updates->>'turnover_time')::INTEGER, v_existing.turnover_time, 15),
                v_gross_charge,
                COALESCE((p_updates->>'is_active')::BOOLEAN, v_existing.is_active, TRUE),
                v_existing.effective_date,
                v_existing.termination_date,
                v_existing.version_year,
                'FACILITY_RATE_OVERRIDE'
            )
            RETURNING * INTO v_result;
        ELSE
            UPDATE public.cpt_codes
            SET
                description = COALESCE(p_updates->>'description', description),
                category = COALESCE(p_updates->>'category', category),
                body_part = COALESCE(p_updates->>'body_part', body_part),
                procedure_group = COALESCE(p_updates->>'procedure_group', procedure_group),
                procedure_indicator = COALESCE(p_updates->>'procedure_indicator', procedure_indicator),
                payment_indicator = COALESCE(p_updates->>'payment_indicator', payment_indicator),
                is_device_intensive = COALESCE((p_updates->>'is_device_intensive')::BOOLEAN, is_device_intensive),
                device_offset_percentage = COALESCE((p_updates->>'device_offset_percentage')::NUMERIC(5,4), device_offset_percentage),
                coverage_status = COALESCE(p_updates->>'coverage_status', coverage_status),
                reimbursement = v_reimbursement,
                cost = COALESCE((p_updates->>'cost')::NUMERIC(12,2), cost),
                average_duration = COALESCE((p_updates->>'average_duration')::INTEGER, average_duration),
                turnover_time = COALESCE((p_updates->>'turnover_time')::INTEGER, turnover_time),
                gross_charge = v_gross_charge,
                is_active = COALESCE((p_updates->>'is_active')::BOOLEAN, is_active)
            WHERE id = v_target_id
            RETURNING * INTO v_result;
        END IF;
    ELSE
        UPDATE public.cpt_codes
        SET
            description = COALESCE(p_updates->>'description', description),
            category = COALESCE(p_updates->>'category', category),
            body_part = COALESCE(p_updates->>'body_part', body_part),
            procedure_group = COALESCE(p_updates->>'procedure_group', procedure_group),
            procedure_indicator = COALESCE(p_updates->>'procedure_indicator', procedure_indicator),
            payment_indicator = COALESCE(p_updates->>'payment_indicator', payment_indicator),
            is_device_intensive = COALESCE((p_updates->>'is_device_intensive')::BOOLEAN, is_device_intensive),
            device_offset_percentage = COALESCE((p_updates->>'device_offset_percentage')::NUMERIC(5,4), device_offset_percentage),
            coverage_status = COALESCE(p_updates->>'coverage_status', coverage_status),
            reimbursement = v_reimbursement,
            cost = COALESCE((p_updates->>'cost')::NUMERIC(12,2), cost),
            average_duration = COALESCE((p_updates->>'average_duration')::INTEGER, average_duration),
            turnover_time = COALESCE((p_updates->>'turnover_time')::INTEGER, turnover_time),
            gross_charge = v_gross_charge,
            is_active = COALESCE((p_updates->>'is_active')::BOOLEAN, is_active)
        WHERE id = p_cpt_id
        RETURNING * INTO v_result;
    END IF;

    -- Synchronize cpt_code_versions so resolveCPTPricing & v_cpt_codes_compat reflect the updated rate
    SELECT id INTO v_master_id FROM public.cpt_master WHERE code = v_result.code LIMIT 1;
    IF v_master_id IS NOT NULL AND v_result.facility_id IS NOT NULL THEN
        UPDATE public.cpt_code_versions
        SET
            reimbursement = v_result.reimbursement,
            gross_charge = v_result.gross_charge,
            is_active = COALESCE(v_result.is_active, TRUE),
            payment_indicator = COALESCE(v_result.payment_indicator, payment_indicator),
            procedure_indicator = COALESCE(v_result.procedure_indicator, procedure_indicator),
            is_device_intensive = COALESCE(v_result.is_device_intensive, is_device_intensive),
            device_offset_percentage = COALESCE(v_result.device_offset_percentage, device_offset_percentage),
            coverage_status = COALESCE(v_result.coverage_status, coverage_status),
            updated_at = NOW()
        WHERE cpt_master_id = v_master_id
          AND facility_id = v_result.facility_id;

        IF NOT FOUND THEN
            INSERT INTO public.cpt_code_versions (
                cpt_master_id, facility_id, code_year, reimbursement, gross_charge,
                effective_date, termination_date, procedure_indicator, payment_indicator,
                is_device_intensive, device_offset_percentage, coverage_status,
                is_active, provenance_source, legacy_cpt_id
            ) VALUES (
                v_master_id,
                v_result.facility_id,
                EXTRACT(YEAR FROM COALESCE(v_result.effective_date, CURRENT_DATE))::INTEGER,
                v_result.reimbursement,
                v_result.gross_charge,
                COALESCE(v_result.effective_date, DATE '2026-01-01'),
                v_result.termination_date,
                v_result.procedure_indicator,
                v_result.payment_indicator,
                COALESCE(v_result.is_device_intensive, FALSE),
                COALESCE(v_result.device_offset_percentage, 0.0000),
                COALESCE(v_result.coverage_status, 'Covered_Surgical'),
                COALESCE(v_result.is_active, TRUE),
                'FACILITY_RATE_OVERRIDE',
                v_result.id
            );
        END IF;
    END IF;

    RETURN to_jsonb(v_result);
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_update_or_override_cpt_code(BIGINT, UUID, JSONB) TO authenticated;

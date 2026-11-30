-- ==============================================================================
-- Migration: 149_surgeries_soft_delete_support.sql
-- Module 09/10: Surgical Case Master & Scheduling
-- Description: Enables safe deletion or archival of historical surgical cases
--              that have immutable case_events / claims / financial ledger rows
--              referencing public.surgeries(id) with ON DELETE RESTRICT.
-- ==============================================================================

-- 1. Add soft-delete columns to public.surgeries (consistent with patients table)
ALTER TABLE public.surgeries
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_surgeries_facility_active
    ON public.surgeries (facility_id, is_active, date DESC)
    WHERE is_active = TRUE AND deleted_at IS NULL;

-- 2. RPC: Hard-delete unconstrained surgeries OR cleanly soft-archive historical
--    cases protected by audit/financial ON DELETE RESTRICT foreign keys.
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

    -- Attempt physical delete when no immutable audit/financial child rows exist
    BEGIN
        DELETE FROM public.surgeries WHERE id = p_surgery_id;
        RETURN jsonb_build_object(
            'deleted', true,
            'action', 'HARD_DELETED',
            'id', p_surgery_id
        );
    EXCEPTION WHEN foreign_key_violation THEN
        -- Preserve immutable HIPAA/GAAP child trail (case_events / claims / ledger)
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

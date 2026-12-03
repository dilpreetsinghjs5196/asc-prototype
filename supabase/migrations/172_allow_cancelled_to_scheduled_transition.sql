-- ==============================================================================
-- Migration: 172_allow_cancelled_to_scheduled_transition.sql
-- Purpose: Allow Cancelled surgical cases to be rescheduled (Cancelled -> Scheduled/Draft)
--          in fn_validate_case_status_transition() while preserving audit logging.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.fn_validate_case_status_transition()
RETURNS TRIGGER AS $$
DECLARE
    v_old_status TEXT;
    v_new_status TEXT;
    v_is_valid BOOLEAN := false;
BEGIN
    v_old_status := OLD.status;
    v_new_status := NEW.status;

    -- If status did not change, allow update
    IF v_old_status = v_new_status THEN
        RETURN NEW;
    END IF;

    -- State Machine Transition Matrix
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
            -- Allow rescheduling a cancelled case back to Scheduled or Draft
            v_is_valid := v_new_status IN ('Scheduled', 'Draft');
        WHEN 'Void' THEN
            v_is_valid := false;
        ELSE
            v_is_valid := false;
    END CASE;

    -- Super Admin Override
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
        NEW.actual_end_time := NOW()::time;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

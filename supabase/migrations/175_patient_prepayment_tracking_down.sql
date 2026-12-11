-- ==============================================================================
-- ROLLBACK MIGRATION: 175_patient_prepayment_tracking_down.sql
-- GOAL: Cleanly revert Migration 175 patient prepayment columns, constraints & index
-- ==============================================================================

BEGIN;

SET search_path = public, pg_temp;

DROP INDEX IF EXISTS public.idx_surgeries_patient_prepayment;

ALTER TABLE public.surgeries
    DROP CONSTRAINT IF EXISTS chk_surgeries_prepayment_method,
    DROP CONSTRAINT IF EXISTS chk_surgeries_patient_prepayment;

ALTER TABLE public.surgeries
    DROP COLUMN IF EXISTS prepayment_reference,
    DROP COLUMN IF EXISTS prepayment_method,
    DROP COLUMN IF EXISTS prepayment_date,
    DROP COLUMN IF EXISTS patient_prepayment;

NOTIFY pgrst, 'reload schema';

COMMIT;

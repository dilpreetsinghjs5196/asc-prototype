-- ==============================================================================
-- MIGRATION: 175_patient_prepayment_tracking.sql
-- GOAL: Dedicated Upfront Patient Prepayment / Deposit Tracking on public.surgeries
-- SAFE ROLLOUT: Idempotent DDL, staged locally (do not auto-apply to live DB)
-- ==============================================================================

BEGIN;

SET search_path = public, pg_temp;

-- 1. Add patient prepayment / upfront deposit columns to public.surgeries
ALTER TABLE public.surgeries
    ADD COLUMN IF NOT EXISTS patient_prepayment NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS prepayment_date DATE DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS prepayment_method VARCHAR(32) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS prepayment_reference VARCHAR(120) DEFAULT NULL;

-- 2. Deterministic non-negative & method domain CHECK constraints (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_patient_prepayment' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries
            ADD CONSTRAINT chk_surgeries_patient_prepayment CHECK (patient_prepayment >= 0);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_prepayment_method' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries
            ADD CONSTRAINT chk_surgeries_prepayment_method CHECK (
                prepayment_method IS NULL OR prepayment_method IN (
                    'CARD', 'HSA_FSA', 'CHECK', 'CASH', 'ACH', 'FINANCING', 'SIS_SYNC', 'OTHER'
                )
            );
    END IF;
END $$;

-- 3. Partial facility lookup index for cases with patient prepayments
CREATE INDEX IF NOT EXISTS idx_surgeries_patient_prepayment
    ON public.surgeries (facility_id, prepayment_date DESC)
    WHERE patient_prepayment > 0;

NOTIFY pgrst, 'reload schema';

COMMIT;

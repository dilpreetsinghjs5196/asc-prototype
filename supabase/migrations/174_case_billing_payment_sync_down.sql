-- ==============================================================================
-- DOWN MIGRATION: 174_case_billing_payment_sync_down.sql
-- Safe rollback of Migration 174 billing, payment, and clearance columns
-- ==============================================================================

BEGIN;

SET search_path = public, pg_temp;

DROP INDEX IF EXISTS public.idx_surgeries_remittance_date;
DROP INDEX IF EXISTS public.idx_surgeries_payment_status;
DROP INDEX IF EXISTS public.idx_surgeries_claim_status;

ALTER TABLE public.surgeries
    DROP CONSTRAINT IF EXISTS chk_surgeries_patient_balance,
    DROP CONSTRAINT IF EXISTS chk_surgeries_patient_paid,
    DROP CONSTRAINT IF EXISTS chk_surgeries_insurance_pending,
    DROP CONSTRAINT IF EXISTS chk_surgeries_insurance_paid,
    DROP CONSTRAINT IF EXISTS chk_surgeries_payment_status,
    DROP CONSTRAINT IF EXISTS chk_surgeries_claim_status,
    DROP CONSTRAINT IF EXISTS chk_surgeries_billed_amount;

ALTER TABLE public.surgeries
    DROP COLUMN IF EXISTS labs_cleared,
    DROP COLUMN IF EXISTS hp_cleared,
    DROP COLUMN IF EXISTS statement_date,
    DROP COLUMN IF EXISTS carc_codes,
    DROP COLUMN IF EXISTS paid_at,
    DROP COLUMN IF EXISTS remittance_date,
    DROP COLUMN IF EXISTS patient_balance,
    DROP COLUMN IF EXISTS patient_paid,
    DROP COLUMN IF EXISTS insurance_pending,
    DROP COLUMN IF EXISTS insurance_paid,
    DROP COLUMN IF EXISTS payment_status,
    DROP COLUMN IF EXISTS claim_status,
    DROP COLUMN IF EXISTS billed_amount;

NOTIFY pgrst, 'reload schema';

COMMIT;

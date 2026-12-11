-- ==============================================================================
-- MIGRATION: 174_case_billing_payment_sync.sql
-- GOAL: Case Billing Status, Insurance Paid/Pending & Patient Balance Columns
-- SAFE ROLLOUT: Idempotent DDL, staged locally (do not auto-apply to live DB)
-- ==============================================================================

BEGIN;

SET search_path = public, pg_temp;

-- 1. Add billing, remittance, payment, and pre-op clearance columns to public.surgeries
ALTER TABLE public.surgeries
    ADD COLUMN IF NOT EXISTS billed_amount NUMERIC(14,2) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS claim_status VARCHAR(32) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(32) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS insurance_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS insurance_pending NUMERIC(14,2) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS patient_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS patient_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS remittance_date DATE DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS carc_codes TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS statement_date DATE DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS hp_cleared BOOLEAN DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS labs_cleared BOOLEAN DEFAULT NULL;

-- 2. Named deterministic domain & non-negative CHECK constraints (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_billed_amount' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_billed_amount CHECK (billed_amount IS NULL OR billed_amount >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_claim_status' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_claim_status CHECK (
            claim_status IS NULL OR claim_status IN (
                'SCHEDULED', 'READY_TO_BILL', 'ON_HOLD', 'BILLED', 'SUBMITTED',
                'IN_ADJUDICATION', 'PARTIALLY_PAID', 'PAID', 'DENIED', 'APPEALED', 'VOIDED', 'CLOSED'
            )
        );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_payment_status' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_payment_status CHECK (
            payment_status IS NULL OR payment_status IN (
                'UNPAID', 'PENDING_INSURANCE', 'PENDING_PATIENT', 'PARTIAL', 'PAID', 'DENIED', 'WRITEOFF'
            )
        );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_insurance_paid' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_insurance_paid CHECK (insurance_paid >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_insurance_pending' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_insurance_pending CHECK (insurance_pending IS NULL OR insurance_pending >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_patient_paid' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_patient_paid CHECK (patient_paid >= 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_patient_balance' AND conrelid = 'public.surgeries'::regclass) THEN
        ALTER TABLE public.surgeries ADD CONSTRAINT chk_surgeries_patient_balance CHECK (patient_balance >= 0);
    END IF;
END $$;

-- 3. Facility-scoped lookup indexes for billing & payment queues
CREATE INDEX IF NOT EXISTS idx_surgeries_claim_status
    ON public.surgeries (facility_id, claim_status)
    WHERE claim_status IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surgeries_payment_status
    ON public.surgeries (facility_id, payment_status)
    WHERE payment_status IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surgeries_remittance_date
    ON public.surgeries (facility_id, remittance_date DESC)
    WHERE remittance_date IS NOT NULL;

NOTIFY pgrst, 'reload schema';

COMMIT;

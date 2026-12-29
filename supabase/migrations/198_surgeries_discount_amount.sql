-- ==============================================================================
-- Migration: 198_surgeries_discount_amount.sql
-- Purpose: Add dedicated discount_amount column on public.surgeries so patient /
--          self-pay / prompt-pay / courtesy discounts are tracked separately
--          from contractual write_off adjustments (zero double-counting).
-- ==============================================================================

ALTER TABLE public.surgeries
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_surgeries_discount_amount_nonneg'
  ) THEN
    ALTER TABLE public.surgeries
      ADD CONSTRAINT chk_surgeries_discount_amount_nonneg CHECK (discount_amount >= 0);
  END IF;
END $$;

COMMENT ON COLUMN public.surgeries.discount_amount IS
  'Dedicated patient / self-pay / prompt-pay / courtesy discount in USD. Tracked separately from write_off (contractual adjustment / bad debt) to prevent double-counting.';

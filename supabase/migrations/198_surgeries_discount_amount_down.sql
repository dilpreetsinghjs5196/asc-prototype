-- Down migration for 198_surgeries_discount_amount.sql
ALTER TABLE public.surgeries
  DROP CONSTRAINT IF EXISTS chk_surgeries_discount_amount_nonneg;

ALTER TABLE public.surgeries
  DROP COLUMN IF EXISTS discount_amount;

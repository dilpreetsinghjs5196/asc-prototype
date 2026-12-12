-- TEST-HARNESS ONLY. Never deploy.
-- schema_setup.sql does not reproduce legacy columns that exist on the deployed `surgeries`,
-- `patients` and `surgeons` tables (added via dashboard before migrations were tracked).
-- Migrations 002/015/041/050 reference them. Added here so the chain runs end-to-end on a
-- fresh local PostgreSQL. Documented as finding VF-DB-01.
ALTER TABLE public.surgeries
  ADD COLUMN IF NOT EXISTS operating_room_name TEXT,
  ADD COLUMN IF NOT EXISTS cosmetic_anesthesia_fee NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS cosmetic_facility_fee NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS self_pay_anesthesia_fee NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS facility_fee NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS estimated_reimbursement NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS payment_model TEXT,
  ADD COLUMN IF NOT EXISTS case_classification TEXT,
  ADD COLUMN IF NOT EXISTS clinical_notes TEXT,
  ADD COLUMN IF NOT EXISTS tray_cost NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS primary_payer_id UUID;
ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS primary_payer_id UUID,
  ADD COLUMN IF NOT EXISTS insurance_provider TEXT;
ALTER TABLE public.surgeons
  ADD COLUMN IF NOT EXISTS is_cosmetic_surgeon BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS name TEXT;

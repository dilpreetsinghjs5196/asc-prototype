-- ==============================================================================
-- Migration: 170_customer_success_roi_tracking.sql
-- Phase J7: Customer Success and ROI Tracking
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.csr_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  min_adoption_pct NUMERIC(5,2) NOT NULL DEFAULT 80.00,
  min_roi_multiple NUMERIC(6,2) NOT NULL DEFAULT 3.00,
  annual_subscription_usd NUMERIC(12,2) NOT NULL DEFAULT 48000.00,
  require_evidence_attribution BOOLEAN NOT NULL DEFAULT TRUE,
  csr_secret_masked TEXT NOT NULL DEFAULT 'csr_sec_****_4c8b',
  health_status TEXT NOT NULL DEFAULT 'HEALTHY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_csr_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_csr_thresholds CHECK (
    min_adoption_pct >= 20 AND min_adoption_pct <= 100
    AND min_roi_multiple >= 1.0 AND min_roi_multiple <= 50.0
    AND annual_subscription_usd > 0
  )
);

CREATE TABLE IF NOT EXISTS public.csr_domain_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  domain_code TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  total_controls INTEGER NOT NULL DEFAULT 0,
  passing_controls INTEGER NOT NULL DEFAULT 0,
  failing_controls INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'PASS',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_csr_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.csr_controls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  control_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  title TEXT NOT NULL,
  control_status TEXT NOT NULL DEFAULT 'PASS',
  owner_role TEXT NOT NULL,
  evidence_summary TEXT NOT NULL,
  adoption_pct NUMERIC(5,2) NOT NULL DEFAULT 88.00,
  realized_savings_usd NUMERIC(14,2) NOT NULL DEFAULT 240000.00,
  roi_multiple NUMERIC(6,2) NOT NULL DEFAULT 5.00,
  attribution_confidence_pct NUMERIC(5,2) NOT NULL DEFAULT 96.00,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_csr_control_code UNIQUE (facility_id, control_code)
);

CREATE TABLE IF NOT EXISTS public.csr_roi_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  quarter_code TEXT NOT NULL,
  realized_savings_usd NUMERIC(14,2) NOT NULL,
  annual_subscription_usd NUMERIC(12,2) NOT NULL,
  net_benefit_usd NUMERIC(14,2) NOT NULL,
  roi_multiple NUMERIC(6,2) NOT NULL,
  payback_months NUMERIC(5,1) NOT NULL,
  adoption_pct NUMERIC(5,2) NOT NULL,
  health_score NUMERIC(5,2) NOT NULL,
  verified_evidence_count INTEGER NOT NULL DEFAULT 0,
  provenance_seal TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_csr_quarter_code UNIQUE (facility_id, quarter_code)
);

CREATE TABLE IF NOT EXISTS public.csr_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  executed_by TEXT NOT NULL,
  controls_checked INTEGER NOT NULL DEFAULT 0,
  controls_passed INTEGER NOT NULL DEFAULT 0,
  controls_failed INTEGER NOT NULL DEFAULT 0,
  observed_adoption_pct NUMERIC(5,2) NOT NULL DEFAULT 88.00,
  observed_roi_multiple NUMERIC(6,2) NOT NULL DEFAULT 5.00,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  provenance_seal TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_csr_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.csr_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  stage_code TEXT NOT NULL,
  signer_role TEXT NOT NULL,
  signer_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  notes TEXT,
  provenance_seal TEXT,
  signed_at TIMESTAMPTZ,
  CONSTRAINT uq_csr_signoff_stage UNIQUE (facility_id, stage_code)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_csr_controls_facility_domain
  ON public.csr_controls (facility_id, domain_code);
CREATE INDEX IF NOT EXISTS idx_csr_snapshots_facility_quarter
  ON public.csr_roi_snapshots (facility_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_csr_runs_facility_executed
  ON public.csr_execution_runs (facility_id, executed_at DESC);

-- Enable Row-Level Security
ALTER TABLE public.csr_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csr_domain_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csr_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csr_roi_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csr_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csr_signoff_approvals ENABLE ROW LEVEL SECURITY;

-- Tenant Isolation Policies
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'csr_configs',
    'csr_domain_tracks',
    'csr_controls',
    'csr_roi_snapshots',
    'csr_execution_runs',
    'csr_signoff_approvals'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_%I_facility_isolation ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY p_%I_facility_isolation ON public.%I USING (facility_id::text = current_setting(''app.current_facility_id'', true)) WITH CHECK (facility_id::text = current_setting(''app.current_facility_id'', true))',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Telemetry Summary View
CREATE OR REPLACE VIEW public.vw_csr_telemetry AS
SELECT
  c.facility_id,
  c.min_adoption_pct,
  c.min_roi_multiple,
  c.annual_subscription_usd,
  c.require_evidence_attribution,
  c.health_status,
  COUNT(ctrl.id) AS total_controls,
  COUNT(ctrl.id) FILTER (WHERE ctrl.control_status = 'PASS') AS passing_controls,
  COUNT(ctrl.id) FILTER (WHERE ctrl.control_status = 'FAIL') AS failing_controls
FROM public.csr_configs c
LEFT JOIN public.csr_controls ctrl ON ctrl.facility_id = c.facility_id
GROUP BY c.facility_id, c.min_adoption_pct, c.min_roi_multiple,
         c.annual_subscription_usd, c.require_evidence_attribution, c.health_status;

-- Seed Naples Surgery Center (00000000-0000-0000-0000-000000000002)
INSERT INTO public.csr_configs (
  facility_id, min_adoption_pct, min_roi_multiple,
  annual_subscription_usd, require_evidence_attribution,
  csr_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002',
  80.00, 3.00, 48000.00, TRUE, 'csr_sec_****_4c8b', 'HEALTHY'
)
ON CONFLICT (facility_id) DO NOTHING;

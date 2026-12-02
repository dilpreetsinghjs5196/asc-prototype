-- ==============================================================================
-- Migration: 169_change_management.sql
-- Phase J6: Change Management (Change Control, Communication, Training & Release Notes)
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.chm_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  min_notice_hours INTEGER NOT NULL DEFAULT 48,
  min_training_pct NUMERIC(5,2) NOT NULL DEFAULT 95.00,
  require_cab_for_high_risk BOOLEAN NOT NULL DEFAULT TRUE,
  require_release_notes BOOLEAN NOT NULL DEFAULT TRUE,
  require_pir_closure BOOLEAN NOT NULL DEFAULT TRUE,
  chm_secret_masked TEXT NOT NULL DEFAULT 'chm_sec_****_9a2e',
  health_status TEXT NOT NULL DEFAULT 'GOVERNED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_chm_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_chm_thresholds CHECK (
    min_notice_hours >= 1 AND min_notice_hours <= 720
    AND min_training_pct >= 50 AND min_training_pct <= 100
  )
);

CREATE TABLE IF NOT EXISTS public.chm_domain_tracks (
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
  CONSTRAINT uq_chm_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.chm_controls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  control_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  title TEXT NOT NULL,
  control_status TEXT NOT NULL DEFAULT 'PASS',
  owner_role TEXT NOT NULL,
  evidence_summary TEXT NOT NULL,
  notice_hours INTEGER NOT NULL DEFAULT 48,
  training_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  release_notes_verified BOOLEAN NOT NULL DEFAULT TRUE,
  rollback_plan_verified BOOLEAN NOT NULL DEFAULT TRUE,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_chm_control_code UNIQUE (facility_id, control_code)
);

CREATE TABLE IF NOT EXISTS public.chm_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  change_code TEXT NOT NULL,
  title TEXT NOT NULL,
  change_type TEXT NOT NULL DEFAULT 'NORMAL',
  risk_tier TEXT NOT NULL DEFAULT 'MEDIUM',
  release_version TEXT NOT NULL,
  notice_hours INTEGER NOT NULL DEFAULT 48,
  training_completion_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  release_notes_complete BOOLEAN NOT NULL DEFAULT TRUE,
  rollback_verified BOOLEAN NOT NULL DEFAULT TRUE,
  cab_approved BOOLEAN NOT NULL DEFAULT TRUE,
  pir_status TEXT NOT NULL DEFAULT 'CLOSED',
  status TEXT NOT NULL DEFAULT 'RELEASED',
  provenance_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_chm_change_code UNIQUE (facility_id, change_code)
);

CREATE TABLE IF NOT EXISTS public.chm_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  executed_by TEXT NOT NULL,
  controls_checked INTEGER NOT NULL DEFAULT 0,
  controls_passed INTEGER NOT NULL DEFAULT 0,
  controls_failed INTEGER NOT NULL DEFAULT 0,
  min_notice_hours_observed INTEGER NOT NULL DEFAULT 48,
  min_training_pct_observed NUMERIC(5,2) NOT NULL DEFAULT 95.00,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  provenance_seal TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_chm_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.chm_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  stage_code TEXT NOT NULL,
  signer_role TEXT NOT NULL,
  signer_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  notes TEXT,
  provenance_seal TEXT,
  signed_at TIMESTAMPTZ,
  CONSTRAINT uq_chm_signoff_stage UNIQUE (facility_id, stage_code)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_chm_controls_facility_domain
  ON public.chm_controls (facility_id, domain_code);
CREATE INDEX IF NOT EXISTS idx_chm_requests_facility_status
  ON public.chm_change_requests (facility_id, status);
CREATE INDEX IF NOT EXISTS idx_chm_runs_facility_executed
  ON public.chm_execution_runs (facility_id, executed_at DESC);

-- Enable Row-Level Security
ALTER TABLE public.chm_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chm_domain_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chm_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chm_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chm_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chm_signoff_approvals ENABLE ROW LEVEL SECURITY;

-- Tenant Isolation Policies
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'chm_configs',
    'chm_domain_tracks',
    'chm_controls',
    'chm_change_requests',
    'chm_execution_runs',
    'chm_signoff_approvals'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_%I_facility_isolation ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY p_%I_facility_isolation ON public.%I USING (facility_id::text = current_setting(''app.current_facility_id'', true)) WITH CHECK (facility_id::text = current_setting(''app.current_facility_id'', true))',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Telemetry Summary View
CREATE OR REPLACE VIEW public.vw_chm_telemetry AS
SELECT
  c.facility_id,
  c.min_notice_hours,
  c.min_training_pct,
  c.require_cab_for_high_risk,
  c.require_release_notes,
  c.require_pir_closure,
  c.health_status,
  COUNT(ctrl.id) AS total_controls,
  COUNT(ctrl.id) FILTER (WHERE ctrl.control_status = 'PASS') AS passing_controls,
  COUNT(ctrl.id) FILTER (WHERE ctrl.control_status = 'FAIL') AS failing_controls
FROM public.chm_configs c
LEFT JOIN public.chm_controls ctrl ON ctrl.facility_id = c.facility_id
GROUP BY c.facility_id, c.min_notice_hours, c.min_training_pct,
         c.require_cab_for_high_risk, c.require_release_notes,
         c.require_pir_closure, c.health_status;

-- Seed Naples Surgery Center (00000000-0000-0000-0000-000000000002)
INSERT INTO public.chm_configs (
  facility_id, min_notice_hours, min_training_pct,
  require_cab_for_high_risk, require_release_notes, require_pir_closure,
  chm_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002',
  48, 95.00, TRUE, TRUE, TRUE, 'chm_sec_****_9a2e', 'GOVERNED'
)
ON CONFLICT (facility_id) DO NOTHING;

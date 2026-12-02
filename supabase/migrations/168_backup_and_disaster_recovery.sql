-- ==============================================================================
-- Migration: 168_backup_and_disaster_recovery.sql
-- Phase J5: Backup, Recovery, RPO/RTO & Disaster Recovery Testing
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.bdr_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  rpo_target_minutes INTEGER NOT NULL DEFAULT 15,
  rto_target_minutes INTEGER NOT NULL DEFAULT 60,
  backup_retention_days INTEGER NOT NULL DEFAULT 35,
  require_kms_encryption BOOLEAN NOT NULL DEFAULT TRUE,
  require_quarterly_dr_drill BOOLEAN NOT NULL DEFAULT TRUE,
  bdr_secret_masked TEXT NOT NULL DEFAULT 'bdr_sec_****_7f4c',
  health_status TEXT NOT NULL DEFAULT 'RESILIENT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bdr_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_bdr_thresholds CHECK (
    rpo_target_minutes >= 1 AND rpo_target_minutes <= 1440
    AND rto_target_minutes >= rpo_target_minutes AND rto_target_minutes <= 2880
    AND backup_retention_days >= 7 AND backup_retention_days <= 2555
  )
);

CREATE TABLE IF NOT EXISTS public.bdr_domain_tracks (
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
  CONSTRAINT uq_bdr_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.bdr_recovery_controls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  control_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  control_title TEXT NOT NULL,
  recovery_tier TEXT NOT NULL DEFAULT 'TIER1_CRITICAL',
  rpo_measured_min INTEGER NOT NULL DEFAULT 5,
  rto_measured_min INTEGER NOT NULL DEFAULT 22,
  encrypted BOOLEAN NOT NULL DEFAULT TRUE,
  checksum_verified BOOLEAN NOT NULL DEFAULT TRUE,
  control_status TEXT NOT NULL DEFAULT 'PASS',
  evidence_note TEXT NOT NULL,
  sha256_control_seal TEXT NOT NULL,
  last_tested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bdr_control_code UNIQUE (facility_id, control_code)
);

CREATE TABLE IF NOT EXISTS public.bdr_drill_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  drill_code TEXT NOT NULL,
  control_code TEXT NOT NULL,
  drill_type TEXT NOT NULL,
  rpo_achieved_min INTEGER NOT NULL DEFAULT 5,
  rto_achieved_min INTEGER NOT NULL DEFAULT 22,
  drill_status TEXT NOT NULL DEFAULT 'PASSED',
  summary TEXT NOT NULL,
  executed_by TEXT NOT NULL,
  sha256_drill_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bdr_drill_code UNIQUE (facility_id, drill_code)
);

CREATE TABLE IF NOT EXISTS public.bdr_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  controls_checked INTEGER NOT NULL DEFAULT 0,
  controls_passed INTEGER NOT NULL DEFAULT 0,
  controls_failed INTEGER NOT NULL DEFAULT 0,
  max_rpo_min INTEGER NOT NULL DEFAULT 5,
  max_rto_min INTEGER NOT NULL DEFAULT 22,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bdr_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.bdr_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.bdr_execution_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bdr_domains_facility ON public.bdr_domain_tracks(facility_id);
CREATE INDEX IF NOT EXISTS idx_bdr_controls_facility ON public.bdr_recovery_controls(facility_id, domain_code);
CREATE INDEX IF NOT EXISTS idx_bdr_drills_facility ON public.bdr_drill_logs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bdr_runs_facility ON public.bdr_execution_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bdr_signoffs_facility ON public.bdr_signoff_approvals(facility_id, run_id);

ALTER TABLE public.bdr_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bdr_domain_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bdr_recovery_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bdr_drill_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bdr_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bdr_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bdr_configs_tenant_iso ON public.bdr_configs;
CREATE POLICY bdr_configs_tenant_iso ON public.bdr_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS bdr_domains_tenant_iso ON public.bdr_domain_tracks;
CREATE POLICY bdr_domains_tenant_iso ON public.bdr_domain_tracks
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS bdr_controls_tenant_iso ON public.bdr_recovery_controls;
CREATE POLICY bdr_controls_tenant_iso ON public.bdr_recovery_controls
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS bdr_drills_tenant_iso ON public.bdr_drill_logs;
CREATE POLICY bdr_drills_tenant_iso ON public.bdr_drill_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS bdr_runs_tenant_iso ON public.bdr_execution_runs;
CREATE POLICY bdr_runs_tenant_iso ON public.bdr_execution_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS bdr_signoffs_tenant_iso ON public.bdr_signoff_approvals;
CREATE POLICY bdr_signoffs_tenant_iso ON public.bdr_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_bdr_telemetry AS
SELECT
  c.facility_id,
  c.rpo_target_minutes,
  c.rto_target_minutes,
  c.backup_retention_days,
  c.health_status,
  COUNT(DISTINCT dt.domain_code) AS total_domains,
  COUNT(DISTINCT rc.id) AS total_controls,
  COUNT(DISTINCT rc.id) FILTER (WHERE rc.control_status = 'PASS') AS passing_controls,
  COUNT(DISTINCT rc.id) FILTER (WHERE rc.control_status = 'FAIL') AS failing_controls,
  COALESCE(MAX(rc.rpo_measured_min), 0) AS max_rpo_min,
  COALESCE(MAX(rc.rto_measured_min), 0) AS max_rto_min
FROM public.bdr_configs c
LEFT JOIN public.bdr_domain_tracks dt ON dt.facility_id = c.facility_id
LEFT JOIN public.bdr_recovery_controls rc ON rc.facility_id = c.facility_id
GROUP BY c.facility_id, c.rpo_target_minutes, c.rto_target_minutes, c.backup_retention_days, c.health_status;

INSERT INTO public.bdr_configs (
  facility_id, rpo_target_minutes, rto_target_minutes,
  backup_retention_days, require_kms_encryption, require_quarterly_dr_drill, bdr_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 15, 60, 35, TRUE, TRUE, 'bdr_sec_****_7f4c', 'RESILIENT'
) ON CONFLICT (facility_id) DO NOTHING;

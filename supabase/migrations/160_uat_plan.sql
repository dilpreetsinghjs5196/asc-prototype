-- ==============================================================================
-- Migration: 160_uat_plan.sql
-- Phase IA: UAT Plan (Admin, Scheduler, Billing, Coder, Finance, Clinical, Surgeon)
-- Module 18: QA & Production Readiness
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.uat_qa_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  min_persona_coverage_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  max_open_p0_defects INTEGER NOT NULL DEFAULT 0,
  max_open_p1_defects INTEGER NOT NULL DEFAULT 0,
  require_all_7_personas_signed BOOLEAN NOT NULL DEFAULT TRUE,
  uat_secret_masked TEXT NOT NULL DEFAULT 'uat_sec_****_9f4a',
  health_status TEXT NOT NULL DEFAULT 'HEALTHY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_uat_qa_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_uat_qa_thresholds CHECK (
    min_persona_coverage_pct > 0 AND min_persona_coverage_pct <= 100
    AND max_open_p0_defects >= 0
    AND max_open_p1_defects >= 0
  )
);

CREATE TABLE IF NOT EXISTS public.uat_persona_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  persona_code TEXT NOT NULL,
  persona_label TEXT NOT NULL,
  role_owner TEXT NOT NULL,
  total_scenarios INTEGER NOT NULL DEFAULT 0,
  passed_scenarios INTEGER NOT NULL DEFAULT 0,
  failed_scenarios INTEGER NOT NULL DEFAULT 0,
  blocked_scenarios INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'PASS',
  reviewer_email TEXT NOT NULL,
  last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_uat_persona_track UNIQUE (facility_id, persona_code)
);

CREATE TABLE IF NOT EXISTS public.uat_scenarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  scenario_code TEXT NOT NULL,
  persona_code TEXT NOT NULL,
  scenario_title TEXT NOT NULL,
  workflow_module TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  expected_outcome TEXT NOT NULL,
  actual_outcome TEXT NOT NULL,
  scenario_status TEXT NOT NULL DEFAULT 'PASS',
  tester_email TEXT NOT NULL,
  sha256_scenario_seal TEXT NOT NULL,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_uat_scenario_code UNIQUE (facility_id, scenario_code)
);

CREATE TABLE IF NOT EXISTS public.uat_defect_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  defect_code TEXT NOT NULL,
  persona_code TEXT NOT NULL,
  scenario_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P1_HIGH',
  defect_status TEXT NOT NULL DEFAULT 'RESOLVED',
  summary TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  sha256_defect_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_uat_defect_code UNIQUE (facility_id, defect_code)
);

CREATE TABLE IF NOT EXISTS public.uat_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  scenarios_executed INTEGER NOT NULL DEFAULT 0,
  scenarios_passed INTEGER NOT NULL DEFAULT 0,
  scenarios_failed INTEGER NOT NULL DEFAULT 0,
  personas_covered INTEGER NOT NULL DEFAULT 7,
  open_p0_p1_defects INTEGER NOT NULL DEFAULT 0,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_uat_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.uat_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.uat_execution_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_uat_tracks_facility ON public.uat_persona_tracks(facility_id);
CREATE INDEX IF NOT EXISTS idx_uat_scenarios_facility ON public.uat_scenarios(facility_id, persona_code);
CREATE INDEX IF NOT EXISTS idx_uat_defects_facility ON public.uat_defect_logs(facility_id, defect_status);
CREATE INDEX IF NOT EXISTS idx_uat_runs_facility ON public.uat_execution_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_uat_signoffs_facility ON public.uat_signoff_approvals(facility_id, run_id);

ALTER TABLE public.uat_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uat_persona_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uat_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uat_defect_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uat_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uat_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS uat_configs_tenant_iso ON public.uat_qa_configs;
CREATE POLICY uat_configs_tenant_iso ON public.uat_qa_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS uat_tracks_tenant_iso ON public.uat_persona_tracks;
CREATE POLICY uat_tracks_tenant_iso ON public.uat_persona_tracks
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS uat_scenarios_tenant_iso ON public.uat_scenarios;
CREATE POLICY uat_scenarios_tenant_iso ON public.uat_scenarios
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS uat_defects_tenant_iso ON public.uat_defect_logs;
CREATE POLICY uat_defects_tenant_iso ON public.uat_defect_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS uat_runs_tenant_iso ON public.uat_execution_runs;
CREATE POLICY uat_runs_tenant_iso ON public.uat_execution_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS uat_signoffs_tenant_iso ON public.uat_signoff_approvals;
CREATE POLICY uat_signoffs_tenant_iso ON public.uat_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_uat_qa_telemetry AS
SELECT
  c.facility_id,
  c.min_persona_coverage_pct,
  c.max_open_p0_defects,
  c.max_open_p1_defects,
  c.health_status,
  COUNT(DISTINCT t.persona_code) AS total_personas,
  COUNT(DISTINCT s.id) AS total_scenarios,
  COUNT(DISTINCT s.id) FILTER (WHERE s.scenario_status = 'PASS') AS passed_scenarios,
  COUNT(DISTINCT s.id) FILTER (WHERE s.scenario_status IN ('FAIL', 'BLOCKED')) AS failed_scenarios,
  COUNT(DISTINCT d.id) FILTER (WHERE d.defect_status = 'OPEN' AND d.severity IN ('P0_CRITICAL', 'P1_HIGH')) AS open_p0_p1_defects
FROM public.uat_qa_configs c
LEFT JOIN public.uat_persona_tracks t ON t.facility_id = c.facility_id
LEFT JOIN public.uat_scenarios s ON s.facility_id = c.facility_id
LEFT JOIN public.uat_defect_logs d ON d.facility_id = c.facility_id
GROUP BY c.facility_id, c.min_persona_coverage_pct, c.max_open_p0_defects, c.max_open_p1_defects, c.health_status;

-- Seed Naples Surgery Center (00000000-0000-0000-0000-000000000002)
INSERT INTO public.uat_qa_configs (
  facility_id, min_persona_coverage_pct, max_open_p0_defects, max_open_p1_defects,
  require_all_7_personas_signed, uat_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 100.00, 0, 0, TRUE, 'uat_sec_****_9f4a', 'HEALTHY'
) ON CONFLICT (facility_id) DO NOTHING;

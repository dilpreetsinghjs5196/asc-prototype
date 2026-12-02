-- ==============================================================================
-- Migration: 162_release_checklist.sql
-- Phase IC: Production Release Checklist & Go-Live Gating Criteria
-- Module 18: QA & Production Readiness
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.rel_qa_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  require_zero_p0_p1 BOOLEAN NOT NULL DEFAULT TRUE,
  require_all_phase18_gates BOOLEAN NOT NULL DEFAULT TRUE,
  rollback_window_minutes INTEGER NOT NULL DEFAULT 15,
  min_test_pass_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  rel_secret_masked TEXT NOT NULL DEFAULT 'rel_sec_****_8a1d',
  health_status TEXT NOT NULL DEFAULT 'READY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_rel_qa_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_rel_qa_thresholds CHECK (
    rollback_window_minutes >= 5 AND rollback_window_minutes <= 120
    AND min_test_pass_rate_pct > 0 AND min_test_pass_rate_pct <= 100
  )
);

CREATE TABLE IF NOT EXISTS public.rel_gate_domains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  domain_code TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  total_items INTEGER NOT NULL DEFAULT 0,
  passed_items INTEGER NOT NULL DEFAULT 0,
  failed_items INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'PASS',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_rel_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.rel_checklist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  item_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  item_title TEXT NOT NULL,
  upstream_phase TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  acceptance_criterion TEXT NOT NULL,
  verification_evidence TEXT NOT NULL,
  item_status TEXT NOT NULL DEFAULT 'PASS',
  sha256_item_seal TEXT NOT NULL,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_rel_item_code UNIQUE (facility_id, item_code)
);

CREATE TABLE IF NOT EXISTS public.rel_blocker_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  blocker_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  item_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  blocker_status TEXT NOT NULL DEFAULT 'RESOLVED',
  summary TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  sha256_blocker_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_rel_blocker_code UNIQUE (facility_id, blocker_code)
);

CREATE TABLE IF NOT EXISTS public.rel_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  release_version TEXT NOT NULL DEFAULT 'v1.18.0-rc1',
  items_checked INTEGER NOT NULL DEFAULT 0,
  items_passed INTEGER NOT NULL DEFAULT 0,
  items_failed INTEGER NOT NULL DEFAULT 0,
  open_p0_p1_blockers INTEGER NOT NULL DEFAULT 0,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_rel_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.rel_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.rel_execution_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rel_domains_facility ON public.rel_gate_domains(facility_id);
CREATE INDEX IF NOT EXISTS idx_rel_items_facility ON public.rel_checklist_items(facility_id, domain_code);
CREATE INDEX IF NOT EXISTS idx_rel_blockers_facility ON public.rel_blocker_logs(facility_id, blocker_status);
CREATE INDEX IF NOT EXISTS idx_rel_runs_facility ON public.rel_execution_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rel_signoffs_facility ON public.rel_signoff_approvals(facility_id, run_id);

ALTER TABLE public.rel_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rel_gate_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rel_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rel_blocker_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rel_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rel_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rel_configs_tenant_iso ON public.rel_qa_configs;
CREATE POLICY rel_configs_tenant_iso ON public.rel_qa_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS rel_domains_tenant_iso ON public.rel_gate_domains;
CREATE POLICY rel_domains_tenant_iso ON public.rel_gate_domains
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS rel_items_tenant_iso ON public.rel_checklist_items;
CREATE POLICY rel_items_tenant_iso ON public.rel_checklist_items
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS rel_blockers_tenant_iso ON public.rel_blocker_logs;
CREATE POLICY rel_blockers_tenant_iso ON public.rel_blocker_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS rel_runs_tenant_iso ON public.rel_execution_runs;
CREATE POLICY rel_runs_tenant_iso ON public.rel_execution_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS rel_signoffs_tenant_iso ON public.rel_signoff_approvals;
CREATE POLICY rel_signoffs_tenant_iso ON public.rel_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_rel_qa_telemetry AS
SELECT
  c.facility_id,
  c.rollback_window_minutes,
  c.min_test_pass_rate_pct,
  c.health_status,
  COUNT(DISTINCT gd.domain_code) AS total_domains,
  COUNT(DISTINCT ci.id) AS total_items,
  COUNT(DISTINCT ci.id) FILTER (WHERE ci.item_status = 'PASS') AS passed_items,
  COUNT(DISTINCT ci.id) FILTER (WHERE ci.item_status = 'FAIL') AS failed_items,
  COUNT(DISTINCT bl.id) FILTER (WHERE bl.blocker_status = 'OPEN' AND bl.severity IN ('P0_CRITICAL', 'P1_HIGH')) AS open_p0_p1_blockers
FROM public.rel_qa_configs c
LEFT JOIN public.rel_gate_domains gd ON gd.facility_id = c.facility_id
LEFT JOIN public.rel_checklist_items ci ON ci.facility_id = c.facility_id
LEFT JOIN public.rel_blocker_logs bl ON bl.facility_id = c.facility_id
GROUP BY c.facility_id, c.rollback_window_minutes, c.min_test_pass_rate_pct, c.health_status;

INSERT INTO public.rel_qa_configs (
  facility_id, require_zero_p0_p1, require_all_phase18_gates,
  rollback_window_minutes, min_test_pass_rate_pct, rel_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', TRUE, TRUE, 15, 100.00, 'rel_sec_****_8a1d', 'READY'
) ON CONFLICT (facility_id) DO NOTHING;

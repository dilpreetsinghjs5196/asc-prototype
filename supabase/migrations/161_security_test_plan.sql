-- ==============================================================================
-- Migration: 161_security_test_plan.sql
-- Phase IB: Security Test Plan (SAST, DAST, SCA, Pentest & Remediation SLA)
-- Module 18: QA & Production Readiness
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.sec_qa_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  max_critical_vulns INTEGER NOT NULL DEFAULT 0,
  max_high_vulns INTEGER NOT NULL DEFAULT 0,
  critical_remediation_sla_hours INTEGER NOT NULL DEFAULT 24,
  high_remediation_sla_hours INTEGER NOT NULL DEFAULT 72,
  require_pentest_signoff BOOLEAN NOT NULL DEFAULT TRUE,
  sec_secret_masked TEXT NOT NULL DEFAULT 'sec_sec_****_7c3e',
  health_status TEXT NOT NULL DEFAULT 'HEALTHY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sec_qa_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_sec_qa_thresholds CHECK (
    max_critical_vulns >= 0
    AND max_high_vulns >= 0
    AND critical_remediation_sla_hours >= 1
    AND high_remediation_sla_hours >= critical_remediation_sla_hours
  )
);

CREATE TABLE IF NOT EXISTS public.sec_test_suites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  suite_code TEXT NOT NULL,
  suite_name TEXT NOT NULL,
  security_domain TEXT NOT NULL,
  total_cases INTEGER NOT NULL DEFAULT 0,
  passed_cases INTEGER NOT NULL DEFAULT 0,
  failed_cases INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'PASS',
  last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sec_suite_code UNIQUE (facility_id, suite_code)
);

CREATE TABLE IF NOT EXISTS public.sec_test_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  case_code TEXT NOT NULL,
  suite_code TEXT NOT NULL,
  case_title TEXT NOT NULL,
  owasp_category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  expected_control TEXT NOT NULL,
  observed_result TEXT NOT NULL,
  case_status TEXT NOT NULL DEFAULT 'PASS',
  sha256_case_seal TEXT NOT NULL,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sec_case_code UNIQUE (facility_id, case_code)
);

CREATE TABLE IF NOT EXISTS public.sec_vulnerability_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  finding_code TEXT NOT NULL,
  suite_code TEXT NOT NULL,
  case_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P1_HIGH',
  cvss_score NUMERIC(3,1) NOT NULL DEFAULT 7.5,
  remediation_status TEXT NOT NULL DEFAULT 'REMEDIATED',
  sla_hours_elapsed INTEGER NOT NULL DEFAULT 4,
  summary TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  sha256_finding_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  remediated_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_sec_finding_code UNIQUE (facility_id, finding_code)
);

CREATE TABLE IF NOT EXISTS public.sec_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  cases_executed INTEGER NOT NULL DEFAULT 0,
  cases_passed INTEGER NOT NULL DEFAULT 0,
  cases_failed INTEGER NOT NULL DEFAULT 0,
  open_critical_high INTEGER NOT NULL DEFAULT 0,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sec_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.sec_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.sec_execution_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sec_suites_facility ON public.sec_test_suites(facility_id);
CREATE INDEX IF NOT EXISTS idx_sec_cases_facility ON public.sec_test_cases(facility_id, suite_code);
CREATE INDEX IF NOT EXISTS idx_sec_findings_facility ON public.sec_vulnerability_findings(facility_id, remediation_status);
CREATE INDEX IF NOT EXISTS idx_sec_runs_facility ON public.sec_execution_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sec_signoffs_facility ON public.sec_signoff_approvals(facility_id, run_id);

ALTER TABLE public.sec_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sec_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sec_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sec_vulnerability_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sec_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sec_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sec_configs_tenant_iso ON public.sec_qa_configs;
CREATE POLICY sec_configs_tenant_iso ON public.sec_qa_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sec_suites_tenant_iso ON public.sec_test_suites;
CREATE POLICY sec_suites_tenant_iso ON public.sec_test_suites
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sec_cases_tenant_iso ON public.sec_test_cases;
CREATE POLICY sec_cases_tenant_iso ON public.sec_test_cases
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sec_findings_tenant_iso ON public.sec_vulnerability_findings;
CREATE POLICY sec_findings_tenant_iso ON public.sec_vulnerability_findings
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sec_runs_tenant_iso ON public.sec_execution_runs;
CREATE POLICY sec_runs_tenant_iso ON public.sec_execution_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sec_signoffs_tenant_iso ON public.sec_signoff_approvals;
CREATE POLICY sec_signoffs_tenant_iso ON public.sec_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_sec_qa_telemetry AS
SELECT
  c.facility_id,
  c.max_critical_vulns,
  c.max_high_vulns,
  c.critical_remediation_sla_hours,
  c.high_remediation_sla_hours,
  c.health_status,
  COUNT(DISTINCT st.suite_code) AS total_suites,
  COUNT(DISTINCT tc.id) AS total_cases,
  COUNT(DISTINCT tc.id) FILTER (WHERE tc.case_status = 'PASS') AS passed_cases,
  COUNT(DISTINCT tc.id) FILTER (WHERE tc.case_status = 'FAIL') AS failed_cases,
  COUNT(DISTINCT vf.id) FILTER (WHERE vf.remediation_status = 'OPEN' AND vf.severity IN ('P0_CRITICAL', 'P1_HIGH')) AS open_critical_high
FROM public.sec_qa_configs c
LEFT JOIN public.sec_test_suites st ON st.facility_id = c.facility_id
LEFT JOIN public.sec_test_cases tc ON tc.facility_id = c.facility_id
LEFT JOIN public.sec_vulnerability_findings vf ON vf.facility_id = c.facility_id
GROUP BY c.facility_id, c.max_critical_vulns, c.max_high_vulns, c.critical_remediation_sla_hours, c.high_remediation_sla_hours, c.health_status;

INSERT INTO public.sec_qa_configs (
  facility_id, max_critical_vulns, max_high_vulns,
  critical_remediation_sla_hours, high_remediation_sla_hours,
  require_pentest_signoff, sec_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 0, 0, 24, 72, TRUE, 'sec_sec_****_7c3e', 'HEALTHY'
) ON CONFLICT (facility_id) DO NOTHING;

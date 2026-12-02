-- ==============================================================================
-- Migration: 166_user_and_role_setup.sql
-- Phase J3: User Invitation, Role Assignment & Access-Review Process
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.urs_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  invite_expiry_hours INTEGER NOT NULL DEFAULT 48,
  require_mfa_all_roles BOOLEAN NOT NULL DEFAULT TRUE,
  access_review_cadence_days INTEGER NOT NULL DEFAULT 90,
  stale_account_days INTEGER NOT NULL DEFAULT 30,
  enforce_sod_rules BOOLEAN NOT NULL DEFAULT TRUE,
  urs_secret_masked TEXT NOT NULL DEFAULT 'urs_sec_****_5c2a',
  health_status TEXT NOT NULL DEFAULT 'COMPLIANT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_urs_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_urs_thresholds CHECK (
    invite_expiry_hours >= 1 AND invite_expiry_hours <= 168
    AND access_review_cadence_days >= 30 AND access_review_cadence_days <= 365
    AND stale_account_days >= 7 AND stale_account_days <= 180
  )
);

CREATE TABLE IF NOT EXISTS public.urs_domain_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  domain_code TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  total_controls INTEGER NOT NULL DEFAULT 0,
  compliant_controls INTEGER NOT NULL DEFAULT 0,
  violation_controls INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'COMPLIANT',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_urs_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.urs_user_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  assignment_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  user_email TEXT NOT NULL,
  assigned_role TEXT NOT NULL,
  invite_status TEXT NOT NULL DEFAULT 'ACCEPTED',
  mfa_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_days_ago INTEGER NOT NULL DEFAULT 2,
  sod_conflict BOOLEAN NOT NULL DEFAULT FALSE,
  review_status TEXT NOT NULL DEFAULT 'CERTIFIED',
  sha256_assignment_seal TEXT NOT NULL,
  last_reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_urs_assignment_code UNIQUE (facility_id, assignment_code)
);

CREATE TABLE IF NOT EXISTS public.urs_access_review_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  event_code TEXT NOT NULL,
  assignment_code TEXT NOT NULL,
  action_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P1_HIGH',
  event_status TEXT NOT NULL DEFAULT 'RESOLVED',
  summary TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  sha256_event_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_urs_event_code UNIQUE (facility_id, event_code)
);

CREATE TABLE IF NOT EXISTS public.urs_review_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  users_reviewed INTEGER NOT NULL DEFAULT 0,
  users_certified INTEGER NOT NULL DEFAULT 0,
  users_flagged INTEGER NOT NULL DEFAULT 0,
  mfa_compliance_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_urs_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.urs_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.urs_review_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_urs_domains_facility ON public.urs_domain_tracks(facility_id);
CREATE INDEX IF NOT EXISTS idx_urs_assignments_facility ON public.urs_user_assignments(facility_id, assigned_role);
CREATE INDEX IF NOT EXISTS idx_urs_logs_facility ON public.urs_access_review_logs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_urs_runs_facility ON public.urs_review_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_urs_signoffs_facility ON public.urs_signoff_approvals(facility_id, run_id);

ALTER TABLE public.urs_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.urs_domain_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.urs_user_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.urs_access_review_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.urs_review_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.urs_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS urs_configs_tenant_iso ON public.urs_configs;
CREATE POLICY urs_configs_tenant_iso ON public.urs_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS urs_domains_tenant_iso ON public.urs_domain_tracks;
CREATE POLICY urs_domains_tenant_iso ON public.urs_domain_tracks
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS urs_assignments_tenant_iso ON public.urs_user_assignments;
CREATE POLICY urs_assignments_tenant_iso ON public.urs_user_assignments
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS urs_logs_tenant_iso ON public.urs_access_review_logs;
CREATE POLICY urs_logs_tenant_iso ON public.urs_access_review_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS urs_runs_tenant_iso ON public.urs_review_runs;
CREATE POLICY urs_runs_tenant_iso ON public.urs_review_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS urs_signoffs_tenant_iso ON public.urs_signoff_approvals;
CREATE POLICY urs_signoffs_tenant_iso ON public.urs_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_urs_telemetry AS
SELECT
  c.facility_id,
  c.invite_expiry_hours,
  c.require_mfa_all_roles,
  c.access_review_cadence_days,
  c.health_status,
  COUNT(DISTINCT dt.domain_code) AS total_domains,
  COUNT(DISTINCT ua.id) AS total_users,
  COUNT(DISTINCT ua.id) FILTER (WHERE ua.review_status = 'CERTIFIED') AS certified_users,
  COUNT(DISTINCT ua.id) FILTER (WHERE ua.review_status = 'FLAGGED') AS flagged_users,
  COUNT(DISTINCT ua.id) FILTER (WHERE ua.mfa_enabled = TRUE) AS mfa_enabled_users
FROM public.urs_configs c
LEFT JOIN public.urs_domain_tracks dt ON dt.facility_id = c.facility_id
LEFT JOIN public.urs_user_assignments ua ON ua.facility_id = c.facility_id
GROUP BY c.facility_id, c.invite_expiry_hours, c.require_mfa_all_roles, c.access_review_cadence_days, c.health_status;

INSERT INTO public.urs_configs (
  facility_id, invite_expiry_hours, require_mfa_all_roles,
  access_review_cadence_days, stale_account_days, enforce_sod_rules, urs_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 48, TRUE, 90, 30, TRUE, 'urs_sec_****_5c2a', 'COMPLIANT'
) ON CONFLICT (facility_id) DO NOTHING;

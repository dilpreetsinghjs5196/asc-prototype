-- ==============================================================================
-- Migration: 164_facility_configuration.sql
-- Phase J1: Facility Configuration (Settings, Financial Assumptions, ORs, Users, Payers, Vendors)
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.fcfg_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  facility_name TEXT NOT NULL DEFAULT 'Naples Surgery Center',
  npi_number TEXT NOT NULL DEFAULT '1234567893',
  ccn_number TEXT NOT NULL DEFAULT '10C0001001',
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  or_overhead_per_min_usd NUMERIC(8,2) NOT NULL DEFAULT 28.50,
  labor_burden_pct NUMERIC(5,2) NOT NULL DEFAULT 24.00,
  target_net_margin_pct NUMERIC(5,2) NOT NULL DEFAULT 22.00,
  target_dso_days INTEGER NOT NULL DEFAULT 32,
  default_turnover_min INTEGER NOT NULL DEFAULT 15,
  active_or_count INTEGER NOT NULL DEFAULT 4,
  fcfg_secret_masked TEXT NOT NULL DEFAULT 'fcfg_sec_****_6e9c',
  health_status TEXT NOT NULL DEFAULT 'VALIDATED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fcfg_profiles_facility UNIQUE (facility_id),
  CONSTRAINT chk_fcfg_bounds CHECK (
    or_overhead_per_min_usd > 0
    AND labor_burden_pct >= 0 AND labor_burden_pct <= 100
    AND target_net_margin_pct >= 0 AND target_net_margin_pct <= 100
    AND target_dso_days >= 1 AND target_dso_days <= 180
    AND default_turnover_min >= 5 AND default_turnover_min <= 120
    AND active_or_count >= 1
  )
);

CREATE TABLE IF NOT EXISTS public.fcfg_domain_audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  domain_code TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  total_items INTEGER NOT NULL DEFAULT 0,
  valid_items INTEGER NOT NULL DEFAULT 0,
  invalid_items INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'VALID',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fcfg_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.fcfg_config_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  item_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  item_title TEXT NOT NULL,
  config_scope TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  configured_value TEXT NOT NULL,
  validation_rule TEXT NOT NULL,
  item_status TEXT NOT NULL DEFAULT 'VALID',
  sha256_item_seal TEXT NOT NULL,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fcfg_item_code UNIQUE (facility_id, item_code)
);

CREATE TABLE IF NOT EXISTS public.fcfg_change_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  change_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  item_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P1_HIGH',
  change_status TEXT NOT NULL DEFAULT 'APPLIED',
  before_value TEXT NOT NULL,
  after_value TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  sha256_change_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fcfg_change_code UNIQUE (facility_id, change_code)
);

CREATE TABLE IF NOT EXISTS public.fcfg_validation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  items_checked INTEGER NOT NULL DEFAULT 0,
  items_valid INTEGER NOT NULL DEFAULT 0,
  items_invalid INTEGER NOT NULL DEFAULT 0,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fcfg_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.fcfg_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.fcfg_validation_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fcfg_domains_facility ON public.fcfg_domain_audits(facility_id);
CREATE INDEX IF NOT EXISTS idx_fcfg_items_facility ON public.fcfg_config_items(facility_id, domain_code);
CREATE INDEX IF NOT EXISTS idx_fcfg_changes_facility ON public.fcfg_change_logs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fcfg_runs_facility ON public.fcfg_validation_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fcfg_signoffs_facility ON public.fcfg_signoff_approvals(facility_id, run_id);

ALTER TABLE public.fcfg_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fcfg_domain_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fcfg_config_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fcfg_change_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fcfg_validation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fcfg_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fcfg_profiles_tenant_iso ON public.fcfg_profiles;
CREATE POLICY fcfg_profiles_tenant_iso ON public.fcfg_profiles
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS fcfg_domains_tenant_iso ON public.fcfg_domain_audits;
CREATE POLICY fcfg_domains_tenant_iso ON public.fcfg_domain_audits
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS fcfg_items_tenant_iso ON public.fcfg_config_items;
CREATE POLICY fcfg_items_tenant_iso ON public.fcfg_config_items
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS fcfg_changes_tenant_iso ON public.fcfg_change_logs;
CREATE POLICY fcfg_changes_tenant_iso ON public.fcfg_change_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS fcfg_runs_tenant_iso ON public.fcfg_validation_runs;
CREATE POLICY fcfg_runs_tenant_iso ON public.fcfg_validation_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS fcfg_signoffs_tenant_iso ON public.fcfg_signoff_approvals;
CREATE POLICY fcfg_signoffs_tenant_iso ON public.fcfg_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_fcfg_telemetry AS
SELECT
  p.facility_id,
  p.facility_name,
  p.or_overhead_per_min_usd,
  p.labor_burden_pct,
  p.target_net_margin_pct,
  p.default_turnover_min,
  p.active_or_count,
  p.health_status,
  COUNT(DISTINCT da.domain_code) AS total_domains,
  COUNT(DISTINCT ci.id) AS total_items,
  COUNT(DISTINCT ci.id) FILTER (WHERE ci.item_status = 'VALID') AS valid_items,
  COUNT(DISTINCT ci.id) FILTER (WHERE ci.item_status = 'INVALID') AS invalid_items
FROM public.fcfg_profiles p
LEFT JOIN public.fcfg_domain_audits da ON da.facility_id = p.facility_id
LEFT JOIN public.fcfg_config_items ci ON ci.facility_id = p.facility_id
GROUP BY p.facility_id, p.facility_name, p.or_overhead_per_min_usd, p.labor_burden_pct,
         p.target_net_margin_pct, p.default_turnover_min, p.active_or_count, p.health_status;

INSERT INTO public.fcfg_profiles (
  facility_id, facility_name, npi_number, ccn_number, timezone,
  or_overhead_per_min_usd, labor_burden_pct, target_net_margin_pct,
  target_dso_days, default_turnover_min, active_or_count, fcfg_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 'Naples Surgery Center', '1234567893', '10C0001001',
  'America/New_York', 28.50, 24.00, 22.00, 32, 15, 4, 'fcfg_sec_****_6e9c', 'VALIDATED'
) ON CONFLICT (facility_id) DO NOTHING;

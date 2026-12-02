-- ==============================================================================
-- Migration: 165_data_migration_checklist.sql
-- Phase J2: Data Migration & Reconciliation Checklist
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.dmig_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  max_financial_variance_usd NUMERIC(10,2) NOT NULL DEFAULT 0.01,
  max_row_count_variance INTEGER NOT NULL DEFAULT 0,
  min_match_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 99.50,
  require_dual_reconciliation BOOLEAN NOT NULL DEFAULT TRUE,
  dmig_secret_masked TEXT NOT NULL DEFAULT 'dmig_sec_****_3b7f',
  health_status TEXT NOT NULL DEFAULT 'RECONCILED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dmig_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_dmig_thresholds CHECK (
    max_financial_variance_usd >= 0
    AND max_row_count_variance >= 0
    AND min_match_rate_pct > 0 AND min_match_rate_pct <= 100
  )
);

CREATE TABLE IF NOT EXISTS public.dmig_domain_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  domain_code TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  source_system TEXT NOT NULL,
  total_items INTEGER NOT NULL DEFAULT 0,
  reconciled_items INTEGER NOT NULL DEFAULT 0,
  failed_items INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'RECONCILED',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dmig_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.dmig_checklist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  item_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  item_title TEXT NOT NULL,
  entity_scope TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  source_count INTEGER NOT NULL DEFAULT 0,
  target_count INTEGER NOT NULL DEFAULT 0,
  financial_variance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  reconciliation_rule TEXT NOT NULL,
  item_status TEXT NOT NULL DEFAULT 'PASS',
  sha256_item_seal TEXT NOT NULL,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dmig_item_code UNIQUE (facility_id, item_code)
);

CREATE TABLE IF NOT EXISTS public.dmig_exception_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  exception_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  item_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  exception_status TEXT NOT NULL DEFAULT 'RESOLVED',
  variance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  summary TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  sha256_exception_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_dmig_exception_code UNIQUE (facility_id, exception_code)
);

CREATE TABLE IF NOT EXISTS public.dmig_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  total_source_rows INTEGER NOT NULL DEFAULT 0,
  total_target_rows INTEGER NOT NULL DEFAULT 0,
  net_variance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  items_checked INTEGER NOT NULL DEFAULT 0,
  items_passed INTEGER NOT NULL DEFAULT 0,
  items_failed INTEGER NOT NULL DEFAULT 0,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dmig_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.dmig_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.dmig_execution_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dmig_domains_facility ON public.dmig_domain_tracks(facility_id);
CREATE INDEX IF NOT EXISTS idx_dmig_items_facility ON public.dmig_checklist_items(facility_id, domain_code);
CREATE INDEX IF NOT EXISTS idx_dmig_exceptions_facility ON public.dmig_exception_logs(facility_id, exception_status);
CREATE INDEX IF NOT EXISTS idx_dmig_runs_facility ON public.dmig_execution_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dmig_signoffs_facility ON public.dmig_signoff_approvals(facility_id, run_id);

ALTER TABLE public.dmig_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dmig_domain_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dmig_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dmig_exception_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dmig_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dmig_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dmig_configs_tenant_iso ON public.dmig_configs;
CREATE POLICY dmig_configs_tenant_iso ON public.dmig_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS dmig_domains_tenant_iso ON public.dmig_domain_tracks;
CREATE POLICY dmig_domains_tenant_iso ON public.dmig_domain_tracks
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS dmig_items_tenant_iso ON public.dmig_checklist_items;
CREATE POLICY dmig_items_tenant_iso ON public.dmig_checklist_items
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS dmig_exceptions_tenant_iso ON public.dmig_exception_logs;
CREATE POLICY dmig_exceptions_tenant_iso ON public.dmig_exception_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS dmig_runs_tenant_iso ON public.dmig_execution_runs;
CREATE POLICY dmig_runs_tenant_iso ON public.dmig_execution_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS dmig_signoffs_tenant_iso ON public.dmig_signoff_approvals;
CREATE POLICY dmig_signoffs_tenant_iso ON public.dmig_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_dmig_telemetry AS
SELECT
  c.facility_id,
  c.max_financial_variance_usd,
  c.max_row_count_variance,
  c.min_match_rate_pct,
  c.health_status,
  COUNT(DISTINCT dt.domain_code) AS total_domains,
  COUNT(DISTINCT ci.id) AS total_items,
  COUNT(DISTINCT ci.id) FILTER (WHERE ci.item_status = 'PASS') AS passed_items,
  COUNT(DISTINCT ci.id) FILTER (WHERE ci.item_status = 'FAIL') AS failed_items,
  COALESCE(SUM(ci.source_count), 0) AS total_source_rows,
  COALESCE(SUM(ci.target_count), 0) AS total_target_rows,
  COALESCE(SUM(ABS(ci.financial_variance_usd)), 0.00) AS total_abs_variance_usd
FROM public.dmig_configs c
LEFT JOIN public.dmig_domain_tracks dt ON dt.facility_id = c.facility_id
LEFT JOIN public.dmig_checklist_items ci ON ci.facility_id = c.facility_id
GROUP BY c.facility_id, c.max_financial_variance_usd, c.max_row_count_variance, c.min_match_rate_pct, c.health_status;

INSERT INTO public.dmig_configs (
  facility_id, max_financial_variance_usd, max_row_count_variance,
  min_match_rate_pct, require_dual_reconciliation, dmig_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 0.01, 0, 99.50, TRUE, 'dmig_sec_****_3b7f', 'RECONCILED'
) ON CONFLICT (facility_id) DO NOTHING;

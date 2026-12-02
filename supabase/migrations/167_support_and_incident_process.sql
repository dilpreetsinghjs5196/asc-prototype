-- ==============================================================================
-- Migration: 167_support_and_incident_process.sql
-- Phase J4: Support Triage, Severity, Escalation & Incident Process
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.sup_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  sev1_response_sla_min INTEGER NOT NULL DEFAULT 15,
  sev2_response_sla_min INTEGER NOT NULL DEFAULT 60,
  sev1_resolve_sla_hours INTEGER NOT NULL DEFAULT 4,
  require_rca_for_sev1_sev2 BOOLEAN NOT NULL DEFAULT TRUE,
  max_open_sev1_sev2 INTEGER NOT NULL DEFAULT 0,
  sup_secret_masked TEXT NOT NULL DEFAULT 'sup_sec_****_9d1e',
  health_status TEXT NOT NULL DEFAULT 'NOMINAL',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sup_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_sup_thresholds CHECK (
    sev1_response_sla_min >= 5 AND sev1_response_sla_min <= 120
    AND sev2_response_sla_min >= sev1_response_sla_min
    AND sev1_resolve_sla_hours >= 1 AND sev1_resolve_sla_hours <= 48
    AND max_open_sev1_sev2 >= 0
  )
);

CREATE TABLE IF NOT EXISTS public.sup_domain_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  domain_code TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  total_tickets INTEGER NOT NULL DEFAULT 0,
  closed_tickets INTEGER NOT NULL DEFAULT 0,
  open_sev1_sev2 INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'NOMINAL',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sup_domain_code UNIQUE (facility_id, domain_code)
);

CREATE TABLE IF NOT EXISTS public.sup_incident_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  ticket_code TEXT NOT NULL,
  domain_code TEXT NOT NULL,
  ticket_title TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'SEV2_HIGH',
  escalation_tier TEXT NOT NULL DEFAULT 'L2_APP_OPS',
  response_min INTEGER NOT NULL DEFAULT 10,
  rca_completed BOOLEAN NOT NULL DEFAULT TRUE,
  ticket_status TEXT NOT NULL DEFAULT 'CLOSED',
  reporter_email TEXT NOT NULL,
  sha256_ticket_seal TEXT NOT NULL,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sup_ticket_code UNIQUE (facility_id, ticket_code)
);

CREATE TABLE IF NOT EXISTS public.sup_escalation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  event_code TEXT NOT NULL,
  ticket_code TEXT NOT NULL,
  action_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'SEV2_HIGH',
  event_status TEXT NOT NULL DEFAULT 'RESOLVED',
  summary TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  sha256_event_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sup_event_code UNIQUE (facility_id, event_code)
);

CREATE TABLE IF NOT EXISTS public.sup_sla_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  tickets_audited INTEGER NOT NULL DEFAULT 0,
  tickets_within_sla INTEGER NOT NULL DEFAULT 0,
  open_sev1_sev2 INTEGER NOT NULL DEFAULT 0,
  sla_compliance_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sup_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.sup_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.sup_sla_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sup_domains_facility ON public.sup_domain_tracks(facility_id);
CREATE INDEX IF NOT EXISTS idx_sup_tickets_facility ON public.sup_incident_tickets(facility_id, severity);
CREATE INDEX IF NOT EXISTS idx_sup_logs_facility ON public.sup_escalation_logs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sup_runs_facility ON public.sup_sla_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sup_signoffs_facility ON public.sup_signoff_approvals(facility_id, run_id);

ALTER TABLE public.sup_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sup_domain_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sup_incident_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sup_escalation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sup_sla_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sup_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sup_configs_tenant_iso ON public.sup_configs;
CREATE POLICY sup_configs_tenant_iso ON public.sup_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sup_domains_tenant_iso ON public.sup_domain_tracks;
CREATE POLICY sup_domains_tenant_iso ON public.sup_domain_tracks
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sup_tickets_tenant_iso ON public.sup_incident_tickets;
CREATE POLICY sup_tickets_tenant_iso ON public.sup_incident_tickets
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sup_logs_tenant_iso ON public.sup_escalation_logs;
CREATE POLICY sup_logs_tenant_iso ON public.sup_escalation_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sup_runs_tenant_iso ON public.sup_sla_runs;
CREATE POLICY sup_runs_tenant_iso ON public.sup_sla_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS sup_signoffs_tenant_iso ON public.sup_signoff_approvals;
CREATE POLICY sup_signoffs_tenant_iso ON public.sup_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_sup_telemetry AS
SELECT
  c.facility_id,
  c.sev1_response_sla_min,
  c.sev2_response_sla_min,
  c.sev1_resolve_sla_hours,
  c.health_status,
  COUNT(DISTINCT dt.domain_code) AS total_domains,
  COUNT(DISTINCT it.id) AS total_tickets,
  COUNT(DISTINCT it.id) FILTER (WHERE it.ticket_status = 'CLOSED') AS closed_tickets,
  COUNT(DISTINCT it.id) FILTER (WHERE it.ticket_status = 'OPEN' AND it.severity IN ('SEV1_CRITICAL', 'SEV2_HIGH')) AS open_sev1_sev2
FROM public.sup_configs c
LEFT JOIN public.sup_domain_tracks dt ON dt.facility_id = c.facility_id
LEFT JOIN public.sup_incident_tickets it ON it.facility_id = c.facility_id
GROUP BY c.facility_id, c.sev1_response_sla_min, c.sev2_response_sla_min, c.sev1_resolve_sla_hours, c.health_status;

INSERT INTO public.sup_configs (
  facility_id, sev1_response_sla_min, sev2_response_sla_min,
  sev1_resolve_sla_hours, require_rca_for_sev1_sev2, max_open_sev1_sev2, sup_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 15, 60, 4, TRUE, 0, 'sup_sec_****_9d1e', 'NOMINAL'
) ON CONFLICT (facility_id) DO NOTHING;

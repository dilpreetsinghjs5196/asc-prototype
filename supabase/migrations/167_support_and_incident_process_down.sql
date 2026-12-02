-- ==============================================================================
-- Migration Down: 167_support_and_incident_process_down.sql
-- Phase J4: Support and Incident Process Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_sup_telemetry;
DROP TABLE IF EXISTS public.sup_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.sup_sla_runs CASCADE;
DROP TABLE IF EXISTS public.sup_escalation_logs CASCADE;
DROP TABLE IF EXISTS public.sup_incident_tickets CASCADE;
DROP TABLE IF EXISTS public.sup_domain_tracks CASCADE;
DROP TABLE IF EXISTS public.sup_configs CASCADE;

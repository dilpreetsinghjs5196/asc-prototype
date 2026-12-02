-- ==============================================================================
-- Migration Down: 164_facility_configuration_down.sql
-- Phase J1: Facility Configuration Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_fcfg_telemetry;
DROP TABLE IF EXISTS public.fcfg_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.fcfg_validation_runs CASCADE;
DROP TABLE IF EXISTS public.fcfg_change_logs CASCADE;
DROP TABLE IF EXISTS public.fcfg_config_items CASCADE;
DROP TABLE IF EXISTS public.fcfg_domain_audits CASCADE;
DROP TABLE IF EXISTS public.fcfg_profiles CASCADE;

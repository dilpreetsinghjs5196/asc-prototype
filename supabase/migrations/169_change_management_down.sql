-- ==============================================================================
-- Migration Down: 169_change_management_down.sql
-- Rollback for Phase J6: Change Management
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_chm_telemetry;

DROP TABLE IF EXISTS public.chm_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.chm_execution_runs CASCADE;
DROP TABLE IF EXISTS public.chm_change_requests CASCADE;
DROP TABLE IF EXISTS public.chm_controls CASCADE;
DROP TABLE IF EXISTS public.chm_domain_tracks CASCADE;
DROP TABLE IF EXISTS public.chm_configs CASCADE;

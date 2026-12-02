-- ==============================================================================
-- Migration Down: 165_data_migration_checklist_down.sql
-- Phase J2: Data Migration Checklist Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_dmig_telemetry;
DROP TABLE IF EXISTS public.dmig_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.dmig_execution_runs CASCADE;
DROP TABLE IF EXISTS public.dmig_exception_logs CASCADE;
DROP TABLE IF EXISTS public.dmig_checklist_items CASCADE;
DROP TABLE IF EXISTS public.dmig_domain_tracks CASCADE;
DROP TABLE IF EXISTS public.dmig_configs CASCADE;

-- ==============================================================================
-- Migration Down: 168_backup_and_disaster_recovery_down.sql
-- Phase J5: Backup and Disaster Recovery Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_bdr_telemetry;
DROP TABLE IF EXISTS public.bdr_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.bdr_execution_runs CASCADE;
DROP TABLE IF EXISTS public.bdr_drill_logs CASCADE;
DROP TABLE IF EXISTS public.bdr_recovery_controls CASCADE;
DROP TABLE IF EXISTS public.bdr_domain_tracks CASCADE;
DROP TABLE IF EXISTS public.bdr_configs CASCADE;

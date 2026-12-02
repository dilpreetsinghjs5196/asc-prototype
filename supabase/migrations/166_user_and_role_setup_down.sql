-- ==============================================================================
-- Migration Down: 166_user_and_role_setup_down.sql
-- Phase J3: User and Role Setup Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_urs_telemetry;
DROP TABLE IF EXISTS public.urs_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.urs_review_runs CASCADE;
DROP TABLE IF EXISTS public.urs_access_review_logs CASCADE;
DROP TABLE IF EXISTS public.urs_user_assignments CASCADE;
DROP TABLE IF EXISTS public.urs_domain_tracks CASCADE;
DROP TABLE IF EXISTS public.urs_configs CASCADE;

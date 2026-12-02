-- ==============================================================================
-- Migration Down: 160_uat_plan_down.sql
-- Phase IA: UAT Plan Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_uat_qa_telemetry;
DROP TABLE IF EXISTS public.uat_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.uat_execution_runs CASCADE;
DROP TABLE IF EXISTS public.uat_defect_logs CASCADE;
DROP TABLE IF EXISTS public.uat_scenarios CASCADE;
DROP TABLE IF EXISTS public.uat_persona_tracks CASCADE;
DROP TABLE IF EXISTS public.uat_qa_configs CASCADE;

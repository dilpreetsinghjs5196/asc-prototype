-- ==============================================================================
-- Migration Down: 163_customer_onboarding_down.sql
-- Phase J0: Customer Onboarding Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_onb_telemetry;
DROP TABLE IF EXISTS public.onb_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.onb_execution_runs CASCADE;
DROP TABLE IF EXISTS public.onb_blocker_logs CASCADE;
DROP TABLE IF EXISTS public.onb_checklist_tasks CASCADE;
DROP TABLE IF EXISTS public.onb_milestone_phases CASCADE;
DROP TABLE IF EXISTS public.onb_configs CASCADE;

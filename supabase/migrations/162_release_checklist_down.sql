-- ==============================================================================
-- Migration Down: 162_release_checklist_down.sql
-- Phase IC: Release Checklist Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_rel_qa_telemetry;
DROP TABLE IF EXISTS public.rel_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.rel_execution_runs CASCADE;
DROP TABLE IF EXISTS public.rel_blocker_logs CASCADE;
DROP TABLE IF EXISTS public.rel_checklist_items CASCADE;
DROP TABLE IF EXISTS public.rel_gate_domains CASCADE;
DROP TABLE IF EXISTS public.rel_qa_configs CASCADE;

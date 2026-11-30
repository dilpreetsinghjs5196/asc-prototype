-- ==============================================================================
-- Migration: 148_master_qa_plan_down.sql
-- Module 18: QA & Production Readiness (Phase I0 Rollback)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_mqa_telemetry CASCADE;
DROP TABLE IF EXISTS public.mqa_signoff_decisions CASCADE;
DROP TABLE IF EXISTS public.mqa_environment_gates CASCADE;
DROP TABLE IF EXISTS public.mqa_release_blockers CASCADE;
DROP TABLE IF EXISTS public.mqa_test_runs CASCADE;
DROP TABLE IF EXISTS public.mqa_qa_domains CASCADE;
DROP TABLE IF EXISTS public.mqa_configs CASCADE;

-- ==============================================================================
-- Migration Rollback: 157_ai_test_cases_down.sql
-- Module 18: QA & Production Readiness (Phase I7)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_ai_qa_telemetry;
DROP TABLE IF EXISTS public.ai_signoff_approvals;
DROP TABLE IF EXISTS public.ai_execution_runs;
DROP TABLE IF EXISTS public.ai_safety_proofs;
DROP TABLE IF EXISTS public.ai_test_cases;
DROP TABLE IF EXISTS public.ai_test_suites;
DROP TABLE IF EXISTS public.ai_qa_configs;

-- ==============================================================================
-- Migration Rollback: 155_rcm_test_cases_down.sql
-- Module 18: QA & Production Readiness (Phase I5)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_rcm_qa_telemetry;
DROP TABLE IF EXISTS public.rcm_signoff_approvals;
DROP TABLE IF EXISTS public.rcm_execution_runs;
DROP TABLE IF EXISTS public.rcm_ledger_proofs;
DROP TABLE IF EXISTS public.rcm_test_cases;
DROP TABLE IF EXISTS public.rcm_test_suites;
DROP TABLE IF EXISTS public.rcm_qa_configs;

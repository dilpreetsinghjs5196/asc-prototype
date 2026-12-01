-- ==============================================================================
-- Migration Rollback: 158_scheduling_optimizer_tests_down.sql
-- Module 18: QA & Production Readiness (Phase I8)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_opt_qa_telemetry;
DROP TABLE IF EXISTS public.opt_signoff_approvals;
DROP TABLE IF EXISTS public.opt_execution_runs;
DROP TABLE IF EXISTS public.opt_constraint_proofs;
DROP TABLE IF EXISTS public.opt_test_cases;
DROP TABLE IF EXISTS public.opt_test_suites;
DROP TABLE IF EXISTS public.opt_qa_configs;

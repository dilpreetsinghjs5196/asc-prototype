-- ==============================================================================
-- Migration Rollback: 159_performance_test_plan_down.sql
-- Module 18: QA & Production Readiness (Phase I9)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_perf_qa_telemetry;
DROP TABLE IF EXISTS public.perf_signoff_approvals;
DROP TABLE IF EXISTS public.perf_execution_runs;
DROP TABLE IF EXISTS public.perf_sla_proofs;
DROP TABLE IF EXISTS public.perf_test_cases;
DROP TABLE IF EXISTS public.perf_test_suites;
DROP TABLE IF EXISTS public.perf_qa_configs;

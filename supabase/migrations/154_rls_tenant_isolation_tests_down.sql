-- ==============================================================================
-- Migration Rollback: 154_rls_tenant_isolation_tests_down.sql
-- Module 18: QA & Production Readiness (Phase I4)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_rls_qa_telemetry;
DROP TABLE IF EXISTS public.rls_signoff_approvals;
DROP TABLE IF EXISTS public.rls_execution_runs;
DROP TABLE IF EXISTS public.rls_policy_matrix;
DROP TABLE IF EXISTS public.rls_test_cases;
DROP TABLE IF EXISTS public.rls_test_suites;
DROP TABLE IF EXISTS public.rls_qa_configs;

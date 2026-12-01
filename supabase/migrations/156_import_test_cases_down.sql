-- ==============================================================================
-- Migration Rollback: 156_import_test_cases_down.sql
-- Module 18: QA & Production Readiness (Phase I6)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_imp_qa_telemetry;
DROP TABLE IF EXISTS public.imp_signoff_approvals;
DROP TABLE IF EXISTS public.imp_execution_runs;
DROP TABLE IF EXISTS public.imp_batch_proofs;
DROP TABLE IF EXISTS public.imp_test_cases;
DROP TABLE IF EXISTS public.imp_test_suites;
DROP TABLE IF EXISTS public.imp_qa_configs;

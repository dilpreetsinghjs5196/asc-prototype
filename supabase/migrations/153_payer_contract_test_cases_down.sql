-- ==============================================================================
-- Migration Rollback: 153_payer_contract_test_cases_down.sql
-- Module 18: QA & Production Readiness (Phase I3)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_pct_telemetry;
DROP TABLE IF EXISTS public.pct_signoff_approvals;
DROP TABLE IF EXISTS public.pct_execution_runs;
DROP TABLE IF EXISTS public.pct_contract_rule_proofs;
DROP TABLE IF EXISTS public.pct_test_cases;
DROP TABLE IF EXISTS public.pct_test_suites;
DROP TABLE IF EXISTS public.pct_configs;

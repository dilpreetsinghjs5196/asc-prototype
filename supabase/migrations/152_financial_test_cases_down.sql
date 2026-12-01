-- ==============================================================================
-- Down Migration: 152_financial_test_cases_down.sql
-- Module 18: QA & Production Readiness (Phase I2)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_ftc_telemetry CASCADE;
DROP TABLE IF EXISTS public.ftc_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.ftc_execution_runs CASCADE;
DROP TABLE IF EXISTS public.ftc_reconciliation_proofs CASCADE;
DROP TABLE IF EXISTS public.ftc_test_cases CASCADE;
DROP TABLE IF EXISTS public.ftc_test_suites CASCADE;
DROP TABLE IF EXISTS public.ftc_configs CASCADE;

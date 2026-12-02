-- ==============================================================================
-- Migration Down: 161_security_test_plan_down.sql
-- Phase IB: Security Test Plan Rollback
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_sec_qa_telemetry;
DROP TABLE IF EXISTS public.sec_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.sec_execution_runs CASCADE;
DROP TABLE IF EXISTS public.sec_vulnerability_findings CASCADE;
DROP TABLE IF EXISTS public.sec_test_cases CASCADE;
DROP TABLE IF EXISTS public.sec_test_suites CASCADE;
DROP TABLE IF EXISTS public.sec_qa_configs CASCADE;

-- ==============================================================================
-- Down Migration: 150_golden_dataset_down.sql
-- Module 18: QA & Production Readiness (Phase I1)
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_gds_telemetry CASCADE;
DROP TABLE IF EXISTS public.gds_verification_runs CASCADE;
DROP TABLE IF EXISTS public.gds_expected_assertions CASCADE;
DROP TABLE IF EXISTS public.gds_golden_cases CASCADE;
DROP TABLE IF EXISTS public.gds_golden_entities CASCADE;
DROP TABLE IF EXISTS public.gds_dataset_manifests CASCADE;
DROP TABLE IF EXISTS public.gds_configs CASCADE;

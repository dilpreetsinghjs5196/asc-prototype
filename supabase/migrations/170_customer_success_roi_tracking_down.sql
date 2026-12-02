-- ==============================================================================
-- Migration Down: 170_customer_success_roi_tracking_down.sql
-- Rollback for Phase J7: Customer Success and ROI Tracking
-- ==============================================================================

DROP VIEW IF EXISTS public.vw_csr_telemetry;

DROP TABLE IF EXISTS public.csr_signoff_approvals CASCADE;
DROP TABLE IF EXISTS public.csr_execution_runs CASCADE;
DROP TABLE IF EXISTS public.csr_roi_snapshots CASCADE;
DROP TABLE IF EXISTS public.csr_controls CASCADE;
DROP TABLE IF EXISTS public.csr_domain_tracks CASCADE;
DROP TABLE IF EXISTS public.csr_configs CASCADE;

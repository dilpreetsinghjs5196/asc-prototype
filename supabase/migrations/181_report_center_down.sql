-- Rollback for 181_report_center.sql. Run history rows written by 181 are kept (columns are dropped).
DROP FUNCTION IF EXISTS public.fn_list_report_runs(UUID, INT);
DROP FUNCTION IF EXISTS public.fn_record_report_run(UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE, DATE, JSONB, INT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, TEXT, INT, INT);
DROP FUNCTION IF EXISTS public.fn_authorize_report(UUID, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.fn_report_role_levels(TEXT);
ALTER TABLE public.rpt_executions
  DROP COLUMN IF EXISTS report_version,
  DROP COLUMN IF EXISTS calculation_version,
  DROP COLUMN IF EXISTS period_start,
  DROP COLUMN IF EXISTS period_end,
  DROP COLUMN IF EXISTS dataset_as_of,
  DROP COLUMN IF EXISTS data_quality_status,
  DROP COLUMN IF EXISTS phi_included,
  DROP COLUMN IF EXISTS error_message,
  DROP COLUMN IF EXISTS generated_by_uid;
DROP TABLE IF EXISTS public.rpt_report_access;

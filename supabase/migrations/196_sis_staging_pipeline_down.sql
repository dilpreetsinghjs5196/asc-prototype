-- ==============================================================================
-- Migration: 196_sis_staging_pipeline_down.sql
-- Reverts 196_sis_staging_pipeline.sql cleanly without opening anon/public access.
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.fn_sis_list_connectors(UUID);
DROP FUNCTION IF EXISTS public.fn_sis_manage_connector(UUID, UUID, TEXT, UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.fn_sis_list_sync_batches(UUID, INT);
DROP FUNCTION IF EXISTS public.fn_sis_record_manual_sync_batch(UUID, TEXT, INT, INT, INT, INT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.fn_sis_resolve_exception(UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_sis_record_batch_reconciliation(UUID, UUID, TEXT, JSONB, JSONB, JSONB);
DROP FUNCTION IF EXISTS public.fn_sis_get_staged_batch(UUID, UUID);
DROP FUNCTION IF EXISTS public.fn_sis_list_staged_batches(UUID, TEXT, INT);
DROP FUNCTION IF EXISTS public.ingest_sis_staging(JSONB, UUID);
DROP FUNCTION IF EXISTS public.fn_sis_assert_facility_access(UUID, BOOLEAN);

DROP TABLE IF EXISTS sis_staging.exceptions;

DO $$ BEGIN
  IF to_regclass('sis_staging.batches') IS NOT NULL THEN
    ALTER TABLE sis_staging.batches DROP CONSTRAINT IF EXISTS chk_sis_staging_batches_review_status;
    DROP INDEX IF EXISTS sis_staging.idx_sis_staging_batches_fac_status;
    ALTER TABLE sis_staging.batches
      DROP COLUMN IF EXISTS committed_sync_batch_id,
      DROP COLUMN IF EXISTS reviewed_at,
      DROP COLUMN IF EXISTS reviewed_by,
      DROP COLUMN IF EXISTS match_summary,
      DROP COLUMN IF EXISTS review_status;
  END IF;
END $$;

DROP TABLE IF EXISTS sis_staging.batches;
DROP TABLE IF EXISTS sis_staging.connectors;

REVOKE ALL ON SCHEMA sis_staging FROM PUBLIC, anon, authenticated;

COMMIT;

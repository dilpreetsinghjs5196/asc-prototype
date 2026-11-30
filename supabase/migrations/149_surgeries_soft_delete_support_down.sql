-- ==============================================================================
-- Migration: 149_surgeries_soft_delete_support_down.sql
-- Module 09/10: Surgical Case Master Soft-Delete Rollback
-- ==============================================================================

DROP FUNCTION IF EXISTS public.fn_delete_or_archive_surgery(BIGINT, TEXT);
DROP INDEX IF EXISTS public.idx_surgeries_facility_active;

ALTER TABLE public.surgeries
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS is_active;

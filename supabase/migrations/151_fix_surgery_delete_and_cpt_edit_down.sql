-- ==============================================================================
-- Down Migration: 151_fix_surgery_delete_and_cpt_edit_down.sql
-- ==============================================================================

DROP FUNCTION IF EXISTS public.fn_update_or_override_cpt_code(BIGINT, UUID, JSONB);
DROP FUNCTION IF EXISTS public.fn_delete_or_archive_surgery(BIGINT, TEXT);
DROP INDEX IF EXISTS public.idx_surgeries_facility_active;

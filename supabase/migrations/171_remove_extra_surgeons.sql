-- ==============================================================================
-- Migration: 171_remove_extra_surgeons.sql
-- Purpose: Remove extra/dummy surgeons (Elizabeth Arguelles, Leopoldo Baccaro,
--          Katie Backstrand, Ben McManus, Paul Gardner, Ron Lieberman) and
--          their associated schedule/affiliation records.
-- ==============================================================================

DO $$
DECLARE
  target_ids INTEGER[];
BEGIN
  SELECT ARRAY_AGG(id) INTO target_ids
  FROM public.surgeons
  WHERE (firstname || ' ' || lastname) ~* '(Arguelles|Baccaro|Backstrand|McManus|Gardner|Lieberman)';

  IF target_ids IS NOT NULL AND array_length(target_ids, 1) > 0 THEN
    DELETE FROM public.case_surgeons WHERE surgeon_id = ANY(target_ids);
    DELETE FROM public.or_block_schedule WHERE surgeon_id = ANY(target_ids);
    DELETE FROM public.surgeon_preference_cards WHERE surgeon_id = ANY(target_ids);
    DELETE FROM public.surgeon_facility_affiliations WHERE surgeon_id = ANY(target_ids);
    UPDATE public.surgeries SET surgeon_id = NULL, status = 'Cancelled' WHERE surgeon_id = ANY(target_ids);
    DELETE FROM public.surgeons WHERE id = ANY(target_ids);
  END IF;
END $$;

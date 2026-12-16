-- ==============================================================================
-- Migration: 171_remove_extra_surgeons.sql
-- Purpose: Remove the known placeholder surgeons, only when nothing refers to them.
--
-- Rewritten for safety. The original matched on last name alone, deleted schedule and
-- preference records, and cancelled every case of each match, including completed cases.
-- This version:
--   * matches exact full names (optionally prefixed "Dr."), not last names;
--   * skips any surgeon with a case, block, preference card or any other linked record;
--   * never changes a case. Skipped surgeons are reported by id for manual review.
-- Facility affiliation rows do not count as a link; they are removed with the surgeon.
-- ==============================================================================

DO $$
DECLARE
  s RECORD;
  fk RECORD;
  v_linked BOOLEAN;
BEGIN
  FOR s IN
    SELECT id FROM public.surgeons
    WHERE regexp_replace(lower(btrim(concat_ws(' ', btrim(firstname), btrim(lastname)))), '^dr\.?\s+', '') IN
      ('elizabeth arguelles', 'leopoldo baccaro', 'katie backstrand', 'paul gardner', 'ron lieberman')
  LOOP
    SELECT EXISTS (SELECT 1 FROM public.surgeries WHERE surgeon_id = s.id) INTO v_linked;

    IF NOT v_linked THEN
      FOR fk IN
        SELECT c.conrelid::regclass AS tbl, a.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = 'public.surgeons'::regclass
          AND c.conrelid <> COALESCE(to_regclass('public.surgeon_facility_affiliations')::oid, 0)
      LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', fk.tbl, fk.col) INTO v_linked USING s.id;
        EXIT WHEN v_linked;
      END LOOP;
    END IF;

    IF v_linked THEN
      RAISE NOTICE '171: surgeon id % has linked records; left in place for manual review', s.id;
    ELSE
      DELETE FROM public.surgeons WHERE id = s.id;
    END IF;
  END LOOP;
END $$;

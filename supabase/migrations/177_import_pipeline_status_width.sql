-- 177: Additive guard for migration 123. Widens import_pipeline_batches.status to VARCHAR(32)
-- wherever the table exists with the original VARCHAR(24) width. No-op otherwise.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'import_pipeline_batches'
      AND column_name = 'status' AND character_maximum_length < 32
  ) THEN
    ALTER TABLE public.import_pipeline_batches ALTER COLUMN status TYPE VARCHAR(32);
  END IF;
END $$;

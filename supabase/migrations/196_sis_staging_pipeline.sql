-- ==============================================================================
-- Migration: 196_sis_staging_pipeline.sql
-- Description: Hardened Production SIS Staging Schema, Exception Queue,
--              Reconciliation & Persisted Sync History Pipeline.
-- Additive & idempotent. Reversible via 196_sis_staging_pipeline_down.sql.
-- ==============================================================================

BEGIN;

-- 1. Closed sis_staging schema (zero direct access for public, anon, authenticated)
CREATE SCHEMA IF NOT EXISTS sis_staging;
REVOKE ALL ON SCHEMA sis_staging FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA sis_staging TO service_role;

-- 2. Connectors table (bound to public.facilities & auth.users)
CREATE TABLE IF NOT EXISTS sis_staging.connectors (
  connector_id UUID PRIMARY KEY,
  facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  facility_display_name TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sis_staging.connectors
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 3. Staged batches table + workflow tracking columns
CREATE TABLE IF NOT EXISTS sis_staging.batches (
  facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  connector_id UUID NOT NULL REFERENCES sis_staging.connectors(connector_id),
  batch_id UUID NOT NULL,
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (facility_id, batch_id)
);

ALTER TABLE sis_staging.batches
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'PENDING_MATCH',
  ADD COLUMN IF NOT EXISTS match_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS committed_sync_batch_id UUID REFERENCES public.sis_sync_batches(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'sis_staging.batches'::regclass
      AND conname = 'chk_sis_staging_batches_review_status'
  ) THEN
    ALTER TABLE sis_staging.batches
      ADD CONSTRAINT chk_sis_staging_batches_review_status
      CHECK (review_status IN ('PENDING_MATCH', 'MATCHED', 'COMMITTED', 'COMMITTED_WITH_EXCEPTIONS', 'REJECTED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sis_staging_batches_fac_status
  ON sis_staging.batches(facility_id, review_status, received_at DESC);

-- 4. Persisted Exception Queue for unmapped entities, conflicts & commit errors
CREATE TABLE IF NOT EXISTS sis_staging.exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL,
  staging_row_id TEXT NOT NULL,
  dataset TEXT NOT NULL CHECK (dataset IN ('cases', 'blocks', 'billingAndClearance', 'preferenceCards')),
  exception_code TEXT NOT NULL CHECK (
    exception_code IN (
      'UNMAPPED_SURGEON',
      'UNMAPPED_PAYER',
      'UNMAPPED_ROOM',
      'UNMAPPED_PATIENT',
      'MISSING_PROCEDURE',
      'ROOM_COLLISION',
      'UNMATCHED_BILLING',
      'FIELD_CONFLICT',
      'COMMIT_ERROR'
    )
  ),
  severity TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('HIGH', 'MEDIUM', 'LOW')),
  summary TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
  resolution_note TEXT,
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_sis_staging_exc_batch
    FOREIGN KEY (facility_id, batch_id)
    REFERENCES sis_staging.batches(facility_id, batch_id)
    ON DELETE CASCADE,
  CONSTRAINT unq_sis_staging_exc_row_code
    UNIQUE (facility_id, batch_id, staging_row_id, exception_code)
);

CREATE INDEX IF NOT EXISTS idx_sis_staging_exc_fac_status
  ON sis_staging.exceptions(facility_id, status, created_at DESC);

ALTER TABLE sis_staging.connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE sis_staging.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE sis_staging.exceptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON sis_staging.connectors, sis_staging.batches, sis_staging.exceptions FROM PUBLIC, anon, authenticated;

-- 5. Internal role-check helper (never directly executable by anon/authenticated)
CREATE OR REPLACE FUNCTION public.fn_sis_assert_facility_access(
  p_facility_id UUID,
  p_admin_only BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_facility_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: facility_id is required' USING ERRCODE = '42501';
  END IF;

  IF auth.role() = 'service_role' THEN
    RETURN;
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_admin_only THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.facility_memberships fm
      WHERE fm.user_id = auth.uid()
        AND fm.facility_id = p_facility_id
        AND fm.is_active = TRUE
        AND fm.role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo')
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: administrator role required for facility %', p_facility_id USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.facility_memberships fm
      WHERE fm.user_id = auth.uid()
        AND fm.facility_id = p_facility_id
        AND fm.is_active = TRUE
        AND fm.role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance', 'billing_rcm', 'biller', 'scheduler')
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: active SIS operator role required for facility %', p_facility_id USING ERRCODE = '42501';
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_assert_facility_access(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sis_assert_facility_access(UUID, BOOLEAN) TO service_role;

-- 6. Service-role-only staging ingestion RPC (called by Edge Function ingest-sis-staging)
CREATE OR REPLACE FUNCTION public.ingest_sis_staging(
  p_payload JSONB,
  p_user_id UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  c sis_staging.connectors%ROWTYPE;
  old_hash TEXT;
  v_review_status TEXT;
  b UUID;
  h TEXT;
  v_email TEXT;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF p_payload->>'schema_version' IS DISTINCT FROM '6.0-batch'
     OR p_payload->>'status' IS DISTINCT FROM 'PARTIAL_UNCERTIFIED' THEN
    RAISE EXCEPTION 'invalid batch';
  END IF;

  IF octet_length(p_payload::text) > 5000000 THEN
    RAISE EXCEPTION 'batch too large';
  END IF;

  SELECT * INTO c
  FROM sis_staging.connectors
  WHERE connector_id = (p_payload->>'connector_id')::uuid
    AND enabled = TRUE
    AND user_id = p_user_id
  FOR SHARE;

  IF NOT FOUND
     OR c.facility_display_name IS DISTINCT FROM p_payload->>'facility_display_name'
     OR c.facility_id::text IS DISTINCT FROM p_payload->>'facility_id' THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- Enforce active facility membership + authorized SIS role
  IF NOT EXISTS (
    SELECT 1 FROM public.facility_memberships fm
    WHERE fm.user_id = p_user_id
      AND fm.facility_id = c.facility_id
      AND fm.is_active = TRUE
      AND fm.role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance', 'billing_rcm', 'biller', 'scheduler')
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  b := (p_payload->>'batch_id')::uuid;
  h := p_payload->>'sha256';

  INSERT INTO sis_staging.batches(facility_id, connector_id, batch_id, sha256, payload)
  VALUES (c.facility_id, c.connector_id, b, h, p_payload)
  ON CONFLICT (facility_id, batch_id) DO NOTHING;

  SELECT sha256, review_status INTO old_hash, v_review_status
  FROM sis_staging.batches
  WHERE facility_id = c.facility_id
    AND batch_id = b
    AND connector_id = c.connector_id;

  IF old_hash IS DISTINCT FROM h THEN
    RAISE EXCEPTION 'idempotency conflict';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;

  INSERT INTO public.audit_logs (
    facility_id, table_name, record_id, action, actor_id, actor_email,
    change_reason, source, correlation_id, metadata
  ) VALUES (
    c.facility_id,
    'sis_staging.batches',
    b::text,
    'INSERT',
    p_user_id,
    v_email,
    'SIS staging batch ingested',
    'IMPORT',
    'SIS-STAGE-' || left(replace(b::text, '-', ''), 12),
    jsonb_build_object(
      'batch_id', b,
      'connector_id', c.connector_id,
      'sha256', h,
      'record_count', jsonb_array_length(COALESCE(p_payload->'records', '[]'::jsonb))
    )
  );

  RETURN jsonb_build_object(
    'batch_id', b,
    'sha256', h,
    'status', 'PARTIAL_UNCERTIFIED',
    'facility_id', c.facility_id,
    'review_status', COALESCE(v_review_status, 'PENDING_MATCH')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.ingest_sis_staging(JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_sis_staging(JSONB, UUID) TO service_role;

-- 7. List staged batches for a facility
CREATE OR REPLACE FUNCTION public.fn_sis_list_staged_batches(
  p_facility_id UUID,
  p_status TEXT DEFAULT NULL,
  p_limit INT DEFAULT 25
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200);
  v_rows JSONB;
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, FALSE);

  SELECT COALESCE(jsonb_agg(item ORDER BY received_at DESC), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT
      b.batch_id,
      b.facility_id,
      b.connector_id,
      b.sha256,
      b.received_at,
      b.review_status,
      b.match_summary,
      b.reviewed_by,
      b.reviewed_at,
      b.committed_sync_batch_id,
      jsonb_array_length(COALESCE(b.payload->'records', '[]'::jsonb)) AS record_count,
      COALESCE((
        SELECT SUM(COALESCE((r->>'row_count')::int, jsonb_array_length(COALESCE(r->'rows', '[]'::jsonb))))::int
        FROM jsonb_array_elements(COALESCE(b.payload->'records', '[]'::jsonb)) r
      ), 0) AS row_count,
      COALESCE((
        SELECT jsonb_agg(DISTINCT r->>'source')
        FROM jsonb_array_elements(COALESCE(b.payload->'records', '[]'::jsonb)) r
        WHERE r->>'source' IS NOT NULL
      ), '[]'::jsonb) AS sources,
      (
        SELECT COUNT(*)::int FROM sis_staging.exceptions e
        WHERE e.facility_id = b.facility_id AND e.batch_id = b.batch_id AND e.status = 'OPEN'
      ) AS open_exceptions_count
    FROM sis_staging.batches b
    WHERE b.facility_id = p_facility_id
      AND (p_status IS NULL OR b.review_status = p_status)
    ORDER BY b.received_at DESC
    LIMIT v_limit
  ) item;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_list_staged_batches(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_list_staged_batches(UUID, TEXT, INT) TO authenticated, service_role;

-- 8. Get single staged batch + exceptions
CREATE OR REPLACE FUNCTION public.fn_sis_get_staged_batch(
  p_facility_id UUID,
  p_batch_id UUID
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  v_batch sis_staging.batches%ROWTYPE;
  v_exc JSONB;
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, FALSE);

  SELECT * INTO v_batch
  FROM sis_staging.batches b
  WHERE b.facility_id = p_facility_id AND b.batch_id = p_batch_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'facility_id', e.facility_id,
      'batch_id', e.batch_id,
      'staging_row_id', e.staging_row_id,
      'dataset', e.dataset,
      'exception_code', e.exception_code,
      'severity', e.severity,
      'summary', e.summary,
      'details', e.details,
      'status', e.status,
      'resolution_note', e.resolution_note,
      'resolved_by', e.resolved_by,
      'resolved_at', e.resolved_at,
      'created_at', e.created_at
    )
    ORDER BY
      CASE e.severity WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
      e.created_at DESC
  ), '[]'::jsonb) INTO v_exc
  FROM sis_staging.exceptions e
  WHERE e.facility_id = p_facility_id AND e.batch_id = p_batch_id;

  RETURN jsonb_build_object(
    'batch_id', v_batch.batch_id,
    'facility_id', v_batch.facility_id,
    'connector_id', v_batch.connector_id,
    'sha256', v_batch.sha256,
    'received_at', v_batch.received_at,
    'review_status', v_batch.review_status,
    'match_summary', v_batch.match_summary,
    'reviewed_by', v_batch.reviewed_by,
    'reviewed_at', v_batch.reviewed_at,
    'committed_sync_batch_id', v_batch.committed_sync_batch_id,
    'payload', v_batch.payload,
    'exceptions', COALESCE(v_exc, '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_get_staged_batch(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_get_staged_batch(UUID, UUID) TO authenticated, service_role;

-- 9. Persist Auto-Match summary, Exception Queue items, and Commit Sync History
CREATE OR REPLACE FUNCTION public.fn_sis_record_batch_reconciliation(
  p_facility_id UUID,
  p_batch_id UUID,
  p_review_status TEXT,
  p_match_summary JSONB DEFAULT '{}'::jsonb,
  p_exceptions JSONB DEFAULT '[]'::jsonb,
  p_sync_receipt JSONB DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  v_batch sis_staging.batches%ROWTYPE;
  v_elem JSONB;
  v_open_exc INT := 0;
  v_sync_id UUID := NULL;
  v_batch_code TEXT;
  v_seal TEXT;
  v_email TEXT := auth.jwt() ->> 'email';
  v_retrieved INT := 0;
  v_inserted INT := 0;
  v_updated INT := 0;
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, FALSE);

  IF p_review_status NOT IN ('PENDING_MATCH', 'MATCHED', 'COMMITTED', 'COMMITTED_WITH_EXCEPTIONS', 'REJECTED') THEN
    RAISE EXCEPTION 'INVALID_STATUS: %', p_review_status;
  END IF;

  SELECT * INTO v_batch
  FROM sis_staging.batches b
  WHERE b.facility_id = p_facility_id AND b.batch_id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BATCH_NOT_FOUND: %', p_batch_id;
  END IF;

  IF jsonb_typeof(COALESCE(p_exceptions, '[]'::jsonb)) = 'array' THEN
    FOR v_elem IN SELECT * FROM jsonb_array_elements(COALESCE(p_exceptions, '[]'::jsonb)) LOOP
      INSERT INTO sis_staging.exceptions (
        facility_id, batch_id, staging_row_id, dataset, exception_code, severity, summary, details
      ) VALUES (
        p_facility_id,
        p_batch_id,
        COALESCE(NULLIF(v_elem->>'staging_row_id', ''), NULLIF(v_elem->>'stagingRowId', ''), 'unknown'),
        COALESCE(NULLIF(v_elem->>'dataset', ''), 'cases'),
        COALESCE(NULLIF(v_elem->>'exception_code', ''), NULLIF(v_elem->>'exceptionCode', ''), 'FIELD_CONFLICT'),
        COALESCE(NULLIF(v_elem->>'severity', ''), 'MEDIUM'),
        COALESCE(NULLIF(v_elem->>'summary', ''), 'Staging exception'),
        COALESCE(v_elem->'details', '{}'::jsonb)
      )
      ON CONFLICT (facility_id, batch_id, staging_row_id, exception_code) DO UPDATE SET
        severity = EXCLUDED.severity,
        summary = EXCLUDED.summary,
        details = EXCLUDED.details;
    END LOOP;
  END IF;

  SELECT COUNT(*)::int INTO v_open_exc
  FROM sis_staging.exceptions e
  WHERE e.facility_id = p_facility_id AND e.batch_id = p_batch_id AND e.status = 'OPEN';

  IF p_sync_receipt IS NOT NULL AND p_review_status IN ('COMMITTED', 'COMMITTED_WITH_EXCEPTIONS') THEN
    v_inserted := GREATEST(COALESCE((p_sync_receipt->>'inserted')::int, 0), 0);
    v_updated := GREATEST(COALESCE((p_sync_receipt->>'updated')::int, 0), 0);
    v_retrieved := GREATEST(
      COALESCE((p_sync_receipt->>'casesRetrieved')::int, COALESCE((p_match_summary->>'totalExtracted')::int, v_inserted + v_updated)),
      0
    );
    v_seal := COALESCE(NULLIF(p_sync_receipt->>'provenanceSeal', ''), v_batch.sha256);
    v_batch_code := 'SIS_STG_' || left(replace(p_batch_id::text, '-', ''), 12) || '_' || to_char(clock_timestamp(), 'HH24MISSMS');

    INSERT INTO public.sis_sync_batches (
      facility_id, batch_code, sync_type, status,
      cases_retrieved, cases_inserted, cases_updated,
      milestones_parsed, charges_synced, exceptions_flagged,
      duration_ms, completed_at, sha256_sync_seal, metadata
    ) VALUES (
      p_facility_id,
      LEFT(v_batch_code, 32),
      'INCREMENTAL',
      CASE WHEN v_open_exc > 0 THEN 'COMPLETED_WITH_WARNINGS' ELSE 'COMPLETED' END,
      v_retrieved,
      v_inserted,
      v_updated,
      0,
      0,
      v_open_exc,
      GREATEST(COALESCE((p_sync_receipt->>'durationMs')::int, 0), 0),
      NOW(),
      LEFT(v_seal, 128),
      jsonb_build_object('staging_batch_id', p_batch_id, 'match_summary', COALESCE(p_match_summary, '{}'::jsonb))
    )
    RETURNING id INTO v_sync_id;

    INSERT INTO public.sis_provenance_ledger (
      facility_id, batch_id, event_type, records_impacted, sha256_seal, operator_id, metadata
    ) VALUES (
      p_facility_id,
      v_sync_id,
      'STAGED_BATCH_COMMIT',
      v_inserted + v_updated,
      LEFT(v_seal, 128),
      LEFT(COALESCE(auth.uid()::text, 'system'), 128),
      jsonb_build_object('staging_batch_id', p_batch_id, 'open_exceptions', v_open_exc)
    );

    INSERT INTO public.audit_logs (
      facility_id, table_name, record_id, action, actor_id, actor_email,
      change_reason, source, correlation_id, metadata
    ) VALUES (
      p_facility_id,
      'sis_staging.batches',
      p_batch_id::text,
      'EXECUTE',
      auth.uid(),
      v_email,
      'SIS staged batch committed to canonical tables',
      'IMPORT',
      'SIS-CMT-' || left(replace(p_batch_id::text, '-', ''), 12),
      jsonb_build_object('sync_batch_id', v_sync_id, 'inserted', v_inserted, 'updated', v_updated, 'open_exceptions', v_open_exc)
    );
  ELSE
    v_sync_id := v_batch.committed_sync_batch_id;
  END IF;

  UPDATE sis_staging.batches
  SET review_status = p_review_status,
      match_summary = COALESCE(p_match_summary, '{}'::jsonb),
      reviewed_by = COALESCE(auth.uid(), reviewed_by),
      reviewed_at = NOW(),
      committed_sync_batch_id = COALESCE(v_sync_id, committed_sync_batch_id)
  WHERE facility_id = p_facility_id AND batch_id = p_batch_id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'batch_id', p_batch_id,
    'review_status', p_review_status,
    'open_exceptions_count', v_open_exc,
    'sync_batch_id', v_sync_id
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_record_batch_reconciliation(UUID, UUID, TEXT, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_record_batch_reconciliation(UUID, UUID, TEXT, JSONB, JSONB, JSONB) TO authenticated, service_role;

-- 10. Resolve or dismiss an exception item
CREATE OR REPLACE FUNCTION public.fn_sis_resolve_exception(
  p_facility_id UUID,
  p_exception_id UUID,
  p_status TEXT,
  p_resolution_note TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  v_row sis_staging.exceptions%ROWTYPE;
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, FALSE);

  IF p_status NOT IN ('OPEN', 'RESOLVED', 'DISMISSED') THEN
    RAISE EXCEPTION 'INVALID_EXCEPTION_STATUS: %', p_status;
  END IF;

  UPDATE sis_staging.exceptions
  SET status = p_status,
      resolution_note = p_resolution_note,
      resolved_by = CASE WHEN p_status = 'OPEN' THEN NULL ELSE auth.uid() END,
      resolved_at = CASE WHEN p_status = 'OPEN' THEN NULL ELSE NOW() END
  WHERE id = p_exception_id AND facility_id = p_facility_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXCEPTION_NOT_FOUND: %', p_exception_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'facility_id', v_row.facility_id,
    'batch_id', v_row.batch_id,
    'staging_row_id', v_row.staging_row_id,
    'dataset', v_row.dataset,
    'exception_code', v_row.exception_code,
    'severity', v_row.severity,
    'summary', v_row.summary,
    'status', v_row.status,
    'resolution_note', v_row.resolution_note,
    'resolved_by', v_row.resolved_by,
    'resolved_at', v_row.resolved_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_resolve_exception(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_resolve_exception(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

-- 11. Record manual Chrome Extension / CSV / encrypted JSON commits in sis_sync_batches
CREATE OR REPLACE FUNCTION public.fn_sis_record_manual_sync_batch(
  p_facility_id UUID,
  p_sync_type TEXT,
  p_cases_retrieved INT,
  p_cases_inserted INT,
  p_cases_updated INT,
  p_exceptions_flagged INT,
  p_sha256_seal TEXT,
  p_metadata JSONB DEFAULT '{}'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_sync_type TEXT := COALESCE(NULLIF(p_sync_type, ''), 'MANUAL_TRIGGER');
  v_code TEXT := 'SIS_MAN_' || to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS') || '_' || left(md5(random()::text), 4);
  v_sync_id UUID;
  v_ins INT := GREATEST(COALESCE(p_cases_inserted, 0), 0);
  v_upd INT := GREATEST(COALESCE(p_cases_updated, 0), 0);
  v_ret INT := GREATEST(COALESCE(p_cases_retrieved, 0), 0);
  v_exc INT := GREATEST(COALESCE(p_exceptions_flagged, 0), 0);
  v_seal TEXT := LEFT(COALESCE(NULLIF(p_sha256_seal, ''), encode(gen_random_bytes(32), 'hex')), 128);
  v_email TEXT := auth.jwt() ->> 'email';
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, FALSE);

  IF v_sync_type NOT IN ('INCREMENTAL', 'DAILY_RECONCILIATION', 'MANUAL_TRIGGER', 'HISTORICAL_BACKFILL') THEN
    v_sync_type := 'MANUAL_TRIGGER';
  END IF;

  INSERT INTO public.sis_sync_batches (
    facility_id, batch_code, sync_type, status,
    cases_retrieved, cases_inserted, cases_updated,
    milestones_parsed, charges_synced, exceptions_flagged,
    duration_ms, completed_at, sha256_sync_seal, metadata
  ) VALUES (
    p_facility_id,
    LEFT(v_code, 32),
    v_sync_type,
    CASE WHEN v_exc > 0 THEN 'COMPLETED_WITH_WARNINGS' ELSE 'COMPLETED' END,
    v_ret, v_ins, v_upd, 0, 0, v_exc, 0, NOW(), v_seal, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_sync_id;

  INSERT INTO public.sis_provenance_ledger (
    facility_id, batch_id, event_type, records_impacted, sha256_seal, operator_id, metadata
  ) VALUES (
    p_facility_id,
    v_sync_id,
    'MANUAL_SYNC_COMMIT',
    v_ins + v_upd,
    v_seal,
    LEFT(COALESCE(auth.uid()::text, 'system'), 128),
    COALESCE(p_metadata, '{}'::jsonb)
  );

  INSERT INTO public.audit_logs (
    facility_id, table_name, record_id, action, actor_id, actor_email,
    change_reason, source, correlation_id, metadata
  ) VALUES (
    p_facility_id,
    'sis_sync_batches',
    v_sync_id::text,
    'INSERT',
    auth.uid(),
    v_email,
    'Manual SIS extension sync committed',
    'IMPORT',
    'SIS-MAN-' || left(replace(v_sync_id::text, '-', ''), 12),
    jsonb_build_object('batch_code', LEFT(v_code, 32), 'inserted', v_ins, 'updated', v_upd, 'exceptions', v_exc)
  );

  RETURN jsonb_build_object(
    'id', v_sync_id,
    'batch_code', LEFT(v_code, 32),
    'sync_type', v_sync_type,
    'status', CASE WHEN v_exc > 0 THEN 'COMPLETED_WITH_WARNINGS' ELSE 'COMPLETED' END,
    'sha256_sync_seal', v_seal
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_record_manual_sync_batch(UUID, TEXT, INT, INT, INT, INT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_record_manual_sync_batch(UUID, TEXT, INT, INT, INT, INT, TEXT, JSONB) TO authenticated, service_role;

-- 12. List persisted SIS sync batches (facility member read-only or service_role)
CREATE OR REPLACE FUNCTION public.fn_sis_list_sync_batches(
  p_facility_id UUID,
  p_limit INT DEFAULT 25
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200);
  v_rows JSONB;
BEGIN
  IF p_facility_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: facility_id required' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.fn_rls_can_read_facility(p_facility_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: facility membership required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(item ORDER BY started_at DESC), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT
      id,
      facility_id,
      batch_code,
      sync_type,
      status,
      cases_retrieved,
      cases_inserted,
      cases_updated,
      milestones_parsed,
      charges_synced,
      exceptions_flagged,
      duration_ms,
      started_at,
      completed_at,
      sha256_sync_seal,
      metadata
    FROM public.sis_sync_batches
    WHERE facility_id = p_facility_id
    ORDER BY started_at DESC
    LIMIT v_limit
  ) item;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_list_sync_batches(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_list_sync_batches(UUID, INT) TO authenticated, service_role;

-- 13. Admin-only connector registration & listing
CREATE OR REPLACE FUNCTION public.fn_sis_manage_connector(
  p_facility_id UUID,
  p_connector_id UUID,
  p_facility_display_name TEXT,
  p_user_id UUID,
  p_enabled BOOLEAN
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  v_row sis_staging.connectors%ROWTYPE;
  v_email TEXT := auth.jwt() ->> 'email';
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, TRUE);

  IF p_connector_id IS NULL OR p_user_id IS NULL OR NULLIF(trim(COALESCE(p_facility_display_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_CONNECTOR_ARGS';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.facility_memberships fm
    WHERE fm.facility_id = p_facility_id AND fm.user_id = p_user_id AND fm.is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: connector user must hold an active membership in facility %', p_facility_id USING ERRCODE = '42501';
  END IF;

  INSERT INTO sis_staging.connectors (connector_id, facility_id, facility_display_name, user_id, enabled, updated_at)
  VALUES (p_connector_id, p_facility_id, trim(p_facility_display_name), p_user_id, COALESCE(p_enabled, FALSE), NOW())
  ON CONFLICT (connector_id) DO UPDATE SET
    facility_id = EXCLUDED.facility_id,
    facility_display_name = EXCLUDED.facility_display_name,
    user_id = EXCLUDED.user_id,
    enabled = EXCLUDED.enabled,
    updated_at = NOW()
  WHERE sis_staging.connectors.facility_id = p_facility_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORBIDDEN: connector belongs to another facility' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.audit_logs (
    facility_id, table_name, record_id, action, actor_id, actor_email,
    change_reason, source, correlation_id, metadata
  ) VALUES (
    p_facility_id,
    'sis_staging.connectors',
    v_row.connector_id::text,
    'UPDATE',
    auth.uid(),
    v_email,
    'SIS connector configuration updated',
    'UI',
    'SIS-CON-' || left(replace(v_row.connector_id::text, '-', ''), 12),
    jsonb_build_object('connector_id', v_row.connector_id, 'user_id', v_row.user_id, 'enabled', v_row.enabled)
  );

  RETURN jsonb_build_object(
    'connector_id', v_row.connector_id,
    'facility_id', v_row.facility_id,
    'facility_display_name', v_row.facility_display_name,
    'user_id', v_row.user_id,
    'enabled', v_row.enabled,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_manage_connector(UUID, UUID, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_manage_connector(UUID, UUID, TEXT, UUID, BOOLEAN) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_sis_list_connectors(
  p_facility_id UUID
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, sis_staging AS $$
DECLARE
  v_rows JSONB;
BEGIN
  PERFORM public.fn_sis_assert_facility_access(p_facility_id, TRUE);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'connector_id', c.connector_id,
      'facility_id', c.facility_id,
      'facility_display_name', c.facility_display_name,
      'user_id', c.user_id,
      'enabled', c.enabled,
      'created_at', c.created_at,
      'updated_at', c.updated_at
    )
    ORDER BY c.created_at DESC
  ), '[]'::jsonb) INTO v_rows
  FROM sis_staging.connectors c
  WHERE c.facility_id = p_facility_id;

  RETURN COALESCE(v_rows, '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_sis_list_connectors(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_sis_list_connectors(UUID) TO authenticated, service_role;

COMMIT;

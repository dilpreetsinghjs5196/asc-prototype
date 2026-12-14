-- 181: Report Center (Phase 2 enterprise reporting). Additive and reversible (see _down).
--   * rpt_report_access: server-side catalogue of report access levels (mirrors the registry).
--   * fn_authorize_report: membership-based authorization; never trusts client-supplied roles
--     or access levels. Patient-level output reuses migration 178 (fn_authorize_export).
--   * rpt_executions gains provenance columns; fn_record_report_run writes the run and its
--     artifact atomically after authorization. Statuses are only COMPLETED or FAILED (no
--     simulated queue states). Report files are NOT stored server-side.
--   * fn_list_report_runs: history for facility members (the 138 GUC policy is not relied on).
-- Scheduled external delivery stays disabled: no schedule is created or executed here.

CREATE TABLE IF NOT EXISTS public.rpt_report_access (
  report_id VARCHAR(16) PRIMARY KEY,
  access_level VARCHAR(16) NOT NULL CHECK (access_level IN ('OPERATIONAL', 'FINANCIAL', 'EXECUTIVE')),
  patient_level BOOLEAN NOT NULL DEFAULT FALSE
);
ALTER TABLE public.rpt_report_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rpt_report_access_read ON public.rpt_report_access;
CREATE POLICY rpt_report_access_read ON public.rpt_report_access FOR SELECT TO authenticated USING (TRUE);
REVOKE INSERT, UPDATE, DELETE ON public.rpt_report_access FROM anon, authenticated;
GRANT SELECT ON public.rpt_report_access TO authenticated;

INSERT INTO public.rpt_report_access (report_id, access_level, patient_level) VALUES
  ('PR-01', 'EXECUTIVE', FALSE),
  ('PR-02', 'FINANCIAL', FALSE),
  ('PR-03', 'OPERATIONAL', TRUE),
  ('PR-04', 'FINANCIAL', FALSE),
  ('PR-05', 'FINANCIAL', FALSE),
  ('PR-06', 'FINANCIAL', FALSE),
  ('PR-07', 'FINANCIAL', FALSE),
  ('PR-08', 'FINANCIAL', FALSE),
  ('PR-09', 'FINANCIAL', FALSE),
  ('PR-10', 'FINANCIAL', FALSE),
  ('PR-11', 'FINANCIAL', FALSE),
  ('PR-12', 'FINANCIAL', FALSE),
  ('PR-13', 'FINANCIAL', FALSE),
  ('PR-14', 'FINANCIAL', FALSE),
  ('PR-15', 'FINANCIAL', FALSE),
  ('PR-16', 'FINANCIAL', FALSE),
  ('PR-17', 'OPERATIONAL', FALSE),
  ('PR-18', 'OPERATIONAL', FALSE),
  ('PR-19', 'FINANCIAL', FALSE),
  ('PR-20', 'FINANCIAL', FALSE),
  ('PR-21', 'FINANCIAL', FALSE),
  ('PR-22', 'EXECUTIVE', FALSE),
  ('PR-23', 'EXECUTIVE', FALSE),
  ('PR-24', 'EXECUTIVE', FALSE),
  ('PR-25', 'EXECUTIVE', FALSE)
ON CONFLICT (report_id) DO UPDATE SET access_level = EXCLUDED.access_level, patient_level = EXCLUDED.patient_level;

CREATE OR REPLACE FUNCTION public.fn_report_role_levels(p_role TEXT) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo') THEN ARRAY['OPERATIONAL', 'FINANCIAL', 'EXECUTIVE']
    WHEN p_role IN ('finance', 'billing_rcm', 'biller') THEN ARRAY['OPERATIONAL', 'FINANCIAL']
    WHEN p_role IN ('clinical_director', 'clinical_manager', 'scheduler', 'coder', 'surgeon', 'viewer', 'read_only') THEN ARRAY['OPERATIONAL']
    ELSE ARRAY[]::TEXT[] END
$$;

CREATE OR REPLACE FUNCTION public.fn_authorize_report(
  p_facility_id UUID,
  p_report_id TEXT,
  p_include_phi BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_export JSONB;
  v_level TEXT;
  v_patient BOOLEAN;
  v_role TEXT;
BEGIN
  SELECT access_level, patient_level INTO v_level, v_patient FROM public.rpt_report_access WHERE report_id = p_report_id;
  IF v_level IS NULL THEN
    RETURN jsonb_build_object('allowed', FALSE, 'phi_allowed', FALSE, 'reason', 'UNKNOWN_REPORT');
  END IF;
  v_export := public.fn_authorize_export(p_facility_id, 'REPORT:' || p_report_id, COALESCE(p_include_phi, FALSE) AND v_patient);
  IF (v_export ->> 'allowed')::BOOLEAN IS NOT TRUE THEN
    RETURN v_export || jsonb_build_object('report_id', p_report_id);
  END IF;
  v_role := v_export ->> 'role';
  IF NOT (v_level = ANY (public.fn_report_role_levels(v_role))) THEN
    RETURN jsonb_build_object('allowed', FALSE, 'phi_allowed', FALSE, 'role', v_role, 'report_id', p_report_id, 'access_level', v_level, 'reason', 'ROLE_NOT_PERMITTED');
  END IF;
  RETURN jsonb_build_object('allowed', TRUE, 'phi_allowed', COALESCE((v_export ->> 'phi_allowed')::BOOLEAN, FALSE), 'role', v_role,
    'report_id', p_report_id, 'access_level', v_level, 'patient_level', v_patient, 'reason', 'OK');
END;
$$;
REVOKE ALL ON FUNCTION public.fn_authorize_report(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_authorize_report(UUID, TEXT, BOOLEAN) TO authenticated, service_role;

ALTER TABLE public.rpt_executions
  ADD COLUMN IF NOT EXISTS report_version VARCHAR(16),
  ADD COLUMN IF NOT EXISTS calculation_version VARCHAR(32),
  ADD COLUMN IF NOT EXISTS period_start DATE,
  ADD COLUMN IF NOT EXISTS period_end DATE,
  ADD COLUMN IF NOT EXISTS dataset_as_of DATE,
  ADD COLUMN IF NOT EXISTS data_quality_status VARCHAR(24),
  ADD COLUMN IF NOT EXISTS phi_included BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS error_message TEXT,
  ADD COLUMN IF NOT EXISTS generated_by_uid UUID;

CREATE OR REPLACE FUNCTION public.fn_record_report_run(
  p_facility_id UUID,
  p_report_id TEXT,
  p_report_version TEXT,
  p_calculation_version TEXT,
  p_export_format TEXT,
  p_period_start DATE,
  p_period_end DATE,
  p_as_of DATE,
  p_filters JSONB,
  p_row_count INT,
  p_completeness TEXT,
  p_phi_included BOOLEAN,
  p_succeeded BOOLEAN,
  p_error TEXT,
  p_content_sha256 TEXT,
  p_file_name TEXT,
  p_byte_size INT,
  p_duration_ms INT
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_auth JSONB;
  v_exec UUID;
  v_code TEXT;
  v_email TEXT := COALESCE(auth.jwt() ->> 'email', auth.uid()::TEXT);
  v_watermarked BOOLEAN := p_completeness IS DISTINCT FROM 'COMPLETE';
BEGIN
  v_auth := public.fn_authorize_report(p_facility_id, p_report_id, COALESCE(p_phi_included, FALSE));
  IF (v_auth ->> 'allowed')::BOOLEAN IS NOT TRUE THEN
    IF auth.uid() IS NOT NULL AND p_facility_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.facilities WHERE id = p_facility_id) THEN
      INSERT INTO public.rpt_access_audit (facility_id, report_code, action_type, actor_email, actor_role, access_granted, denial_reason, sha256_seal)
      VALUES (p_facility_id, LEFT(p_report_id, 48), 'ACCESS_DENIED', LEFT(v_email, 128), LEFT(COALESCE(v_auth ->> 'role', 'none'), 64), FALSE, v_auth ->> 'reason', 'n/a');
    END IF;
    RETURN jsonb_build_object('recorded', FALSE, 'reason', v_auth ->> 'reason');
  END IF;
  IF COALESCE(p_phi_included, FALSE) AND (v_auth ->> 'phi_allowed')::BOOLEAN IS NOT TRUE THEN
    RETURN jsonb_build_object('recorded', FALSE, 'reason', 'PHI_ROLE_REQUIRED');
  END IF;
  IF p_export_format NOT IN ('PDF', 'CSV', 'XLSX') THEN
    RETURN jsonb_build_object('recorded', FALSE, 'reason', 'INVALID_FORMAT');
  END IF;
  IF p_succeeded AND (p_content_sha256 IS NULL OR p_content_sha256 !~ '^[0-9a-f]{64}$') THEN
    RETURN jsonb_build_object('recorded', FALSE, 'reason', 'INVALID_CHECKSUM');
  END IF;
  IF p_completeness IS NOT NULL AND p_completeness NOT IN ('COMPLETE', 'PARTIAL', 'INCOMPLETE', 'ASSUMPTION_BASED', 'UNAVAILABLE') THEN
    RETURN jsonb_build_object('recorded', FALSE, 'reason', 'INVALID_COMPLETENESS');
  END IF;

  v_code := 'RPT-' || to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::TEXT), 1, 8);
  INSERT INTO public.rpt_executions (facility_id, execution_code, report_code, generation_mode, filter_snapshot_json, export_format, row_count,
      trust_gate_status, status, duration_ms, generated_by, sha256_report_seal, report_version, calculation_version, period_start, period_end,
      dataset_as_of, data_quality_status, phi_included, error_message, generated_by_uid)
  VALUES (p_facility_id, v_code, LEFT(p_report_id, 48), 'ON_DEMAND', COALESCE(p_filters, '{}'::jsonb), p_export_format, GREATEST(COALESCE(p_row_count, 0), 0),
      CASE WHEN v_watermarked THEN 'PROVISIONAL_WATERMARKED' ELSE 'CERTIFIED' END,
      CASE WHEN p_succeeded THEN 'COMPLETED' ELSE 'FAILED' END, GREATEST(COALESCE(p_duration_ms, 0), 0), LEFT(v_email, 128),
      COALESCE(p_content_sha256, 'n/a'), LEFT(p_report_version, 16), LEFT(p_calculation_version, 32), p_period_start, p_period_end,
      p_as_of, p_completeness, COALESCE(p_phi_included, FALSE), LEFT(p_error, 2000), auth.uid())
  RETURNING id INTO v_exec;

  IF p_succeeded THEN
    INSERT INTO public.rpt_export_artifacts (facility_id, execution_id, artifact_code, export_format, file_name, byte_size, is_watermarked,
        watermark_text, content_checksum_sha256, exported_by)
    VALUES (p_facility_id, v_exec, v_code || '-' || p_export_format, p_export_format, LEFT(p_file_name, 160), GREATEST(COALESCE(p_byte_size, 0), 0),
        v_watermarked, CASE WHEN v_watermarked THEN LEFT('Completeness: ' || p_completeness, 160) END, p_content_sha256, LEFT(v_email, 128));
  END IF;
  INSERT INTO public.rpt_access_audit (facility_id, report_code, execution_id, action_type, actor_email, actor_role, access_granted, sha256_seal)
  VALUES (p_facility_id, LEFT(p_report_id, 48), v_exec, CASE WHEN p_succeeded THEN 'EXPORT_DOWNLOAD' ELSE 'GENERATE_RUN' END,
      LEFT(v_email, 128), LEFT(v_auth ->> 'role', 64), TRUE, COALESCE(p_content_sha256, 'n/a'));

  RETURN jsonb_build_object('recorded', TRUE, 'execution_id', v_exec, 'execution_code', v_code,
    'status', CASE WHEN p_succeeded THEN 'COMPLETED' ELSE 'FAILED' END);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_record_report_run(UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE, DATE, JSONB, INT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_record_report_run(UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE, DATE, JSONB, INT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, TEXT, INT, INT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_list_report_runs(p_facility_id UUID, p_limit INT DEFAULT 50)
RETURNS TABLE (
  execution_id UUID, execution_code TEXT, report_id TEXT, report_version TEXT, calculation_version TEXT, export_format TEXT,
  status TEXT, trust_gate_status TEXT, data_quality_status TEXT, period_start DATE, period_end DATE, dataset_as_of DATE,
  row_count INT, phi_included BOOLEAN, generated_by TEXT, error_message TEXT, file_name TEXT, byte_size INT,
  content_checksum_sha256 TEXT, created_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role TEXT;
BEGIN
  v_role := public.fn_authorize_export(p_facility_id, 'REPORT_HISTORY', FALSE) ->> 'role';
  IF v_role IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT e.id, e.execution_code::TEXT, e.report_code::TEXT, e.report_version::TEXT, e.calculation_version::TEXT, e.export_format::TEXT,
         e.status::TEXT, e.trust_gate_status::TEXT, e.data_quality_status::TEXT, e.period_start, e.period_end, e.dataset_as_of,
         e.row_count, e.phi_included, e.generated_by::TEXT, e.error_message, a.file_name::TEXT, a.byte_size, a.content_checksum_sha256::TEXT, e.created_at
  FROM public.rpt_executions e
  LEFT JOIN public.rpt_export_artifacts a ON a.execution_id = e.id
  LEFT JOIN public.rpt_report_access ra ON ra.report_id = e.report_code
  WHERE e.facility_id = p_facility_id
    AND (ra.access_level IS NULL OR ra.access_level = ANY (public.fn_report_role_levels(v_role)))
  ORDER BY e.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 500);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_list_report_runs(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_list_report_runs(UUID, INT) TO authenticated, service_role;

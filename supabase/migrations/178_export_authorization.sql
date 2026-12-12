-- 178: Server-side export authorization (reporting remediation phase 1B). Additive, reversible.
-- Decides, from facility_memberships (never from client claims), whether the caller may export
-- data for a facility and whether patient-identifying columns may be included.
--   * any active member of the facility may export de-identified / aggregate data
--   * patient-identifying (PHI) columns require a minimum-necessary role
-- The client calls this before generating a file and logs the export through
-- fn_log_export_audit_event (migration 176). RLS remains the boundary for the rows themselves.

CREATE OR REPLACE FUNCTION public.fn_authorize_export(
  p_facility_id UUID,
  p_export_type TEXT,
  p_contains_phi BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_phi_roles CONSTANT TEXT[] := ARRAY['super_admin', 'org_admin', 'facility_admin', 'billing_rcm', 'biller'];
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('allowed', FALSE, 'phi_allowed', FALSE, 'reason', 'UNAUTHENTICATED');
  END IF;
  IF p_facility_id IS NULL THEN
    RETURN jsonb_build_object('allowed', FALSE, 'phi_allowed', FALSE, 'reason', 'FACILITY_REQUIRED');
  END IF;

  SELECT fm.role INTO v_role
  FROM public.facility_memberships fm
  WHERE fm.user_id = v_uid AND fm.facility_id = p_facility_id AND fm.is_active
  LIMIT 1;

  IF v_role IS NULL THEN
    -- Platform super admins may act on any facility.
    SELECT 'super_admin' INTO v_role
    FROM public.facility_memberships fm
    WHERE fm.user_id = v_uid AND fm.role = 'super_admin' AND fm.is_active
    LIMIT 1;
  END IF;

  IF v_role IS NULL THEN
    RETURN jsonb_build_object('allowed', FALSE, 'phi_allowed', FALSE, 'reason', 'NOT_A_FACILITY_MEMBER');
  END IF;

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'phi_allowed', COALESCE(p_contains_phi, FALSE) AND v_role = ANY (v_phi_roles),
    'role', v_role,
    'export_type', p_export_type,
    'reason', CASE
      WHEN COALESCE(p_contains_phi, FALSE) AND NOT (v_role = ANY (v_phi_roles)) THEN 'PHI_ROLE_REQUIRED'
      ELSE 'OK' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_authorize_export(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_authorize_export(UUID, TEXT, BOOLEAN) TO authenticated, service_role;

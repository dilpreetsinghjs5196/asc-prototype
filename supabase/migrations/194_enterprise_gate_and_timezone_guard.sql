-- 194: Two forward fixes. Safe to re-run.
-- Local/staging migration only; do not deploy to production without authorization.
--
-- 1. fn_authorize_enterprise_report (191) treated report id PR-168 as the consolidated enterprise
--    report. PR-168 is now Claim Denial Reasons (192), so only H11 is gated. An empty facility list
--    used to be authorized; it is now rejected.
-- 2. One facility with an unrecognized time zone makes the surgeon and reporting views (179, 187)
--    fail for everyone who can read it. New or changed time zones are now validated on write.
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_authorize_enterprise_report(
  p_organization_id UUID,
  p_facility_ids UUID[],
  p_report_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_member RECORD;
  v_enabled BOOLEAN := FALSE;
  v_bad_fac INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_member
  FROM public.organization_memberships
  WHERE organization_id = p_organization_id
    AND user_id = v_uid
    AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORBIDDEN: user lacks active organization membership' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(cardinality(p_facility_ids), 0) = 0 THEN
    RAISE EXCEPTION 'FACILITY_REQUIRED: at least one facility must be requested' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(consolidated_reporting_enabled, FALSE) INTO v_enabled
  FROM public.enterprise_feature_flags
  WHERE organization_id = p_organization_id;

  IF p_report_id = 'H11' AND NOT COALESCE(v_enabled, FALSE) THEN
    RAISE EXCEPTION 'FEATURE_DISABLED: consolidated reporting is disabled pending business acceptance' USING ERRCODE = '42501';
  END IF;

  -- Verify every requested facility belongs to this organization
  SELECT COUNT(*) INTO v_bad_fac
  FROM unnest(p_facility_ids) AS req(fid)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.facilities f
    WHERE f.id = req.fid AND f.organization_id = p_organization_id
  );

  IF v_bad_fac > 0 THEN
    RAISE EXCEPTION 'CROSS_ORGANIZATION_VIOLATION: facility outside organization scope' USING ERRCODE = '42501';
  END IF;

  -- Verify explicit facility group restriction if configured on membership
  IF v_member.allowed_facility_ids IS NOT NULL THEN
    SELECT COUNT(*) INTO v_bad_fac
    FROM unnest(p_facility_ids) AS req(fid)
    WHERE NOT (req.fid = ANY(v_member.allowed_facility_ids));
    IF v_bad_fac > 0 THEN
      RAISE EXCEPTION 'FORBIDDEN: facility not in user authorized facility group' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'authorized', TRUE,
    'organization_id', p_organization_id,
    'org_role', v_member.org_role,
    'report_id', p_report_id,
    'facility_count', cardinality(p_facility_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_authorize_enterprise_report(UUID, UUID[], TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_authorize_enterprise_report(UUID, UUID[], TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.fn_validate_facility_timezone()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE(NEW.timezone, '') <> '' THEN
    BEGIN
      PERFORM NOW() AT TIME ZONE NEW.timezone;
    EXCEPTION WHEN invalid_parameter_value THEN
      RAISE EXCEPTION 'INVALID_TIMEZONE: % is not a recognized time zone', NEW.timezone USING ERRCODE = '22023';
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_facility_timezone ON public.facilities;
CREATE TRIGGER trg_validate_facility_timezone
  BEFORE INSERT OR UPDATE OF timezone ON public.facilities
  FOR EACH ROW EXECUTE FUNCTION public.fn_validate_facility_timezone();

COMMIT;

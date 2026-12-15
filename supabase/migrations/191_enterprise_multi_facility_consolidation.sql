-- 191: Enterprise Multi-Facility & Organization Consolidation Architecture (H10, H11)
-- Disabled by default per organization until staging & business acceptance.
-- Enforces strict cross-organization isolation, explicit facility groups, and auditable authorization.

CREATE TABLE IF NOT EXISTS public.organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  org_role TEXT NOT NULL CHECK (org_role IN ('org_owner', 'org_cfo', 'org_analyst', 'org_auditor')),
  allowed_facility_ids UUID[] NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.enterprise_intercompany_eliminations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL CHECK (period_month ~ '^\d{4}-\d{2}$'),
  source_facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE RESTRICT,
  target_facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE RESTRICT,
  account_category TEXT NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'VOID')),
  approved_by UUID NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (source_facility_id <> target_facility_id)
);

CREATE TABLE IF NOT EXISTS public.enterprise_feature_flags (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  consolidated_reporting_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID NULL REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_intercompany_eliminations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_intercompany_eliminations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enterprise_feature_flags FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.organization_memberships FROM anon, PUBLIC;
REVOKE ALL ON public.enterprise_intercompany_eliminations FROM anon, PUBLIC;
REVOKE ALL ON public.enterprise_feature_flags FROM anon, PUBLIC;

GRANT SELECT ON public.organization_memberships TO authenticated;
GRANT SELECT ON public.enterprise_intercompany_eliminations TO authenticated;
GRANT SELECT ON public.enterprise_feature_flags TO authenticated;

CREATE POLICY rls191_org_members_select ON public.organization_memberships
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_memberships m
      WHERE m.organization_id = organization_memberships.organization_id
        AND m.user_id = auth.uid()
        AND m.is_active = TRUE
    )
  );

CREATE POLICY rls191_eliminations_select ON public.enterprise_intercompany_eliminations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_memberships m
      WHERE m.organization_id = enterprise_intercompany_eliminations.organization_id
        AND m.user_id = auth.uid()
        AND m.is_active = TRUE
    )
  );

CREATE POLICY rls191_flags_select ON public.enterprise_feature_flags
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_memberships m
      WHERE m.organization_id = enterprise_feature_flags.organization_id
        AND m.user_id = auth.uid()
        AND m.is_active = TRUE
    )
  );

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

  SELECT COALESCE(consolidated_reporting_enabled, FALSE) INTO v_enabled
  FROM public.enterprise_feature_flags
  WHERE organization_id = p_organization_id;

  IF p_report_id IN ('H11', 'PR-168') AND NOT COALESCE(v_enabled, FALSE) THEN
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
    'facility_count', COALESCE(array_length(p_facility_ids, 1), 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_authorize_enterprise_report(UUID, UUID[], TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_authorize_enterprise_report(UUID, UUID[], TEXT) TO authenticated;

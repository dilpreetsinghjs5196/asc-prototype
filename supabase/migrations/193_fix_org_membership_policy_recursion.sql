-- 193: Fix infinite recursion in the organization_memberships read policy created by 191.
-- The policy queried its own table, so every authenticated read of organization_memberships,
-- enterprise_intercompany_eliminations and enterprise_feature_flags failed.
-- Access is unchanged: active members of an organization can read that organization's rows.
CREATE OR REPLACE FUNCTION public.fn_is_active_org_member(p_organization_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_memberships m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = auth.uid()
      AND m.is_active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.fn_is_active_org_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_is_active_org_member(UUID) TO authenticated;

DROP POLICY IF EXISTS rls191_org_members_select ON public.organization_memberships;
CREATE POLICY rls191_org_members_select ON public.organization_memberships
  FOR SELECT TO authenticated
  USING (public.fn_is_active_org_member(organization_id));

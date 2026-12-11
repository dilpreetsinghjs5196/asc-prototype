-- ==============================================================================
-- Rollback: 173_backend_rls_and_function_hardening_down.sql
-- Purpose: Restores prior user_has_facility_role signature if rollback is requested.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.user_has_facility_role(p_facility_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.facility_memberships fm
        WHERE fm.user_id = auth.uid()
          AND fm.facility_id = p_facility_id
          AND fm.role = ANY(p_roles)
          AND fm.is_active = TRUE
    );
$$;

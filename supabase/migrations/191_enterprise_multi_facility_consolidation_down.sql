-- 191 DOWN: Safely roll back enterprise multi-facility consolidation objects
DROP FUNCTION IF EXISTS public.fn_authorize_enterprise_report(UUID, UUID[], TEXT);
DROP TABLE IF EXISTS public.enterprise_feature_flags;
DROP TABLE IF EXISTS public.enterprise_intercompany_eliminations;
DROP TABLE IF EXISTS public.organization_memberships;

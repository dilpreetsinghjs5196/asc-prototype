-- Additive performance fix for audit_logs statement timeout (57014).
-- Adds a composite index matching getAuditLogs() filter + sort order:
--   WHERE facility_id = ? ORDER BY timestamp DESC LIMIT 50

CREATE INDEX IF NOT EXISTS idx_audit_logs_facility_timestamp_desc
  ON public.audit_logs (facility_id, "timestamp" DESC);

-- Also optimize the SELECT RLS policy so get_auth_user_facilities() is evaluated
-- once per query (initPlan) instead of per row.
DROP POLICY IF EXISTS "Authorized Roles Can View Audit Logs" ON public.audit_logs;
CREATE POLICY "Authorized Roles Can View Audit Logs"
ON public.audit_logs
FOR SELECT
TO authenticated
USING (
    (
        facility_id IS NOT NULL
        AND facility_id IN (SELECT facility_id FROM public.get_auth_user_facilities())
        AND (
            public.user_has_facility_role(
                facility_id,
                ARRAY['super_admin', 'org_admin', 'facility_admin', 'clinical_manager', 'clinical_director', 'cfo', 'biller']
            )
            OR public.has_permission(facility_id, 'audit.view_clinical')
            OR public.has_permission(facility_id, 'audit.view_financial')
            OR public.has_permission(facility_id, 'audit.view_security')
        )
    )
    OR
    (
        facility_id IS NULL
        AND (SELECT public.user_has_facility_role(NULL, ARRAY['super_admin', 'org_admin']))
    )
);

-- 182: Reporting table lockdown (Phase 3). Additive; no earlier migration is edited.
--
-- Finding (verified in PGlite after migrations 001-181):
--   * The migration-138 GUC policies (app.current_facility_id) are no longer present. Migration 176
--     replaced them with membership-based rls176_* policies, and no policy or function in the schema
--     reads app.current_facility_id. A client-controlled facility setting therefore cannot authorize
--     access on its own.
--   * Residual risk: rls176_insert/update/delete let any non-viewer member write rpt_executions,
--     rpt_export_artifacts and rpt_access_audit directly (forge or rewrite report history, edit or
--     delete audit rows). anon and authenticated also hold TRUNCATE (which bypasses RLS), TRIGGER
--     and REFERENCES on every rpt_* table from platform default privileges.
--
-- Fix:
--   * History and audit tables become write-only through the SECURITY DEFINER functions of
--     migrations 176/181 (fn_record_report_run, fn_log_export_audit_event). Direct DML is revoked
--     and the write policies are dropped.
--   * Direct SELECT on history/audit tables is limited to facility administrators; members read
--     report history through fn_list_report_runs, which filters by report access level.
--   * Ordering: 182 must run after 176. Re-running 176 later re-creates rls176_* policies on these
--     three tables; re-apply 182 afterwards (it is idempotent).
--   * TRUNCATE, TRIGGER and REFERENCES are revoked from anon and authenticated on all rpt_* tables;
--     anon loses every privilege on rpt_* tables.

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['rpt_definitions', 'rpt_configs', 'rpt_schedules', 'rpt_saved_filters',
                           'rpt_executions', 'rpt_export_artifacts', 'rpt_access_audit', 'rpt_report_access'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
      EXECUTE format('REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.%I FROM authenticated', t);
    END IF;
  END LOOP;

  FOREACH t IN ARRAY ARRAY['rpt_executions', 'rpt_export_artifacts', 'rpt_access_audit'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM authenticated', t);
      EXECUTE format('DROP POLICY IF EXISTS rls176_insert ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS rls176_update ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS rls176_delete ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS rls176_select ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS rls182_admin_select ON public.%I', t);
      -- Inline membership check (does not depend on 176 helpers, so 182 applies on any upgrade path).
      EXECUTE format($p$CREATE POLICY rls182_admin_select ON public.%I FOR SELECT TO authenticated USING (
        facility_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.facility_memberships fm
          WHERE fm.user_id = auth.uid() AND fm.facility_id = %I.facility_id AND fm.is_active
            AND fm.role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo')))$p$, t, t);
    END IF;
  END LOOP;
END;
$$;

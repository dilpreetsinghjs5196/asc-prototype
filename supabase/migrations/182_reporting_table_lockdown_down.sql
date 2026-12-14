-- Rollback of 182: restores the migration-176 policies and grants on reporting tables.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['rpt_executions', 'rpt_export_artifacts', 'rpt_access_audit'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS rls182_admin_select ON public.%I', t);
      EXECUTE format('CREATE POLICY rls176_select ON public.%I FOR SELECT TO authenticated USING (public.fn_rls_can_read_facility(facility_id))', t);
      EXECUTE format('CREATE POLICY rls176_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.fn_rls_can_write_facility(facility_id))', t);
      EXECUTE format('CREATE POLICY rls176_update ON public.%I FOR UPDATE TO authenticated USING (public.fn_rls_can_write_facility(facility_id)) WITH CHECK (public.fn_rls_can_write_facility(facility_id))', t);
      EXECUTE format('CREATE POLICY rls176_delete ON public.%I FOR DELETE TO authenticated USING (public.fn_rls_can_admin_facility(facility_id))', t);
      EXECUTE format('GRANT INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    END IF;
  END LOOP;
END;
$$;

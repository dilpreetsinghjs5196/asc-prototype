-- Rollback for 184. Restores the 176 facility-scoped write policies on the schedule tables and removes the
-- operational-domain extension of the 183 store.
-- SECURITY: it deliberately does NOT restore the insecure pre-184 state: no anon privileges, no client
-- TRUNCATE/TRIGGER/REFERENCES, and no 077 "Tenant Scoped Operating Rooms Access" (any member, FOR ALL) policy.
-- REQUIRED FOLLOW-UP: re-run 183_facility_financial_inputs.sql (idempotent) to restore the 183
-- function bodies and the fin_inputs_read policy. Existing OPERATIONAL inputs block this rollback.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.facility_financial_inputs i JOIN public.fin_input_catalog c USING (input_key) WHERE c.domain = 'OPERATIONAL') THEN
    RAISE EXCEPTION '184 rollback blocked: operational inputs exist; export them first';
  END IF;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['operating_rooms', 'room_staffing_windows', 'room_staffing_exceptions', 'room_closure_events',
                           'or_block_definitions', 'or_block_release_events'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg184_ops_audit ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_ops_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_ops_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_ops_delete ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_member_select ON public.%I', t);
    IF to_regprocedure('public.fn_rls_can_write_facility(uuid)') IS NOT NULL THEN
      EXECUTE format('CREATE POLICY rls176_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.fn_rls_can_write_facility(facility_id))', t);
      EXECUTE format('CREATE POLICY rls176_update ON public.%I FOR UPDATE TO authenticated USING (public.fn_rls_can_write_facility(facility_id)) WITH CHECK (public.fn_rls_can_write_facility(facility_id))', t);
      EXECUTE format('CREATE POLICY rls176_delete ON public.%I FOR DELETE TO authenticated USING (public.fn_rls_can_admin_facility(facility_id))', t);
    END IF;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.%I FROM authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS fin_inputs_read ON public.facility_financial_inputs;
DROP TABLE IF EXISTS public.ops_schedule_audit; -- its policies reference fn_ops_role
DROP FUNCTION IF EXISTS public.fn_ops_schedule(UUID, DATE, DATE);
DROP FUNCTION IF EXISTS public.fn_ops_block_occurs(TEXT, INT, DATE, DATE);
DROP FUNCTION IF EXISTS public.fn_ops_schedule_audit();
DROP FUNCTION IF EXISTS public.fn_ops_can_edit(UUID);
DROP FUNCTION IF EXISTS public.fn_ops_can_read(UUID);
DROP FUNCTION IF EXISTS public.fn_ops_role(UUID);
DROP FUNCTION IF EXISTS public.fn_fin_input__ops_check(JSONB);
DROP FUNCTION IF EXISTS public.fn_fin_input_can_read_key(UUID, TEXT);
DROP FUNCTION IF EXISTS public.fn_fin_input_permits(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.fn_fin_input_key_domain(TEXT);
DELETE FROM public.fin_input_catalog WHERE domain = 'OPERATIONAL';
ALTER TABLE public.fin_input_catalog DROP CONSTRAINT IF EXISTS fin_input_catalog_domain_check;
ALTER TABLE public.fin_input_catalog DROP COLUMN IF EXISTS domain;
ALTER TABLE public.fin_input_catalog DROP CONSTRAINT IF EXISTS fin_input_catalog_unit_check;
ALTER TABLE public.fin_input_catalog ADD CONSTRAINT fin_input_catalog_unit_check CHECK (unit IN ('USD', 'PERCENT', 'CASES', 'WEEKS', 'MULTIPLE', 'SCHEDULE'));

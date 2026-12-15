-- 184: Authoritative operational settings (Phase 3). Additive; 077-083 and 183 files are not edited.
--
-- Actual operational schedules REUSE the existing model (no new schedule tables):
--   operating_rooms (077)            rooms, room type (OR / PROCEDURE_ROOM ...), status, turnover, effective dates
--   room_staffing_windows (078)      opening/closing time and staffed minutes per room and weekday, effective dates
--   room_staffing_exceptions (078)   dated overtime / early-close adjustments
--   room_closure_events (078)        holidays, maintenance, closures (room or facility-wide)
--   or_block_definitions (079)       surgeon / group block allocation, weekday, recurrence, effective dates
--   or_block_release_events (080)    released block time
-- Planning ASSUMPTIONS (prime time, planned hours, turnover, max cases, FTE) are versioned, approval-
-- controlled rows in the 183 store under a new OPERATIONAL domain, so actuals and assumptions stay apart.
--
-- 1. Security: the 077 legacy policy "Tenant Scoped Operating Rooms Access" (FOR ALL, any member) let
--    viewers and billers write operating rooms; anon held every table privilege on these tables. Both
--    removed. Writes are limited to operational roles; reads to facility members (unchanged).
-- 2. Reproducibility: effective-dated rows reconstruct any past schedule; an append-only audit trigger
--    records every in-place insert/update/delete (old and new row) on the schedule tables.
-- 3. fn_ops_schedule(facility, start, end): the single server-side source for available room minutes
--    (staffing windows effective on each date, plus exceptions, minus closures) and expanded blocks.
--    A room/date without a staffing window has NO available minutes value: utilization is unavailable,
--    never defaulted.
-- 4. 183 store becomes domain-aware: FINANCIAL keys keep the finance/CFO rules; OPERATIONAL keys are
--    entered by admins, clinical director/manager, scheduler and approved by admins / clinical director.
-- Ordering: run after 176 and 183. Re-apply 184 after any re-run of 176 (176 recreates write policies).

-- ---------------------------------------------------------------- operational role helpers
CREATE OR REPLACE FUNCTION public.fn_ops_role(p_facility_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT fm.role FROM public.facility_memberships fm
      WHERE fm.user_id = auth.uid() AND fm.facility_id = p_facility_id AND fm.is_active LIMIT 1),
    (SELECT 'super_admin' FROM public.facility_memberships fm
      WHERE fm.user_id = auth.uid() AND fm.role = 'super_admin' AND fm.is_active LIMIT 1));
$$;

CREATE OR REPLACE FUNCTION public.fn_ops_can_edit(p_facility_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND p_facility_id IS NOT NULL AND COALESCE(public.fn_ops_role(p_facility_id) = ANY (ARRAY[
    'super_admin', 'org_admin', 'facility_admin', 'clinical_director', 'clinical_manager', 'scheduler']), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.fn_ops_can_read(p_facility_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND p_facility_id IS NOT NULL AND public.fn_ops_role(p_facility_id) IS NOT NULL;
$$;

-- ---------------------------------------------------------------- 1. lock down schedule tables
CREATE TABLE IF NOT EXISTS public.ops_schedule_audit (
  id BIGSERIAL PRIMARY KEY,
  facility_id UUID,
  table_name TEXT NOT NULL,
  row_id UUID,
  action TEXT NOT NULL,
  old_row JSONB,
  new_row JSONB,
  actor UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_ops_schedule_audit_fac ON public.ops_schedule_audit (facility_id, table_name, created_at);

CREATE OR REPLACE FUNCTION public.fn_ops_schedule_audit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  n JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
BEGIN
  INSERT INTO public.ops_schedule_audit (facility_id, table_name, row_id, action, old_row, new_row, actor)
  VALUES (COALESCE((n ->> 'facility_id')::UUID, (o ->> 'facility_id')::UUID), TG_TABLE_NAME,
    COALESCE((n ->> 'id')::UUID, (o ->> 'id')::UUID), TG_OP, o, n, auth.uid());
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_ops_schedule_audit() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Tenant Scoped Operating Rooms Access" ON public.operating_rooms;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['operating_rooms', 'room_staffing_windows', 'room_staffing_exceptions', 'room_closure_events',
                           'or_block_definitions', 'or_block_release_events'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.%I FROM authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS rls176_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls176_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls176_delete ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_ops_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_ops_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_ops_delete ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS rls184_member_select ON public.%I', t);
    EXECUTE format('CREATE POLICY rls184_ops_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.fn_ops_can_edit(facility_id))', t);
    EXECUTE format('CREATE POLICY rls184_ops_update ON public.%I FOR UPDATE TO authenticated USING (public.fn_ops_can_edit(facility_id)) WITH CHECK (public.fn_ops_can_edit(facility_id))', t);
    EXECUTE format('CREATE POLICY rls184_ops_delete ON public.%I FOR DELETE TO authenticated USING (public.fn_ops_can_edit(facility_id))', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'rls176_select') THEN
      EXECUTE format('CREATE POLICY rls184_member_select ON public.%I FOR SELECT TO authenticated USING (public.fn_ops_can_read(facility_id))', t);
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg184_ops_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg184_ops_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_ops_schedule_audit()', t);
  END LOOP;
END $$;

ALTER TABLE public.ops_schedule_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_schedule_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_schedule_audit TO authenticated;
REVOKE ALL ON SEQUENCE public.ops_schedule_audit_id_seq FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS ops_audit_admin_read ON public.ops_schedule_audit;
CREATE POLICY ops_audit_admin_read ON public.ops_schedule_audit FOR SELECT TO authenticated USING (
  COALESCE(public.fn_ops_role(facility_id) = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'clinical_director']), FALSE));

-- ---------------------------------------------------------------- 3. authoritative schedule
-- Weekday occurrence check for a block on a date (recurrence types of migration 079).
CREATE OR REPLACE FUNCTION public.fn_ops_block_occurs(p_recurrence TEXT, p_dow INT, p_anchor DATE, p_date DATE)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_recurrence = 'ONE_TIME' THEN p_date = p_anchor
    WHEN EXTRACT(DOW FROM p_date)::INT <> p_dow THEN FALSE
    WHEN p_recurrence = 'WEEKLY' THEN TRUE
    -- Alternate weeks: week A is the week containing the block's effective start date.
    WHEN p_recurrence = 'EVERY_OTHER_WEEK_A' THEN ((p_date - date_trunc('week', p_anchor)::DATE) / 7) % 2 = 0
    WHEN p_recurrence = 'EVERY_OTHER_WEEK_B' THEN ((p_date - date_trunc('week', p_anchor)::DATE) / 7) % 2 = 1
    WHEN p_recurrence LIKE 'MONTHLY_%' THEN ((EXTRACT(DAY FROM p_date)::INT - 1) / 7 + 1) = substring(p_recurrence FROM 'MONTHLY_(\d)')::INT
    ELSE FALSE END;
$$;

CREATE OR REPLACE FUNCTION public.fn_ops_schedule(p_facility_id UUID, p_start DATE, p_end DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rooms JSONB;
  v_days JSONB;
  v_blocks JSONB;
BEGIN
  IF NOT public.fn_ops_can_read(p_facility_id) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_AUTHORIZED'); END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR p_end - p_start > 1100 THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'INVALID_RANGE');
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('room_id', r.id, 'room', r.room_number, 'name', r.room_name, 'room_type', r.room_type,
      'status', r.operating_status, 'turnover_minutes', r.standard_turnover_minutes, 'effective_start', r.effective_start_date,
      'effective_end', r.effective_end_date) ORDER BY r.room_number), '[]'::jsonb)
    INTO v_rooms FROM public.operating_rooms r
    WHERE r.facility_id = p_facility_id AND r.is_active AND r.effective_start_date <= p_end
      AND (r.effective_end_date IS NULL OR r.effective_end_date >= p_start);

  WITH d AS (SELECT gs::DATE AS day FROM generate_series(p_start, p_end, INTERVAL '1 day') gs),
  rm AS (
    SELECT r.id, r.room_number, d.day FROM public.operating_rooms r CROSS JOIN d
    WHERE r.facility_id = p_facility_id AND r.is_active AND r.effective_start_date <= d.day
      AND (r.effective_end_date IS NULL OR r.effective_end_date >= d.day)
  ),
  win AS (
    SELECT rm.id, rm.day, min(w.start_time) AS open_time, max(w.end_time) AS close_time,
      sum(w.gross_staffed_minutes)::INT AS staffed
    FROM rm JOIN public.room_staffing_windows w ON w.operating_room_id = rm.id AND w.is_active
      AND w.day_of_week = EXTRACT(DOW FROM rm.day)::INT AND w.effective_start_date <= rm.day
      AND (w.effective_end_date IS NULL OR w.effective_end_date >= rm.day)
    GROUP BY rm.id, rm.day
  ),
  exc AS (
    SELECT e.operating_room_id AS id, e.exception_date AS day, sum(e.adjustment_minutes)::INT AS adj
    FROM public.room_staffing_exceptions e WHERE e.facility_id = p_facility_id AND e.exception_date BETWEEN p_start AND p_end
    GROUP BY 1, 2
  ),
  clo AS (
    SELECT rm.id, rm.day, bool_or(c.is_all_day) AS all_day, sum(CASE WHEN c.is_all_day THEN 0 ELSE c.deducted_denominator_minutes END)::INT AS deducted,
      string_agg(DISTINCT c.closure_type, ', ') AS types
    FROM rm JOIN public.room_closure_events c ON c.facility_id = p_facility_id AND c.closure_date = rm.day
      AND (c.operating_room_id IS NULL OR c.operating_room_id = rm.id)
    GROUP BY rm.id, rm.day
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('date', rm.day, 'room', rm.room_number, 'room_id', rm.id,
      'open_time', win.open_time, 'close_time', win.close_time,
      'staffed_minutes', win.staffed, 'exception_minutes', COALESCE(exc.adj, 0),
      'closed', COALESCE(clo.all_day, FALSE), 'closure_types', clo.types,
      'available_minutes', CASE WHEN COALESCE(clo.all_day, FALSE) THEN 0
        WHEN win.staffed IS NULL THEN NULL
        ELSE GREATEST(0, win.staffed + COALESCE(exc.adj, 0) - COALESCE(clo.deducted, 0)) END,
      'source', CASE WHEN COALESCE(clo.all_day, FALSE) THEN 'CLOSURE' WHEN win.staffed IS NULL THEN 'NO_STAFFING_WINDOW' ELSE 'STAFFING_WINDOW' END)
      ORDER BY rm.day, rm.room_number), '[]'::jsonb)
    INTO v_days
    FROM rm LEFT JOIN win ON win.id = rm.id AND win.day = rm.day
    LEFT JOIN exc ON exc.id = rm.id AND exc.day = rm.day
    LEFT JOIN clo ON clo.id = rm.id AND clo.day = rm.day;

  WITH d AS (SELECT gs::DATE AS day FROM generate_series(p_start, p_end, INTERVAL '1 day') gs)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('date', d.day, 'block_id', b.id, 'room', r.room_number, 'surgeon', b.owner_name,
      'owner_type', b.owner_type, 'specialty', b.specialty_code, 'start_time', b.start_time, 'end_time', b.end_time,
      'minutes', b.allocated_minutes, 'released_minutes', COALESCE(rel.m, 0), 'closed', COALESCE(clo.c, FALSE),
      'recurrence', b.recurrence_type) ORDER BY d.day, r.room_number, b.start_time), '[]'::jsonb)
    INTO v_blocks
    FROM public.or_block_definitions b JOIN public.operating_rooms r ON r.id = b.operating_room_id
    JOIN d ON b.effective_start_date <= d.day AND (b.effective_end_date IS NULL OR b.effective_end_date >= d.day)
      AND public.fn_ops_block_occurs(b.recurrence_type, b.day_of_week, b.effective_start_date, d.day)
    LEFT JOIN LATERAL (SELECT sum(e.released_minutes)::INT m FROM public.or_block_release_events e
      WHERE e.block_definition_id = b.id AND e.surgery_date = d.day) rel ON TRUE
    LEFT JOIN LATERAL (SELECT bool_or(c.is_all_day) c FROM public.room_closure_events c
      WHERE c.facility_id = p_facility_id AND c.closure_date = d.day AND (c.operating_room_id IS NULL OR c.operating_room_id = b.operating_room_id)) clo ON TRUE
    WHERE b.facility_id = p_facility_id AND b.is_active;

  RETURN jsonb_build_object('ok', TRUE, 'facility_id', p_facility_id, 'start', p_start, 'end', p_end,
    'generated_at', clock_timestamp(), 'rooms', v_rooms, 'room_days', v_days, 'blocks', v_blocks);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_ops_schedule(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_ops_schedule(UUID, DATE, DATE) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_ops_role(UUID), public.fn_ops_can_edit(UUID), public.fn_ops_can_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_ops_role(UUID), public.fn_ops_can_edit(UUID), public.fn_ops_can_read(UUID) TO authenticated, service_role;

-- ---------------------------------------------------------------- 4. domain-aware 183 store
ALTER TABLE public.fin_input_catalog ADD COLUMN IF NOT EXISTS domain VARCHAR(16) NOT NULL DEFAULT 'FINANCIAL';
ALTER TABLE public.fin_input_catalog DROP CONSTRAINT IF EXISTS fin_input_catalog_domain_check;
ALTER TABLE public.fin_input_catalog ADD CONSTRAINT fin_input_catalog_domain_check CHECK (domain IN ('FINANCIAL', 'OPERATIONAL'));
ALTER TABLE public.fin_input_catalog DROP CONSTRAINT IF EXISTS fin_input_catalog_unit_check;
ALTER TABLE public.fin_input_catalog ADD CONSTRAINT fin_input_catalog_unit_check
  CHECK (unit IN ('USD', 'PERCENT', 'CASES', 'WEEKS', 'MULTIPLE', 'SCHEDULE', 'HOURS', 'DAYS', 'MINUTES', 'FTE'));

INSERT INTO public.fin_input_catalog (input_key, input_group, unit, period_kind, value_kind, assumption_only, label, domain) VALUES
  ('OPS_PLANNED_ROOM_HOURS_PER_DAY', 'OPERATIONS', 'HOURS', 'NONE', 'NUMBER', TRUE, 'Planned staffed hours per room per operating day (planning only)', 'OPERATIONAL'),
  ('OPS_PLANNED_OPERATING_DAYS_PER_WEEK', 'OPERATIONS', 'DAYS', 'NONE', 'NUMBER', TRUE, 'Planned operating days per week (planning only)', 'OPERATIONAL'),
  ('OPS_PRIME_TIME_START_HOUR', 'OPERATIONS', 'HOURS', 'NONE', 'NUMBER', TRUE, 'Prime-time window start (hour of day, 0-24)', 'OPERATIONAL'),
  ('OPS_PRIME_TIME_END_HOUR', 'OPERATIONS', 'HOURS', 'NONE', 'NUMBER', TRUE, 'Prime-time window end (hour of day, 0-24)', 'OPERATIONAL'),
  ('OPS_TURNOVER_MINUTES', 'OPERATIONS', 'MINUTES', 'NONE', 'NUMBER', TRUE, 'Planned turnover minutes between cases (label = room or blank)', 'OPERATIONAL'),
  ('OPS_MAX_CASES_PER_ROOM_DAY', 'OPERATIONS', 'CASES', 'NONE', 'NUMBER', TRUE, 'Maximum surgical cases per room per day', 'OPERATIONAL'),
  ('OPS_STAFFED_FTE', 'OPERATIONS', 'FTE', 'NONE', 'NUMBER', TRUE, 'Available clinical staff FTE (label = role)', 'OPERATIONAL')
ON CONFLICT (input_key) DO UPDATE SET input_group = EXCLUDED.input_group, unit = EXCLUDED.unit, period_kind = EXCLUDED.period_kind,
  value_kind = EXCLUDED.value_kind, assumption_only = EXCLUDED.assumption_only, label = EXCLUDED.label, domain = EXCLUDED.domain;

-- Permission by domain and action (EDIT | APPROVE | READ) for the caller at a facility.
CREATE OR REPLACE FUNCTION public.fn_fin_input_permits(p_facility_id UUID, p_domain TEXT, p_action TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH r AS (SELECT public.fn_fin_input_role(p_facility_id) AS role)
  SELECT auth.uid() IS NOT NULL AND p_facility_id IS NOT NULL AND COALESCE((SELECT CASE
    WHEN p_domain = 'OPERATIONAL' AND p_action = 'EDIT' THEN role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'clinical_director', 'clinical_manager', 'scheduler'])
    WHEN p_domain = 'OPERATIONAL' AND p_action = 'APPROVE' THEN role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'clinical_director'])
    WHEN p_domain = 'OPERATIONAL' AND p_action = 'READ' THEN 'OPERATIONAL' = ANY (public.fn_report_role_levels(role))
    WHEN p_action = 'EDIT' THEN role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance'])
    WHEN p_action = 'APPROVE' THEN role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo'])
    WHEN p_action = 'READ' THEN 'FINANCIAL' = ANY (public.fn_report_role_levels(role))
    ELSE FALSE END FROM r), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_key_domain(p_key TEXT)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT domain FROM public.fin_input_catalog WHERE input_key = upper(p_key);
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_can_read_key(p_facility_id UUID, p_key TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_fin_input_permits(p_facility_id, COALESCE(public.fn_fin_input_key_domain(p_key), 'FINANCIAL'), 'READ');
$$;

-- Range checks for operational units the 183 validator does not know.
CREATE OR REPLACE FUNCTION public.fn_fin_input__ops_check(p_input JSONB)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  k TEXT := upper(p_input ->> 'input_key');
  u TEXT := (SELECT unit FROM public.fin_input_catalog WHERE input_key = k);
  v NUMERIC;
BEGIN
  IF u IS NULL OR u NOT IN ('HOURS', 'DAYS', 'MINUTES', 'FTE') THEN RETURN NULL; END IF;
  BEGIN v := NULLIF(p_input ->> 'value_numeric', '')::NUMERIC; EXCEPTION WHEN others THEN RETURN NULL; END;
  IF v IS NULL THEN RETURN NULL; END IF;
  IF v < 0 THEN RETURN 'NEGATIVE_NOT_ALLOWED'; END IF;
  IF u = 'HOURS' AND v > 24 THEN RETURN 'HOURS_OUT_OF_RANGE'; END IF;
  IF u = 'DAYS' AND v > 7 THEN RETURN 'DAYS_OUT_OF_RANGE'; END IF;
  IF u = 'MINUTES' AND v > 1440 THEN RETURN 'MINUTES_OUT_OF_RANGE'; END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_save(p_facility_id UUID, p_input JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role TEXT := public.fn_fin_input_role(p_facility_id);
  v_domain TEXT := COALESCE(public.fn_fin_input_key_domain(p_input ->> 'input_key'), 'FINANCIAL');
  v_bad TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'UNAUTHENTICATED'); END IF;
  IF NOT public.fn_fin_input_permits(p_facility_id, v_domain, 'EDIT') THEN
    IF v_role IS NOT NULL THEN
      INSERT INTO public.fin_input_events (facility_id, action, actor, actor_role, details)
      VALUES (p_facility_id, 'DENIED', auth.uid(), v_role, jsonb_build_object('operation', 'SAVE', 'domain', v_domain));
    END IF;
    RETURN jsonb_build_object('ok', FALSE, 'reason', CASE WHEN v_domain = 'OPERATIONAL' THEN 'OPERATIONS_EDITOR_ROLE_REQUIRED' ELSE 'FINANCE_EDITOR_ROLE_REQUIRED' END);
  END IF;
  v_bad := public.fn_fin_input__ops_check(p_input);
  IF v_bad IS NOT NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', v_bad); END IF;
  RETURN public.fn_fin_input__insert(p_facility_id, p_input, auth.uid(), v_role, NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_submit(p_input_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.facility_financial_inputs%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.facility_financial_inputs WHERE id = p_input_id FOR UPDATE;
  IF r.id IS NULL OR NOT public.fn_fin_input_permits(r.facility_id, public.fn_fin_input_key_domain(r.input_key), 'EDIT') THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND');
  END IF;
  IF r.status <> 'DRAFT' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_DRAFT'); END IF;
  UPDATE public.facility_financial_inputs SET status = 'PENDING_APPROVAL', submitted_at = NOW(), modified_by = auth.uid(), modified_at = NOW() WHERE id = r.id;
  INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role)
  VALUES (r.facility_id, r.id, r.lineage_id, 'SUBMIT', auth.uid(), public.fn_fin_input_role(r.facility_id));
  RETURN jsonb_build_object('ok', TRUE, 'status', 'PENDING_APPROVAL');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_review(p_input_id UUID, p_decision TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.facility_financial_inputs%ROWTYPE;
  v_role TEXT;
  v_domain TEXT;
  v_decision TEXT := upper(COALESCE(p_decision, ''));
  v_prev UUID;
BEGIN
  SELECT * INTO r FROM public.facility_financial_inputs WHERE id = p_input_id FOR UPDATE;
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND'); END IF;
  v_role := public.fn_fin_input_role(r.facility_id);
  v_domain := public.fn_fin_input_key_domain(r.input_key);
  IF auth.uid() IS NULL OR v_role IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND'); END IF;
  IF NOT public.fn_fin_input_permits(r.facility_id, v_domain, 'APPROVE') THEN
    INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role, details)
    VALUES (r.facility_id, r.id, r.lineage_id, 'DENIED', auth.uid(), v_role, jsonb_build_object('operation', 'REVIEW'));
    RETURN jsonb_build_object('ok', FALSE, 'reason', CASE WHEN v_domain = 'OPERATIONAL' THEN 'OPERATIONS_APPROVER_ROLE_REQUIRED' ELSE 'FINANCE_APPROVER_ROLE_REQUIRED' END);
  END IF;
  IF r.created_by = auth.uid() OR r.modified_by = auth.uid() THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'AUTHOR_CANNOT_APPROVE');
  END IF;
  IF r.status <> 'PENDING_APPROVAL' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_PENDING'); END IF;
  IF v_decision = 'REJECT' THEN
    IF COALESCE(btrim(p_reason), '') = '' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'REJECTION_REASON_REQUIRED'); END IF;
    UPDATE public.facility_financial_inputs SET status = 'REJECTED', review_reason = p_reason, approved_by = auth.uid() WHERE id = r.id;
    INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role, details)
    VALUES (r.facility_id, r.id, r.lineage_id, 'REJECT', auth.uid(), v_role, jsonb_build_object('reason', p_reason));
    RETURN jsonb_build_object('ok', TRUE, 'status', 'REJECTED');
  ELSIF v_decision = 'APPROVE' THEN
    UPDATE public.facility_financial_inputs SET status = 'SUPERSEDED', superseded_at = clock_timestamp()
      WHERE lineage_id = r.lineage_id AND status = 'APPROVED' RETURNING id INTO v_prev;
    UPDATE public.facility_financial_inputs SET status = 'APPROVED', approved_by = auth.uid(), approved_at = clock_timestamp(), review_reason = p_reason WHERE id = r.id;
    IF v_prev IS NOT NULL THEN
      INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role, details)
      VALUES (r.facility_id, v_prev, r.lineage_id, 'SUPERSEDE', auth.uid(), v_role, jsonb_build_object('superseded_by', r.id));
    END IF;
    INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role)
    VALUES (r.facility_id, r.id, r.lineage_id, 'APPROVE', auth.uid(), v_role);
    RETURN jsonb_build_object('ok', TRUE, 'status', 'APPROVED');
  END IF;
  RETURN jsonb_build_object('ok', FALSE, 'reason', 'INVALID_DECISION');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_inputs_effective(p_facility_id UUID, p_as_of TIMESTAMPTZ DEFAULT NOW())
RETURNS SETOF public.facility_financial_inputs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY SELECT * FROM public.facility_financial_inputs i
    WHERE i.facility_id = p_facility_id AND i.approved_at IS NOT NULL AND i.approved_at <= p_as_of
      AND (i.superseded_at IS NULL OR i.superseded_at > p_as_of)
      AND public.fn_fin_input_can_read_key(p_facility_id, i.input_key)
    ORDER BY i.input_key, i.label, i.period_start NULLS FIRST, i.forecast_year NULLS FIRST;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_inputs_list(p_facility_id UUID)
RETURNS SETOF public.facility_financial_inputs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY SELECT * FROM public.facility_financial_inputs i WHERE i.facility_id = p_facility_id
      AND public.fn_fin_input_can_read_key(p_facility_id, i.input_key)
    ORDER BY i.input_key, i.label, i.period_start NULLS FIRST, i.forecast_year NULLS FIRST, i.version DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_history(p_facility_id UUID, p_lineage_id UUID DEFAULT NULL)
RETURNS SETOF public.fin_input_events LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY SELECT e.* FROM public.fin_input_events e
    LEFT JOIN LATERAL (SELECT i.input_key FROM public.facility_financial_inputs i WHERE i.lineage_id = e.lineage_id LIMIT 1) k ON TRUE
    WHERE e.facility_id = p_facility_id AND (p_lineage_id IS NULL OR e.lineage_id = p_lineage_id)
      AND (CASE WHEN k.input_key IS NOT NULL THEN public.fn_fin_input_can_read_key(p_facility_id, k.input_key)
                ELSE public.fn_fin_input_permits(p_facility_id, COALESCE(e.details ->> 'domain', 'FINANCIAL'), 'READ') END)
    ORDER BY e.id DESC LIMIT 1000;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_import(p_facility_id UUID, p_file_name TEXT, p_file_sha256 TEXT, p_mapping JSONB, p_rows JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role TEXT := public.fn_fin_input_role(p_facility_id);
  v_batch UUID := gen_random_uuid();
  v_row JSONB;
  v_idx INT := 0;
  v_res JSONB;
  v_dupes JSONB := '[]'::jsonb;
  v_ok INT := 0;
  v_domain TEXT;
  v_bad TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'UNAUTHENTICATED'); END IF;
  IF NOT (public.fn_fin_input_permits(p_facility_id, 'FINANCIAL', 'EDIT') OR public.fn_fin_input_permits(p_facility_id, 'OPERATIONAL', 'EDIT')) THEN
    IF v_role IS NOT NULL THEN
      INSERT INTO public.fin_input_events (facility_id, action, actor, actor_role, details)
      VALUES (p_facility_id, 'DENIED', auth.uid(), v_role, jsonb_build_object('operation', 'IMPORT', 'file', p_file_name));
    END IF;
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'FINANCE_EDITOR_ROLE_REQUIRED');
  END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) = 0 OR jsonb_array_length(p_rows) > 2000 THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'ROWS_REQUIRED_MAX_2000');
  END IF;
  IF COALESCE(p_file_sha256, '') !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'INVALID_FILE_HASH'); END IF;

  BEGIN
    INSERT INTO public.fin_input_import_batches (id, facility_id, file_name, file_sha256, column_mapping, row_count, accepted_count, duplicate_count, created_by)
    VALUES (v_batch, p_facility_id, left(COALESCE(p_file_name, 'import'), 255), p_file_sha256, COALESCE(p_mapping, '{}'::jsonb), jsonb_array_length(p_rows), 0, 0, auth.uid());

    FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
      v_idx := v_idx + 1;
      v_domain := COALESCE(public.fn_fin_input_key_domain(v_row ->> 'input_key'), 'FINANCIAL');
      IF NOT public.fn_fin_input_permits(p_facility_id, v_domain, 'EDIT') THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('row %s: %s_EDITOR_ROLE_REQUIRED', v_idx, CASE WHEN v_domain = 'OPERATIONAL' THEN 'OPERATIONS' ELSE 'FINANCE' END);
      END IF;
      v_bad := public.fn_fin_input__ops_check(v_row);
      IF v_bad IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('row %s: %s', v_idx, v_bad); END IF;
      IF EXISTS (SELECT 1 FROM public.facility_financial_inputs i
          WHERE i.facility_id = p_facility_id AND i.input_key = upper(v_row ->> 'input_key') AND i.label = COALESCE(v_row ->> 'label', '')
            AND i.status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED')
            AND i.period_start IS NOT DISTINCT FROM NULLIF(v_row ->> 'period_start', '')::DATE
            AND i.forecast_year IS NOT DISTINCT FROM NULLIF(v_row ->> 'forecast_year', '')::SMALLINT
            AND i.value_numeric IS NOT DISTINCT FROM NULLIF(v_row ->> 'value_numeric', '')::NUMERIC) THEN
        v_dupes := v_dupes || jsonb_build_array(v_idx);
        CONTINUE;
      END IF;
      v_res := public.fn_fin_input__insert(p_facility_id, (v_row - 'lineage_id') || jsonb_build_object('source', 'IMPORTED_FILE',
        'source_reference', left(COALESCE(p_file_name, ''), 200) || ' row ' || v_idx), auth.uid(), v_role, v_batch);
      IF (v_res ->> 'ok')::BOOLEAN IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = format('row %s: %s', v_idx, v_res ->> 'reason');
      END IF;
      v_ok := v_ok + 1;
    END LOOP;

    UPDATE public.fin_input_import_batches SET accepted_count = v_ok, duplicate_count = jsonb_array_length(v_dupes) WHERE id = v_batch;
    INSERT INTO public.fin_input_events (facility_id, import_batch_id, action, actor, actor_role, details)
    VALUES (p_facility_id, v_batch, 'IMPORT', auth.uid(), v_role, jsonb_build_object('file', p_file_name, 'sha256', p_file_sha256,
      'rows', jsonb_array_length(p_rows), 'accepted', v_ok, 'duplicates', v_dupes));
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'ROW_INVALID', 'detail', SQLERRM);
  END;
  RETURN jsonb_build_object('ok', TRUE, 'batch_id', v_batch, 'accepted', v_ok, 'duplicates', v_dupes);
END;
$$;

DROP POLICY IF EXISTS fin_inputs_read ON public.facility_financial_inputs;
CREATE POLICY fin_inputs_read ON public.facility_financial_inputs FOR SELECT TO authenticated
  USING (public.fn_fin_input_can_read_key(facility_id, input_key));

REVOKE ALL ON FUNCTION public.fn_fin_input__ops_check(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_fin_input_permits(UUID, TEXT, TEXT), public.fn_fin_input_key_domain(TEXT),
  public.fn_fin_input_can_read_key(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_fin_input_permits(UUID, TEXT, TEXT), public.fn_fin_input_key_domain(TEXT),
  public.fn_fin_input_can_read_key(UUID, TEXT) TO authenticated, service_role;

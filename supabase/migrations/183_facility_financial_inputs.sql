-- 183: Facility financial inputs (Phase 3). Additive; no earlier migration is edited.
--
-- Replaces browser-only report inputs (operating expenses, budgets, cash, debt, capex, tax,
-- volume/payer-mix/reimbursement/collection assumptions, five-year forecast and valuation
-- parameters) with an authoritative, versioned, approval-controlled store.
--
-- Reuse: facility_financial_settings (049) holds per-minute costing rates with defaults and is a
-- different concern; facility_budgets/budget_line_items (115) remain the budget module and are read
-- by the application as a BUDGET_MODULE source. Nothing here duplicates the financial engine.
--
-- Rules enforced in the database:
--   * Every row: facility, catalogue key, value (number or schedule), unit/currency, effective date,
--     applicable period, source, ACTUAL/ASSUMPTION classification, created-by, modified-by,
--     approval status, version. Forward-looking keys can never be ACTUAL.
--   * Rows are never edited after submission. A change is a new version in the same lineage;
--     approval supersedes the previous approved version (superseded_at), so the set of approved
--     inputs at any past instant is reproducible (fn_fin_inputs_effective(fac, as_of)).
--   * Create/edit/submit: super_admin, org_admin, facility_admin, cfo, finance.
--     Approve/reject: super_admin, org_admin, facility_admin, cfo, and never the row's author.
--     Read: roles holding FINANCIAL report access (fn_report_role_levels, migration 181).
--   * All writes go through SECURITY DEFINER functions; no direct DML for any client role.
--   * Every action is written to an append-only event history.

CREATE TABLE IF NOT EXISTS public.fin_input_catalog (
  input_key VARCHAR(64) PRIMARY KEY,
  input_group VARCHAR(32) NOT NULL,
  unit VARCHAR(16) NOT NULL CHECK (unit IN ('USD', 'PERCENT', 'CASES', 'WEEKS', 'MULTIPLE', 'SCHEDULE')),
  period_kind VARCHAR(16) NOT NULL CHECK (period_kind IN ('MONTH', 'YEAR', 'POINT', 'FORECAST_YEAR', 'NONE')),
  value_kind VARCHAR(16) NOT NULL CHECK (value_kind IN ('NUMBER', 'SCHEDULE')),
  assumption_only BOOLEAN NOT NULL,
  label TEXT NOT NULL
);

INSERT INTO public.fin_input_catalog (input_key, input_group, unit, period_kind, value_kind, assumption_only, label) VALUES
  ('OPEX_PAYROLL', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Payroll (non-case staff)'),
  ('OPEX_RENT', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Rent and occupancy'),
  ('OPEX_UTILITIES', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Utilities'),
  ('OPEX_INSURANCE', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Insurance'),
  ('OPEX_ADMINISTRATIVE', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Administrative expenses'),
  ('OPEX_EQUIPMENT', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Equipment (leases, maintenance, depreciation)'),
  ('OPEX_OTHER', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Other fixed operating expenses (GL account required)'),
  ('OPEX_CLINICAL_SUPPLIES_UNALLOCATED', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Clinical supplies not recorded on cases'),
  ('OPEX_IMPLANTS_UNALLOCATED', 'OPERATING_EXPENSE', 'USD', 'MONTH', 'NUMBER', FALSE, 'Implants not recorded on cases'),
  ('OPEX_VARIABLE_PCT_OF_REVENUE', 'OPERATING_EXPENSE', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Variable expense % of recognized revenue'),
  ('BUDGET_RECOGNIZED_REVENUE', 'BUDGET', 'USD', 'MONTH', 'NUMBER', FALSE, 'Monthly budget: recognized revenue'),
  ('BUDGET_DIRECT_CLINICAL_COST', 'BUDGET', 'USD', 'MONTH', 'NUMBER', FALSE, 'Monthly budget: direct clinical cost'),
  ('BUDGET_OPERATING_EXPENSES', 'BUDGET', 'USD', 'MONTH', 'NUMBER', FALSE, 'Monthly budget: operating expenses'),
  ('BUDGET_ANNUAL_RECOGNIZED_REVENUE', 'BUDGET', 'USD', 'YEAR', 'NUMBER', FALSE, 'Annual budget: recognized revenue'),
  ('BUDGET_ANNUAL_OPERATING_EXPENSES', 'BUDGET', 'USD', 'YEAR', 'NUMBER', FALSE, 'Annual budget: operating expenses'),
  ('CASH_OPENING_BALANCE', 'CASH', 'USD', 'POINT', 'NUMBER', FALSE, 'Opening cash balance (all operating accounts)'),
  ('CASH_BANK_BALANCE', 'CASH', 'USD', 'POINT', 'NUMBER', FALSE, 'Bank account balance (one row per account; label = account)'),
  ('CASH_WEEKLY_DISBURSEMENTS', 'CASH', 'USD', 'NONE', 'NUMBER', TRUE, 'Expected weekly cash disbursements'),
  ('DEBT_OUTSTANDING', 'DEBT', 'USD', 'POINT', 'NUMBER', FALSE, 'Debt outstanding (one row per facility; label = lender)'),
  ('DEBT_SCHEDULE', 'DEBT', 'SCHEDULE', 'NONE', 'SCHEDULE', FALSE, 'Debt schedule {principal, ratePct, maturity, payments[]}'),
  ('DEBT_INTEREST_EXPENSE', 'DEBT', 'USD', 'MONTH', 'NUMBER', FALSE, 'Interest expense'),
  ('CAPEX_PLANNED', 'CAPEX', 'USD', 'FORECAST_YEAR', 'NUMBER', TRUE, 'Planned capital expenditure'),
  ('CAPEX_ACTUAL', 'CAPEX', 'USD', 'MONTH', 'NUMBER', FALSE, 'Capital expenditure incurred'),
  ('TAX_RATE_PCT', 'TAX', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Cash tax rate % of EBITDA'),
  ('VOLUME_SURGEON_CASES', 'VOLUME', 'CASES', 'MONTH', 'NUMBER', TRUE, 'Surgeon case-volume assumption (label = surgeon)'),
  ('VOLUME_PAYER_MIX_PCT', 'VOLUME', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Payer mix % (label = payer)'),
  ('REIMBURSEMENT_CHANGE_PCT', 'VOLUME', 'PERCENT', 'FORECAST_YEAR', 'NUMBER', TRUE, 'Reimbursement rate change % (label = payer or blank)'),
  ('COLLECTION_INSURANCE_CURVE', 'COLLECTIONS', 'SCHEDULE', 'NONE', 'SCHEDULE', TRUE, 'Insurance collection curve (13 weekly fractions)'),
  ('COLLECTION_PATIENT_CURVE', 'COLLECTIONS', 'SCHEDULE', 'NONE', 'SCHEDULE', TRUE, 'Patient collection curve (13 weekly fractions)'),
  ('COLLECTION_SCHEDULED_CASE_LAG_WEEKS', 'COLLECTIONS', 'WEEKS', 'NONE', 'NUMBER', TRUE, 'Weeks from service to first insurance cash'),
  ('FORECAST_REVENUE_GROWTH_PCT', 'FORECAST', 'PERCENT', 'FORECAST_YEAR', 'NUMBER', TRUE, 'Revenue growth %'),
  ('FORECAST_OPEX_GROWTH_PCT', 'FORECAST', 'PERCENT', 'FORECAST_YEAR', 'NUMBER', TRUE, 'Operating expense growth %'),
  ('FORECAST_DIRECT_COST_PCT', 'FORECAST', 'PERCENT', 'FORECAST_YEAR', 'NUMBER', TRUE, 'Direct clinical cost % of revenue'),
  ('FORECAST_WORKING_CAPITAL_PCT', 'FORECAST', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Net working capital % of revenue'),
  ('VALUATION_DISCOUNT_RATE_PCT', 'VALUATION', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Discount rate % (one row per scenario rate)'),
  ('VALUATION_TERMINAL_GROWTH_PCT', 'VALUATION', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Terminal (perpetual) growth %'),
  ('VALUATION_EXIT_MULTIPLE', 'VALUATION', 'MULTIPLE', 'NONE', 'NUMBER', TRUE, 'Exit EV/EBITDA multiple (one row per multiple)'),
  ('VALUATION_SCENARIO_ADJUSTMENT_PCT', 'VALUATION', 'PERCENT', 'NONE', 'NUMBER', TRUE, 'Scenario revenue-growth adjustment, points (label = CONSERVATIVE or OPTIMISTIC)')
ON CONFLICT (input_key) DO UPDATE SET input_group = EXCLUDED.input_group, unit = EXCLUDED.unit, period_kind = EXCLUDED.period_kind,
  value_kind = EXCLUDED.value_kind, assumption_only = EXCLUDED.assumption_only, label = EXCLUDED.label;

CREATE TABLE IF NOT EXISTS public.fin_input_import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE RESTRICT,
  file_name TEXT NOT NULL,
  file_sha256 CHAR(64) NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_count INT NOT NULL,
  accepted_count INT NOT NULL,
  duplicate_count INT NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.facility_financial_inputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE RESTRICT,
  lineage_id UUID NOT NULL,
  version INT NOT NULL CHECK (version >= 1),
  supersedes_id UUID REFERENCES public.facility_financial_inputs(id),
  input_key VARCHAR(64) NOT NULL REFERENCES public.fin_input_catalog(input_key),
  label TEXT NOT NULL DEFAULT '',
  gl_account VARCHAR(64),
  value_numeric NUMERIC(18, 4),
  value_json JSONB,
  unit VARCHAR(16) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  effective_date DATE NOT NULL,
  period_start DATE,
  period_end DATE,
  forecast_year SMALLINT CHECK (forecast_year BETWEEN 1 AND 10),
  source VARCHAR(32) NOT NULL CHECK (source IN ('MANUAL_ENTRY', 'GENERAL_LEDGER', 'BANK_STATEMENT', 'BUDGET_MODULE',
    'LOAN_AGREEMENT', 'BOARD_APPROVED_PLAN', 'IMPORTED_FILE', 'BROWSER_LOCAL_REVIEWED')),
  source_reference TEXT,
  classification VARCHAR(16) NOT NULL CHECK (classification IN ('ACTUAL', 'ASSUMPTION')),
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
  notes TEXT,
  import_batch_id UUID REFERENCES public.fin_input_import_batches(id),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  modified_by UUID NOT NULL,
  modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  superseded_at TIMESTAMPTZ,
  review_reason TEXT,
  CONSTRAINT fin_input_value_present CHECK (value_numeric IS NOT NULL OR value_json IS NOT NULL),
  CONSTRAINT fin_input_period_order CHECK (period_start IS NULL OR period_end IS NULL OR period_start <= period_end),
  CONSTRAINT fin_input_lineage_version UNIQUE (lineage_id, version)
);
CREATE INDEX IF NOT EXISTS idx_fin_inputs_facility_status ON public.facility_financial_inputs (facility_id, status, input_key);
CREATE INDEX IF NOT EXISTS idx_fin_inputs_effective ON public.facility_financial_inputs (facility_id, approved_at, superseded_at);

CREATE TABLE IF NOT EXISTS public.fin_input_events (
  id BIGSERIAL PRIMARY KEY,
  facility_id UUID NOT NULL,
  input_id UUID,
  lineage_id UUID,
  import_batch_id UUID,
  action VARCHAR(24) NOT NULL CHECK (action IN ('CREATE', 'REVISE', 'SUBMIT', 'APPROVE', 'REJECT', 'SUPERSEDE', 'IMPORT', 'DENIED')),
  actor UUID,
  actor_role TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fin_input_events_lineage ON public.fin_input_events (facility_id, lineage_id, id);

-- Role of the caller for a facility (membership, or platform super_admin), as in migration 178.
CREATE OR REPLACE FUNCTION public.fn_fin_input_role(p_facility_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT fm.role FROM public.facility_memberships fm
      WHERE fm.user_id = auth.uid() AND fm.facility_id = p_facility_id AND fm.is_active LIMIT 1),
    (SELECT 'super_admin' FROM public.facility_memberships fm
      WHERE fm.user_id = auth.uid() AND fm.role = 'super_admin' AND fm.is_active LIMIT 1));
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_can_read(p_facility_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND p_facility_id IS NOT NULL
    AND COALESCE('FINANCIAL' = ANY (public.fn_report_role_levels(public.fn_fin_input_role(p_facility_id))), FALSE);
$$;

-- Internal: validate and insert one DRAFT version. Not executable by any client role.
CREATE OR REPLACE FUNCTION public.fn_fin_input__insert(p_facility_id UUID, p_input JSONB, p_uid UUID, p_role TEXT, p_batch UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.fin_input_catalog%ROWTYPE;
  v_lineage UUID;
  v_prev public.facility_financial_inputs%ROWTYPE;
  v_num NUMERIC;
  v_json JSONB := p_input -> 'value_json';
  v_class TEXT := upper(COALESCE(p_input ->> 'classification', ''));
  v_source TEXT := upper(COALESCE(p_input ->> 'source', ''));
  v_eff DATE;
  v_ps DATE;
  v_pe DATE;
  v_fy SMALLINT;
  v_id UUID;
  v_version INT := 1;
BEGIN
  SELECT * INTO c FROM public.fin_input_catalog WHERE input_key = upper(p_input ->> 'input_key');
  IF c.input_key IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'UNKNOWN_INPUT_KEY'); END IF;
  BEGIN
    v_lineage := NULLIF(p_input ->> 'lineage_id', '')::UUID;
    v_num := NULLIF(p_input ->> 'value_numeric', '')::NUMERIC;
    v_eff := (p_input ->> 'effective_date')::DATE;
    v_ps := NULLIF(p_input ->> 'period_start', '')::DATE;
    v_pe := NULLIF(p_input ->> 'period_end', '')::DATE;
    v_fy := NULLIF(p_input ->> 'forecast_year', '')::SMALLINT;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'INVALID_NUMBER_OR_DATE');
  END;
  IF v_eff IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'EFFECTIVE_DATE_REQUIRED'); END IF;
  IF c.value_kind = 'NUMBER' AND v_num IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'VALUE_REQUIRED'); END IF;
  IF c.value_kind = 'SCHEDULE' AND (v_json IS NULL OR jsonb_typeof(v_json) NOT IN ('object', 'array')) THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'SCHEDULE_REQUIRED');
  END IF;
  IF c.unit = 'PERCENT' AND (v_num < -100 OR v_num > 1000) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'PERCENT_OUT_OF_RANGE'); END IF;
  IF c.unit IN ('CASES', 'WEEKS', 'MULTIPLE') AND v_num < 0 THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NEGATIVE_NOT_ALLOWED'); END IF;
  IF v_class NOT IN ('ACTUAL', 'ASSUMPTION') THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'CLASSIFICATION_REQUIRED'); END IF;
  IF c.assumption_only AND v_class = 'ACTUAL' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'FORWARD_LOOKING_INPUT_MUST_BE_ASSUMPTION'); END IF;
  IF v_source NOT IN ('MANUAL_ENTRY', 'GENERAL_LEDGER', 'BANK_STATEMENT', 'BUDGET_MODULE', 'LOAN_AGREEMENT', 'BOARD_APPROVED_PLAN', 'IMPORTED_FILE', 'BROWSER_LOCAL_REVIEWED') THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'SOURCE_REQUIRED');
  END IF;
  IF c.period_kind IN ('MONTH', 'YEAR') AND (v_ps IS NULL OR v_pe IS NULL) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'PERIOD_REQUIRED'); END IF;
  IF v_ps IS NOT NULL AND v_pe IS NOT NULL AND v_ps > v_pe THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'PERIOD_ORDER'); END IF;
  IF c.period_kind = 'MONTH' AND (v_ps <> date_trunc('month', v_ps)::DATE OR v_pe <> (date_trunc('month', v_ps) + INTERVAL '1 month - 1 day')::DATE) THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'PERIOD_MUST_BE_ONE_CALENDAR_MONTH');
  END IF;
  IF c.period_kind = 'FORECAST_YEAR' AND v_fy IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'FORECAST_YEAR_REQUIRED'); END IF;
  IF c.input_key = 'OPEX_OTHER' AND COALESCE(p_input ->> 'gl_account', '') = '' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'GL_ACCOUNT_REQUIRED'); END IF;

  IF v_lineage IS NOT NULL THEN
    SELECT * INTO v_prev FROM public.facility_financial_inputs
      WHERE lineage_id = v_lineage ORDER BY version DESC LIMIT 1;
    IF v_prev.id IS NULL OR v_prev.facility_id <> p_facility_id THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'UNKNOWN_LINEAGE'); END IF;
    IF v_prev.input_key <> c.input_key THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'LINEAGE_KEY_MISMATCH'); END IF;
    IF v_prev.status IN ('DRAFT', 'PENDING_APPROVAL') THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'OPEN_VERSION_EXISTS'); END IF;
    v_version := v_prev.version + 1;
  ELSE
    v_lineage := gen_random_uuid();
  END IF;

  INSERT INTO public.facility_financial_inputs (facility_id, lineage_id, version, supersedes_id, input_key, label, gl_account,
    value_numeric, value_json, unit, currency, effective_date, period_start, period_end, forecast_year, source, source_reference,
    classification, status, notes, import_batch_id, created_by, modified_by)
  VALUES (p_facility_id, v_lineage, v_version, v_prev.id, c.input_key, COALESCE(p_input ->> 'label', ''), NULLIF(p_input ->> 'gl_account', ''),
    CASE WHEN c.value_kind = 'NUMBER' THEN v_num END, CASE WHEN c.value_kind = 'SCHEDULE' THEN v_json END,
    c.unit, upper(COALESCE(NULLIF(p_input ->> 'currency', ''), 'USD')), v_eff, v_ps, v_pe, v_fy, v_source,
    NULLIF(p_input ->> 'source_reference', ''), v_class, 'DRAFT', NULLIF(p_input ->> 'notes', ''), p_batch, p_uid, p_uid)
  RETURNING id INTO v_id;

  INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, import_batch_id, action, actor, actor_role, details)
  VALUES (p_facility_id, v_id, v_lineage, p_batch, CASE WHEN v_version = 1 THEN 'CREATE' ELSE 'REVISE' END, p_uid, p_role,
    jsonb_build_object('input_key', c.input_key, 'version', v_version, 'value_numeric', v_num, 'classification', v_class, 'source', v_source));
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'lineage_id', v_lineage, 'version', v_version);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_fin_input__insert(UUID, JSONB, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_fin_input_save(p_facility_id UUID, p_input JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role TEXT := public.fn_fin_input_role(p_facility_id);
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'UNAUTHENTICATED'); END IF;
  IF v_role IS NULL OR NOT (v_role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance'])) THEN
    IF v_role IS NOT NULL THEN
      INSERT INTO public.fin_input_events (facility_id, action, actor, actor_role, details)
      VALUES (p_facility_id, 'DENIED', auth.uid(), v_role, jsonb_build_object('operation', 'SAVE'));
    END IF;
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'FINANCE_EDITOR_ROLE_REQUIRED');
  END IF;
  RETURN public.fn_fin_input__insert(p_facility_id, p_input, auth.uid(), v_role, NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_submit(p_input_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.facility_financial_inputs%ROWTYPE;
  v_role TEXT;
BEGIN
  SELECT * INTO r FROM public.facility_financial_inputs WHERE id = p_input_id FOR UPDATE;
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND'); END IF;
  v_role := public.fn_fin_input_role(r.facility_id);
  IF auth.uid() IS NULL OR v_role IS NULL OR NOT (v_role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance'])) THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND');
  END IF;
  IF r.status <> 'DRAFT' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_DRAFT'); END IF;
  UPDATE public.facility_financial_inputs SET status = 'PENDING_APPROVAL', submitted_at = NOW(), modified_by = auth.uid(), modified_at = NOW() WHERE id = r.id;
  INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role)
  VALUES (r.facility_id, r.id, r.lineage_id, 'SUBMIT', auth.uid(), v_role);
  RETURN jsonb_build_object('ok', TRUE, 'status', 'PENDING_APPROVAL');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_review(p_input_id UUID, p_decision TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.facility_financial_inputs%ROWTYPE;
  v_role TEXT;
  v_decision TEXT := upper(COALESCE(p_decision, ''));
  v_prev UUID;
BEGIN
  SELECT * INTO r FROM public.facility_financial_inputs WHERE id = p_input_id FOR UPDATE;
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND'); END IF;
  v_role := public.fn_fin_input_role(r.facility_id);
  IF auth.uid() IS NULL OR v_role IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'NOT_FOUND'); END IF;
  IF NOT (v_role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo'])) THEN
    INSERT INTO public.fin_input_events (facility_id, input_id, lineage_id, action, actor, actor_role, details)
    VALUES (r.facility_id, r.id, r.lineage_id, 'DENIED', auth.uid(), v_role, jsonb_build_object('operation', 'REVIEW'));
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'FINANCE_APPROVER_ROLE_REQUIRED');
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

-- Approved inputs in force at an instant (default now): reproduces the inputs behind any past report run.
CREATE OR REPLACE FUNCTION public.fn_fin_inputs_effective(p_facility_id UUID, p_as_of TIMESTAMPTZ DEFAULT NOW())
RETURNS SETOF public.facility_financial_inputs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.fn_fin_input_can_read(p_facility_id) THEN RETURN; END IF;
  RETURN QUERY SELECT * FROM public.facility_financial_inputs i
    WHERE i.facility_id = p_facility_id AND i.approved_at IS NOT NULL AND i.approved_at <= p_as_of
      AND (i.superseded_at IS NULL OR i.superseded_at > p_as_of)
    ORDER BY i.input_key, i.label, i.period_start NULLS FIRST, i.forecast_year NULLS FIRST;
END;
$$;

-- Every version (all statuses) for the Financial Inputs Center.
CREATE OR REPLACE FUNCTION public.fn_fin_inputs_list(p_facility_id UUID)
RETURNS SETOF public.facility_financial_inputs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.fn_fin_input_can_read(p_facility_id) THEN RETURN; END IF;
  RETURN QUERY SELECT * FROM public.facility_financial_inputs i WHERE i.facility_id = p_facility_id
    ORDER BY i.input_key, i.label, i.period_start NULLS FIRST, i.forecast_year NULLS FIRST, i.version DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_fin_input_history(p_facility_id UUID, p_lineage_id UUID DEFAULT NULL)
RETURNS SETOF public.fin_input_events LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.fn_fin_input_can_read(p_facility_id) THEN RETURN; END IF;
  RETURN QUERY SELECT * FROM public.fin_input_events e
    WHERE e.facility_id = p_facility_id AND (p_lineage_id IS NULL OR e.lineage_id = p_lineage_id)
    ORDER BY e.id DESC LIMIT 1000;
END;
$$;

-- Confirmed import of a previewed file. Atomic: any invalid row rejects the whole batch.
-- Rows identical to an open or approved input (key, label, period, forecast year, value) are skipped
-- and reported as duplicates. Imported rows are DRAFT and still need submission and approval.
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
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'UNAUTHENTICATED'); END IF;
  IF v_role IS NULL OR NOT (v_role = ANY (ARRAY['super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance'])) THEN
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
    -- The sub-block rolls back every row of the batch; nothing partial is stored.
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'ROW_INVALID', 'detail', SQLERRM);
  END;
  RETURN jsonb_build_object('ok', TRUE, 'batch_id', v_batch, 'accepted', v_ok, 'duplicates', v_dupes);
END;
$$;

-- Lock down: RLS on, read only for FINANCIAL-access members, no direct DML for client roles.
ALTER TABLE public.fin_input_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_financial_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fin_input_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fin_input_import_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_input_catalog, public.facility_financial_inputs, public.fin_input_events, public.fin_input_import_batches FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fin_input_catalog, public.facility_financial_inputs, public.fin_input_events, public.fin_input_import_batches TO authenticated;
REVOKE ALL ON SEQUENCE public.fin_input_events_id_seq FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS fin_catalog_read ON public.fin_input_catalog;
CREATE POLICY fin_catalog_read ON public.fin_input_catalog FOR SELECT TO authenticated USING (TRUE);
DROP POLICY IF EXISTS fin_inputs_read ON public.facility_financial_inputs;
CREATE POLICY fin_inputs_read ON public.facility_financial_inputs FOR SELECT TO authenticated USING (public.fn_fin_input_can_read(facility_id));
DROP POLICY IF EXISTS fin_events_read ON public.fin_input_events;
CREATE POLICY fin_events_read ON public.fin_input_events FOR SELECT TO authenticated USING (public.fn_fin_input_can_read(facility_id));
DROP POLICY IF EXISTS fin_batches_read ON public.fin_input_import_batches;
CREATE POLICY fin_batches_read ON public.fin_input_import_batches FOR SELECT TO authenticated USING (public.fn_fin_input_can_read(facility_id));

REVOKE ALL ON FUNCTION public.fn_fin_input_role(UUID), public.fn_fin_input_can_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_fin_input_role(UUID), public.fn_fin_input_can_read(UUID) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_fin_input_save(UUID, JSONB), public.fn_fin_input_submit(UUID), public.fn_fin_input_review(UUID, TEXT, TEXT),
  public.fn_fin_inputs_effective(UUID, TIMESTAMPTZ), public.fn_fin_inputs_list(UUID), public.fn_fin_input_history(UUID, UUID),
  public.fn_fin_input_import(UUID, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_fin_input_save(UUID, JSONB), public.fn_fin_input_submit(UUID), public.fn_fin_input_review(UUID, TEXT, TEXT),
  public.fn_fin_inputs_effective(UUID, TIMESTAMPTZ), public.fn_fin_inputs_list(UUID), public.fn_fin_input_history(UUID, UUID),
  public.fn_fin_input_import(UUID, TEXT, TEXT, JSONB, JSONB) TO authenticated, service_role;

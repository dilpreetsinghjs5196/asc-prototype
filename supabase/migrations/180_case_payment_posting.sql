-- ==============================================================================
-- MIGRATION 180: Case payment posting RPC (WF-1C-01)
-- Business decision (Phase 1D): authorized billers may post insurance and patient payments
-- against Completed and Billed cases WITHOUT gaining UPDATE access to surgical records.
--
-- Reuses existing objects:
--   * public.case_financial_ledger_entries (047): immutable ledger, idempotency index
--     idx_ledger_source_unq (surgery_id, entry_type, source_reference_id), reversal_of_entry_id.
--   * public.surgeries balance columns read by financialMetricEngine.js.
--   * public.audit_logs (003). No dependency on 176 helpers (applies on any later schema).
-- Adds:
--   * public.payment_correction_requests: reversal / refund / adjustment requests that need an
--     authorized approver (segregation of duties: approver <> requester).
--   * fn_post_case_payment, fn_request_payment_correction, fn_decide_payment_correction
--     (SECURITY DEFINER; only payment/balance columns of surgeries are ever written).
--   * vw_case_financial_summaries: reversed entries and reversal entries are excluded
--     (the 047 view summed amounts without entry_sign, so a reversal would have ADDED cash).
--   * Direct client INSERT on the ledger is removed; postings go through the RPCs.
-- ==============================================================================
BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Correction request table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_correction_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE RESTRICT,
    surgery_id BIGINT NOT NULL REFERENCES public.surgeries(id) ON DELETE RESTRICT,
    request_type VARCHAR(16) NOT NULL CHECK (request_type IN ('REVERSAL', 'REFUND', 'ADJUSTMENT')),
    target_entry_id UUID REFERENCES public.case_financial_ledger_entries(id) ON DELETE RESTRICT,
    adjustment_type VARCHAR(32) CHECK (adjustment_type IN ('CONTRACTUAL_ADJUSTMENT', 'ADMIN_WRITE_OFF')),
    refund_target VARCHAR(16) CHECK (refund_target IN ('INSURANCE', 'PATIENT')),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 5),
    idempotency_key VARCHAR(128) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    requested_by UUID NOT NULL REFERENCES auth.users(id),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_by UUID REFERENCES auth.users(id),
    decided_at TIMESTAMPTZ,
    decision_note TEXT,
    resulting_entry_id UUID REFERENCES public.case_financial_ledger_entries(id),
    CONSTRAINT uq_payment_correction_key UNIQUE (facility_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_payment_corr_surgery ON public.payment_correction_requests(surgery_id, status);

ALTER TABLE public.payment_correction_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_correction_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_correction_requests TO authenticated;
GRANT ALL ON public.payment_correction_requests TO service_role;

-- One reversal per ledger entry, enforced by the database (concurrency-safe).
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_single_reversal
    ON public.case_financial_ledger_entries(reversal_of_entry_id)
    WHERE reversal_of_entry_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 2. Ledger: no direct client writes (postings only through the RPCs below)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS case_ledger_insert_policy ON public.case_financial_ledger_entries;
REVOKE INSERT, UPDATE, DELETE ON public.case_financial_ledger_entries FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. Helpers
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_payment_member_role(p_facility_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT fm.role FROM public.facility_memberships fm
    WHERE fm.user_id = auth.uid() AND fm.facility_id = p_facility_id AND fm.is_active = TRUE
    ORDER BY CASE fm.role WHEN 'super_admin' THEN 1 WHEN 'org_admin' THEN 2 WHEN 'facility_admin' THEN 3
                          WHEN 'cfo' THEN 4 WHEN 'finance' THEN 5 WHEN 'billing_rcm' THEN 6 WHEN 'biller' THEN 7 ELSE 9 END
    LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.fn_payment_member_role(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_payment_member_role(UUID) TO authenticated, service_role;

-- Facility members can read correction requests (self-contained: no dependency on 176 helpers).
DROP POLICY IF EXISTS pcr_select ON public.payment_correction_requests;
CREATE POLICY pcr_select ON public.payment_correction_requests
    FOR SELECT TO authenticated USING (public.fn_payment_member_role(facility_id) IS NOT NULL);

-- Recompute payment_status / claim_status from the case's current balance columns.
CREATE OR REPLACE FUNCTION public.fn_payment_recalculate_status(p_surgery_id BIGINT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    s RECORD;
    v_cash NUMERIC(14,2);
BEGIN
    SELECT expected_reimbursement, insurance_paid, patient_paid, patient_prepayment, claim_status, payment_status
      INTO s FROM public.surgeries WHERE id = p_surgery_id;
    v_cash := COALESCE(s.insurance_paid, 0) + GREATEST(COALESCE(s.patient_paid, 0), COALESCE(s.patient_prepayment, 0));
    IF s.expected_reimbursement IS NOT NULL AND v_cash >= s.expected_reimbursement AND v_cash > 0 THEN
        UPDATE public.surgeries SET payment_status = 'PAID',
            claim_status = CASE WHEN claim_status IN ('BILLED','SUBMITTED','IN_ADJUDICATION','PARTIALLY_PAID') THEN 'PAID' ELSE claim_status END
        WHERE id = p_surgery_id;
    ELSIF v_cash > 0 THEN
        UPDATE public.surgeries SET payment_status = 'PARTIAL',
            claim_status = CASE WHEN claim_status IN ('BILLED','SUBMITTED','IN_ADJUDICATION','PAID') THEN 'PARTIALLY_PAID' ELSE claim_status END
        WHERE id = p_surgery_id;
    ELSIF s.payment_status IN ('PAID', 'PARTIAL') THEN
        UPDATE public.surgeries SET payment_status = 'UNPAID' WHERE id = p_surgery_id;
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_payment_recalculate_status(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_payment_recalculate_status(BIGINT) TO service_role;

-- Apply a signed cash movement to the case balance columns (only these columns are written).
-- p_side: INSURANCE | PATIENT | PREPAYMENT. Invariant kept: patient_paid >= patient_prepayment,
-- so the engine's cash = insurance_paid + max(patient_paid, patient_prepayment) counts once.
CREATE OR REPLACE FUNCTION public.fn_payment_apply_cash(p_surgery_id BIGINT, p_side TEXT, p_delta NUMERIC, p_remittance_date DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF p_side = 'INSURANCE' THEN
        UPDATE public.surgeries SET
            insurance_paid = GREATEST(0, COALESCE(insurance_paid, 0) + p_delta),
            insurance_pending = CASE WHEN insurance_pending IS NULL THEN NULL
                                     ELSE GREATEST(0, insurance_pending - p_delta) END,
            remittance_date = COALESCE(p_remittance_date, remittance_date)
        WHERE id = p_surgery_id;
    ELSE
        UPDATE public.surgeries SET
            patient_paid = GREATEST(0, GREATEST(COALESCE(patient_paid, 0), COALESCE(patient_prepayment, 0)) + p_delta),
            patient_prepayment = CASE
                WHEN p_side = 'PREPAYMENT' THEN GREATEST(0, COALESCE(patient_prepayment, 0) + p_delta)
                ELSE LEAST(COALESCE(patient_prepayment, 0),
                           GREATEST(0, GREATEST(COALESCE(patient_paid, 0), COALESCE(patient_prepayment, 0)) + p_delta)) END,
            patient_balance = GREATEST(0, COALESCE(patient_balance, 0) - p_delta)
        WHERE id = p_surgery_id;
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_payment_apply_cash(BIGINT, TEXT, NUMERIC, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_payment_apply_cash(BIGINT, TEXT, NUMERIC, DATE) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_payment_audit(p_facility_id UUID, p_record_id TEXT, p_action TEXT,
                                                   p_new_state JSONB, p_correlation TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    -- audit_logs.action is constrained (004); the payment event name goes in change_reason/metadata.
    INSERT INTO public.audit_logs (facility_id, table_name, record_id, action, actor_id, actor_email,
                                   new_state, change_reason, source, correlation_id, metadata, timestamp)
    VALUES (p_facility_id,
            CASE WHEN p_action LIKE 'PAYMENT_CORRECTION_%' AND p_action <> 'PAYMENT_CORRECTION_APPROVED'
                 THEN 'payment_correction_requests' ELSE 'case_financial_ledger_entries' END,
            p_record_id,
            CASE WHEN p_action IN ('PAYMENT_POSTED', 'PAYMENT_CORRECTION_APPROVED') THEN 'INSERT' ELSE 'EXECUTE' END,
            auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), p_new_state, p_action,
            'API', p_correlation, jsonb_build_object('event', p_action, 'function', 'payment_posting_rpc'), NOW());
END;
$$;
REVOKE ALL ON FUNCTION public.fn_payment_audit(UUID, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_payment_audit(UUID, TEXT, TEXT, JSONB, TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. Post a payment
--   p_kind: INSURANCE_PRIMARY | INSURANCE_SECONDARY | REMITTANCE | PATIENT | PATIENT_PREPAYMENT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_post_case_payment(
    p_surgery_id BIGINT,
    p_kind TEXT,
    p_amount NUMERIC,
    p_payment_date DATE,
    p_reference TEXT,
    p_idempotency_key TEXT,
    p_claim_id UUID DEFAULT NULL,
    p_payer_name TEXT DEFAULT NULL,
    p_payment_method TEXT DEFAULT NULL,
    p_remittance_date DATE DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := auth.uid();
    s RECORD;
    v_role TEXT;
    v_entry_type TEXT;
    v_side TEXT;
    v_status TEXT;
    v_existing RECORD;
    v_entry_id UUID;
    v_meta JSONB;
    v_result JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '28000';
    END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('INSURANCE_PRIMARY', 'INSURANCE_SECONDARY', 'REMITTANCE', 'PATIENT', 'PATIENT_PREPAYMENT') THEN
        RAISE EXCEPTION 'INVALID_PAYMENT_KIND: %', p_kind USING ERRCODE = '22023';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000000 OR p_amount <> round(p_amount, 2) THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;
    IF p_payment_date IS NULL OR p_payment_date > CURRENT_DATE + 1 THEN
        RAISE EXCEPTION 'INVALID_PAYMENT_DATE' USING ERRCODE = '22023';
    END IF;
    IF coalesce(btrim(p_reference), '') = '' OR length(p_reference) > 64 THEN
        RAISE EXCEPTION 'PAYMENT_REFERENCE_REQUIRED' USING ERRCODE = '22023';
    END IF;
    IF coalesce(btrim(p_idempotency_key), '') = '' OR length(p_idempotency_key) > 128 THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = '22023';
    END IF;
    IF p_kind = 'REMITTANCE' AND p_remittance_date IS NULL THEN
        RAISE EXCEPTION 'REMITTANCE_DATE_REQUIRED' USING ERRCODE = '22023';
    END IF;

    -- Row lock serializes concurrent postings on the same case.
    SELECT su.id, su.facility_id, su.status, su.cancelled_at, to_jsonb(su) AS j INTO s
      FROM public.surgeries su WHERE su.id = p_surgery_id FOR UPDATE;
    v_role := CASE WHEN s.id IS NULL THEN NULL ELSE public.fn_payment_member_role(s.facility_id) END;
    IF s.id IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'CASE_NOT_FOUND_OR_NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF v_role NOT IN ('super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance', 'billing_rcm', 'biller') THEN
        RAISE EXCEPTION 'PAYMENT_POSTING_NOT_PERMITTED_FOR_ROLE' USING ERRCODE = '42501';
    END IF;

    v_status := s.status;
    IF v_status IN ('Void', 'Cancelled') OR s.cancelled_at IS NOT NULL
       OR (s.j ? 'deleted_at' AND s.j->>'deleted_at' IS NOT NULL) THEN
        RAISE EXCEPTION 'CASE_STATUS_NOT_POSTABLE: %', v_status USING ERRCODE = '22023';
    END IF;
    IF p_kind <> 'PATIENT_PREPAYMENT' AND v_status NOT IN ('Completed', 'Billed') THEN
        RAISE EXCEPTION 'CASE_STATUS_NOT_POSTABLE: % (only prepayments before completion)', v_status USING ERRCODE = '22023';
    END IF;

    IF p_claim_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.claims c WHERE c.id = p_claim_id AND c.surgery_id = p_surgery_id AND c.facility_id = s.facility_id
    ) THEN
        RAISE EXCEPTION 'CLAIM_CASE_MISMATCH' USING ERRCODE = '22023';
    END IF;

    v_entry_type := CASE p_kind WHEN 'INSURANCE_SECONDARY' THEN 'SECONDARY_PAYMENT'
                                WHEN 'PATIENT' THEN 'PATIENT_PAYMENT'
                                WHEN 'PATIENT_PREPAYMENT' THEN 'PATIENT_PAYMENT'
                                ELSE 'PAYER_PAYMENT' END;
    v_side := CASE WHEN p_kind = 'PATIENT' THEN 'PATIENT' WHEN p_kind = 'PATIENT_PREPAYMENT' THEN 'PREPAYMENT' ELSE 'INSURANCE' END;

    -- Idempotency: same key on this case = safe retry (no second posting); different payload = error.
    SELECT e.id, e.amount, e.metadata INTO v_existing FROM public.case_financial_ledger_entries e
     WHERE e.surgery_id = p_surgery_id AND e.source_reference_id = p_idempotency_key AND e.reversal_of_entry_id IS NULL
     LIMIT 1;
    IF v_existing.id IS NOT NULL THEN
        IF v_existing.amount = p_amount AND v_existing.metadata->>'kind' = p_kind THEN
            RETURN jsonb_build_object('ok', true, 'duplicate', true, 'entry_id', v_existing.id, 'surgery_id', p_surgery_id,
                                      'message', 'Duplicate submission ignored; payment was already posted.');
        END IF;
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD' USING ERRCODE = '23505';
    END IF;
    -- Uniqueness: the same payment reference/amount/date/kind already posted under another key.
    IF EXISTS (
        SELECT 1 FROM public.case_financial_ledger_entries e
        WHERE e.surgery_id = p_surgery_id AND e.status = 'POSTED' AND e.reversal_of_entry_id IS NULL
          AND e.metadata->>'kind' = p_kind AND e.metadata->>'reference' = p_reference
          AND e.amount = p_amount AND e.effective_date = p_payment_date
          AND NOT EXISTS (SELECT 1 FROM public.case_financial_ledger_entries r WHERE r.reversal_of_entry_id = e.id)
    ) THEN
        RAISE EXCEPTION 'DUPLICATE_PAYMENT_REFERENCE' USING ERRCODE = '23505';
    END IF;

    v_meta := jsonb_build_object('kind', p_kind, 'side', v_side, 'reference', p_reference, 'claim_id', p_claim_id,
                                 'payer_name', p_payer_name, 'payment_method', p_payment_method,
                                 'remittance_date', p_remittance_date, 'notes', p_notes,
                                 'idempotency_key', p_idempotency_key, 'posted_by_role', v_role);
    INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount,
        effective_date, description, source_module, source_reference_id, status, metadata, audit_hash, created_by)
    VALUES (s.facility_id, p_surgery_id, v_entry_type, 1, p_amount, p_payment_date,
        p_kind || ' ' || p_reference, CASE WHEN p_kind = 'REMITTANCE' THEN 'ERA_835' ELSE 'PAYMENT_POSTING_RPC' END,
        p_idempotency_key, 'POSTED', v_meta,
        encode(sha256(convert_to(concat_ws('|', p_surgery_id, v_entry_type, p_amount, p_payment_date, p_reference, p_idempotency_key, v_uid), 'UTF8')), 'hex'),
        v_uid)
    RETURNING id INTO v_entry_id;

    PERFORM public.fn_payment_apply_cash(p_surgery_id, v_side, p_amount,
        CASE WHEN v_side = 'INSURANCE' THEN COALESCE(p_remittance_date, p_payment_date) END);
    PERFORM public.fn_payment_recalculate_status(p_surgery_id);

    SELECT jsonb_build_object('ok', true, 'duplicate', false, 'entry_id', v_entry_id, 'surgery_id', su.id,
                              'insurance_paid', su.insurance_paid, 'patient_paid', su.patient_paid,
                              'patient_prepayment', su.patient_prepayment, 'insurance_pending', su.insurance_pending,
                              'patient_balance', su.patient_balance, 'payment_status', su.payment_status,
                              'claim_status', su.claim_status)
      INTO v_result FROM public.surgeries su WHERE su.id = p_surgery_id;
    PERFORM public.fn_payment_audit(s.facility_id, v_entry_id::text, 'PAYMENT_POSTED', v_result || v_meta || jsonb_build_object('amount', p_amount), p_idempotency_key);
    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_post_case_payment(BIGINT, TEXT, NUMERIC, DATE, TEXT, TEXT, UUID, TEXT, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_post_case_payment(BIGINT, TEXT, NUMERIC, DATE, TEXT, TEXT, UUID, TEXT, TEXT, DATE, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. Request a correction (reversal / refund / adjustment) — billing roles
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_request_payment_correction(
    p_surgery_id BIGINT,
    p_request_type TEXT,
    p_amount NUMERIC,
    p_reason TEXT,
    p_idempotency_key TEXT,
    p_target_entry_id UUID DEFAULT NULL,
    p_adjustment_type TEXT DEFAULT NULL,
    p_refund_target TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := auth.uid();
    s RECORD;
    v_role TEXT;
    t RECORD;
    v_amount NUMERIC(12,2) := p_amount;
    v_existing RECORD;
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '28000';
    END IF;
    SELECT su.id, su.facility_id INTO s FROM public.surgeries su WHERE su.id = p_surgery_id;
    v_role := CASE WHEN s.id IS NULL THEN NULL ELSE public.fn_payment_member_role(s.facility_id) END;
    IF s.id IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'CASE_NOT_FOUND_OR_NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF v_role NOT IN ('super_admin', 'org_admin', 'facility_admin', 'cfo', 'finance', 'billing_rcm', 'biller') THEN
        RAISE EXCEPTION 'CORRECTION_REQUEST_NOT_PERMITTED_FOR_ROLE' USING ERRCODE = '42501';
    END IF;
    IF coalesce(btrim(p_idempotency_key), '') = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_existing FROM public.payment_correction_requests pcr
     WHERE pcr.facility_id = s.facility_id AND pcr.idempotency_key = p_idempotency_key;
    IF v_existing.id IS NOT NULL THEN
        RETURN jsonb_build_object('ok', true, 'duplicate', true, 'request_id', v_existing.id, 'status', v_existing.status);
    END IF;

    IF p_request_type = 'REVERSAL' THEN
        SELECT * INTO t FROM public.case_financial_ledger_entries e
         WHERE e.id = p_target_entry_id AND e.surgery_id = p_surgery_id AND e.reversal_of_entry_id IS NULL
           AND e.entry_type IN ('PAYER_PAYMENT', 'PATIENT_PAYMENT', 'SECONDARY_PAYMENT', 'CONTRACTUAL_ADJUSTMENT', 'ADMIN_WRITE_OFF', 'REFUND_RECOUPMENT');
        IF t.id IS NULL THEN
            RAISE EXCEPTION 'REVERSAL_TARGET_INVALID' USING ERRCODE = '22023';
        END IF;
        IF EXISTS (SELECT 1 FROM public.case_financial_ledger_entries e WHERE e.reversal_of_entry_id = t.id) THEN
            RAISE EXCEPTION 'ENTRY_ALREADY_REVERSED' USING ERRCODE = '23505';
        END IF;
        v_amount := t.amount;   -- reversals are always for the full original amount
    ELSIF p_request_type = 'REFUND' THEN
        IF p_refund_target IS NULL OR p_refund_target NOT IN ('INSURANCE', 'PATIENT') THEN
            RAISE EXCEPTION 'REFUND_TARGET_REQUIRED' USING ERRCODE = '22023';
        END IF;
    ELSIF p_request_type = 'ADJUSTMENT' THEN
        IF p_adjustment_type IS NULL OR p_adjustment_type NOT IN ('CONTRACTUAL_ADJUSTMENT', 'ADMIN_WRITE_OFF') THEN
            RAISE EXCEPTION 'ADJUSTMENT_TYPE_REQUIRED' USING ERRCODE = '22023';
        END IF;
    ELSE
        RAISE EXCEPTION 'INVALID_REQUEST_TYPE' USING ERRCODE = '22023';
    END IF;
    IF v_amount IS NULL OR v_amount <= 0 OR v_amount <> round(v_amount, 2) THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;
    IF coalesce(length(btrim(p_reason)), 0) < 5 THEN
        RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.payment_correction_requests (facility_id, surgery_id, request_type, target_entry_id,
        adjustment_type, refund_target, amount, reason, idempotency_key, requested_by)
    VALUES (s.facility_id, p_surgery_id, p_request_type, p_target_entry_id, p_adjustment_type, p_refund_target,
        v_amount, p_reason, p_idempotency_key, v_uid)
    RETURNING id INTO v_id;
    PERFORM public.fn_payment_audit(s.facility_id, v_id::text, 'PAYMENT_CORRECTION_REQUESTED',
        jsonb_build_object('request_type', p_request_type, 'amount', v_amount, 'target_entry_id', p_target_entry_id,
                           'reason', p_reason), p_idempotency_key);
    RETURN jsonb_build_object('ok', true, 'duplicate', false, 'request_id', v_id, 'status', 'PENDING', 'amount', v_amount);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_request_payment_correction(BIGINT, TEXT, NUMERIC, TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_request_payment_correction(BIGINT, TEXT, NUMERIC, TEXT, TEXT, UUID, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6. Approve / reject a correction — approver roles only, approver <> requester
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_decide_payment_correction(p_request_id UUID, p_approve BOOLEAN, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := auth.uid();
    r RECORD;
    t RECORD;
    v_role TEXT;
    v_entry_id UUID;
    v_side TEXT;
    v_result JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '28000';
    END IF;
    SELECT * INTO r FROM public.payment_correction_requests pcr WHERE pcr.id = p_request_id FOR UPDATE;
    v_role := CASE WHEN r.id IS NULL THEN NULL ELSE public.fn_payment_member_role(r.facility_id) END;
    IF r.id IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'REQUEST_NOT_FOUND_OR_NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF v_role NOT IN ('super_admin', 'org_admin', 'facility_admin', 'cfo') THEN
        RAISE EXCEPTION 'APPROVAL_NOT_PERMITTED_FOR_ROLE' USING ERRCODE = '42501';
    END IF;
    IF r.requested_by = v_uid THEN
        RAISE EXCEPTION 'SEGREGATION_OF_DUTIES: requester cannot approve own request' USING ERRCODE = '42501';
    END IF;
    IF r.status <> 'PENDING' THEN
        RAISE EXCEPTION 'REQUEST_ALREADY_DECIDED: %', r.status USING ERRCODE = '22023';
    END IF;

    IF NOT p_approve THEN
        UPDATE public.payment_correction_requests SET status = 'REJECTED', decided_by = v_uid, decided_at = NOW(), decision_note = p_note
         WHERE id = r.id;
        PERFORM public.fn_payment_audit(r.facility_id, r.id::text, 'PAYMENT_CORRECTION_REJECTED',
            jsonb_build_object('note', p_note), r.idempotency_key);
        RETURN jsonb_build_object('ok', true, 'request_id', r.id, 'status', 'REJECTED');
    END IF;

    PERFORM 1 FROM public.surgeries su WHERE su.id = r.surgery_id FOR UPDATE;

    IF r.request_type = 'REVERSAL' THEN
        SELECT * INTO t FROM public.case_financial_ledger_entries e WHERE e.id = r.target_entry_id;
        IF EXISTS (SELECT 1 FROM public.case_financial_ledger_entries e WHERE e.reversal_of_entry_id = t.id) THEN
            RAISE EXCEPTION 'ENTRY_ALREADY_REVERSED' USING ERRCODE = '23505';
        END IF;
        INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount,
            effective_date, description, source_module, source_reference_id, status, reversal_of_entry_id, metadata, audit_hash, created_by)
        VALUES (t.facility_id, t.surgery_id, t.entry_type, -1, t.amount, CURRENT_DATE,
            'REVERSAL of ' || t.id, 'PAYMENT_CORRECTION', 'REV:' || t.id, 'POSTED', t.id,
            jsonb_build_object('kind', 'REVERSAL', 'request_id', r.id, 'reversed_kind', t.metadata->>'kind',
                               'side', t.metadata->>'side', 'requested_by', r.requested_by, 'approved_by', v_uid),
            encode(sha256(convert_to(concat_ws('|', 'REV', t.id, r.id, v_uid), 'UTF8')), 'hex'), v_uid)
        RETURNING id INTO v_entry_id;
        v_side := t.metadata->>'side';
        IF t.entry_type IN ('PAYER_PAYMENT', 'SECONDARY_PAYMENT', 'PATIENT_PAYMENT') AND v_side IS NOT NULL THEN
            PERFORM public.fn_payment_apply_cash(t.surgery_id, v_side, -t.amount, NULL);
        ELSIF t.entry_type = 'REFUND_RECOUPMENT' AND v_side IS NOT NULL THEN
            PERFORM public.fn_payment_apply_cash(t.surgery_id, v_side, t.amount, NULL);
        ELSIF t.entry_type IN ('CONTRACTUAL_ADJUSTMENT', 'ADMIN_WRITE_OFF') THEN
            UPDATE public.surgeries SET write_off = GREATEST(0, COALESCE(write_off, 0) - t.amount) WHERE id = t.surgery_id;
        END IF;
    ELSIF r.request_type = 'REFUND' THEN
        v_side := r.refund_target;
        INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount,
            effective_date, description, source_module, source_reference_id, status, metadata, audit_hash, created_by)
        VALUES (r.facility_id, r.surgery_id, 'REFUND_RECOUPMENT', -1, r.amount, CURRENT_DATE,
            v_side || ' refund/recoupment', 'PAYMENT_CORRECTION', 'REQ:' || r.id, 'POSTED',
            jsonb_build_object('kind', 'REFUND', 'side', v_side, 'request_id', r.id, 'reason', r.reason,
                               'requested_by', r.requested_by, 'approved_by', v_uid),
            encode(sha256(convert_to(concat_ws('|', 'REF', r.id, r.amount, v_uid), 'UTF8')), 'hex'), v_uid)
        RETURNING id INTO v_entry_id;
        PERFORM public.fn_payment_apply_cash(r.surgery_id, v_side, -r.amount, NULL);
    ELSE
        INSERT INTO public.case_financial_ledger_entries (facility_id, surgery_id, entry_type, entry_sign, amount,
            effective_date, description, source_module, source_reference_id, status, metadata, audit_hash, created_by)
        VALUES (r.facility_id, r.surgery_id, r.adjustment_type, -1, r.amount, CURRENT_DATE,
            r.adjustment_type || ' (approved request)', 'PAYMENT_CORRECTION', 'REQ:' || r.id, 'POSTED',
            jsonb_build_object('kind', 'ADJUSTMENT', 'request_id', r.id, 'reason', r.reason,
                               'requested_by', r.requested_by, 'approved_by', v_uid),
            encode(sha256(convert_to(concat_ws('|', 'ADJ', r.id, r.amount, v_uid), 'UTF8')), 'hex'), v_uid)
        RETURNING id INTO v_entry_id;
        UPDATE public.surgeries SET write_off = COALESCE(write_off, 0) + r.amount,
            insurance_pending = CASE WHEN insurance_pending IS NULL THEN NULL ELSE GREATEST(0, insurance_pending - r.amount) END
         WHERE id = r.surgery_id;
    END IF;

    PERFORM public.fn_payment_recalculate_status(r.surgery_id);
    UPDATE public.payment_correction_requests SET status = 'APPROVED', decided_by = v_uid, decided_at = NOW(),
        decision_note = p_note, resulting_entry_id = v_entry_id WHERE id = r.id;

    SELECT jsonb_build_object('ok', true, 'request_id', r.id, 'status', 'APPROVED', 'entry_id', v_entry_id,
                              'insurance_paid', su.insurance_paid, 'patient_paid', su.patient_paid,
                              'patient_prepayment', su.patient_prepayment, 'write_off', su.write_off,
                              'payment_status', su.payment_status)
      INTO v_result FROM public.surgeries su WHERE su.id = r.surgery_id;
    PERFORM public.fn_payment_audit(r.facility_id, v_entry_id::text, 'PAYMENT_CORRECTION_APPROVED',
        v_result || jsonb_build_object('request_type', r.request_type, 'amount', r.amount), r.idempotency_key);
    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_decide_payment_correction(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_decide_payment_correction(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. Ledger summary view: exclude reversed originals and reversal entries
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_case_financial_summaries WITH (security_invoker = true) AS
WITH effective AS (
    SELECT e.* FROM public.case_financial_ledger_entries e
    WHERE e.status = 'POSTED' AND e.reversal_of_entry_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.case_financial_ledger_entries r
                      WHERE r.reversal_of_entry_id = e.id AND r.status = 'POSTED')
)
SELECT
    surgery_id,
    facility_id,
    COALESCE(SUM(CASE WHEN entry_type = 'CHARGE' THEN amount ELSE 0 END), 0.00) AS total_billed_charges,
    COALESCE(MAX(CASE WHEN entry_type = 'EXPECTED_ALLOWABLE' THEN amount ELSE NULL END), 0.00) AS contract_total_allowable,
    COALESCE(SUM(CASE WHEN entry_type IN ('PAYER_PAYMENT', 'PATIENT_PAYMENT', 'SECONDARY_PAYMENT') THEN amount ELSE 0 END), 0.00)
    - COALESCE(SUM(CASE WHEN entry_type = 'REFUND_RECOUPMENT' THEN amount ELSE 0 END), 0.00) AS total_net_collections,
    COALESCE(SUM(CASE WHEN entry_type = 'CONTRACTUAL_ADJUSTMENT' THEN amount ELSE 0 END), 0.00) AS total_contractual_adjustments,
    COALESCE(SUM(CASE WHEN entry_type IN ('IMPLANT_COST', 'SUPPLY_COST', 'LABOR_COST', 'OR_TIME_COST') THEN amount ELSE 0 END), 0.00) AS total_direct_case_costs,
    COALESCE(MAX(CASE WHEN entry_type = 'EXPECTED_ALLOWABLE' THEN amount ELSE NULL END), 0.00)
    - COALESCE(SUM(CASE WHEN entry_type IN ('IMPLANT_COST', 'SUPPLY_COST', 'LABOR_COST', 'OR_TIME_COST') THEN amount ELSE 0 END), 0.00) AS expected_contribution_margin,
    (COALESCE(SUM(CASE WHEN entry_type IN ('PAYER_PAYMENT', 'PATIENT_PAYMENT', 'SECONDARY_PAYMENT') THEN amount ELSE 0 END), 0.00)
    - COALESCE(SUM(CASE WHEN entry_type = 'REFUND_RECOUPMENT' THEN amount ELSE 0 END), 0.00))
    - COALESCE(SUM(CASE WHEN entry_type IN ('IMPLANT_COST', 'SUPPLY_COST', 'LABOR_COST', 'OR_TIME_COST') THEN amount ELSE 0 END), 0.00) AS actual_contribution_margin
FROM effective
GROUP BY surgery_id, facility_id;
REVOKE ALL ON public.vw_case_financial_summaries FROM PUBLIC, anon;
GRANT SELECT ON public.vw_case_financial_summaries TO authenticated, service_role;

COMMIT;

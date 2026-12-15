-- ==============================================================================
-- Migration 187: Shared Authoritative Reporting Datasets (Phase 4C)
-- Local/staging migration only; do not deploy to production without authorization.
--
-- Design invariants (mirrors src/utils/financialMetricEngine.js & Migration 179):
--   1. security_invoker = true on every view so facility RLS (176/181/182/184) applies.
--   2. REVOKE ALL from anon; SELECT granted strictly to authenticated.
--   3. Tolerant JSONB column reads (to_jsonb(s)) for optional billing/cost columns.
--   4. Facility timezone (facilities.timezone, fallback 'UTC') governs DOS <= today.
--   5. Cancelled/void/deleted/no-show/draft cases are excluded from countable metrics.
--   6. Missing values remain NULL (UNAVAILABLE) — never fabricated or zero-filled.
--   7. Refunds and recoupments from case_financial_ledger_entries reduce net collections.
-- ==============================================================================

BEGIN;

-- 1. Canonical Case Financials Base Dataset
CREATE OR REPLACE VIEW public.vw_case_financials_base
WITH (security_invoker = true) AS
WITH ledger AS (
    SELECT
        e.surgery_id,
        COALESCE(SUM(CASE WHEN e.entry_type IN ('REFUND_RECOUPMENT', 'REFUND', 'PATIENT_REFUND', 'INSURANCE_REFUND') THEN ABS(e.amount) ELSE 0 END), 0)::numeric AS ledger_refunds,
        COALESCE(SUM(CASE WHEN e.entry_type = 'RECOUPMENT' THEN ABS(e.amount) ELSE 0 END), 0)::numeric AS ledger_recoupments
    FROM public.case_financial_ledger_entries e
    WHERE COALESCE(e.status, 'POSTED') <> 'VOIDED'
    GROUP BY e.surgery_id
),
src AS (
    SELECT
        s.id AS surgery_id,
        s.facility_id,
        s.surgeon_id,
        to_jsonb(s) AS j,
        COALESCE(NULLIF(f.timezone, ''), 'UTC') AS facility_timezone,
        (NOW() AT TIME ZONE COALESCE(NULLIF(f.timezone, ''), 'UTC'))::date AS facility_today,
        COALESCE(l.ledger_refunds, 0) AS ledger_refunds,
        COALESCE(l.ledger_recoupments, 0) AS ledger_recoupments
    FROM public.surgeries s
    LEFT JOIN public.facilities f ON f.id = s.facility_id
    LEFT JOIN ledger l ON l.surgery_id = s.id
),
norm AS (
    SELECT
        src.*,
        LOWER(TRIM(COALESCE(j->>'status', ''))) AS status_lc,
        NULLIF(LEFT(COALESCE(j->>'date', ''), 10), '')::date AS dos,
        COALESCE((j->>'is_probono')::boolean, false) AS is_probono,
        COALESCE(NULLIF(TRIM(j->>'doctor_name'), ''), NULLIF(TRIM(j->>'surgeon_name'), ''), 'Not recorded') AS surgeon_name,
        COALESCE(NULLIF(TRIM(j->>'payer_name'), ''), NULLIF(TRIM(j->>'payer'), ''), NULLIF(TRIM(j->>'insurance_provider'), ''), NULLIF(TRIM(j->>'insurance'), ''), 'Not recorded') AS payer_name,
        NULLIF(TRIM(j->>'specialty'), '') AS specialty,
        COALESCE(NULLIF(TRIM(j->>'or_room'), ''), NULLIF(TRIM(j->>'operating_room_id'), '')) AS or_room,
        UPPER(NULLIF(TRIM(j->>'claim_status'), '')) AS claim_status,
        UPPER(NULLIF(TRIM(j->>'payment_status'), '')) AS payment_status,
        NULLIF(LEFT(COALESCE(j->>'remittance_date', ''), 10), '')::date AS remittance_date,
        CASE WHEN COALESCE((j->>'billed_amount')::numeric, 0) > 0 THEN (j->>'billed_amount')::numeric
             WHEN COALESCE((j->>'gross_charge')::numeric, 0) > 0 THEN (j->>'gross_charge')::numeric
             ELSE NULL END AS gross_charges,
        CASE WHEN j->>'expected_reimbursement' IS NOT NULL
             THEN GREATEST(0, (j->>'expected_reimbursement')::numeric)
             ELSE NULL END AS expected_reimbursement,
        GREATEST(0, COALESCE((j->>'write_off')::numeric, 0)) AS write_off,
        GREATEST(0, COALESCE((j->>'insurance_paid')::numeric, 0)) AS insurance_paid,
        GREATEST(
            GREATEST(0, COALESCE((j->>'patient_paid')::numeric, 0)),
            GREATEST(0, COALESCE((j->>'patient_prepayment')::numeric, 0))
        ) AS patient_paid,
        ((j->>'insurance_paid') IS NOT NULL OR (j->>'patient_paid') IS NOT NULL OR COALESCE((j->>'patient_prepayment')::numeric, 0) > 0) AS has_cash,
        CASE WHEN j->>'insurance_pending' IS NOT NULL THEN GREATEST(0, (j->>'insurance_pending')::numeric) ELSE NULL END AS recorded_insurance_pending,
        CASE WHEN j->>'patient_balance' IS NOT NULL THEN GREATEST(0, (j->>'patient_balance')::numeric) ELSE NULL END AS recorded_patient_balance,
        NULLIF(j->>'supplies_cost', '')::numeric AS supplies_cost,
        NULLIF(j->>'implants_cost', '')::numeric AS implants_cost,
        NULLIF(j->>'actual_labor_cost', '')::numeric AS actual_labor_cost,
        NULLIF(j->>'actual_room_cost', '')::numeric AS actual_room_cost,
        NULLIF(j->>'duration_minutes', '')::numeric AS scheduled_minutes,
        NULLIF(j->>'actual_duration_minutes', '')::numeric AS actual_minutes,
        NULLIF(j->>'turnover_time', '')::numeric AS turnover_minutes
    FROM src
),
calc AS (
    SELECT
        n.*,
        ((n.j->>'deleted_at') IS NULL
         AND COALESCE((n.j->>'is_active')::boolean, true)
         AND n.status_lc NOT IN ('cancelled','canceled','void','voided','deleted','no-show','no_show','draft')
         AND (n.j->>'cancelled_at') IS NULL
         AND n.dos IS NOT NULL) AS is_countable,
        ((n.j->>'deleted_at') IS NULL
         AND COALESCE((n.j->>'is_active')::boolean, true)
         AND n.status_lc NOT IN ('cancelled','canceled','void','voided','deleted','no-show','no_show','draft')
         AND (n.j->>'cancelled_at') IS NULL
         AND n.dos IS NOT NULL
         AND n.dos <= n.facility_today) AS is_performed,
        GREATEST(0, (n.insurance_paid + n.patient_paid) - n.ledger_refunds - n.ledger_recoupments) AS net_collections,
        CASE WHEN n.supplies_cost IS NULL AND n.implants_cost IS NULL AND n.actual_labor_cost IS NULL AND n.actual_room_cost IS NULL
             THEN NULL
             ELSE GREATEST(0, COALESCE(n.supplies_cost, 0))
                + GREATEST(0, COALESCE(n.implants_cost, 0))
                + GREATEST(0, COALESCE(n.actual_labor_cost, 0))
                + GREATEST(0, COALESCE(n.actual_room_cost, 0))
        END AS direct_clinical_cost
    FROM norm n
)
SELECT
    c.surgery_id,
    c.facility_id,
    c.surgeon_id,
    c.facility_timezone,
    c.facility_today,
    c.dos,
    c.status_lc,
    c.is_countable,
    c.is_performed,
    (c.is_countable AND c.dos > c.facility_today) AS is_future_scheduled,
    c.is_probono,
    c.surgeon_name,
    c.payer_name,
    c.specialty,
    c.or_room,
    c.claim_status,
    c.payment_status,
    c.remittance_date,
    c.gross_charges,
    c.expected_reimbursement,
    c.insurance_paid,
    c.patient_paid,
    c.ledger_refunds AS refunds,
    c.ledger_recoupments AS recoupments,
    CASE WHEN c.has_cash OR c.ledger_refunds > 0 OR c.ledger_recoupments > 0 THEN c.net_collections ELSE 0 END AS net_collections,
    CASE
        WHEN NOT c.is_performed THEN NULL
        WHEN c.is_probono THEN 0::numeric
        WHEN c.expected_reimbursement IS NOT NULL THEN c.expected_reimbursement
        WHEN c.has_cash THEN c.net_collections
        ELSE NULL
    END AS recognized_revenue,
    CASE
        WHEN NOT c.is_performed THEN 'UNAVAILABLE'
        WHEN c.is_probono THEN 'ACTUAL'
        WHEN c.expected_reimbursement IS NOT NULL THEN 'EXPECTED'
        WHEN c.has_cash THEN 'ACTUAL'
        ELSE 'UNAVAILABLE'
    END AS revenue_basis,
    c.direct_clinical_cost,
    CASE
        WHEN NOT c.is_performed OR c.direct_clinical_cost IS NULL THEN NULL
        WHEN c.is_probono THEN (0 - c.direct_clinical_cost)
        WHEN c.expected_reimbursement IS NOT NULL THEN (c.expected_reimbursement - c.direct_clinical_cost)
        WHEN c.has_cash THEN (c.net_collections - c.direct_clinical_cost)
        ELSE NULL
    END AS contribution_margin,
    c.recorded_insurance_pending,
    c.recorded_patient_balance,
    c.implants_cost,
    c.supplies_cost,
    c.scheduled_minutes,
    c.actual_minutes,
    c.turnover_minutes,
    c.j AS raw_json
FROM calc c;

-- 2. Shared AR Aging Dataset (mutually exclusive buckets)
CREATE OR REPLACE VIEW public.vw_ar_aging_base
WITH (security_invoker = true) AS
WITH balances AS (
    SELECT
        b.*,
        GREATEST(0, COALESCE(
            b.recorded_insurance_pending,
            CASE WHEN b.expected_reimbursement IS NOT NULL THEN b.expected_reimbursement - b.net_collections ELSE 0 END
        )) AS insurance_outstanding,
        GREATEST(0, COALESCE(b.recorded_patient_balance, 0)) AS patient_outstanding,
        CASE WHEN b.recorded_insurance_pending IS NOT NULL THEN 'ACTUAL' ELSE 'ESTIMATED' END AS ar_basis,
        (b.facility_today - b.dos) AS days_open
    FROM public.vw_case_financials_base b
    WHERE b.is_performed = true
)
SELECT
    surgery_id,
    facility_id,
    dos,
    facility_today,
    payer_name,
    surgeon_name,
    claim_status,
    payment_status,
    insurance_outstanding,
    patient_outstanding,
    (insurance_outstanding + patient_outstanding) AS total_ar,
    ar_basis,
    days_open,
    CASE
        WHEN days_open <= 30 THEN '0-30'
        WHEN days_open <= 60 THEN '31-60'
        WHEN days_open <= 90 THEN '61-90'
        WHEN days_open <= 120 THEN '91-120'
        ELSE '121+'
    END AS aging_bucket
FROM balances
WHERE (insurance_outstanding + patient_outstanding) > 0;

-- 3. Shared OR Utilization Dataset (never invents missing durations/turnover)
CREATE OR REPLACE VIEW public.vw_or_utilization_base
WITH (security_invoker = true) AS
SELECT
    b.surgery_id,
    b.facility_id,
    b.dos,
    b.or_room,
    b.surgeon_name,
    b.specialty,
    b.scheduled_minutes,
    b.actual_minutes,
    COALESCE(b.actual_minutes, b.scheduled_minutes) AS effective_case_minutes,
    (b.actual_minutes IS NOT NULL) AS used_actual_duration,
    b.turnover_minutes,
    (COALESCE(b.actual_minutes, b.scheduled_minutes, 0) + COALESCE(b.turnover_minutes, 0)) AS occupied_minutes
FROM public.vw_case_financials_base b
WHERE b.is_performed = true;

-- 4. Shared Surgeon Allocation Dataset (aliases verified 179 view for unified reporting)
CREATE OR REPLACE VIEW public.vw_surgeon_allocation_base
WITH (security_invoker = true) AS
SELECT * FROM public.v_surgeon_performance_summary;

-- 5. Shared Data Quality & Integrity Checks Dataset
CREATE OR REPLACE VIEW public.vw_dq_integrity_checks
WITH (security_invoker = true) AS
SELECT
    b.surgery_id,
    b.facility_id,
    b.dos,
    b.surgeon_name,
    b.payer_name,
    b.is_performed,
    (b.gross_charges IS NULL) AS missing_gross_charges,
    (b.expected_reimbursement IS NULL) AS missing_expected_reimbursement,
    (COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(b.raw_json->'cpt_codes') = 'array' THEN b.raw_json->'cpt_codes' ELSE '[]'::jsonb END), 0) = 0
     AND NULLIF(TRIM(COALESCE(b.raw_json->>'cpt_code', '')), '') IS NULL) AS missing_cpt_codes,
    (b.payer_name = 'Not recorded') AS unmapped_payer,
    (b.surgeon_name = 'Not recorded') AS unmapped_surgeon,
    (b.actual_minutes IS NULL) AS missing_actual_duration,
    (b.implants_cost IS NULL) AS missing_implant_cost
FROM public.vw_case_financials_base b
WHERE b.is_countable = true;

REVOKE ALL ON public.vw_case_financials_base, public.vw_ar_aging_base, public.vw_or_utilization_base, public.vw_surgeon_allocation_base, public.vw_dq_integrity_checks FROM anon;
GRANT SELECT ON public.vw_case_financials_base, public.vw_ar_aging_base, public.vw_or_utilization_base, public.vw_surgeon_allocation_base, public.vw_dq_integrity_checks TO authenticated;

COMMIT;

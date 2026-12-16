-- ==============================================================================
-- Migration 179: v_surgeon_performance_summary aligned with financialMetricEngine.js
-- Phase 1C. Additive (CREATE OR REPLACE VIEW; existing columns kept, new columns appended).
-- NOT deployed. Requires staging validation before any production use.
--
-- Defects in the 013 definition:
--   1. No date-of-service <= as-of filter: future Scheduled cases counted as performed revenue.
--   2. Status filter was case-sensitive ('Cancelled' only); lowercase/void/no-show/deleted rows
--      and rows with cancelled_at were counted.
--   3. Revenue = expected_reimbursement - write_off: double-deducts contractual adjustments
--      (engine classifies write-off; only non-contractual write-off reduces revenue).
--   4. Only the primary case_surgeons row joined; several is_primary rows duplicated revenue,
--      and a primary attribution < 100% silently dropped the remainder.
--   5. Invented operational values: duration defaulted to 60 min, turnover to 15 min.
--   6. Did not expose projected (future) revenue or actual collections separately.
--
-- Rules (mirror classifyCaseForReporting + computeCaseFinancials):
--   * Performed  = not deleted/inactive, status not in excluded set, no cancelled_at,
--                  date <= today in the facility's timezone.
--   * Projected  = same exclusions, date > facility today. Reported only in projected_* columns.
--   * Recognized revenue = 0 for pro bono; else GREATEST(0, expected - non-contractual write-off);
--     when expected is missing, recorded cash collections (cash basis) or NULL.
--   * Collections = insurance_paid + GREATEST(patient_paid, patient_prepayment). Never substitutes
--     expected reimbursement.
--   * Attribution: all case_surgeons rows, percentages normalised to 100% per case, so the sum
--     across surgeons equals facility revenue. No case_surgeons rows -> surgeries.surgeon_id 100%.
--   * Multi-CPT cases use case-level totals (surgeries row), the same source as the engine.
--   * security_invoker = true: underlying RLS (migration 176 membership policies) applies.
-- Optional columns are read through to_jsonb(s) so the view does not depend on columns that
-- some environments lack (billed_amount, gross_charge, payment_status, ...).
-- ==============================================================================

BEGIN;

-- Guard: one unrecognized facility time zone would make this view fail for its readers.
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN SELECT id, timezone FROM public.facilities WHERE COALESCE(timezone, '') <> '' LOOP
        BEGIN
            PERFORM NOW() AT TIME ZONE f.timezone;
        EXCEPTION WHEN invalid_parameter_value THEN
            RAISE EXCEPTION '179 stopped: facility % has unrecognized time zone "%". Correct it, then re-run.', f.id, f.timezone;
        END;
    END LOOP;
END $$;

DROP VIEW IF EXISTS public.v_surgeon_performance_summary;

CREATE VIEW public.v_surgeon_performance_summary
WITH (security_invoker = true) AS
WITH src AS (
    SELECT
        s.id AS surgery_id,
        s.facility_id,
        s.surgeon_id AS case_surgeon_id,
        j,
        LOWER(TRIM(COALESCE(j->>'status', ''))) AS status_lc,
        NULLIF(j->>'date', '')::date AS dos,
        (NOW() AT TIME ZONE COALESCE(NULLIF(f.timezone, ''), 'UTC'))::date AS facility_today
    FROM public.surgeries s
    CROSS JOIN LATERAL (SELECT to_jsonb(s) AS j) jj
    LEFT JOIN public.facilities f ON f.id = s.facility_id
),
lifecycle AS (
    SELECT src.*,
        (j->>'deleted_at') IS NULL
        AND COALESCE((j->>'is_active')::boolean, true)
        AND status_lc NOT IN ('cancelled','canceled','void','voided','deleted','no-show','no_show','draft')
        AND (j->>'cancelled_at') IS NULL
        AND dos IS NOT NULL AS countable
    FROM src
),
money AS (
    SELECT l.*,
        COALESCE((j->>'is_probono')::boolean, false) AS probono,
        CASE WHEN COALESCE((j->>'billed_amount')::numeric, 0) > 0 THEN (j->>'billed_amount')::numeric
             WHEN COALESCE((j->>'gross_charge')::numeric, 0) > 0 THEN (j->>'gross_charge')::numeric END AS gross,
        CASE WHEN j->>'expected_reimbursement' IS NOT NULL
             THEN GREATEST(0, (j->>'expected_reimbursement')::numeric) END AS expected,
        GREATEST(0, COALESCE((j->>'write_off')::numeric, 0)) AS wo,
        COALESCE(j->>'payment_status', '') AS payment_status,
        GREATEST(0, COALESCE((j->>'insurance_paid')::numeric, 0))
          + GREATEST(GREATEST(0, COALESCE((j->>'patient_paid')::numeric, 0)),
                     GREATEST(0, COALESCE((j->>'patient_prepayment')::numeric, 0))) AS collections,
        (j->>'insurance_paid') IS NOT NULL OR (j->>'patient_paid') IS NOT NULL
          OR COALESCE((j->>'patient_prepayment')::numeric, 0) > 0 AS has_cash,
        GREATEST(0, COALESCE((j->>'supplies_cost')::numeric, 0)) + GREATEST(0, COALESCE((j->>'implants_cost')::numeric, 0))
          + GREATEST(0, COALESCE((j->>'medications_cost')::numeric, 0)) + GREATEST(0, COALESCE((j->>'tray_cost')::numeric, 0)) AS supply_cost,
        GREATEST(0, COALESCE((j->>'actual_room_cost')::numeric, 0)) AS room_cost,
        GREATEST(0, COALESCE((j->>'actual_labor_cost')::numeric, 0)) AS labor_cost,
        NULLIF(j->>'actual_duration_minutes', '')::numeric AS actual_duration,
        NULLIF(j->>'turnover_time', '')::numeric AS turnover
    FROM lifecycle l
),
rev AS (
    SELECT m.*,
        -- Non-contractual write-off (engine "otherAdjustment")
        CASE
          WHEN gross IS NOT NULL AND expected IS NOT NULL THEN
            CASE WHEN wo > 0 AND ABS(wo - GREATEST(0, gross - expected)) > 1 AND wo > GREATEST(0, gross - expected)
                 THEN wo - GREATEST(0, gross - expected) ELSE 0 END
          WHEN expected IS NOT NULL AND wo > 0 THEN
            CASE WHEN wo > expected AND payment_status !~* 'WRITE.?OFF' THEN 0 ELSE wo END
          ELSE 0
        END AS other_adj
    FROM money m
),
cases AS (
    SELECT r.*,
        countable AND dos <= facility_today AS performed,
        countable AND dos >  facility_today AS projected,
        CASE WHEN probono THEN 0
             WHEN expected IS NULL THEN CASE WHEN has_cash THEN collections END
             ELSE GREATEST(0, expected - other_adj) END AS recognized
    FROM rev r
),
attribution AS (
    SELECT c.surgery_id, cs.surgeon_id,
        COALESCE(cs.attribution_percentage, 100.0)
          / NULLIF(SUM(COALESCE(cs.attribution_percentage, 100.0)) OVER (PARTITION BY c.surgery_id), 0) AS attr_factor
    FROM cases c
    JOIN public.case_surgeons cs ON cs.surgery_id = c.surgery_id
    UNION ALL
    SELECT c.surgery_id, c.case_surgeon_id, 1.0
    FROM cases c
    WHERE c.case_surgeon_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.case_surgeons cs WHERE cs.surgery_id = c.surgery_id)
),
bc AS (
    SELECT c.*, a.surgeon_id, a.attr_factor
    FROM cases c JOIN attribution a ON a.surgery_id = c.surgery_id
    WHERE c.performed OR c.projected
)
SELECT
    bc.facility_id,
    bc.surgeon_id,
    surg.npi,
    TRIM(COALESCE(surg.firstname, '') || ' ' || COALESCE(surg.lastname, '')) AS surgeon_name,
    surg.credentials,
    surg.specialty AS primary_specialty,
    COUNT(*) FILTER (WHERE performed) AS total_cases_done,
    ROUND(AVG(actual_duration) FILTER (WHERE performed)) AS avg_duration_minutes,
    ROUND(AVG(turnover) FILTER (WHERE performed)) AS avg_turnover_minutes,
    ROUND(SUM(recognized * attr_factor) FILTER (WHERE performed), 2) AS total_attributed_revenue,
    ROUND(SUM(supply_cost * attr_factor) FILTER (WHERE performed), 2) AS total_attributed_supplies,
    ROUND(SUM(room_cost * attr_factor) FILTER (WHERE performed), 2) AS total_attributed_room_cost,
    ROUND(SUM(labor_cost * attr_factor) FILTER (WHERE performed), 2) AS total_attributed_labor_cost,
    ROUND(SUM((recognized - (supply_cost + room_cost + labor_cost)) * attr_factor) FILTER (WHERE performed), 2) AS net_margin_contribution,
    ROUND(AVG((recognized - (supply_cost + room_cost + labor_cost)) * attr_factor) FILTER (WHERE performed), 2) AS avg_margin_per_case,
    -- Phase 1C columns
    ROUND(SUM(collections * attr_factor) FILTER (WHERE performed), 2) AS total_attributed_collections,
    COUNT(*) FILTER (WHERE performed AND recognized IS NULL) AS cases_missing_revenue,
    COUNT(*) FILTER (WHERE performed AND actual_duration IS NULL) AS cases_missing_actual_duration,
    COUNT(*) FILTER (WHERE projected) AS projected_case_count,
    ROUND(SUM(COALESCE(expected, 0) * attr_factor) FILTER (WHERE projected AND NOT probono), 2) AS projected_expected_revenue,
    'EXPECTED'::text AS revenue_basis,
    MAX(facility_today) AS as_of_date
FROM bc
JOIN public.surgeons surg ON surg.id = bc.surgeon_id
GROUP BY bc.facility_id, bc.surgeon_id, surg.npi, surg.firstname, surg.lastname, surg.credentials, surg.specialty;

REVOKE ALL ON public.v_surgeon_performance_summary FROM PUBLIC, anon;
GRANT SELECT ON public.v_surgeon_performance_summary TO authenticated, service_role;

COMMENT ON VIEW public.v_surgeon_performance_summary IS
  'Phase 1C (179): engine-aligned surgeon performance. Actual = performed cases (DOS <= facility today); projected_* separate; collections separate; security_invoker.';

COMMIT;

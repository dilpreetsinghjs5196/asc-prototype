-- Down for 179: restores the 013 column set and logic, but KEEPS security_invoker and the
-- anon revoke so rollback never re-opens tenant/anonymous access. Note: the restored logic
-- has the documented defects (future cases counted); use only to unblock a failed deploy.
BEGIN;
DROP VIEW IF EXISTS public.v_surgeon_performance_summary;
CREATE VIEW public.v_surgeon_performance_summary
WITH (security_invoker = true) AS
WITH base_cases AS (
    SELECT s.id AS surgery_id, s.facility_id,
        COALESCE(cs.surgeon_id, s.surgeon_id) AS surgeon_id,
        COALESCE(cs.attribution_percentage, 100.00) / 100.00 AS attr_factor,
        s.date, s.status,
        COALESCE(s.actual_duration_minutes, s.duration_minutes, 60) AS duration_mins,
        COALESCE(s.turnover_time, 15) AS turnover_mins,
        CASE WHEN s.is_probono = true THEN 0.00
             ELSE GREATEST(0.00, COALESCE(s.expected_reimbursement, 0.00) - COALESCE(s.write_off, 0.00)) END AS net_revenue,
        COALESCE(s.supplies_cost, 0.00) + COALESCE(s.implants_cost, 0.00) +
        COALESCE(s.medications_cost, 0.00) + COALESCE(s.tray_cost, 0.00) AS supply_cost,
        COALESCE(s.actual_room_cost, 0.00) AS room_cost,
        COALESCE(s.actual_labor_cost, 0.00) AS labor_cost
    FROM public.surgeries s
    LEFT JOIN public.case_surgeons cs ON s.id = cs.surgery_id AND cs.is_primary = true
    WHERE s.status NOT IN ('Cancelled', 'Void', 'Draft')
)
SELECT bc.facility_id, bc.surgeon_id, surg.npi,
    TRIM(COALESCE(surg.firstname, '') || ' ' || COALESCE(surg.lastname, '')) AS surgeon_name,
    COALESCE(surg.credentials, 'MD') AS credentials,
    COALESCE(surg.specialty, 'Surgery') AS primary_specialty,
    COUNT(bc.surgery_id) AS total_cases_done,
    ROUND(AVG(bc.duration_mins)) AS avg_duration_minutes,
    ROUND(AVG(bc.turnover_mins)) AS avg_turnover_minutes,
    ROUND(SUM(bc.net_revenue * bc.attr_factor), 2) AS total_attributed_revenue,
    ROUND(SUM(bc.supply_cost * bc.attr_factor), 2) AS total_attributed_supplies,
    ROUND(SUM(bc.room_cost * bc.attr_factor), 2) AS total_attributed_room_cost,
    ROUND(SUM(bc.labor_cost * bc.attr_factor), 2) AS total_attributed_labor_cost,
    ROUND(SUM((bc.net_revenue - (bc.supply_cost + bc.room_cost + bc.labor_cost)) * bc.attr_factor), 2) AS net_margin_contribution,
    ROUND(AVG((bc.net_revenue - (bc.supply_cost + bc.room_cost + bc.labor_cost)) * bc.attr_factor), 2) AS avg_margin_per_case
FROM base_cases bc
JOIN public.surgeons surg ON bc.surgeon_id = surg.id
GROUP BY bc.facility_id, bc.surgeon_id, surg.npi, surg.firstname, surg.lastname, surg.credentials, surg.specialty;
REVOKE ALL ON public.v_surgeon_performance_summary FROM PUBLIC, anon;
GRANT SELECT ON public.v_surgeon_performance_summary TO authenticated, service_role;
COMMIT;

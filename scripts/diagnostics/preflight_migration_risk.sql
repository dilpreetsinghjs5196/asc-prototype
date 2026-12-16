-- READ-ONLY. Run in the Supabase SQL editor (role: postgres) BEFORE applying 171-194.
-- Changes nothing. Returns counts plus internal ids of staff, surgeons and facilities; no patient data.
--   STOP   = fix before applying that migration    REVIEW = expected effect, check it    OK = nothing found
WITH
s AS (
  SELECT x.id, x.surgeon_id, x.facility_id, to_jsonb(x) AS j, lower(btrim(COALESCE(x.status, ''))) AS st FROM public.surgeries x
),
no_member AS (
  SELECT u.id FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.facility_memberships m WHERE m.user_id = u.id AND m.is_active)
),
extra AS (
  SELECT g.id FROM public.surgeons g
  WHERE g.lastname ~* '(Arguelles|Baccaro|Backstrand|Gardner|Lieberman)'
),
bad_tz AS (
  SELECT f.id FROM public.facilities f
  WHERE COALESCE(f.timezone, '') <> ''
    AND NOT EXISTS (SELECT 1 FROM pg_timezone_names n WHERE lower(n.name) = lower(f.timezone))
    AND NOT EXISTS (SELECT 1 FROM pg_timezone_abbrevs a WHERE lower(a.abbrev) = lower(f.timezone))
),
live AS (
  SELECT * FROM s WHERE st NOT IN ('cancelled','canceled','void','voided','deleted','no-show','no_show','draft')
)
SELECT * FROM (
  SELECT 1 AS sort, '171' AS migration, 'surgeons whose last name matches the old delete rule' AS checks,
    (SELECT count(*) FROM extra) AS found, 'REVIEW' AS if_found, (SELECT string_agg(id::text, ', ') FROM extra) AS ids
  UNION ALL SELECT 2, '171', 'cases belonging to those surgeons (the old version would have cancelled these)',
    (SELECT count(*) FROM s WHERE surgeon_id IN (SELECT id FROM extra)), 'REVIEW', NULL
  UNION ALL SELECT 3, '174', 'cases with a claim_status the new rule rejects',
    (SELECT count(*) FROM s WHERE j->>'claim_status' IS NOT NULL AND j->>'claim_status' NOT IN
      ('SCHEDULED','READY_TO_BILL','ON_HOLD','BILLED','SUBMITTED','IN_ADJUDICATION','PARTIALLY_PAID','PAID','DENIED','APPEALED','VOIDED','CLOSED')), 'STOP', NULL
  UNION ALL SELECT 4, '174', 'cases with a payment_status the new rule rejects',
    (SELECT count(*) FROM s WHERE j->>'payment_status' IS NOT NULL AND j->>'payment_status' NOT IN
      ('UNPAID','PENDING_INSURANCE','PENDING_PATIENT','PARTIAL','PAID','DENIED','WRITEOFF')), 'STOP', NULL
  UNION ALL SELECT 5, '174/175', 'cases with a negative payment, balance or billed amount',
    (SELECT count(*) FROM s WHERE LEAST((j->>'billed_amount')::numeric, (j->>'insurance_paid')::numeric, (j->>'insurance_pending')::numeric,
      (j->>'patient_paid')::numeric, (j->>'patient_balance')::numeric, (j->>'patient_prepayment')::numeric) < 0), 'STOP', NULL
  UNION ALL SELECT 6, '176', 'no active administrator membership exists (1 = true)',
    (SELECT CASE WHEN EXISTS (SELECT 1 FROM public.facility_memberships WHERE is_active AND role IN ('super_admin','org_admin','facility_admin'))
      THEN 0 ELSE 1 END)::bigint, 'STOP', NULL
  UNION ALL SELECT 7, '176', 'user accounts with no active facility membership',
    (SELECT count(*) FROM no_member), 'REVIEW', (SELECT string_agg(id::text, ', ') FROM no_member)
  UNION ALL SELECT 8, '179/187', 'facilities with an unrecognized time zone',
    (SELECT count(*) FROM bad_tz), 'STOP', (SELECT string_agg(id::text, ', ') FROM bad_tz)
  UNION ALL SELECT 9, '179', 'future cases that will move from actual to projected revenue',
    (SELECT count(*) FROM live WHERE NULLIF(j->>'date', '')::date > CURRENT_DATE), 'REVIEW', NULL
  UNION ALL SELECT 10, '179', 'cases with a write-off, whose revenue may go up',
    (SELECT count(*) FROM live WHERE (j->>'write_off')::numeric > 0), 'REVIEW', NULL
  UNION ALL SELECT 11, '179', 'cases shared by several surgeons, whose split may change',
    (SELECT count(*) FROM (SELECT surgery_id FROM public.case_surgeons GROUP BY surgery_id HAVING count(*) > 1) d), 'REVIEW', NULL
) r
CROSS JOIN LATERAL (SELECT CASE WHEN r.found = 0 THEN 'OK' ELSE r.if_found END AS result) x
ORDER BY sort;

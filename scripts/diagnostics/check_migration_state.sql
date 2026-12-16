-- READ-ONLY. Run in the Supabase SQL editor (role: postgres). Changes nothing; returns no patient data.
-- Shows which migrations Report Center needs are already in this database, judged by the objects each
-- one creates, plus what the Supabase migration history records.
--   APPLIED = marker object found    MISSING = marker object not found
WITH
report_ids AS (  -- read via XML so the query still runs when the table does not exist yet
  SELECT COALESCE(array_agg((x::text)::int), '{}') AS ids
  FROM unnest(CASE WHEN to_regclass('public.rpt_report_access') IS NULL THEN '{}'::xml[]
       ELSE xpath('//n/text()', query_to_xml(
         $q$SELECT substring(report_id from 4)::int AS n FROM public.rpt_report_access WHERE report_id ~ '^PR-[0-9]+$'$q$,
         false, false, '')) END) AS x
),
history AS (
  SELECT COALESCE(array_agg(x::text), '{}') AS versions
  FROM unnest(CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN '{}'::xml[]
       ELSE xpath('//version/text()', query_to_xml(
         'SELECT version FROM supabase_migrations.schema_migrations', false, false, '')) END) AS x
),
fn AS (
  SELECT p.proname, p.prosrc FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
),
col AS (
  SELECT table_name, column_name, character_maximum_length AS len
  FROM information_schema.columns WHERE table_schema = 'public'
),
checks(sort, item, what, ok) AS (
  SELECT 1, 'prereq 001', 'facilities, facility_memberships',
    to_regclass('public.facilities') IS NOT NULL AND to_regclass('public.facility_memberships') IS NOT NULL
  UNION ALL SELECT 2, 'prereq 001', 'organizations', to_regclass('public.organizations') IS NOT NULL
  UNION ALL SELECT 3, 'prereq 003', 'audit_logs', to_regclass('public.audit_logs') IS NOT NULL
  UNION ALL SELECT 4, 'prereq 013', 'case_surgeons', to_regclass('public.case_surgeons') IS NOT NULL
  UNION ALL SELECT 5, 'prereq 047', 'case_financial_ledger_entries', to_regclass('public.case_financial_ledger_entries') IS NOT NULL
  UNION ALL SELECT 6, 'prereq 077', 'operating_rooms', to_regclass('public.operating_rooms') IS NOT NULL
  UNION ALL SELECT 7, 'prereq 078', 'room_staffing_windows, room_staffing_exceptions, room_closure_events',
    to_regclass('public.room_staffing_windows') IS NOT NULL AND to_regclass('public.room_staffing_exceptions') IS NOT NULL
    AND to_regclass('public.room_closure_events') IS NOT NULL
  UNION ALL SELECT 8, 'prereq 079', 'or_block_definitions', to_regclass('public.or_block_definitions') IS NOT NULL
  UNION ALL SELECT 9, 'prereq 080', 'or_block_release_events', to_regclass('public.or_block_release_events') IS NOT NULL
  UNION ALL SELECT 10, 'prereq 138', 'rpt_executions, rpt_export_artifacts, rpt_access_audit',
    to_regclass('public.rpt_executions') IS NOT NULL AND to_regclass('public.rpt_export_artifacts') IS NOT NULL
    AND to_regclass('public.rpt_access_audit') IS NOT NULL
  UNION ALL SELECT 173, '173', 'user_has_facility_role handles a NULL facility',
    EXISTS (SELECT 1 FROM fn WHERE proname = 'user_has_facility_role' AND prosrc ILIKE '%p_facility_id IS NULL%')
  UNION ALL SELECT 174, '174', 'surgeries.claim_status, insurance_paid, patient_balance',
    (SELECT count(*) = 3 FROM col WHERE table_name = 'surgeries' AND column_name IN ('claim_status','insurance_paid','patient_balance'))
  UNION ALL SELECT 175, '175', 'surgeries.patient_prepayment',
    EXISTS (SELECT 1 FROM col WHERE table_name = 'surgeries' AND column_name = 'patient_prepayment')
  UNION ALL SELECT 176, '176', 'fn_rls_can_read_facility, security_policy_backup_176',
    EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_rls_can_read_facility') AND to_regclass('public.security_policy_backup_176') IS NOT NULL
  UNION ALL SELECT 177, '177', 'import_pipeline_batches.status width >= 32 (or table absent)',
    NOT EXISTS (SELECT 1 FROM col WHERE table_name = 'import_pipeline_batches' AND column_name = 'status' AND len < 32)
  UNION ALL SELECT 178, '178', 'fn_authorize_export', EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_authorize_export')
  UNION ALL SELECT 179, '179', 'v_surgeon_performance_summary (179 version)',
    COALESCE(obj_description(to_regclass('public.v_surgeon_performance_summary'), 'pg_class') LIKE '%(179)%', false)
  UNION ALL SELECT 180, '180', 'fn_post_case_payment', EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_post_case_payment')
  UNION ALL SELECT 181, '181', 'rpt_report_access, fn_authorize_report',
    to_regclass('public.rpt_report_access') IS NOT NULL AND EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_authorize_report')
  UNION ALL SELECT 182, '182', 'rls182_admin_select policy on 3 tables',
    (SELECT count(*) = 3 FROM pg_policies WHERE schemaname = 'public' AND policyname = 'rls182_admin_select')
  UNION ALL SELECT 183, '183', 'facility_financial_inputs', to_regclass('public.facility_financial_inputs') IS NOT NULL
  UNION ALL SELECT 184, '184', 'fn_ops_schedule', EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_ops_schedule')
  UNION ALL SELECT 185, '185', 'report ids PR-26 to PR-36',  (SELECT ids @> ARRAY(SELECT generate_series(26,36))   FROM report_ids)
  UNION ALL SELECT 186, '186', 'report ids PR-37 to PR-73',  (SELECT ids @> ARRAY(SELECT generate_series(37,73))   FROM report_ids)
  UNION ALL SELECT 187, '187', 'the 5 reporting views',
    (SELECT count(*) = 5 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'v' AND relname IN
      ('vw_case_financials_base','vw_ar_aging_base','vw_or_utilization_base','vw_surgeon_allocation_base','vw_dq_integrity_checks'))
  UNION ALL SELECT 188, '188', 'report ids PR-74 to PR-124', (SELECT ids @> ARRAY(SELECT generate_series(74,124))  FROM report_ids)
  UNION ALL SELECT 189, '189', 'report ids PR-125 to PR-130', (SELECT ids @> ARRAY(SELECT generate_series(125,130)) FROM report_ids)
  UNION ALL SELECT 190, '190', 'report ids PR-131 to PR-166', (SELECT ids @> ARRAY(SELECT generate_series(131,166)) FROM report_ids)
  UNION ALL SELECT 191, '191', 'enterprise_feature_flags', to_regclass('public.enterprise_feature_flags') IS NOT NULL
  UNION ALL SELECT 192, '192', 'report ids PR-167 to PR-172', (SELECT ids @> ARRAY(SELECT generate_series(167,172)) FROM report_ids)
  UNION ALL SELECT 193, '193', 'fn_is_active_org_member', EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_is_active_org_member')
  UNION ALL SELECT 194, '194', 'fn_validate_facility_timezone', EXISTS (SELECT 1 FROM fn WHERE proname = 'fn_validate_facility_timezone')
)
SELECT c.item, c.what AS checked_for,
       CASE WHEN c.ok THEN 'APPLIED' ELSE 'MISSING' END AS status,
       CASE WHEN c.item LIKE 'prereq%' THEN '-'
            WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 'no history table'
            WHEN c.item = ANY (h.versions) THEN 'recorded' ELSE 'not recorded' END AS supabase_history
FROM checks c CROSS JOIN history h
ORDER BY c.sort;

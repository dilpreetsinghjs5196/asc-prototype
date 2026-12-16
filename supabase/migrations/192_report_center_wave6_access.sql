-- 192: Register Wave-6 reports (PR-167..PR-172) in public.rpt_report_access.
-- Local/staging migration only; do not deploy to production without authorization.
INSERT INTO public.rpt_report_access (report_id, access_level, patient_level) VALUES
  ('PR-167', 'FINANCIAL', FALSE),
  ('PR-168', 'FINANCIAL', FALSE),
  ('PR-169', 'FINANCIAL', FALSE),
  ('PR-170', 'FINANCIAL', FALSE),
  ('PR-171', 'EXECUTIVE', FALSE),
  ('PR-172', 'EXECUTIVE', FALSE)
ON CONFLICT (report_id) DO UPDATE
  SET access_level = EXCLUDED.access_level,
      patient_level = EXCLUDED.patient_level;

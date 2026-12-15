-- 185: Register Wave-1 Priority Reports (PR-26..PR-36) in public.rpt_report_access.
-- Local/staging migration only; do not deploy to production without authorization.
INSERT INTO public.rpt_report_access (report_id, access_level, patient_level) VALUES
  ('PR-26', 'FINANCIAL', FALSE),
  ('PR-27', 'OPERATIONAL', FALSE),
  ('PR-28', 'FINANCIAL', FALSE),
  ('PR-29', 'FINANCIAL', FALSE),
  ('PR-30', 'FINANCIAL', FALSE),
  ('PR-31', 'FINANCIAL', FALSE),
  ('PR-32', 'FINANCIAL', FALSE),
  ('PR-33', 'FINANCIAL', FALSE),
  ('PR-34', 'EXECUTIVE', FALSE),
  ('PR-35', 'EXECUTIVE', FALSE),
  ('PR-36', 'EXECUTIVE', FALSE)
ON CONFLICT (report_id) DO UPDATE
  SET access_level = EXCLUDED.access_level,
      patient_level = EXCLUDED.patient_level;

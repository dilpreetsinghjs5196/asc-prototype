-- 190: Register Wave-4B Achievable Reports (PR-131..PR-141) in public.rpt_report_access.
-- Local/staging migration only; do not deploy to production without authorization.
INSERT INTO public.rpt_report_access (report_id, access_level, patient_level) VALUES
  ('PR-131', 'OPERATIONAL', FALSE),
  ('PR-132', 'OPERATIONAL', FALSE),
  ('PR-133', 'OPERATIONAL', FALSE),
  ('PR-134', 'OPERATIONAL', FALSE),
  ('PR-135', 'EXECUTIVE', FALSE),
  ('PR-136', 'EXECUTIVE', FALSE),
  ('PR-137', 'OPERATIONAL', FALSE),
  ('PR-138', 'OPERATIONAL', FALSE),
  ('PR-139', 'OPERATIONAL', FALSE),
  ('PR-140', 'OPERATIONAL', FALSE),
  ('PR-141', 'OPERATIONAL', FALSE)
ON CONFLICT (report_id) DO UPDATE
  SET access_level = EXCLUDED.access_level,
      patient_level = EXCLUDED.patient_level;

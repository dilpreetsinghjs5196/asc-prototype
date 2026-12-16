-- 189: Register Wave-4 Achievable Reports (PR-125..PR-130) in public.rpt_report_access.
-- Local/staging migration only; do not deploy to production without authorization.
INSERT INTO public.rpt_report_access (report_id, access_level, patient_level) VALUES
  ('PR-125', 'FINANCIAL', FALSE),
  ('PR-126', 'FINANCIAL', FALSE),
  ('PR-127', 'EXECUTIVE', FALSE),
  ('PR-128', 'EXECUTIVE', FALSE),
  ('PR-129', 'OPERATIONAL', FALSE),
  ('PR-130', 'OPERATIONAL', FALSE)
ON CONFLICT (report_id) DO UPDATE
  SET access_level = EXCLUDED.access_level,
      patient_level = EXCLUDED.patient_level;

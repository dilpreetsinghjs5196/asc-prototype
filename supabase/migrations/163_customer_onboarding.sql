-- ==============================================================================
-- Migration: 163_customer_onboarding.sql
-- Phase J0: Customer Onboarding Workflow, Responsibilities & Milestones
-- Module 19: Operations
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.onb_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  target_go_live_days INTEGER NOT NULL DEFAULT 30,
  require_baa_signed BOOLEAN NOT NULL DEFAULT TRUE,
  require_parallel_reconciliation BOOLEAN NOT NULL DEFAULT TRUE,
  max_open_p0_blockers INTEGER NOT NULL DEFAULT 0,
  onb_secret_masked TEXT NOT NULL DEFAULT 'onb_sec_****_4d2b',
  health_status TEXT NOT NULL DEFAULT 'ON_TRACK',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_onb_configs_facility UNIQUE (facility_id),
  CONSTRAINT chk_onb_thresholds CHECK (
    target_go_live_days >= 7 AND target_go_live_days <= 180
    AND max_open_p0_blockers >= 0
  )
);

CREATE TABLE IF NOT EXISTS public.onb_milestone_phases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  milestone_code TEXT NOT NULL,
  milestone_name TEXT NOT NULL,
  owner_party TEXT NOT NULL,
  target_day INTEGER NOT NULL DEFAULT 30,
  total_tasks INTEGER NOT NULL DEFAULT 0,
  completed_tasks INTEGER NOT NULL DEFAULT 0,
  blocked_tasks INTEGER NOT NULL DEFAULT 0,
  gate_status TEXT NOT NULL DEFAULT 'COMPLETE',
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_onb_milestone_code UNIQUE (facility_id, milestone_code)
);

CREATE TABLE IF NOT EXISTS public.onb_checklist_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  task_code TEXT NOT NULL,
  milestone_code TEXT NOT NULL,
  task_title TEXT NOT NULL,
  responsibility_party TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  due_day INTEGER NOT NULL DEFAULT 15,
  deliverable_spec TEXT NOT NULL,
  evidence_note TEXT NOT NULL,
  task_status TEXT NOT NULL DEFAULT 'COMPLETE',
  sha256_task_seal TEXT NOT NULL,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_onb_task_code UNIQUE (facility_id, task_code)
);

CREATE TABLE IF NOT EXISTS public.onb_blocker_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  blocker_code TEXT NOT NULL,
  milestone_code TEXT NOT NULL,
  task_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'P0_CRITICAL',
  blocker_status TEXT NOT NULL DEFAULT 'RESOLVED',
  summary TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  sha256_blocker_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_onb_blocker_code UNIQUE (facility_id, blocker_code)
);

CREATE TABLE IF NOT EXISTS public.onb_execution_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_code TEXT NOT NULL,
  cohort_name TEXT NOT NULL DEFAULT 'Naples Surgery Center Go-Live',
  tasks_evaluated INTEGER NOT NULL DEFAULT 0,
  tasks_completed INTEGER NOT NULL DEFAULT 0,
  tasks_blocked INTEGER NOT NULL DEFAULT 0,
  completion_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  open_p0_blockers INTEGER NOT NULL DEFAULT 0,
  gate_result TEXT NOT NULL DEFAULT 'PASS',
  executed_by TEXT NOT NULL,
  sha256_run_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_onb_run_code UNIQUE (facility_id, run_code)
);

CREATE TABLE IF NOT EXISTS public.onb_signoff_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID NOT NULL,
  run_id UUID NOT NULL REFERENCES public.onb_execution_runs(id) ON DELETE CASCADE,
  approval_stage TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT NOT NULL,
  sha256_seal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_onb_milestones_facility ON public.onb_milestone_phases(facility_id);
CREATE INDEX IF NOT EXISTS idx_onb_tasks_facility ON public.onb_checklist_tasks(facility_id, milestone_code);
CREATE INDEX IF NOT EXISTS idx_onb_blockers_facility ON public.onb_blocker_logs(facility_id, blocker_status);
CREATE INDEX IF NOT EXISTS idx_onb_runs_facility ON public.onb_execution_runs(facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onb_signoffs_facility ON public.onb_signoff_approvals(facility_id, run_id);

ALTER TABLE public.onb_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onb_milestone_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onb_checklist_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onb_blocker_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onb_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onb_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS onb_configs_tenant_iso ON public.onb_configs;
CREATE POLICY onb_configs_tenant_iso ON public.onb_configs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS onb_milestones_tenant_iso ON public.onb_milestone_phases;
CREATE POLICY onb_milestones_tenant_iso ON public.onb_milestone_phases
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS onb_tasks_tenant_iso ON public.onb_checklist_tasks;
CREATE POLICY onb_tasks_tenant_iso ON public.onb_checklist_tasks
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS onb_blockers_tenant_iso ON public.onb_blocker_logs;
CREATE POLICY onb_blockers_tenant_iso ON public.onb_blocker_logs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS onb_runs_tenant_iso ON public.onb_execution_runs;
CREATE POLICY onb_runs_tenant_iso ON public.onb_execution_runs
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

DROP POLICY IF EXISTS onb_signoffs_tenant_iso ON public.onb_signoff_approvals;
CREATE POLICY onb_signoffs_tenant_iso ON public.onb_signoff_approvals
  USING (facility_id = current_setting('app.current_facility_id', true)::uuid)
  WITH CHECK (facility_id = current_setting('app.current_facility_id', true)::uuid);

CREATE OR REPLACE VIEW public.vw_onb_telemetry AS
SELECT
  c.facility_id,
  c.target_go_live_days,
  c.require_baa_signed,
  c.health_status,
  COUNT(DISTINCT mp.milestone_code) AS total_milestones,
  COUNT(DISTINCT ct.id) AS total_tasks,
  COUNT(DISTINCT ct.id) FILTER (WHERE ct.task_status = 'COMPLETE') AS completed_tasks,
  COUNT(DISTINCT ct.id) FILTER (WHERE ct.task_status = 'BLOCKED') AS blocked_tasks,
  COUNT(DISTINCT bl.id) FILTER (WHERE bl.blocker_status = 'OPEN' AND bl.severity IN ('P0_CRITICAL', 'P1_HIGH')) AS open_p0_blockers
FROM public.onb_configs c
LEFT JOIN public.onb_milestone_phases mp ON mp.facility_id = c.facility_id
LEFT JOIN public.onb_checklist_tasks ct ON ct.facility_id = c.facility_id
LEFT JOIN public.onb_blocker_logs bl ON bl.facility_id = c.facility_id
GROUP BY c.facility_id, c.target_go_live_days, c.require_baa_signed, c.health_status;

INSERT INTO public.onb_configs (
  facility_id, target_go_live_days, require_baa_signed,
  require_parallel_reconciliation, max_open_p0_blockers, onb_secret_masked, health_status
) VALUES (
  '00000000-0000-0000-0000-000000000002', 30, TRUE, TRUE, 0, 'onb_sec_****_4d2b', 'ON_TRACK'
) ON CONFLICT (facility_id) DO NOTHING;

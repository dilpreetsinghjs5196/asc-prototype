-- ==============================================================================
-- Migration: 158_scheduling_optimizer_tests.sql
-- Module 18: QA & Production Readiness (Phase I8)
-- Description: Deterministic Scheduling Optimizer (CP-SAT) Constraint Validity
--              & Objective-Quality Test Suite, Multi-Tenant RLS & OR QA ->
--              Medical Director Sign-Off Audit.
-- ==============================================================================

-- 1. Facility Optimizer QA Configuration Table
CREATE TABLE IF NOT EXISTS public.opt_qa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    min_turnover_minutes INT NOT NULL DEFAULT 25,
    max_overtime_minutes INT NOT NULL DEFAULT 30,
    min_objective_uplift_pct NUMERIC(5,2) NOT NULL DEFAULT 5.00,
    enforce_surgeon_no_overlap BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_p0_failure BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'CONSTRAINT_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_opt_qa_config UNIQUE (facility_id),
    CONSTRAINT chk_opt_qa_thresholds CHECK (
        min_turnover_minutes >= 0 AND min_turnover_minutes <= 120 AND
        max_overtime_minutes >= 0 AND max_overtime_minutes <= 240 AND
        min_objective_uplift_pct >= 0.00 AND min_objective_uplift_pct <= 100.00
    )
);

-- 2. Optimizer Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.opt_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    optimizer_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_opt_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. Optimizer Test Cases Table
CREATE TABLE IF NOT EXISTS public.opt_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    solver_component VARCHAR(48) NOT NULL,
    constraint_rule VARCHAR(64) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_outcome VARCHAR(48) NOT NULL,
    actual_outcome VARCHAR(48) NOT NULL,
    objective_score NUMERIC(6,2) NOT NULL DEFAULT 100.00,
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL')
    ),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_opt_case_code UNIQUE (facility_id, case_code)
);

-- 4. Optimizer Hard Constraint Invariant Proofs Table
CREATE TABLE IF NOT EXISTS public.opt_constraint_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    proof_name VARCHAR(128) NOT NULL,
    optimizer_domain VARCHAR(48) NOT NULL,
    invariant_expr TEXT NOT NULL,
    expected_violations INT NOT NULL DEFAULT 0,
    actual_violations INT NOT NULL DEFAULT 0,
    drift_count INT NOT NULL DEFAULT 0,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'VERIFIED' CHECK (
        proof_status IN ('VERIFIED', 'VIOLATION_FAIL')
    ),
    sha256_proof_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_opt_proof_code UNIQUE (facility_id, proof_code)
);

-- 5. Optimizer Execution Runs Table
CREATE TABLE IF NOT EXISTS public.opt_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(40) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    avg_objective_uplift_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    gate_result VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_opt_run_code UNIQUE (facility_id, run_code)
);

-- 6. OR QA -> Medical Director Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.opt_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.opt_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'OR_QA_VERIFIED', 'MEDICAL_DIR_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_opt_cases_facility_suite
    ON public.opt_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_opt_runs_facility_created
    ON public.opt_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_opt_signoffs_run
    ON public.opt_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_opt_qa_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    (SELECT COUNT(*)::INT FROM public.opt_constraint_proofs p WHERE p.facility_id = c.facility_id AND p.proof_status = 'VERIFIED') AS proofs_verified,
    (SELECT COUNT(*)::INT FROM public.opt_constraint_proofs p WHERE p.facility_id = c.facility_id) AS proofs_total,
    c.min_turnover_minutes,
    c.health_status
FROM public.opt_qa_configs c
LEFT JOIN public.opt_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.min_turnover_minutes, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.opt_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opt_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opt_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opt_constraint_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opt_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opt_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS opt_qa_configs_tenant_isolation ON public.opt_qa_configs;
CREATE POLICY opt_qa_configs_tenant_isolation ON public.opt_qa_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS opt_suites_tenant_isolation ON public.opt_test_suites;
CREATE POLICY opt_suites_tenant_isolation ON public.opt_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS opt_cases_tenant_isolation ON public.opt_test_cases;
CREATE POLICY opt_cases_tenant_isolation ON public.opt_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS opt_proofs_tenant_isolation ON public.opt_constraint_proofs;
CREATE POLICY opt_proofs_tenant_isolation ON public.opt_constraint_proofs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS opt_runs_tenant_isolation ON public.opt_execution_runs;
CREATE POLICY opt_runs_tenant_isolation ON public.opt_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS opt_signoffs_tenant_isolation ON public.opt_signoff_approvals;
CREATE POLICY opt_signoffs_tenant_isolation ON public.opt_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.opt_qa_configs (
    facility_id, min_turnover_minutes, max_overtime_minutes,
    min_objective_uplift_pct, enforce_surgeon_no_overlap,
    block_release_on_p0_failure, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', 25, 30,
    5.00, TRUE, TRUE, 'opt_sec_****_naples_1880'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.opt_test_suites (facility_id, suite_code, suite_title, optimizer_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_OPT_ROOM_NO_OVERLAP', 'OR Room Disjoint Interval & Turnover Buffer', 'Hard Room Constraints', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_OPT_SURGEON_CONFLICT', 'Surgeon Double-Booking & Concurrent OR Guard', 'Surgeon Feasibility', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_OPT_TURNOVER_BUFFER', 'Block Capacity & Overtime Horizon Limits', 'Block & Overtime', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_OPT_BLOCK_CAPACITY', 'Equipment Tray & Anesthesia Staffing Feasibility', 'Resource Constraints', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_OPT_OBJECTIVE_QUALITY', 'NOI Uplift & Utilization Objective Quality', 'Objective Optimization', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

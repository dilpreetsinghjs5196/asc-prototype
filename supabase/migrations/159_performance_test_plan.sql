-- ==============================================================================
-- Migration: 159_performance_test_plan.sql
-- Module 18: QA & Production Readiness (Phase I9)
-- Description: Deterministic Performance, Load, Latency, Scalability &
--              Data-Volume Test Plan Registry, SLA Proofs, Multi-Tenant RLS &
--              Performance QA -> SRE Lead Sign-Off Audit.
-- ==============================================================================

-- 1. Facility Performance QA Configuration Table
CREATE TABLE IF NOT EXISTS public.perf_qa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    p95_api_sla_ms INT NOT NULL DEFAULT 250,
    p99_api_sla_ms INT NOT NULL DEFAULT 500,
    max_error_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0.50,
    max_solver_latency_ms INT NOT NULL DEFAULT 2500,
    block_release_on_p0_regression BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'SLA_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_perf_qa_config UNIQUE (facility_id),
    CONSTRAINT chk_perf_qa_thresholds CHECK (
        p95_api_sla_ms > 0 AND p99_api_sla_ms >= p95_api_sla_ms AND
        max_error_rate_pct >= 0.00 AND max_error_rate_pct <= 10.00 AND
        max_solver_latency_ms > 0
    )
);

-- 2. Performance Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.perf_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    perf_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_perf_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. Performance Test Cases Table
CREATE TABLE IF NOT EXISTS public.perf_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    workload_profile VARCHAR(48) NOT NULL,
    sla_metric VARCHAR(64) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    threshold_value NUMERIC(12,2) NOT NULL,
    measured_value NUMERIC(12,2) NOT NULL,
    variance_pct NUMERIC(8,2) NOT NULL DEFAULT 0.00,
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL')
    ),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_perf_case_code UNIQUE (facility_id, case_code)
);

-- 4. Performance SLA Proofs Table
CREATE TABLE IF NOT EXISTS public.perf_sla_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    proof_name VARCHAR(128) NOT NULL,
    perf_domain VARCHAR(48) NOT NULL,
    sla_expr TEXT NOT NULL,
    target_sla_ms NUMERIC(10,2) NOT NULL,
    measured_p95_ms NUMERIC(10,2) NOT NULL,
    headroom_ms NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'WITHIN_SLA' CHECK (
        proof_status IN ('WITHIN_SLA', 'SLA_BREACH')
    ),
    sha256_proof_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_perf_proof_code UNIQUE (facility_id, proof_code)
);

-- 5. Performance Execution Runs Table
CREATE TABLE IF NOT EXISTS public.perf_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(40) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    p95_latency_ms NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    gate_result VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_perf_run_code UNIQUE (facility_id, run_code)
);

-- 6. Performance QA -> SRE Lead Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.perf_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.perf_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'PERF_QA_VERIFIED', 'SRE_LEAD_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_perf_cases_facility_suite
    ON public.perf_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_perf_runs_facility_created
    ON public.perf_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_perf_signoffs_run
    ON public.perf_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_perf_qa_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    (SELECT COUNT(*)::INT FROM public.perf_sla_proofs p WHERE p.facility_id = c.facility_id AND p.proof_status = 'WITHIN_SLA') AS proofs_within_sla,
    (SELECT COUNT(*)::INT FROM public.perf_sla_proofs p WHERE p.facility_id = c.facility_id) AS proofs_total,
    c.p95_api_sla_ms,
    c.health_status
FROM public.perf_qa_configs c
LEFT JOIN public.perf_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.p95_api_sla_ms, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.perf_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perf_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perf_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perf_sla_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perf_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perf_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS perf_qa_configs_tenant_isolation ON public.perf_qa_configs;
CREATE POLICY perf_qa_configs_tenant_isolation ON public.perf_qa_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS perf_suites_tenant_isolation ON public.perf_test_suites;
CREATE POLICY perf_suites_tenant_isolation ON public.perf_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS perf_cases_tenant_isolation ON public.perf_test_cases;
CREATE POLICY perf_cases_tenant_isolation ON public.perf_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS perf_proofs_tenant_isolation ON public.perf_sla_proofs;
CREATE POLICY perf_proofs_tenant_isolation ON public.perf_sla_proofs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS perf_runs_tenant_isolation ON public.perf_execution_runs;
CREATE POLICY perf_runs_tenant_isolation ON public.perf_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS perf_signoffs_tenant_isolation ON public.perf_signoff_approvals;
CREATE POLICY perf_signoffs_tenant_isolation ON public.perf_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.perf_qa_configs (
    facility_id, p95_api_sla_ms, p99_api_sla_ms,
    max_error_rate_pct, max_solver_latency_ms,
    block_release_on_p0_regression, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', 250, 500,
    0.50, 2500, TRUE, 'prf_sec_****_naples_1890'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.perf_test_suites (facility_id, suite_code, suite_title, perf_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PERF_API_LATENCY', 'REST & RPC P95/P99 Latency Under Load', 'API Latency', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PERF_DASHBOARD_RENDER', 'Executive Dashboard & Analytics Render SLA', 'Frontend & Queries', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PERF_BATCH_INGESTION', 'High-Volume 10k-Row CSV/835 Ingestion Throughput', 'Data Volume', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PERF_SOLVER_SCALING', 'CP-SAT Optimizer Convergence Under 500 Cases', 'Compute Scaling', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PERF_SOAK_CONCURRENCY', 'Multi-Tenant Soak & Memory Stability', 'Endurance & Heap', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

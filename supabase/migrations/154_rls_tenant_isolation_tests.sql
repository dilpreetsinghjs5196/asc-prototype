-- ==============================================================================
-- Migration: 154_rls_tenant_isolation_tests.sql
-- Module 18: QA & Production Readiness (Phase I4)
-- Description: RLS & Multi-Tenant Isolation Test Suite Registry, Policy Matrix,
--              Cross-Tenant Leakage Probe Ledger, AI Tool Tenancy Guard,
--              Multi-Tenant RLS & Security QA -> CISO Sign-Off Audit.
-- ==============================================================================

-- 1. Facility RLS QA Configuration Table
CREATE TABLE IF NOT EXISTS public.rls_qa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    enforce_strict_rls BOOLEAN NOT NULL DEFAULT TRUE,
    allow_cross_tenant_read BOOLEAN NOT NULL DEFAULT FALSE,
    require_org_scope_claim BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_leakage BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'LEAKAGE_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_rls_qa_config UNIQUE (facility_id)
);

-- 2. RLS Isolation Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.rls_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    isolation_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rls_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. RLS Isolation Test Cases Table
CREATE TABLE IF NOT EXISTS public.rls_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    target_table VARCHAR(64) NOT NULL,
    attack_vector VARCHAR(64) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    actor_facility_id UUID NOT NULL,
    target_facility_id UUID NOT NULL,
    expected_decision VARCHAR(16) NOT NULL CHECK (expected_decision IN ('DENY', 'ALLOW')),
    actual_decision VARCHAR(16) NOT NULL CHECK (actual_decision IN ('DENY', 'ALLOW')),
    leaked_rows_count INT NOT NULL DEFAULT 0 CHECK (leaked_rows_count >= 0),
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (case_status IN ('PASS', 'FAIL')),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rls_case_code UNIQUE (facility_id, case_code)
);

-- 4. RLS Policy Coverage Matrix Table
CREATE TABLE IF NOT EXISTS public.rls_policy_matrix (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    policy_code VARCHAR(32) NOT NULL,
    table_name VARCHAR(64) NOT NULL,
    rls_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    policy_name VARCHAR(96) NOT NULL,
    scope_column VARCHAR(48) NOT NULL DEFAULT 'facility_id',
    select_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    insert_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    update_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    delete_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    matrix_status VARCHAR(24) NOT NULL DEFAULT 'VERIFIED' CHECK (
        matrix_status IN ('VERIFIED', 'GAP_DETECTED')
    ),
    sha256_policy_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rls_policy_code UNIQUE (facility_id, policy_code)
);

-- 5. RLS Execution Runs Table
CREATE TABLE IF NOT EXISTS public.rls_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(40) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    leaked_rows_total INT NOT NULL DEFAULT 0,
    gate_result VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rls_run_code UNIQUE (facility_id, run_code)
);

-- 6. Security QA -> CISO Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.rls_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.rls_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'SECURITY_QA_VERIFIED', 'CISO_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_rls_cases_facility_suite
    ON public.rls_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_rls_runs_facility_created
    ON public.rls_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rls_signoffs_run
    ON public.rls_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_rls_qa_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    COALESCE(SUM(tc.leaked_rows_count), 0)::INT AS leaked_rows_total,
    (SELECT COUNT(*)::INT FROM public.rls_policy_matrix m WHERE m.facility_id = c.facility_id AND m.matrix_status = 'VERIFIED') AS policies_verified,
    (SELECT COUNT(*)::INT FROM public.rls_policy_matrix m WHERE m.facility_id = c.facility_id) AS policies_total,
    c.enforce_strict_rls,
    c.health_status
FROM public.rls_qa_configs c
LEFT JOIN public.rls_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.enforce_strict_rls, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.rls_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rls_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rls_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rls_policy_matrix ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rls_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rls_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_qa_configs_tenant_isolation ON public.rls_qa_configs;
CREATE POLICY rls_qa_configs_tenant_isolation ON public.rls_qa_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rls_suites_tenant_isolation ON public.rls_test_suites;
CREATE POLICY rls_suites_tenant_isolation ON public.rls_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rls_cases_tenant_isolation ON public.rls_test_cases;
CREATE POLICY rls_cases_tenant_isolation ON public.rls_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rls_matrix_tenant_isolation ON public.rls_policy_matrix;
CREATE POLICY rls_matrix_tenant_isolation ON public.rls_policy_matrix
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rls_runs_tenant_isolation ON public.rls_execution_runs;
CREATE POLICY rls_runs_tenant_isolation ON public.rls_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rls_signoffs_tenant_isolation ON public.rls_signoff_approvals;
CREATE POLICY rls_signoffs_tenant_isolation ON public.rls_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.rls_qa_configs (
    facility_id, enforce_strict_rls, allow_cross_tenant_read,
    require_org_scope_claim, block_release_on_leakage, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', TRUE, FALSE,
    TRUE, TRUE, 'rls_sec_****_naples_1840'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.rls_test_suites (facility_id, suite_code, suite_title, isolation_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RLS_CROSS_TENANT_SELECT', 'Cross-Tenant Read & View Isolation', 'Postgres RLS SELECT', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RLS_MUTATION_FORGERY', 'Cross-Tenant INSERT/UPDATE/DELETE Forgery', 'Postgres RLS DML', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RLS_JWT_CLAIM_SPOOF', 'JWT Claim & Session Facility Tampering', 'Auth / Token Scope', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RLS_AI_TOOL_TENANCY', 'AI Analyst Tool & Copilot Tenancy Boundary', 'AI Gateway RBAC', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RLS_STORAGE_EXPORT_SCOPE', 'Storage Path & Export Tenant Scoping', 'Files & Exports', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

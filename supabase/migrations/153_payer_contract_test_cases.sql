-- ==============================================================================
-- Migration: 153_payer_contract_test_cases.sql
-- Module 18: QA & Production Readiness (Phase I3)
-- Description: Deterministic Payer Contract & Reimbursement Test Suite
--              Registry, Medicare % / Implant Carve-Out / Case-Rate / DOS
--              Effective-Date & Underpayment Variance Proofs, Multi-Tenant RLS,
--              and Managed Care QA -> CFO Sign-Off Audit.
-- ==============================================================================

-- 1. Facility Payer Contract Test Configuration Table
CREATE TABLE IF NOT EXISTS public.pct_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    penny_tolerance_usd NUMERIC(8,2) NOT NULL DEFAULT 0.01,
    rate_pct_tolerance NUMERIC(6,2) NOT NULL DEFAULT 0.05,
    enforce_effective_date_window BOOLEAN NOT NULL DEFAULT TRUE,
    enforce_carveout_precedence BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_p0_variance BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'VARIANCE_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_pct_config UNIQUE (facility_id),
    CONSTRAINT chk_pct_thresholds CHECK (
        penny_tolerance_usd >= 0.00 AND penny_tolerance_usd <= 5.00 AND
        rate_pct_tolerance >= 0.00 AND rate_pct_tolerance <= 5.00
    )
);

-- 2. Payer Contract Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.pct_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    contract_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_pct_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. Payer Contract Test Cases Table
CREATE TABLE IF NOT EXISTS public.pct_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    payer_name VARCHAR(96) NOT NULL,
    reimbursement_model VARCHAR(48) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_allowed_usd NUMERIC(12,2) NOT NULL,
    actual_allowed_usd NUMERIC(12,2) NOT NULL,
    variance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL')
    ),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_pct_case_code UNIQUE (facility_id, case_code)
);

-- 4. Contract Precedence & Rule Proofs Table
CREATE TABLE IF NOT EXISTS public.pct_contract_rule_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    rule_name VARCHAR(128) NOT NULL,
    payer_name VARCHAR(96) NOT NULL,
    precedence_expr TEXT NOT NULL,
    expected_outcome NUMERIC(12,2) NOT NULL,
    actual_outcome NUMERIC(12,2) NOT NULL,
    drift_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'VERIFIED' CHECK (
        proof_status IN ('VERIFIED', 'DRIFT_FAIL')
    ),
    sha256_proof_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_pct_proof_code UNIQUE (facility_id, proof_code)
);

-- 5. Payer Contract Execution Runs Table
CREATE TABLE IF NOT EXISTS public.pct_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(40) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    max_variance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    gate_result VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_pct_run_code UNIQUE (facility_id, run_code)
);

-- 6. Managed Care QA -> CFO Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.pct_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.pct_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'MANAGED_CARE_QA_VERIFIED', 'CFO_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_pct_cases_facility_suite
    ON public.pct_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_pct_runs_facility_created
    ON public.pct_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pct_signoffs_run
    ON public.pct_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_pct_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL' AND tc.severity = 'P0_CRITICAL')::INT AS p0_failed_cases,
    (SELECT COUNT(*)::INT FROM public.pct_contract_rule_proofs p WHERE p.facility_id = c.facility_id AND p.proof_status = 'VERIFIED') AS proofs_verified,
    (SELECT COUNT(*)::INT FROM public.pct_contract_rule_proofs p WHERE p.facility_id = c.facility_id) AS proofs_total,
    c.penny_tolerance_usd,
    c.health_status
FROM public.pct_configs c
LEFT JOIN public.pct_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.penny_tolerance_usd, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.pct_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pct_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pct_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pct_contract_rule_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pct_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pct_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pct_configs_tenant_isolation ON public.pct_configs;
CREATE POLICY pct_configs_tenant_isolation ON public.pct_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS pct_suites_tenant_isolation ON public.pct_test_suites;
CREATE POLICY pct_suites_tenant_isolation ON public.pct_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS pct_cases_tenant_isolation ON public.pct_test_cases;
CREATE POLICY pct_cases_tenant_isolation ON public.pct_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS pct_proofs_tenant_isolation ON public.pct_contract_rule_proofs;
CREATE POLICY pct_proofs_tenant_isolation ON public.pct_contract_rule_proofs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS pct_runs_tenant_isolation ON public.pct_execution_runs;
CREATE POLICY pct_runs_tenant_isolation ON public.pct_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS pct_signoffs_tenant_isolation ON public.pct_signoff_approvals;
CREATE POLICY pct_signoffs_tenant_isolation ON public.pct_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.pct_configs (
    facility_id, penny_tolerance_usd, rate_pct_tolerance,
    enforce_effective_date_window, enforce_carveout_precedence,
    block_release_on_p0_variance, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', 0.01, 0.05,
    TRUE, TRUE, TRUE, 'pct_sec_****_naples_1830'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.pct_test_suites (facility_id, suite_code, suite_title, contract_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PCT_MEDICARE_ASC', 'Medicare ASC % & MPPR Fee Schedule', 'Medicare / MAC', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PCT_COMMERCIAL_CARVEOUT', 'Commercial Implant Carve-Out & Stop-Loss', 'BCBS / Aetna / UHC', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PCT_CASE_RATE_TIER', 'Bundled Case-Rate & Outlier Tiers', 'Ortho / Spine Bundles', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PCT_EFFECTIVE_DATE_DOS', 'DOS Effective-Date Versioning & Precedence', 'Contract Lifecycle', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_PCT_UNDERPAYMENT_DETECTION', '835 Remittance Underpayment & Variance', 'RCM Recovery', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

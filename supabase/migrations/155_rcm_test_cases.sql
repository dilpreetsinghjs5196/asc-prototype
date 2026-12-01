-- ==============================================================================
-- Migration: 155_rcm_test_cases.sql
-- Module 18: QA & Production Readiness (Phase I5)
-- Description: Deterministic RCM Test Cases Registry covering 837 Claim Scrubbing,
--              835 ERA/CARC Balancing, Cash Posting & Suspense Conservation,
--              Denials & Appeals Recovery, AR Roll-Forward Proofs, Multi-Tenant
--              RLS & RCM QA -> Rev Cycle VP Sign-Off Audit.
-- ==============================================================================

-- 1. Facility RCM QA Configuration Table
CREATE TABLE IF NOT EXISTS public.rcm_qa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    penny_tolerance_usd NUMERIC(8,2) NOT NULL DEFAULT 0.01,
    require_835_carc_balance BOOLEAN NOT NULL DEFAULT TRUE,
    enforce_timely_filing_guard BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_p0_failure BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'VARIANCE_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_rcm_qa_config UNIQUE (facility_id),
    CONSTRAINT chk_rcm_qa_thresholds CHECK (
        penny_tolerance_usd >= 0.00 AND penny_tolerance_usd <= 5.00
    )
);

-- 2. RCM Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.rcm_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    rcm_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rcm_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. RCM Test Cases Table
CREATE TABLE IF NOT EXISTS public.rcm_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    rcm_stage VARCHAR(48) NOT NULL,
    carc_or_rule VARCHAR(64) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_amount_usd NUMERIC(12,2) NOT NULL,
    actual_amount_usd NUMERIC(12,2) NOT NULL,
    variance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL')
    ),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rcm_case_code UNIQUE (facility_id, case_code)
);

-- 4. RCM Ledger Conservation Proofs Table
CREATE TABLE IF NOT EXISTS public.rcm_ledger_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    proof_name VARCHAR(128) NOT NULL,
    rcm_stage VARCHAR(48) NOT NULL,
    equation_expr TEXT NOT NULL,
    expected_balance_usd NUMERIC(12,2) NOT NULL,
    actual_balance_usd NUMERIC(12,2) NOT NULL,
    drift_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'BALANCED' CHECK (
        proof_status IN ('BALANCED', 'IMBALANCE_FAIL')
    ),
    sha256_proof_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rcm_proof_code UNIQUE (facility_id, proof_code)
);

-- 5. RCM Execution Runs Table
CREATE TABLE IF NOT EXISTS public.rcm_execution_runs (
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
    CONSTRAINT unq_rcm_run_code UNIQUE (facility_id, run_code)
);

-- 6. RCM QA -> Rev Cycle VP Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.rcm_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.rcm_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'RCM_QA_VERIFIED', 'REV_CYCLE_VP_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_rcm_cases_facility_suite
    ON public.rcm_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_rcm_runs_facility_created
    ON public.rcm_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rcm_signoffs_run
    ON public.rcm_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_rcm_qa_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    (SELECT COUNT(*)::INT FROM public.rcm_ledger_proofs p WHERE p.facility_id = c.facility_id AND p.proof_status = 'BALANCED') AS proofs_balanced,
    (SELECT COUNT(*)::INT FROM public.rcm_ledger_proofs p WHERE p.facility_id = c.facility_id) AS proofs_total,
    c.penny_tolerance_usd,
    c.health_status
FROM public.rcm_qa_configs c
LEFT JOIN public.rcm_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.penny_tolerance_usd, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.rcm_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcm_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcm_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcm_ledger_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcm_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rcm_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rcm_qa_configs_tenant_isolation ON public.rcm_qa_configs;
CREATE POLICY rcm_qa_configs_tenant_isolation ON public.rcm_qa_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rcm_suites_tenant_isolation ON public.rcm_test_suites;
CREATE POLICY rcm_suites_tenant_isolation ON public.rcm_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rcm_cases_tenant_isolation ON public.rcm_test_cases;
CREATE POLICY rcm_cases_tenant_isolation ON public.rcm_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rcm_proofs_tenant_isolation ON public.rcm_ledger_proofs;
CREATE POLICY rcm_proofs_tenant_isolation ON public.rcm_ledger_proofs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rcm_runs_tenant_isolation ON public.rcm_execution_runs;
CREATE POLICY rcm_runs_tenant_isolation ON public.rcm_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS rcm_signoffs_tenant_isolation ON public.rcm_signoff_approvals;
CREATE POLICY rcm_signoffs_tenant_isolation ON public.rcm_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.rcm_qa_configs (
    facility_id, penny_tolerance_usd, require_835_carc_balance,
    enforce_timely_filing_guard, block_release_on_p0_failure, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', 0.01, TRUE,
    TRUE, TRUE, 'rcm_sec_****_naples_1850'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.rcm_test_suites (facility_id, suite_code, suite_title, rcm_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RCM_CLAIMS_837', '837I/P Claim Scrubbing & Line Conservation', 'Claims Submission', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RCM_ERA_835_CARC', '835 ERA Remittance & CARC Adjudication Balance', 'Electronic Remittance', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RCM_CASH_POSTING', 'Double-Entry Cash Posting, Refunds & Suspense', 'Cash & Treasury', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RCM_DENIALS_APPEALS', 'Denial Root-Cause & Timely Appeals Recovery', 'Denials Management', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_RCM_AR_AGING_ROLL', 'AR Roll-Forward & Ending Ledger Reconciliation', 'AR Control Ledger', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

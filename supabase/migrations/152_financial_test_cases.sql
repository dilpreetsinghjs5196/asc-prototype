-- ==============================================================================
-- Migration: 152_financial_test_cases.sql
-- Module 18: QA & Production Readiness (Phase I2)
-- Description: Deterministic Financial Formula & Case-Economics Test Suite
--              Registry, Conserved Accounting Identity Proofs, MPPR/J8/NOI/CVP
--              Verification Ledger, Multi-Tenant RLS & CFO Sign-Off Audit.
-- ==============================================================================

-- 1. Facility Financial Test Configuration Table
CREATE TABLE IF NOT EXISTS public.ftc_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    penny_tolerance_usd NUMERIC(8,2) NOT NULL DEFAULT 0.01,
    pct_tolerance_bps NUMERIC(6,2) NOT NULL DEFAULT 0.01,
    overhead_rate_per_or_hour_usd NUMERIC(10,2) NOT NULL DEFAULT 450.00,
    require_zero_unbalanced_ledger BOOLEAN NOT NULL DEFAULT TRUE,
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
    CONSTRAINT unq_facility_ftc_config UNIQUE (facility_id),
    CONSTRAINT chk_ftc_thresholds CHECK (
        penny_tolerance_usd >= 0.00 AND penny_tolerance_usd <= 1.00 AND
        overhead_rate_per_or_hour_usd >= 0.00
    )
);

-- 2. Financial Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.ftc_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(32) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    formula_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_ftc_suite UNIQUE (facility_id, suite_code)
);

-- 3. Deterministic Financial Test Cases Table
CREATE TABLE IF NOT EXISTS public.ftc_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    case_code VARCHAR(32) NOT NULL,
    suite_code VARCHAR(32) NOT NULL,
    formula_domain VARCHAR(48) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(24) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    actual_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    variance_usd NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    case_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL', 'PENDING')
    ),
    sha256_case_seal VARCHAR(128) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_ftc_case UNIQUE (facility_id, case_code)
);

-- 4. Conserved Accounting Identity Proofs Table
CREATE TABLE IF NOT EXISTS public.ftc_reconciliation_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    identity_name VARCHAR(96) NOT NULL,
    lhs_formula TEXT NOT NULL,
    rhs_formula TEXT NOT NULL,
    lhs_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    rhs_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    imbalance_usd NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'BALANCED' CHECK (
        proof_status IN ('BALANCED', 'IMBALANCE_FAIL')
    ),
    sha256_proof_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_ftc_proof UNIQUE (facility_id, proof_code)
);

-- 5. Financial Suite Execution Runs Ledger Table
CREATE TABLE IF NOT EXISTS public.ftc_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(48) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    max_variance_usd NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    gate_result VARCHAR(24) NOT NULL CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_ftc_run UNIQUE (facility_id, run_code)
);

-- 6. Sequential Finance QA & CFO Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.ftc_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.ftc_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('FINANCE_QA_VERIFIED', 'CFO_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_ftc_cases_facility_suite ON public.ftc_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_ftc_runs_facility_created ON public.ftc_execution_runs (facility_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_ftc_telemetry AS
SELECT
    c.facility_id,
    c.penny_tolerance_usd,
    c.overhead_rate_per_or_hour_usd,
    c.sync_status,
    c.health_status,
    (SELECT COUNT(*)::INT FROM public.ftc_test_cases tc WHERE tc.facility_id = c.facility_id AND tc.case_status = 'PASS') AS cases_passing,
    (SELECT COUNT(*)::INT FROM public.ftc_test_cases tc WHERE tc.facility_id = c.facility_id) AS cases_total,
    (SELECT COUNT(*)::INT FROM public.ftc_reconciliation_proofs rp WHERE rp.facility_id = c.facility_id AND rp.proof_status = 'BALANCED') AS proofs_balanced
FROM public.ftc_configs c;

-- Enable Row-Level Security (RLS)
ALTER TABLE public.ftc_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftc_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftc_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftc_reconciliation_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftc_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftc_signoff_approvals ENABLE ROW LEVEL SECURITY;

-- Idempotent Tenant-Scoped RLS Policies
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'ftc_configs',
        'ftc_test_suites',
        'ftc_test_cases',
        'ftc_reconciliation_proofs',
        'ftc_execution_runs',
        'ftc_signoff_approvals'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_%I ON public.%I USING (facility_id = NULLIF(current_setting(''app.current_facility_id'', true), '''')::UUID);',
            tbl, tbl
        );
    END LOOP;
END $$;

-- Seed Canonical Naples ASC Financial Test Configuration
INSERT INTO public.ftc_configs (
    facility_id, penny_tolerance_usd, pct_tolerance_bps,
    overhead_rate_per_or_hour_usd, require_zero_unbalanced_ledger,
    block_release_on_p0_variance, client_secret_encrypted,
    sync_status, health_status
)
VALUES (
    '00000000-0000-0000-0000-000000000002'::UUID,
    0.01,
    0.01,
    450.00,
    TRUE,
    TRUE,
    'ftc_sec_****_naples_1820',
    'ACTIVE',
    'HEALTHY'
)
ON CONFLICT (facility_id) DO NOTHING;

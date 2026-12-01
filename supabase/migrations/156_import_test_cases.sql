-- ==============================================================================
-- Migration: 156_import_test_cases.sql
-- Module 18: QA & Production Readiness (Phase I6)
-- Description: Deterministic Import Validation, Entity Matching, Idempotency,
--              Error-Path Quarantine & Atomic Rollback Test Suite, Multi-Tenant
--              RLS & Data QA -> Data Engineering Sign-Off Audit.
-- ==============================================================================

-- 1. Facility Import QA Configuration Table
CREATE TABLE IF NOT EXISTS public.imp_qa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    max_row_error_pct NUMERIC(5,2) NOT NULL DEFAULT 5.00,
    enforce_idempotency_hash BOOLEAN NOT NULL DEFAULT TRUE,
    reject_partial_batches BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_p0_failure BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'QUARANTINE_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_imp_qa_config UNIQUE (facility_id),
    CONSTRAINT chk_imp_qa_thresholds CHECK (
        max_row_error_pct >= 0.00 AND max_row_error_pct <= 50.00
    )
);

-- 2. Import Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.imp_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    import_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_imp_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. Import Test Cases Table
CREATE TABLE IF NOT EXISTS public.imp_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    source_connector VARCHAR(48) NOT NULL,
    validation_rule VARCHAR(64) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_outcome VARCHAR(48) NOT NULL,
    actual_outcome VARCHAR(48) NOT NULL,
    quarantined_rows INT NOT NULL DEFAULT 0 CHECK (quarantined_rows >= 0),
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL')
    ),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_imp_case_code UNIQUE (facility_id, case_code)
);

-- 4. Import Batch Row Conservation Proofs Table
CREATE TABLE IF NOT EXISTS public.imp_batch_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    proof_name VARCHAR(128) NOT NULL,
    source_connector VARCHAR(48) NOT NULL,
    equation_expr TEXT NOT NULL,
    expected_rows_count INT NOT NULL,
    actual_rows_count INT NOT NULL,
    drift_rows INT NOT NULL DEFAULT 0,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'CONSERVED' CHECK (
        proof_status IN ('CONSERVED', 'DRIFT_FAIL')
    ),
    sha256_proof_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_imp_proof_code UNIQUE (facility_id, proof_code)
);

-- 5. Import Execution Runs Table
CREATE TABLE IF NOT EXISTS public.imp_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(40) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    quarantined_rows_total INT NOT NULL DEFAULT 0,
    gate_result VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_imp_run_code UNIQUE (facility_id, run_code)
);

-- 6. Data QA -> Data Engineering Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.imp_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.imp_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'DATA_QA_VERIFIED', 'DATA_ENG_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_imp_cases_facility_suite
    ON public.imp_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_imp_runs_facility_created
    ON public.imp_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_imp_signoffs_run
    ON public.imp_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_imp_qa_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    COALESCE(SUM(tc.quarantined_rows), 0)::INT AS quarantined_rows_total,
    (SELECT COUNT(*)::INT FROM public.imp_batch_proofs p WHERE p.facility_id = c.facility_id AND p.proof_status = 'CONSERVED') AS proofs_conserved,
    (SELECT COUNT(*)::INT FROM public.imp_batch_proofs p WHERE p.facility_id = c.facility_id) AS proofs_total,
    c.max_row_error_pct,
    c.health_status
FROM public.imp_qa_configs c
LEFT JOIN public.imp_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.max_row_error_pct, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.imp_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imp_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imp_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imp_batch_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imp_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imp_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS imp_qa_configs_tenant_isolation ON public.imp_qa_configs;
CREATE POLICY imp_qa_configs_tenant_isolation ON public.imp_qa_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS imp_suites_tenant_isolation ON public.imp_test_suites;
CREATE POLICY imp_suites_tenant_isolation ON public.imp_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS imp_cases_tenant_isolation ON public.imp_test_cases;
CREATE POLICY imp_cases_tenant_isolation ON public.imp_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS imp_proofs_tenant_isolation ON public.imp_batch_proofs;
CREATE POLICY imp_proofs_tenant_isolation ON public.imp_batch_proofs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS imp_runs_tenant_isolation ON public.imp_execution_runs;
CREATE POLICY imp_runs_tenant_isolation ON public.imp_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS imp_signoffs_tenant_isolation ON public.imp_signoff_approvals;
CREATE POLICY imp_signoffs_tenant_isolation ON public.imp_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.imp_qa_configs (
    facility_id, max_row_error_pct, enforce_idempotency_hash,
    reject_partial_batches, block_release_on_p0_failure, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', 5.00, TRUE,
    TRUE, TRUE, 'imp_sec_****_naples_1860'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.imp_test_suites (facility_id, suite_code, suite_title, import_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_IMP_SCHEMA_VALIDATION', 'CSV / Excel Schema & Data-Type Validation', 'CSV & Excel Ingestion', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_IMP_ENTITY_MATCHING', 'MRN / Surgeon / CPT Deterministic Matching', 'Entity Resolution', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_IMP_IDEMPOTENCY_REPLAY', 'SHA-256 Batch Idempotency & Replay Guard', 'Duplicate Prevention', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_IMP_ERROR_QUARANTINE', 'Error-Path Exception Queue & Quarantine', 'Exception Handling', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_IMP_ROLLBACK_ATOMICITY', 'Atomic Batch Rollback & Zero Partial Leak', 'Transaction Integrity', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

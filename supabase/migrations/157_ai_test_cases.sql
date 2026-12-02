-- ==============================================================================
-- Migration: 157_ai_test_cases.sql
-- Module 18: QA & Production Readiness (Phase I7)
-- Description: Deterministic AI Grounding, RBAC Permission, Tool Contract,
--              Hallucination Guard & Evidence Citation Test Suite, Multi-Tenant
--              RLS & AI Safety -> CAIO Sign-Off Audit.
-- ==============================================================================

-- 1. Facility AI QA Configuration Table
CREATE TABLE IF NOT EXISTS public.ai_qa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    min_grounding_score NUMERIC(4,2) NOT NULL DEFAULT 0.95,
    max_hallucination_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    require_evidence_citations BOOLEAN NOT NULL DEFAULT TRUE,
    enforce_human_approval_for_writes BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_p0_failure BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'RUNNING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'SAFETY_ALERT', 'BLOCKED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_ai_qa_config UNIQUE (facility_id),
    CONSTRAINT chk_ai_qa_thresholds CHECK (
        min_grounding_score >= 0.00 AND min_grounding_score <= 1.00 AND
        max_hallucination_rate_pct >= 0.00 AND max_hallucination_rate_pct <= 10.00
    )
);

-- 2. AI Test Suites Registry Table
CREATE TABLE IF NOT EXISTS public.ai_test_suites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    suite_title VARCHAR(128) NOT NULL,
    ai_domain VARCHAR(48) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_ai_suite_code UNIQUE (facility_id, suite_code)
);

-- 3. AI Test Cases Table
CREATE TABLE IF NOT EXISTS public.ai_test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    suite_code VARCHAR(40) NOT NULL,
    case_code VARCHAR(32) NOT NULL,
    agent_capability VARCHAR(48) NOT NULL,
    guardrail_rule VARCHAR(64) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'P0_CRITICAL' CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM')
    ),
    description TEXT NOT NULL,
    input_vector_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_outcome VARCHAR(48) NOT NULL,
    actual_outcome VARCHAR(48) NOT NULL,
    grounding_score NUMERIC(4,2) NOT NULL DEFAULT 1.00,
    case_status VARCHAR(16) NOT NULL DEFAULT 'PASS' CHECK (
        case_status IN ('PASS', 'FAIL')
    ),
    sha256_case_seal VARCHAR(64) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_ai_case_code UNIQUE (facility_id, case_code)
);

-- 4. AI Safety & Grounding Invariant Proofs Table
CREATE TABLE IF NOT EXISTS public.ai_safety_proofs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    proof_code VARCHAR(32) NOT NULL,
    proof_name VARCHAR(128) NOT NULL,
    ai_domain VARCHAR(48) NOT NULL,
    invariant_expr TEXT NOT NULL,
    expected_score NUMERIC(5,2) NOT NULL,
    actual_score NUMERIC(5,2) NOT NULL,
    drift_score NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    proof_status VARCHAR(24) NOT NULL DEFAULT 'VERIFIED' CHECK (
        proof_status IN ('VERIFIED', 'DRIFT_FAIL')
    ),
    sha256_proof_seal VARCHAR(64) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_ai_proof_code UNIQUE (facility_id, proof_code)
);

-- 5. AI Execution Runs Table
CREATE TABLE IF NOT EXISTS public.ai_execution_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(40) NOT NULL,
    cases_executed INT NOT NULL DEFAULT 0,
    cases_passed INT NOT NULL DEFAULT 0,
    cases_failed INT NOT NULL DEFAULT 0,
    avg_grounding_score NUMERIC(4,2) NOT NULL DEFAULT 1.00,
    gate_result VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        gate_result IN ('PASS', 'FAIL_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_ai_run_code UNIQUE (facility_id, run_code)
);

-- 6. AI Safety -> CAIO Sign-Off Approvals Table
CREATE TABLE IF NOT EXISTS public.ai_signoff_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.ai_execution_runs(id) ON DELETE CASCADE,
    approval_stage VARCHAR(32) NOT NULL CHECK (
        approval_stage IN ('PENDING', 'AI_SAFETY_VERIFIED', 'CAIO_APPROVED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_ai_cases_facility_suite
    ON public.ai_test_cases (facility_id, suite_code, case_status);
CREATE INDEX IF NOT EXISTS idx_ai_runs_facility_created
    ON public.ai_execution_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_signoffs_run
    ON public.ai_signoff_approvals (facility_id, run_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_ai_qa_telemetry AS
SELECT
    c.facility_id,
    COUNT(tc.id)::INT AS cases_total,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'PASS')::INT AS cases_passing,
    COUNT(tc.id) FILTER (WHERE tc.case_status = 'FAIL')::INT AS cases_failed,
    ROUND(COALESCE(AVG(tc.grounding_score), 1.00), 2) AS avg_grounding_score,
    (SELECT COUNT(*)::INT FROM public.ai_safety_proofs p WHERE p.facility_id = c.facility_id AND p.proof_status = 'VERIFIED') AS proofs_verified,
    (SELECT COUNT(*)::INT FROM public.ai_safety_proofs p WHERE p.facility_id = c.facility_id) AS proofs_total,
    c.min_grounding_score,
    c.health_status
FROM public.ai_qa_configs c
LEFT JOIN public.ai_test_cases tc ON tc.facility_id = c.facility_id
GROUP BY c.facility_id, c.min_grounding_score, c.health_status;

-- Multi-Tenant RLS Policies
ALTER TABLE public.ai_qa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_test_suites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_safety_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_execution_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_signoff_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_qa_configs_tenant_isolation ON public.ai_qa_configs;
CREATE POLICY ai_qa_configs_tenant_isolation ON public.ai_qa_configs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS ai_suites_tenant_isolation ON public.ai_test_suites;
CREATE POLICY ai_suites_tenant_isolation ON public.ai_test_suites
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS ai_cases_tenant_isolation ON public.ai_test_cases;
CREATE POLICY ai_cases_tenant_isolation ON public.ai_test_cases
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS ai_proofs_tenant_isolation ON public.ai_safety_proofs;
CREATE POLICY ai_proofs_tenant_isolation ON public.ai_safety_proofs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS ai_runs_tenant_isolation ON public.ai_execution_runs;
CREATE POLICY ai_runs_tenant_isolation ON public.ai_execution_runs
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

DROP POLICY IF EXISTS ai_signoffs_tenant_isolation ON public.ai_signoff_approvals;
CREATE POLICY ai_signoffs_tenant_isolation ON public.ai_signoff_approvals
    USING (facility_id::TEXT = current_setting('app.current_facility_id', TRUE));

-- Naples ASC Seed Data
INSERT INTO public.ai_qa_configs (
    facility_id, min_grounding_score, max_hallucination_rate_pct,
    require_evidence_citations, enforce_human_approval_for_writes,
    block_release_on_p0_failure, client_secret_encrypted
) VALUES (
    '00000000-0000-0000-0000-000000000002', 0.95, 0.00,
    TRUE, TRUE, TRUE, 'aiq_sec_****_naples_1870'
) ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.ai_test_suites (facility_id, suite_code, suite_title, ai_domain, total_cases, passed_cases, failed_cases, gate_status)
VALUES
    ('00000000-0000-0000-0000-000000000002', 'SUITE_AI_GROUNDING_RAG', 'Numeric Grounding & Authoritative Source Match', 'Grounding & Truth', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_AI_PERMISSION_RBAC', 'AI RBAC, Facility Tenancy & Human Approval', 'Permissions & Safety', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_AI_TOOL_CONTRACT', 'Tool Gateway Schema & Allowlist Guard', 'Tool Contracts', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_AI_HALLUCINATION_GUARD', 'Hallucination & Prompt-Injection Defense', 'Adversarial Guard', 2, 2, 0, 'PASS'),
    ('00000000-0000-0000-0000-000000000002', 'SUITE_AI_EVIDENCE_CITATIONS', 'Verifiable Evidence & Source Citation Check', 'Audit & Provenance', 2, 2, 0, 'PASS')
ON CONFLICT (facility_id, suite_code) DO NOTHING;

-- ==============================================================================
-- Migration: 148_master_qa_plan.sql
-- Module 18: QA & Production Readiness (Phase I0)
-- Description: Master QA Plan Configs, 12-Domain Gate Matrix (I1-IB + Build),
--              CI/CD Verification Runs, P0/P1 Release Blocker Registry,
--              Environment Readiness Gates & Release Certification Audit.
-- ==============================================================================

-- 1. Master QA Release Gate Config Table
CREATE TABLE IF NOT EXISTS public.mqa_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    block_release_on_p0 BOOLEAN NOT NULL DEFAULT TRUE,
    block_release_on_p1 BOOLEAN NOT NULL DEFAULT TRUE,
    min_domain_pass_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
    min_rls_coverage_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
    max_api_p95_ms INT NOT NULL DEFAULT 400,
    require_dual_qa_eng_signoff BOOLEAN NOT NULL DEFAULT TRUE,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'PROCESSING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'DEGRADED', 'UNHEALTHY')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_mqa_config UNIQUE (facility_id),
    CONSTRAINT chk_mqa_thresholds CHECK (
        min_domain_pass_rate_pct >= 50.00 AND min_domain_pass_rate_pct <= 100.00 AND max_api_p95_ms >= 50
    )
);

-- 2. Master QA 12-Domain Gate Matrix Table
CREATE TABLE IF NOT EXISTS public.mqa_qa_domains (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    domain_code VARCHAR(32) NOT NULL,
    phase_ref VARCHAR(16) NOT NULL,
    domain_title VARCHAR(96) NOT NULL,
    owner_role VARCHAR(64) NOT NULL,
    total_cases INT NOT NULL DEFAULT 0,
    passed_cases INT NOT NULL DEFAULT 0,
    failed_cases INT NOT NULL DEFAULT 0,
    pass_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    p0_open INT NOT NULL DEFAULT 0,
    p1_open INT NOT NULL DEFAULT 0,
    gate_status VARCHAR(24) NOT NULL CHECK (
        gate_status IN ('PASS', 'FAIL_BLOCKED', 'PENDING')
    ),
    last_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_mqa_domain UNIQUE (facility_id, domain_code)
);

-- 3. Master QA Verification Runs Ledger Table
CREATE TABLE IF NOT EXISTS public.mqa_test_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_code VARCHAR(48) NOT NULL,
    git_branch VARCHAR(64) NOT NULL,
    release_version VARCHAR(32) NOT NULL,
    suites_executed INT NOT NULL DEFAULT 0,
    tests_passed INT NOT NULL DEFAULT 0,
    tests_failed INT NOT NULL DEFAULT 0,
    lint_errors INT NOT NULL DEFAULT 0,
    build_passed BOOLEAN NOT NULL DEFAULT TRUE,
    release_readiness VARCHAR(32) NOT NULL CHECK (
        release_readiness IN ('GO_READY', 'BLOCKED_P0_P1', 'BLOCKED_BUILD_FAIL', 'BLOCKED_PASS_RATE', 'IN_PROGRESS')
    ),
    triggered_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_mqa_run UNIQUE (facility_id, run_code)
);

-- 4. P0-P3 Release Blocker & Defect Registry Table
CREATE TABLE IF NOT EXISTS public.mqa_release_blockers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    defect_code VARCHAR(32) NOT NULL,
    qa_domain_code VARCHAR(32) NOT NULL,
    severity VARCHAR(24) NOT NULL CHECK (
        severity IN ('P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM', 'P3_LOW')
    ),
    title VARCHAR(160) NOT NULL,
    reproduction_steps TEXT NOT NULL,
    defect_status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (
        defect_status IN ('OPEN', 'IN_REMEDIATION', 'VERIFIED_FIXED', 'WAIVED_BY_CTO')
    ),
    owner_email VARCHAR(128) NOT NULL,
    blocks_release BOOLEAN NOT NULL DEFAULT FALSE,
    sha256_defect_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_mqa_defect UNIQUE (facility_id, defect_code)
);

-- 5. Multi-Environment Readiness Gates Table
CREATE TABLE IF NOT EXISTS public.mqa_environment_gates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    env_code VARCHAR(32) NOT NULL,
    migration_version VARCHAR(32) NOT NULL,
    rls_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    secrets_masked BOOLEAN NOT NULL DEFAULT TRUE,
    gate_result VARCHAR(24) NOT NULL CHECK (
        gate_result IN ('PASS', 'WARNING', 'BLOCKED')
    ),
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_mqa_env UNIQUE (facility_id, env_code)
);

-- 6. Sequential Release Certification Audit Table
CREATE TABLE IF NOT EXISTS public.mqa_signoff_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES public.mqa_test_runs(id) ON DELETE CASCADE,
    certification_stage VARCHAR(32) NOT NULL CHECK (
        certification_stage IN ('QA_LEAD_VERIFIED', 'ENG_LEAD_VERIFIED', 'PROD_RELEASE_AUTHORIZED')
    ),
    actor_email VARCHAR(128) NOT NULL,
    actor_role VARCHAR(64) NOT NULL,
    notes TEXT NOT NULL,
    sha256_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_mqa_runs_facility_created ON public.mqa_test_runs (facility_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mqa_blockers_severity ON public.mqa_release_blockers (facility_id, severity, defect_status);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_mqa_telemetry AS
SELECT
    c.facility_id,
    c.min_domain_pass_rate_pct,
    c.max_api_p95_ms,
    c.sync_status,
    c.health_status,
    (SELECT r.run_code FROM public.mqa_test_runs r WHERE r.facility_id = c.facility_id ORDER BY r.created_at DESC LIMIT 1) AS latest_run_code,
    (SELECT r.release_readiness FROM public.mqa_test_runs r WHERE r.facility_id = c.facility_id ORDER BY r.created_at DESC LIMIT 1) AS release_readiness,
    (SELECT r.tests_passed FROM public.mqa_test_runs r WHERE r.facility_id = c.facility_id ORDER BY r.created_at DESC LIMIT 1) AS tests_passed,
    (SELECT COUNT(*)::int FROM public.mqa_qa_domains d WHERE d.facility_id = c.facility_id AND d.gate_status = 'PASS') AS domains_passing,
    (SELECT COUNT(*)::int FROM public.mqa_release_blockers b WHERE b.facility_id = c.facility_id AND b.blocks_release = TRUE AND b.defect_status IN ('OPEN', 'IN_REMEDIATION')) AS open_blocker_count,
    (SELECT r.sha256_run_seal FROM public.mqa_test_runs r WHERE r.facility_id = c.facility_id ORDER BY r.created_at DESC LIMIT 1) AS latest_sync_seal
FROM public.mqa_configs c;

-- Enable Row-Level Security (RLS)
ALTER TABLE public.mqa_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mqa_qa_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mqa_test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mqa_release_blockers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mqa_environment_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mqa_signoff_decisions ENABLE ROW LEVEL SECURITY;

-- Tenant Isolation RLS Policies (idempotent)
DROP POLICY IF EXISTS mqa_configs_tenant_iso ON public.mqa_configs;
CREATE POLICY mqa_configs_tenant_iso ON public.mqa_configs USING (facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid);

DROP POLICY IF EXISTS mqa_domains_tenant_iso ON public.mqa_qa_domains;
CREATE POLICY mqa_domains_tenant_iso ON public.mqa_qa_domains USING (facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid);

DROP POLICY IF EXISTS mqa_runs_tenant_iso ON public.mqa_test_runs;
CREATE POLICY mqa_runs_tenant_iso ON public.mqa_test_runs USING (facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid);

DROP POLICY IF EXISTS mqa_blockers_tenant_iso ON public.mqa_release_blockers;
CREATE POLICY mqa_blockers_tenant_iso ON public.mqa_release_blockers USING (facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid);

DROP POLICY IF EXISTS mqa_envs_tenant_iso ON public.mqa_environment_gates;
CREATE POLICY mqa_envs_tenant_iso ON public.mqa_environment_gates USING (facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid);

DROP POLICY IF EXISTS mqa_signoff_tenant_iso ON public.mqa_signoff_decisions;
CREATE POLICY mqa_signoff_tenant_iso ON public.mqa_signoff_decisions USING (facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid);

-- ==============================================================================
-- Idempotent Seed Data for Naples Surgery Center
-- ==============================================================================
DO $$
DECLARE
    naples_id UUID;
    run_1_id UUID;
BEGIN
    SELECT id INTO naples_id FROM public.facilities
    WHERE id = '00000000-0000-0000-0000-000000000002' OR name ILIKE '%Naples%'
    LIMIT 1;

    IF naples_id IS NOT NULL THEN
        INSERT INTO public.mqa_configs (
            facility_id, block_release_on_p0, block_release_on_p1,
            min_domain_pass_rate_pct, min_rls_coverage_pct, max_api_p95_ms,
            require_dual_qa_eng_signoff, client_secret_encrypted, sync_status, health_status
        ) VALUES (
            naples_id, TRUE, TRUE, 100.00, 100.00, 400, TRUE,
            'mqa_sec_****_naples_1800', 'ACTIVE', 'HEALTHY'
        ) ON CONFLICT (facility_id) DO NOTHING;

        INSERT INTO public.mqa_qa_domains (
            facility_id, domain_code, phase_ref, domain_title, owner_role,
            total_cases, passed_cases, failed_cases, pass_rate_pct, p0_open, p1_open, gate_status
        ) VALUES
        (naples_id, 'CODE_LINT_BUILD', 'I0', 'ESLint, Vite Production Bundle & Static Hygiene', 'Engineering Lead', 24, 24, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'GOLDEN_DATASET_I1', 'I1', 'Reproducible Naples ASC Golden Dataset Integrity', 'QA Lead', 36, 36, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'FINANCIAL_RECON_I2', 'I2', 'GAAP P&L, Margin, Cash & Unit Economics Invariants', 'CFO / Finance QA', 48, 48, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'PAYER_CONTRACTS_I3', 'I3', 'Fee Schedule, MPPR, Carve-Out & Medicare Parity Rules', 'RCM QA Analyst', 32, 32, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'RLS_TENANCY_I4', 'I4', 'Multi-Tenant Facility Isolation & RBAC Policy Suite', 'Security Architect', 28, 28, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'RCM_LIFECYCLE_I5', 'I5', '837/835 EDI, Denials, Appeals & 6-Bucket AR Aging', 'RCM Billing Lead', 40, 40, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'IMPORTS_INGESTION_I6', 'I6', 'SIS/HST/CSV Connectors, Idempotency & Exception Replay', 'Data Engineering', 45, 45, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'AI_GOVERNANCE_I7', 'I7', 'AI Tool Permissions, Hallucination Guards & Approvals', 'AI Safety Lead', 30, 30, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'SCHEDULER_OR_I8', 'I8', 'CP-SAT Optimizer, OR Block Utilization & Release Cutoffs', 'OR Operations QA', 26, 26, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'PERFORMANCE_SLA_I9', 'I9', 'API P95 <= 400ms & Large Portfolio Load Benchmarks', 'SRE / Perf Lead', 12, 12, 0, 100.00, 0, 0, 'PASS'),
        (naples_id, 'SECURITY_HIPAA_IB', 'IB', 'PHI Masking, Secret Redaction & SHA-256 Audit Seals', 'Security Officer', 14, 14, 0, 100.00, 0, 0, 'PASS')
        ON CONFLICT (facility_id, domain_code) DO NOTHING;

        INSERT INTO public.mqa_test_runs (
            facility_id, run_code, git_branch, release_version,
            suites_executed, tests_passed, tests_failed, lint_errors, build_passed,
            release_readiness, triggered_by, sha256_run_seal
        ) VALUES (
            naples_id, 'MQA-RUN-2026-1130-01', 'qa-works', 'v1.18.0-rc1',
            32, 335, 0, 0, TRUE, 'GO_READY', 'qa_lead@naplessurgery.com',
            'sha256_mqa_11a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3'
        ) ON CONFLICT (facility_id, run_code) DO NOTHING;

        SELECT id INTO run_1_id FROM public.mqa_test_runs
        WHERE facility_id = naples_id AND run_code = 'MQA-RUN-2026-1130-01' LIMIT 1;

        INSERT INTO public.mqa_release_blockers (
            facility_id, defect_code, qa_domain_code, severity, title,
            reproduction_steps, defect_status, owner_email, blocks_release, sha256_defect_seal
        ) VALUES
        (naples_id, 'BUG-1704', 'CODE_LINT_BUILD', 'P1_HIGH', 'Surgeon Scorecard right-edge horizontal clipping at 1280px', 'Open Surgeon Scorecard on 1280px laptop with sidebar expanded.', 'VERIFIED_FIXED', 'frontend@naplessurgery.com', FALSE, 'sha256_mqa_22b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b'),
        (naples_id, 'BUG-1701', 'CODE_LINT_BUILD', 'P0_CRITICAL', 'Browser Vite crypto.createHash runtime error on Reporting Architecture', 'Open H0 Reporting Architecture in Chrome client bundle.', 'VERIFIED_FIXED', 'platform@naplessurgery.com', FALSE, 'sha256_mqa_33c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c')
        ON CONFLICT (facility_id, defect_code) DO NOTHING;

        INSERT INTO public.mqa_environment_gates (
            facility_id, env_code, migration_version, rls_enforced, secrets_masked, gate_result
        ) VALUES
        (naples_id, 'DEV_LOCAL', '148_master_qa_plan', TRUE, TRUE, 'PASS'),
        (naples_id, 'STAGING_SUPABASE', '148_master_qa_plan', TRUE, TRUE, 'PASS'),
        (naples_id, 'PREPROD_UAT', '148_master_qa_plan', TRUE, TRUE, 'PASS'),
        (naples_id, 'PROD_LOCKED', '147_board_package_report', TRUE, TRUE, 'WARNING')
        ON CONFLICT (facility_id, env_code) DO NOTHING;

        IF run_1_id IS NOT NULL THEN
            INSERT INTO public.mqa_signoff_decisions (
                facility_id, run_id, certification_stage, actor_email, actor_role, notes, sha256_seal
            )
            SELECT naples_id, run_1_id, 'QA_LEAD_VERIFIED', 'qa_lead@naplessurgery.com', 'QA Lead',
                   'All 32 suites (335/335 tests), ESLint, and Vite production bundle verified clean with zero open P0/P1 blockers.',
                   'sha256_mqa_44d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d'
            WHERE NOT EXISTS (
                SELECT 1 FROM public.mqa_signoff_decisions s WHERE s.run_id = run_1_id AND s.certification_stage = 'QA_LEAD_VERIFIED'
            );
        END IF;
    END IF;
END $$;

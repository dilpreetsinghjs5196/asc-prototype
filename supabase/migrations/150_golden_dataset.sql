-- ==============================================================================
-- Migration: 150_golden_dataset.sql
-- Module 18: QA & Production Readiness (Phase I1)
-- Description: Canonical Synthetic / HIPAA Safe Harbor De-Identified Golden
--              Dataset Registry, Expected Financial/RCM Assertions, Edge-Case
--              Encounter Fixtures, Manifest Version Freeze, Verification Runs,
--              Multi-Tenant RLS & Deterministic Seed Data for Naples ASC.
-- Note: Uses 150 to avoid collision with 149_surgeries_soft_delete_support on
--       parallel branch modify-changes.
-- ==============================================================================

-- 1. Facility Golden Dataset Config Table
CREATE TABLE IF NOT EXISTS public.gds_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    dataset_version VARCHAR(32) NOT NULL DEFAULT 'v1.0.0-naples-gold',
    deterministic_seed VARCHAR(64) NOT NULL DEFAULT 'NAPLES_ASC_SEED_2026Q4',
    synthetic_year_quarter VARCHAR(16) NOT NULL DEFAULT '2026-Q4',
    require_hipaa_safe_harbor BOOLEAN NOT NULL DEFAULT TRUE,
    tolerance_usd NUMERIC(8,2) NOT NULL DEFAULT 0.01,
    tolerance_pct NUMERIC(5,2) NOT NULL DEFAULT 0.01,
    client_secret_encrypted TEXT,
    sync_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (
        sync_status IN ('ACTIVE', 'GENERATING', 'PAUSED', 'ERROR')
    ),
    health_status VARCHAR(24) NOT NULL DEFAULT 'HEALTHY' CHECK (
        health_status IN ('HEALTHY', 'DRIFT_ALERT', 'PHI_VIOLATION')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_gds_config UNIQUE (facility_id),
    CONSTRAINT chk_gds_tolerances CHECK (
        tolerance_usd >= 0.00 AND tolerance_usd <= 5.00 AND
        tolerance_pct >= 0.00 AND tolerance_pct <= 5.00
    )
);

-- 2. Golden Dataset Manifest Releases Table
CREATE TABLE IF NOT EXISTS public.gds_dataset_manifests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    manifest_code VARCHAR(48) NOT NULL,
    dataset_version VARCHAR(32) NOT NULL,
    seed_token VARCHAR(64) NOT NULL,
    entity_count INT NOT NULL DEFAULT 0,
    case_count INT NOT NULL DEFAULT 0,
    edge_case_count INT NOT NULL DEFAULT 0,
    hipaa_safe_harbor_verified BOOLEAN NOT NULL DEFAULT TRUE,
    validation_status VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (
        validation_status IN ('DRAFT', 'VALIDATED', 'FROZEN_GOLDEN', 'SUPERSEDED')
    ),
    notes TEXT,
    promoted_by VARCHAR(128),
    sha256_manifest_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_gds_manifest UNIQUE (facility_id, manifest_code)
);

-- 3. De-Identified Canonical Reference Entities Table
CREATE TABLE IF NOT EXISTS public.gds_golden_entities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    entity_code VARCHAR(32) NOT NULL,
    entity_type VARCHAR(24) NOT NULL CHECK (
        entity_type IN ('SURGEON', 'PAYER', 'CPT', 'OR_SUITE', 'PATIENT')
    ),
    display_label VARCHAR(128) NOT NULL,
    specialty_or_class VARCHAR(64),
    synthetic_identifier VARCHAR(64) NOT NULL,
    masked_dob VARCHAR(16),
    masked_contact VARCHAR(32),
    safe_harbor_compliant BOOLEAN NOT NULL DEFAULT TRUE,
    attributes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_gds_entity UNIQUE (facility_id, entity_code)
);

-- 4. Canonical Golden Case & Edge-Case Economics Fixtures Table
CREATE TABLE IF NOT EXISTS public.gds_golden_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    case_code VARCHAR(32) NOT NULL,
    dos DATE NOT NULL,
    surgeon_code VARCHAR(32) NOT NULL,
    payer_code VARCHAR(32) NOT NULL,
    primary_cpt VARCHAR(16) NOT NULL,
    secondary_cpt VARCHAR(16),
    or_suite_code VARCHAR(16) NOT NULL,
    scenario_tag VARCHAR(32) NOT NULL CHECK (
        scenario_tag IN (
            'STANDARD_PRIMARY',
            'MPPR_50_BILATERAL',
            'IMPLANT_CARVEOUT_EXCEED',
            'DENIAL_CO45_UNDERPAY',
            'SAME_DAY_CANCEL_LOSS',
            'ZERO_DOLLAR_SELF_PAY',
            'SPLIT_MONTH_POSTING',
            'HIGH_COST_REVISION'
        )
    ),
    scheduled_minutes INT NOT NULL DEFAULT 60,
    actual_or_minutes INT NOT NULL DEFAULT 60,
    gross_charge_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    expected_allowed_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    expected_paid_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    expected_allowance_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    expected_underpayment_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    implant_cost_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    supply_cost_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    labor_cost_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    allocated_overhead_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    expected_contribution_margin_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    expected_net_operating_income_usd NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    sha256_case_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_gds_case UNIQUE (facility_id, case_code)
);

-- 5. Expected Ground-Truth Assertions Table (H1-H9 / G2 Cross-Module Proofs)
CREATE TABLE IF NOT EXISTS public.gds_expected_assertions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    assertion_code VARCHAR(32) NOT NULL,
    domain_ref VARCHAR(16) NOT NULL CHECK (
        domain_ref IN ('H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'G2', 'I1')
    ),
    metric_key VARCHAR(96) NOT NULL,
    formula_desc TEXT NOT NULL,
    expected_value NUMERIC(14,2) NOT NULL,
    tolerance_abs NUMERIC(8,2) NOT NULL DEFAULT 0.01,
    actual_value NUMERIC(14,2) NOT NULL,
    drift_abs NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    assertion_status VARCHAR(24) NOT NULL DEFAULT 'PASS' CHECK (
        assertion_status IN ('PASS', 'DRIFT_FAIL', 'PENDING')
    ),
    sha256_assertion_seal VARCHAR(128) NOT NULL,
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_gds_assertion UNIQUE (facility_id, assertion_code)
);

-- 6. Deterministic Verification Runs Audit Ledger Table
CREATE TABLE IF NOT EXISTS public.gds_verification_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    facility_id UUID NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
    manifest_id UUID REFERENCES public.gds_dataset_manifests(id) ON DELETE SET NULL,
    run_code VARCHAR(48) NOT NULL,
    cases_evaluated INT NOT NULL DEFAULT 0,
    assertions_passed INT NOT NULL DEFAULT 0,
    assertions_failed INT NOT NULL DEFAULT 0,
    phi_violations_found INT NOT NULL DEFAULT 0,
    max_drift_abs NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    run_status VARCHAR(24) NOT NULL CHECK (
        run_status IN ('PASS', 'DRIFT_FAIL', 'PHI_BLOCKED')
    ),
    executed_by VARCHAR(128) NOT NULL,
    sha256_run_seal VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_facility_gds_run UNIQUE (facility_id, run_code)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_gds_cases_facility_scenario ON public.gds_golden_cases (facility_id, scenario_tag);
CREATE INDEX IF NOT EXISTS idx_gds_assertions_facility_domain ON public.gds_expected_assertions (facility_id, domain_ref, assertion_status);
CREATE INDEX IF NOT EXISTS idx_gds_runs_facility_created ON public.gds_verification_runs (facility_id, created_at DESC);

-- Telemetry View
CREATE OR REPLACE VIEW public.vw_gds_telemetry AS
SELECT
    c.facility_id,
    c.dataset_version,
    c.deterministic_seed,
    c.sync_status,
    c.health_status,
    (SELECT COUNT(*)::INT FROM public.gds_golden_cases gc WHERE gc.facility_id = c.facility_id) AS golden_case_count,
    (SELECT COUNT(*)::INT FROM public.gds_expected_assertions ea WHERE ea.facility_id = c.facility_id AND ea.assertion_status = 'PASS') AS assertions_passing,
    (SELECT COUNT(*)::INT FROM public.gds_expected_assertions ea WHERE ea.facility_id = c.facility_id) AS assertions_total
FROM public.gds_configs c;

-- Enable Row-Level Security (RLS)
ALTER TABLE public.gds_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gds_dataset_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gds_golden_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gds_golden_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gds_expected_assertions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gds_verification_runs ENABLE ROW LEVEL SECURITY;

-- Idempotent Tenant-Scoped Policies
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'gds_configs',
        'gds_dataset_manifests',
        'gds_golden_entities',
        'gds_golden_cases',
        'gds_expected_assertions',
        'gds_verification_runs'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_%I ON public.%I USING (facility_id = NULLIF(current_setting(''app.current_facility_id'', true), '''')::UUID);',
            tbl, tbl
        );
    END LOOP;
END $$;

-- Seed Canonical Naples ASC Golden Dataset Configuration & Initial Frozen Manifest
INSERT INTO public.gds_configs (
    facility_id, dataset_version, deterministic_seed, synthetic_year_quarter,
    require_hipaa_safe_harbor, tolerance_usd, tolerance_pct, client_secret_encrypted,
    sync_status, health_status
)
VALUES (
    '00000000-0000-0000-0000-000000000002'::UUID,
    'v1.0.0-naples-gold',
    'NAPLES_ASC_SEED_2026Q4',
    '2026-Q4',
    TRUE,
    0.01,
    0.01,
    'gds_sec_****_naples_1810',
    'ACTIVE',
    'HEALTHY'
)
ON CONFLICT (facility_id) DO NOTHING;

INSERT INTO public.gds_dataset_manifests (
    facility_id, manifest_code, dataset_version, seed_token,
    entity_count, case_count, edge_case_count, hipaa_safe_harbor_verified,
    validation_status, notes, promoted_by, sha256_manifest_seal
)
VALUES (
    '00000000-0000-0000-0000-000000000002'::UUID,
    'GDS-MAN-2026Q4-V1',
    'v1.0.0-naples-gold',
    'NAPLES_ASC_SEED_2026Q4',
    14,
    8,
    6,
    TRUE,
    'FROZEN_GOLDEN',
    'Canonical Naples ASC Safe Harbor synthetic dataset reconciling H1-H9 metrics.',
    'qa_lead@naplessurgery.com',
    'sha256_gds_00000000000000000000000000000000000000000000000000001'
)
ON CONFLICT (facility_id, manifest_code) DO NOTHING;

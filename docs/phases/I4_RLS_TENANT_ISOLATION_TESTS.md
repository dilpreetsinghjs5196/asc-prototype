# I4 RLS TENANT ISOLATION TESTS

## Purpose
RLS and tenant isolation test suite verifying zero cross-tenant data leakage across Postgres Row-Level Security policies, JWT/session facility claims, AI Analyst tool boundaries, and storage/export paths.

## Scope
- Define production requirements for multi-tenant isolation QA and release verification.
- Preserve compatibility with ASCANALYST facility tenancy (`facility_id`, `app.current_facility_id`).
- Enforce deterministic security evaluators and immutable SHA-256 provenance seals.
- Enforce organization/facility tenancy and dual Security QA → CISO release sign-off.

## Current State
- **KEEP:** Existing Postgres RLS policies (`current_setting('app.current_facility_id', TRUE)`) across Phase 17/18 tables.
- **KEEP:** Phase I0–I3 multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Implemented dedicated RLS & Tenant Isolation test suite (`154_rls_tenant_isolation_tests.sql`, `rlsTenantIsolationService.js`, `RlsTenantIsolationView.jsx`).

## Target State
- Facility-scoped security configuration (`rls_qa_configs`) enforcing strict RLS, JWT org/facility scope claims, and zero-leakage release blocking.
- 5 canonical isolation suites (`SUITE_RLS_CROSS_TENANT_SELECT`, `SUITE_RLS_MUTATION_FORGERY`, `SUITE_RLS_JWT_CLAIM_SPOOF`, `SUITE_RLS_AI_TOOL_TENANCY`, `SUITE_RLS_STORAGE_EXPORT_SCOPE`) with 10 seeded attack-vector assertions and a 5-table RLS policy coverage matrix.
- Interactive UI with KPI strip, Isolation Suites & Leakage Probe table, RLS Policy Matrix, Tenancy Attack Simulator, and sequential Security QA → CISO sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/154_rls_tenant_isolation_tests.sql` (rollback: `154_rls_tenant_isolation_tests_down.sql`)
- `rls_qa_configs`, `rls_test_suites`, `rls_test_cases`, `rls_policy_matrix`, `rls_execution_runs`, `rls_signoff_approvals`, and view `vw_rls_qa_telemetry`.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **Cross-Tenant SELECT / DML:** Any query or mutation where `actor_facility_id !== target_facility_id` (without explicit super-admin override) returns `DENY` with `0` leaked rows (`ERR_RLS_CROSS_TENANT_DENIED`).
- **JWT Claim Anti-Spoofing:** Rejects requests where `jwt_facility_id`, `session_facility_id`, or `request_facility_id` diverge (`ERR_RLS_CLAIM_MISMATCH`).
- **AI Tool Tenancy & RBAC:** AI tools must enforce identical `actor_facility_id === query_facility_id` and RBAC role checks (`ERR_RLS_AI_CROSS_TENANT_BLOCKED`, `ERR_RLS_AI_ROLE_FORBIDDEN`).
- **Storage & Export Scoping:** Object paths must start with `facilities/${actor_facility_id}/` and contain zero `..` traversal (`ERR_RLS_PATH_TRAVERSAL_DENIED`, `ERR_RLS_STORAGE_SCOPE_MISMATCH`).
- **Release Gate FSM:** `PENDING → SECURITY_QA_VERIFIED → CISO_APPROVED`, blocked if any test fails, `leaked_rows_count > 0`, or policy gaps exist (`ERR_RLS_BLOCKED_BY_LEAKAGE`).

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).
- Mandatory audit notes (`>= 5` chars) and actor metadata on sign-off transitions.
- Browser-safe `sha256Hex` provenance seals (`sha256_rls_...`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/rlsTenantIsolationService.js` (facade: `src/lib/rlsTenantIsolationService.js`):
- Evaluators: `evaluateCrossTenantAccess`, `evaluateJwtClaimContext`, `evaluateAiToolTenancyBoundary`, `evaluateExportAndStorageScope`, `evaluateRlsPolicyCoverage`
- Queries/Mutations: `getRlsConfig`, `updateRlsConfig`, `getRlsTelemetry`, `getRlsSuites`, `getRlsCases`, `getRlsPolicyMatrix`, `getRlsRuns`, `getRlsSignoffs`, `executeRlsSuiteRun`, `injectTenantLeakageProbe`, `approveRlsSignoff`

## UI / Workflow Requirements
- Component: `src/components/RlsTenantIsolationView.jsx` & `RlsTenantIsolationView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'rls_tenant_isolation'`).

## Audit / Provenance
- 64-character `sha256_rls_...` provenance seals on test cases, policy matrix rows, execution runs, and sign-offs.

## QA / Test Cases
- `tests/rls-tenant-isolation.test.js` (12 automated assertions).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors.
- Required tests pass (`tests/rls-tenant-isolation.test.js`, `tests/payer-contract-test-cases.test.js`, `tests/financial-test-cases.test.js`, `tests/golden-dataset.test.js`, `tests/master-qa-plan.test.js`).
- Tenant isolation and zero-leakage release gate verified.

## Dependencies
- Phase I0 (`148_master_qa_plan.sql`), Phase I1 (`150_golden_dataset.sql`), Phase I2 (`152_financial_test_cases.sql`), Phase I3 (`153_payer_contract_test_cases.sql`).

## Definition of Done
Data model, deterministic isolation evaluators, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/154_rls_tenant_isolation_tests.sql` & `_down.sql`
- `src/services/rlsTenantIsolationService.js` & `src/lib/rlsTenantIsolationService.js`
- `src/components/RlsTenantIsolationView.jsx` & `.css`
- `src/App.jsx`
- `tests/rls-tenant-isolation.test.js`
- `docs/phases/I4_RLS_TENANT_ISOLATION_TESTS.md`

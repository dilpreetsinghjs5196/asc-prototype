# I6 IMPORT TEST CASES

## Purpose
Import validation, entity matching, batch idempotency, error-path quarantine, and atomic rollback test cases.

## Scope
- Define production requirements for data-import QA and pipeline verification.
- Preserve compatibility with ASCANALYST CSV/Excel, SIS, HST, clearinghouse, and accounting import pipelines.
- Enforce deterministic validation, zero silent row drops, and immutable SHA-256 provenance seals.
- Enforce organization/facility tenancy (`facility_id` + RLS) and dual Data QA → Data Engineering release sign-off.

## Current State
- **KEEP:** Existing Phase 17/18 import validation and exception queue services.
- **KEEP:** Phase I0–I5 multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Implemented dedicated Import Test Cases & Ingestion QA suite (`156_import_test_cases.sql`, `importTestCasesService.js`, `ImportTestCasesView.jsx`).

## Target State
- Facility-scoped Import QA configuration (`imp_qa_configs`) governing max row error % (`5.00%`), SHA-256 idempotency, partial-batch rejection, and P0 release-blocking.
- 5 canonical import suites (`SUITE_IMP_SCHEMA_VALIDATION`, `SUITE_IMP_ENTITY_MATCHING`, `SUITE_IMP_IDEMPOTENCY_REPLAY`, `SUITE_IMP_ERROR_QUARANTINE`, `SUITE_IMP_ROLLBACK_ATOMICITY`) with 10 seeded P0/P1/P2 assertions and 2 row-conservation proofs.
- Interactive UI with KPI strip, Import Suites & Error Probe table, Row Conservation Proofs grid, Ingestion Rule Sandbox, and sequential Data QA → Data Engineering sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/156_import_test_cases.sql` (rollback: `156_import_test_cases_down.sql`)
- `imp_qa_configs`, `imp_test_suites`, `imp_test_cases`, `imp_batch_proofs`, `imp_execution_runs`, `imp_signoff_approvals`, and view `vw_imp_qa_telemetry`.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **CSV Schema & Types:** Validates required headers, ISO dates (`YYYY-MM-DD`), and non-negative numeric charges (`ERR_IMP_MISSING_COLUMNS`, `QUARANTINE_PARTIAL`).
- **Entity Matching:** Exact MRN match (`1.0` confidence) or normalized name match (`0.92` confidence), otherwise `NEW_ENTITY`.
- **Idempotency Replay:** Rejects duplicate `file_sha256` digests (`ERR_IMP_DUPLICATE_BATCH`).
- **Error Quarantine:** `Committed + Quarantined === Total` and `Quarantined / Total * 100 <= max_row_error_pct`.
- **Atomic Rollback:** `error_count > 0` in atomic mode must yield `0` committed rows (`ERR_IMP_PARTIAL_COMMIT_LEAK` otherwise).
- **Release Gate FSM:** `PENDING → DATA_QA_VERIFIED → DATA_ENG_APPROVED`, blocked on open failures or row drift.

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).
- Mandatory audit notes (`>= 5` chars) and actor metadata on sign-off transitions.
- Browser-safe `sha256Hex` provenance seals (`sha256_imp_...`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/importTestCasesService.js` (facade: `src/lib/importTestCasesService.js`):
- Evaluators: `evaluateCsvSchemaAndTypes`, `evaluateEntityFuzzyMatch`, `evaluateBatchIdempotency`, `evaluateErrorPathQuarantine`, `evaluatePartialBatchRollback`
- Queries/Mutations: `getImpConfig`, `updateImpConfig`, `getImpTelemetry`, `getImpSuites`, `getImpCases`, `getImpProofs`, `getImpRuns`, `getImpSignoffs`, `executeImpSuiteRun`, `injectImpErrorProbe`, `approveImpSignoff`

## UI / Workflow Requirements
- Component: `src/components/ImportTestCasesView.jsx` & `ImportTestCasesView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'import_test_cases'`).

## Audit / Provenance
- 64-character `sha256_imp_...` provenance seals on test cases, conservation proofs, execution runs, and sign-offs.

## QA / Test Cases
- `tests/import-test-cases.test.js` (12 automated assertions).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors.
- Required tests pass (`tests/import-test-cases.test.js` and Phase I0–I5 suites).
- Tenant isolation and row conservation verified.

## Dependencies
- Phase I0–I5 (`148`, `150`, `152`, `153`, `154`, `155`).

## Definition of Done
Data model, deterministic ingestion evaluators, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/156_import_test_cases.sql` & `_down.sql`
- `src/services/importTestCasesService.js` & `src/lib/importTestCasesService.js`
- `src/components/ImportTestCasesView.jsx` & `.css`
- `src/App.jsx`
- `tests/import-test-cases.test.js`
- `docs/phases/I6_IMPORT_TEST_CASES.md`

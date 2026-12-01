# I3 PAYER CONTRACT TEST CASES

## Purpose
Payer contract and reimbursement test cases providing deterministic, auditable verification for Medicare ASC % fee schedules, commercial implant carve-outs & stop-loss caps, bundled case-rate outlier tiers, DOS effective-date precedence, and 835 remittance underpayment detection.

## Scope
- Define production requirements for payer contract QA and fee-schedule release verification.
- Preserve compatibility with ASCANALYST payer intelligence, contract performance, and 835 remittance modules.
- Enforce deterministic, zero-drift contract calculations with immutable SHA-256 provenance seals.
- Enforce organization/facility tenancy (`facility_id` + RLS) and dual Managed Care QA → CFO release sign-off.

## Current State
- **KEEP:** `src/services/payerContractPerformanceService.js` and `src/services/payerIntelligenceService.js` contract analytics.
- **KEEP:** Phase I0 (`master_qa_plan`), Phase I1 (`golden_dataset`), and Phase I2 (`financial_test_cases`) multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Implemented dedicated DB-backed payer contract QA engine (`153_payer_contract_test_cases.sql`, `payerContractTestCasesService.js`, `PayerContractTestCasesView.jsx`).

## Target State
- Facility-scoped configuration (`pct_configs`) governing penny tolerance (`$0.01`), rate % tolerance (`0.05%`), effective-date window enforcement, carve-out precedence, and P0 release-blocking.
- 5 canonical contract test suites (`SUITE_PCT_MEDICARE_ASC`, `SUITE_PCT_COMMERCIAL_CARVEOUT`, `SUITE_PCT_CASE_RATE_TIER`, `SUITE_PCT_EFFECTIVE_DATE_DOS`, `SUITE_PCT_UNDERPAYMENT_DETECTION`) with 10 seeded P0/P1/P2 assertions and 3 precedence rule proofs.
- Interactive UI with KPI strip, Contract Suite & Variance Probe table, Precedence & Rule Proofs grid, live Contract Rate Sandbox, and sequential Managed Care QA → CFO sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/153_payer_contract_test_cases.sql` (rollback: `153_payer_contract_test_cases_down.sql`)
- `pct_configs`, `pct_test_suites`, `pct_test_cases`, `pct_contract_rule_proofs`, `pct_execution_runs`, `pct_signoff_approvals`, and view `vw_pct_telemetry`.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **Medicare ASC % + MPPR:** Primary CPT @ `Medicare Rate * Contract %`; secondary MPPR-eligible CPTs receive 100% of `J8` device offset + 50% of remaining non-device allowed.
- **Commercial Implant Carve-Out:** `Total Allowed = Base Allowed + MIN(Cap, MAX(0, Implant Invoice - Threshold) * CarveOut %)`.
- **Bundled Case-Rate + Outlier:** Flat tier rate unless `Total Billed > Outlier Threshold`, adding `(Total Billed - Outlier Threshold) * Outlier %`.
- **DOS Effective-Date Window:** Selects active contracts where `effective_from <= DOS <= effective_to`, ordered by highest `precedence` then latest `effective_from` (`ERR_PCT_NO_ACTIVE_CONTRACT` if none).
- **835 Underpayment Detection:** `Variance = Expected Allowed - (Payer Remitted + Patient Responsibility)`, classified as `CONSERVED`, `UNDERPAID`, or `OVERPAID` against `penny_tolerance_usd`.
- **Release Gate FSM:** `PENDING → MANAGED_CARE_QA_VERIFIED → CFO_APPROVED`, blocked on open test failures or rule drift (`ERR_PCT_BLOCKED_BY_FAILURE`).

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).
- Mandatory audit notes (`>= 5` chars) and actor metadata on every sign-off transition.
- Browser-safe `sha256Hex` provenance seals (`sha256_pct_...`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/payerContractTestCasesService.js` (facade: `src/lib/payerContractTestCasesService.js`):
- Evaluators: `evaluateMedicareAscPercent`, `evaluateImplantCarveOut`, `evaluateCaseRateAndTieredGrouper`, `evaluateEffectiveDateWindow`, `evaluateUnderpaymentVariance`
- Queries/Mutations: `getPctConfig`, `updatePctConfig`, `getPctTelemetry`, `getPctSuites`, `getPctCases`, `getPctProofs`, `getPctRuns`, `getPctSignoffs`, `executePayerContractSuiteRun`, `injectContractVarianceTest`, `approvePayerContractSignoff`

## UI / Workflow Requirements
- Component: `src/components/PayerContractTestCasesView.jsx` & `PayerContractTestCasesView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'payer_contract_test_cases'`).

## Audit / Provenance
- 64-character `sha256_pct_...` provenance seals on test cases, precedence proofs, execution runs, and sign-offs.

## QA / Test Cases
- `tests/payer-contract-test-cases.test.js` (12 automated assertions).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors.
- Required tests pass (`tests/payer-contract-test-cases.test.js`, `tests/financial-test-cases.test.js`, `tests/golden-dataset.test.js`, `tests/master-qa-plan.test.js`).
- Tenant isolation and deterministic reproducibility verified.

## Dependencies
- Phase I0 (`148_master_qa_plan.sql`), Phase I1 (`150_golden_dataset.sql`), Phase I2 (`152_financial_test_cases.sql`).

## Definition of Done
Data model, deterministic contract evaluators, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/153_payer_contract_test_cases.sql` & `_down.sql`
- `src/services/payerContractTestCasesService.js` & `src/lib/payerContractTestCasesService.js`
- `src/components/PayerContractTestCasesView.jsx` & `.css`
- `src/App.jsx`
- `tests/payer-contract-test-cases.test.js`
- `docs/phases/I3_PAYER_CONTRACT_TEST_CASES.md`

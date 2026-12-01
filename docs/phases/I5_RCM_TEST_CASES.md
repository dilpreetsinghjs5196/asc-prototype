# I5 RCM TEST CASES

## Purpose
Claims, remittance, payment, denial, appeal, and AR test cases providing deterministic, auditable verification for 837I/P claim scrubbing, 835 ERA/CARC adjudication balancing, double-entry cash posting & suspense conservation, denial/appeal recovery, and AR roll-forward reconciliation.

## Scope
- Define production requirements for end-to-end RCM QA and ledger reconciliation.
- Preserve compatibility with ASCANALYST claims, 837/835 EDI, cash posting, denial/appeal, and AR aging modules.
- Enforce deterministic, zero-drift accounting rules with immutable SHA-256 provenance seals.
- Enforce organization/facility tenancy (`facility_id` + RLS) and dual RCM QA → Rev Cycle VP release sign-off.

## Current State
- **KEEP:** Existing Phase 17/18 RCM and Denial/AR services.
- **KEEP:** Phase I0–I4 multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Implemented dedicated RCM Test Cases & Ledger QA suite (`155_rcm_test_cases.sql`, `rcmTestCasesService.js`, `RcmTestCasesView.jsx`).

## Target State
- Facility-scoped RCM QA configuration (`rcm_qa_configs`) governing penny tolerance (`$0.01`), 835 CARC balancing, timely filing guard, and P0 release-blocking.
- 5 canonical RCM test suites (`SUITE_RCM_CLAIMS_837`, `SUITE_RCM_ERA_835_CARC`, `SUITE_RCM_CASH_POSTING`, `SUITE_RCM_DENIALS_APPEALS`, `SUITE_RCM_AR_AGING_ROLL`) with 10 seeded P0/P1/P2 assertions and 3 ledger conservation proofs.
- Interactive UI with KPI strip, RCM Suites & Variance Probe table, RCM Ledger Proofs grid, RCM Adjudication Sandbox, and sequential RCM QA → Rev Cycle VP sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/155_rcm_test_cases.sql` (rollback: `155_rcm_test_cases_down.sql`)
- `rcm_qa_configs`, `rcm_test_suites`, `rcm_test_cases`, `rcm_ledger_proofs`, `rcm_execution_runs`, `rcm_signoff_approvals`, and view `vw_rcm_qa_telemetry`.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **837 Claim Scrubbing:** Verifies billing NPI, ICD-10 presence, `ABS(Billed - LineSum) <= $0.01`, and `timely_filing_days <= payer_limit_days` (`ERR_RCM_SCRUB_FAILED`).
- **835 ERA / CARC Balance:** `Paid + ContractualAdj + PatientResp + DenialAdj === Billed` within `penny_tolerance_usd`.
- **Cash Posting & Suspense:** `PostedClaims + Suspense - Refunds === BankDeposit` within `±$0.01`.
- **Denial & Appeal Recovery:** Validates appeal filing timeliness (`submitted_days <= appeal_limit_days`) and calculates `recovery_pct`.
- **AR Roll-Forward:** `BeginningAR + NewCharges - CashCollections - Adjustments === EndingAR`.
- **Release Gate FSM:** `PENDING → RCM_QA_VERIFIED → REV_CYCLE_VP_APPROVED`, blocked on open failures or ledger imbalances (`ERR_RCM_BLOCKED_BY_FAILURE`).

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` and Postgres RLS (`app.current_facility_id`).
- Mandatory audit notes (`>= 5` chars) and actor metadata on sign-off transitions.
- Browser-safe `sha256Hex` provenance seals (`sha256_rcm_...`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/rcmTestCasesService.js` (facade: `src/lib/rcmTestCasesService.js`):
- Evaluators: `evaluateClaimScrubAnd837`, `evaluateEra835CarcBalance`, `evaluateCashPostingAndSuspense`, `evaluateDenialAndAppealRecovery`, `evaluateArRollForward`
- Queries/Mutations: `getRcmConfig`, `updateRcmConfig`, `getRcmTelemetry`, `getRcmSuites`, `getRcmCases`, `getRcmProofs`, `getRcmRuns`, `getRcmSignoffs`, `executeRcmSuiteRun`, `injectRcmVarianceProbe`, `approveRcmSignoff`

## UI / Workflow Requirements
- Component: `src/components/RcmTestCasesView.jsx` & `RcmTestCasesView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'rcm_test_cases'`).

## Audit / Provenance
- 64-character `sha256_rcm_...` provenance seals on test cases, ledger proofs, execution runs, and sign-offs.

## QA / Test Cases
- `tests/rcm-test-cases.test.js` (12 automated assertions).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors.
- Required tests pass (`tests/rcm-test-cases.test.js`, `tests/rls-tenant-isolation.test.js`, `tests/payer-contract-test-cases.test.js`, `tests/financial-test-cases.test.js`, `tests/golden-dataset.test.js`, `tests/master-qa-plan.test.js`).
- Tenant isolation and ledger conservation verified.

## Dependencies
- Phase I0–I4 (`148`, `150`, `152`, `153`, `154`).

## Definition of Done
Data model, deterministic RCM evaluators, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/155_rcm_test_cases.sql` & `_down.sql`
- `src/services/rcmTestCasesService.js` & `src/lib/rcmTestCasesService.js`
- `src/components/RcmTestCasesView.jsx` & `.css`
- `src/App.jsx`
- `tests/rcm-test-cases.test.js`
- `docs/phases/I5_RCM_TEST_CASES.md`

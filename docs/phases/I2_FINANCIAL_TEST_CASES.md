# I2 FINANCIAL TEST CASES

## Purpose
Financial formula and case-economics test cases providing deterministic, auditable verification for Gross-to-Net waterfalls, Case Contribution & NOI, MPPR 50% / device-intensive offsets, CVP break-even modeling, and conserved A/R aging proofs.

## Scope
- Define production requirements for financial formula QA and release-gate verification.
- Preserve compatibility with the ASCANALYST financial modules (`managementPnlService`, Payer Contract MPPR, Case Profitability, and AR Aging).
- Enforce deterministic, zero-drift arithmetic and reproducible provenance seals.
- Enforce organization/facility tenancy (`facility_id` + RLS) and dual Controller/CFO release sign-off.

## Current State
- **KEEP:** `src/services/managementPnlService.js` Gross-to-Net and Direct Clinical Margin formulas.
- **KEEP:** Phase I0 (`master_qa_plan`) and Phase I1 (`golden_dataset`) multi-tenant QA & release governance patterns.
- **REPLACE / NEW:** Previously, financial formula assertions were scattered across ad-hoc checks without a dedicated DB-backed suite, conserved proof registry, live variance probe, or CFO release sign-off workflow. Implemented as Phase I2 (`152_financial_test_cases.sql`, `financialTestCasesService.js`, `FinancialTestCasesView.jsx`).

## Target State
- Facility-scoped configuration (`ftc_configs`) governing cents tolerance (`$0.01`), rate tolerance (`0.05%`), strict conserved A/R checks, dual CFO sign-off, and P0 release-blocking.
- 5 canonical test suites (`FTC_GROSS_TO_NET`, `FTC_CASE_NOI`, `FTC_MPPR_OFFSET`, `FTC_BREAKEVEN_CVP`, `FTC_AR_CONSERVATION`) with seeded P0/P1/P2 assertions and conserved accounting proofs.
- Interactive UI with KPI strip, Suite & Variance Probe table, Conserved Accounting Proofs grid, live Formula Sandbox Calculator, and sequential Controller → CFO → Release Lock sign-off workflow.

## Data Model / Schema
Migration: `supabase/migrations/152_financial_test_cases.sql` (rollback: `152_financial_test_cases_down.sql`)
- `ftc_configs`: `id`, `facility_id` (unique), `cents_tolerance_usd`, `rate_tolerance_pct`, `strict_conserved_ar`, `require_dual_cfo_signoff`, `auto_block_release_on_p0`, timestamps.
- `ftc_test_suites`: `id`, `facility_id`, `suite_code`, `suite_name`, `domain_area`, `description`, `is_active`.
- `ftc_test_cases`: `id`, `facility_id`, `suite_id` (FK), `case_code`, `title`, `formula_key`, `severity` (`P0`/`P1`/`P2`), `input_payload` (JSONB), `expected_value`, `actual_value`, `variance_abs`, `case_status` (`PASSED`/`FAILED`), `provenance_seal`.
- `ftc_reconciliation_proofs`: `id`, `facility_id`, `proof_code`, `proof_name`, `equation_expr`, `left_hand_total`, `right_hand_total`, `drift_usd`, `is_conserved`, `provenance_seal`.
- `ftc_execution_runs`: `id`, `facility_id`, `run_code`, `triggered_by`, `total_cases`, `passed_cases`, `failed_cases`, `p0_failed_cases`, `run_status`, `signoff_stage`, `provenance_seal`.
- `ftc_signoff_approvals`: `id`, `facility_id`, `run_id` (FK), `stage`, `actor_name`, `actor_role`, `notes`, `approved_at`.
- `vw_ftc_telemetry`: facility-level aggregate view of pass/fail counts, P0 blockers, and conserved proofs.
- RLS enabled on all 6 tables using `app.current_facility_id`.

## Business Rules
- **Gross-to-Net Waterfall:** `Net Patient Revenue = Gross Charges - (Contractual Allowances + Charity Write-Offs + Bad Debt)`, conserved with zero drift.
- **Case Contribution & NOI:** `Contribution Margin = Net Reimbursement - (Implant + Supply + Labor)`; `Case NOI = Contribution Margin - ((OR Minutes / 60) * Overhead Rate)`.
- **MPPR & Device-Intensive Offset:** Primary CPT reimbursed at 100% allowed; secondary CPTs receive 100% of device offset + 50% of non-device portion.
- **Break-Even CVP:** `Unit Contribution = Avg Net Rev - Avg Var Cost`. Rejects `<= 0` with `ERR_FTC_NEGATIVE_CONTRIBUTION`.
- **A/R Conservation:** `SUM(0-30, 31-60, 61-90, 91-120, 120+) === Total A/R` within `cents_tolerance_usd`.
- **Release Gate FSM:** `DRAFT → CONTROLLER_REVIEW → CFO_APPROVED → RELEASE_LOCKED`, blocked if `p0_failed_cases > 0` (`ERR_FTC_BLOCKED_BY_FAILURE`) or notes empty (`ERR_FTC_NOTE_REQUIRED`).

## Permissions / Security
- Facility isolation enforced via `normalizeFacilityId` in service and `app.current_facility_id` RLS policies in Postgres.
- Audit notes and actor metadata required on every sign-off transition.
- Secret masking (`maskFtcSecret`) and browser-safe deterministic hashing (`computeFtcProvenanceSeal`) with zero `node:crypto` imports.

## API / Service Requirements
`src/services/financialTestCasesService.js` (re-exported via `src/lib/financialTestCasesService.js`):
- Verifiers: `verifyGrossToNetWaterfall`, `verifyCaseContributionAndNoi`, `verifyMpprAndDeviceOffset`, `verifyBreakEvenCvp`, `verifyArAgingConservation`
- Queries/Mutations: `getFtcConfig`, `updateFtcConfig`, `getFtcTelemetry`, `getFtcSuites`, `getFtcCases`, `getFtcProofs`, `getFtcRuns`, `getFtcSignoffs`, `executeFinancialSuiteRun`, `injectFormulaVarianceTest`, `approveFinancialQaSignoff`

## UI / Workflow Requirements
- Component: `src/components/FinancialTestCasesView.jsx` & `FinancialTestCasesView.css`
- Wired into `src/App.jsx` under `QA & Production (Phase 18)` (`activeTab === 'financial_test_cases'`).
- 4 KPI cards + 4 subtabs (*Test Suites & Cases*, *Conserved Accounting Proofs*, *Formula Sandbox Calculator*, *Runs & CFO Sign-Off*) + Tolerance Config Modal.

## Audit / Provenance
- Every test case, conserved proof, and execution run carries a 64-char `sha256_ftc_...` provenance seal.
- `ftc_signoff_approvals` records actor name, role, stage, timestamp, and justification notes.

## QA / Test Cases
- `tests/financial-test-cases.test.js` (12 Node `--test` assertions covering formula verifiers, CVP negative contribution guard, tolerance config validation, variance injection release blocking, sequential CFO sign-off FSM, and static SQL/CSS/service hygiene).

## Acceptance Criteria
- Build passes (`npm run build`).
- ESLint passes with 0 errors on all Phase I2 files.
- `node --test tests/financial-test-cases.test.js tests/golden-dataset.test.js tests/master-qa-plan.test.js` passes.
- No mock/placeholder values presented as production truth; formulas are deterministic and reproducible.
- Tenant isolation (`facility_id` + RLS) verified.

## Dependencies
- Phase I0 (`148_master_qa_plan.sql`)
- Phase I1 (`150_golden_dataset.sql`)
- `src/services/managementPnlService.js`

## Definition of Done
Data model (`152_financial_test_cases.sql` + `_down.sql`), deterministic verifier service, multi-tab UI, `App.jsx` routing, 12-test suite, and documentation complete and verified via lint, tests, and production build.

## Implementation Notes
- `supabase/migrations/152_financial_test_cases.sql`
- `supabase/migrations/152_financial_test_cases_down.sql`
- `src/services/financialTestCasesService.js`
- `src/lib/financialTestCasesService.js`
- `src/components/FinancialTestCasesView.jsx`
- `src/components/FinancialTestCasesView.css`
- `src/App.jsx`
- `tests/financial-test-cases.test.js`
- `docs/phases/I2_FINANCIAL_TEST_CASES.md`

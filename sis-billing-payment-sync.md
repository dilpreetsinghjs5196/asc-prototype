# SIS Billing & Payment Status Sync Plan

## Goal
Implement end-to-end Case Billing Status, Insurance Paid/Pending, and Patient Paid/Pending tracking across Supabase (`174`), Chrome SIS Extractor, live RCM analytics, 835 ERA/manual posting, and ASC UI views without deleting cases or breaking un-migrated live DB queries.

## Tasks

- [x] **1. Schema Migration `174` (`database-architect`)**
  - **Input:** `supabase/migrations/009_case_master_normalization.sql`, `054_claims_model.sql`, `056_edi_835_remittance.sql`, `057_rcm_payments_adjustments.sql`, `061_patient_balances.sql`, `173_backend_rls_and_function_hardening.sql`.
  - **Output:** Add `174_case_billing_payment_sync.sql` & `174_case_billing_payment_sync_down.sql` adding `billed_amount`, `claim_status`, `payment_status`, `insurance_paid`, `insurance_pending`, `patient_paid`, `patient_balance`, `remittance_date`, `paid_at`, `carc_codes`, `statement_date`, `hp_cleared`, `labs_cleared` on `surgeries` with non-negative checks & indexes.
  - **Verify:** `python .agents/skills/database-design/scripts/schema_validator.py` and confirm up/down SQL symmetry.

- [x] **2. Graceful Supabase Persistence (`backend-specialist`)**
  - **Input:** `src/lib/supabase.js` (`db.updateSurgery`, `claims` queries).
  - **Output:** Add schema-resilient fallback in `db` that catches missing-column errors (`42703`/`PGRST204`) if `174` is not yet applied to live DB, plus facility-scoped CRUD helpers for `rcm_payment_batches`, `rcm_payment_transactions`, `rcm_patient_balances`, `edi_835_remittance_batches`, and `edi_835_claim_payments`.
  - **Verify:** `node --test tests/backend-hardening.test.js` passes; saving with mock `42703` strips only un-migrated fields and succeeds.

- [x] **3. Chrome Extension Tracker Scopes (`frontend-specialist`)**
  - **Input:** `chrome-extension/popup.html`, `chrome-extension/popup.js`, `chrome-extension/extractors/sisCompleteExtractor.js`.
  - **Output:** Add scopes for `Insurance Billing`, `Remittance Posting`, `Patient Statements`, and `Balance/Reconciliation` in `getSelectedScopes()` and extract billing/payment/clearance headers & grid rows into `lastPayload`.
  - **Verify:** Unit test `extractSisCompleteFromDocument` against fixture HTML tables for all 4 billing views & check `requestedScopes` payload.

- [x] **4. SIS Extractor Classification, Diff & Safe Sync (`backend-specialist`)**
  - **Input:** `src/services/sisChromeExtractorService.js` (`classifyTableIntoDatasets`, `parseSisCompleteRawPayload`, `computeSisStagingDiff`, `commitApprovedSisSync`).
  - **Output:** Fix `isBilling` so billing/reconciliation tables with `cpt`/`procedure` don't misclassify as `cases`; honor `requestedScopes`; extract/diff `billedAmount`, `hpCleared`, `labsCleared`, `claimStatus`, `insurancePaid`, `insurancePending`, `patientPaid`, `patientBalance`, `paymentStatus`, `remittanceDate`, `paidAt`, `carcCodes`, `statementDate`; persist non-destructively to `surgeries` + RCM payment/balance/claim helpers.
  - **Verify:** `node --test tests/sis-chrome-extractor.test.js` confirms zero deletions, accurate diffs, and billing scope routing.

- [x] **5. Live Analytics & Partial-Payment Math (`backend-specialist`)**
  - **Input:** `src/services/liveCaseLogAnalyticsService.js` (`isPaidCase`, `buildLiveCaseLedgerAndMargins`, `buildLiveRcmAndLeakage`, `buildLiveRcmViewPayloads`).
  - **Output:** Replace binary `isPaidCase` and `totalNetCollections = netRevenue` with real `insurance_paid + patient_paid`, `insurance_pending`, `patient_balance` across all payment models, partial-payment `ArAging` buckets, and accurate `ClaimsModel` `totalPatientBalance`.
  - **Verify:** `node --test tests/live-case-log-analytics.test.js` asserts partial-pay, pending-ins, and zero-balance cases compute exact AR & collections.

- [x] **6. Scheduler, Staging & RCM Views (`frontend-specialist`)**
  - **Input:** `src/components/SurgeryScheduler.jsx`, `SisChromeExtractorPanel.jsx`, `CaseFinancialLedgerView.jsx`, `ClaimsModelView.jsx`, `PaymentAdjustmentView.jsx`, `PatientBalancesView.jsx`, `ArAgingView.jsx`, `Edi835RemittanceView.jsx`.
  - **Output:** Add Billing / Ins Paid / Ins Pending / Patient Balance badges + manual cash-posting edit in `SurgeryScheduler.jsx`; fix `netAr` (`gross - collected`) in `CaseFinancialLedgerView.jsx`; surface payment/clearance diffs in `SisChromeExtractorPanel.jsx`; wire `Edi835RemittanceView.jsx` & RCM views to live Supabase persistence & 835 upload/posting.
  - **Verify:** `npm run build` succeeds and `npx eslint --quiet` returns 0 errors across modified components.

- [x] **7. Security, HIPAA & Non-Destructive Audit (`security-auditor`)**
  - **Input:** Modified `chrome-extension/`, `src/lib/supabase.js`, `src/services/`, and `174_*.sql`.
  - **Output:** Confirm facility-scoped RLS, no raw PHI persisted in extension/browser logs, and strict non-destructive sync rules.
  - **Verify:** `python .agents/skills/vulnerability-scanner/scripts/security_scan.py` passes with 0 critical/high findings.

- [x] **8. End-to-End Regression & Build Gate (`test-engineer`)**
  - **Input:** `tests/sis-chrome-extractor.test.js`, `tests/live-case-log-analytics.test.js`, `tests/edi835-remittance.test.js`, `tests/claims-model.test.js`, `tests/payment-adjustments.test.js`, `tests/patient-balances.test.js`, `tests/ar-aging.test.js`.
  - **Output:** Add regression coverage for SIS billing scopes, 835 ERA posting, manual payments, and un-migrated `174` fallback.
  - **Verify:** `node --test tests/sis-chrome-extractor.test.js tests/live-case-log-analytics.test.js tests/edi835-remittance.test.js tests/claims-model.test.js tests/payment-adjustments.test.js tests/patient-balances.test.js tests/ar-aging.test.js`, `python .agents/skills/lint-and-validate/scripts/lint_runner.py`, `npx eslint --quiet`, and `npm run build` all pass.

## Done When
- [x] All 8 tasks checked off, zero existing cases deleted during SIS sync, live DB queries succeed pre- and post-`174`, and all test/lint/security/build checks pass.

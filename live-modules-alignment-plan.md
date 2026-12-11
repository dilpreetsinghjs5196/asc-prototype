# Live Case Logs Alignment Plan (`live-modules-alignment-plan.md`)

## Overview
- **Goal:** Replace hardcoded/seed datasets across all operational, financial, RCM, AI, data-quality, and reporting modules with deterministic, single-source-of-truth analytics derived in memory from live `filteredSurgeries` / `surgeries` and existing read-only Supabase tables.
- **Project Type:** WEB (`React 19`, `Vite`, `Supabase`, `Recharts`, `Lucide`).
- **Hard Constraints:**
  1. **Zero Database Schema Changes & Zero DB Writes/Deletes:** Do not modify Supabase DDL, RLS, migrations, or trigger live `INSERT`/`UPDATE`/`DELETE` mutations from analytics views. All live metrics compute in memory from `filteredSurgeries` / `surgeries` plus existing read-only tables (`payers`, `patients`, `cpt_codes`, `surgeons`, `operating_rooms`, `or_block_schedule`, `room_staffing_windows`, `payer_contracts`, `case_implant_usage`, `facility_implant_pricing`, `staff`, `audit_logs`).
  2. **Zero Fabricated External Metrics:** Never invent clearinghouse 835 ERA/CARC codes, lockbox payment dates, or QuickBooks GL fixed OpEx. Where `surgeries` lacks an external feed, display `0`, `N/A (No 835 Feed)`, or clearly labeled editable **Facility Baseline Inputs** (client-side state/localStorage only).
  3. **Single-Source-of-Truth Aggregation:** Centralize case revenue, cost, duration, turnover, payer, CPT, ledger, leakage, and DQ math in a shared engine (`src/services/liveCaseLogAnalyticsService.js` + domain builders) so views and `ModuleOverviewAnalysisView` never drift.
  4. **Truth Badges Synced:** Update `getTabDataTruthBadge()` (`src/utils/executiveKpiBreakdowns.js`) so newly live-wired routes display `Live Case Logs` or `Live Case + Facility Inputs` and stay aligned with `src/services/moduleAnalysis/index.js`.
  5. **Maestro Zero-Purple UI:** Zero purple/violet hex codes or CSS accent tokens in any touched component or badge.

---

## 165-Route Audit Scorecard

| Classification | Count | Scope & Representative `activeTab` Routes | Execution Strategy |
| :--- | :---: | :--- | :--- |
| **A. Already Live (Cleanups Needed)** | ~40 | `dashboard`, `overview`, `or`, `surgeons`, `cpt`, `supply`, `cancellations`, `business_analysis`, `scheduler`, `or_block_schedule`, `patients`, `surgeons_manage`, `staff_manage`, `ot_cost_manage`, `cpt_manage`, `upload_code_files`, `facility_management`, `user_management`, `role_management`, `audit_logs`, `settings`, `profile`, `or_model`, `room_staffing`, `block_schedule`, `block_releases`, `or_utilization`, `block_utilization`, `booking_accuracy`, `turnover_metrics`, `duration_prediction`, `recoverable_capacity`, `next_best_case`, `surgeon_intelligence`, `surgeon_financial_scorecard`, `surgeon_implant_variance`, `case_implant_usage`, `ai_ops_analyst`, `ai_agent` | Keep live; strip synthetic fallbacks (`turnoverCount % 3`, `* 35`, `* 20`, `2 * 8 * 60`, static `cptTableData`, hardcoded facility avg constants in `App.jsx:522,534`). |
| **B. Replaceable Seed Modules (80–100% Live-Ready)** | ~73 | **B3–B8 & Optimizer:** `payer_intelligence`, `payer_contract_performance`, `cpt_intelligence`, `cpt_economics`, `cpt_denial_payment`, `vendor_cost_comparison`, `cp_sat_optimizer`.<br>**Phases 71–77:** `case_ledger`, `case_cost_model`, `facility_financial_settings`, `contribution_margin_engine`, `contribution_per_or_hour`, `financial_completeness`, `calculation_versioning`.<br>**CFO E0–E7:** `management_pnl`, `budget_variance`, `rolling_forecast`, `cash_forecast`, `break_even`, `scenario_modeling`, `board_reporting`, `roi_value_report`.<br>**Decision D0–D6:** `next_best_financial_action`, `recommendation_priority_model`, `recommendation_evidence`, `recommendation_approvals`, `decision_ledger`, `recommendation_outcomes`, `realized_value`.<br>**AI C0–C5:** `ai_analyst`, `ai_tool_gateway`, `ai_tool_definitions`, `ai_evidence_citations`, `ai_hallucination_rules`.<br>**Data Quality G0–G5:** `data_quality_framework`, `case_completeness_score`, `dq_financial_completeness`, `import_exception_queue`, `duplicate_matching_rules`, `source_provenance`.<br>**RCM/Leakage 80–99 (Live Core):** `revenue_leakage`, `unbilled_cases`, `missing_charges`, `underpayments`, `variance_validation`, `implant_carveout`, `opportunity_priority`, `recovery_workqueue`, `claims_model`, `ar_aging`, `patient_balances`, `reconciliation_engine`, `payer_patterns`, `recovery_cases`, `claim_scrubber`, `patient_ar_recovery`, `denial_prioritization`, `payment_adjustments`.<br>**Reporting H0–H9:** `reporting_architecture`, `daily_admin_brief`, `weekly_revenue_leakage_report`, `monthly_cfo_report`, `surgeon_scorecard_report`, `payer_scorecard_report`, `cpt_economics_report`, `or_block_report`, `denial_ar_report`, `board_package_report`.<br>**Integrations / Master Enrichment:** `import_validation`, `sis_integration`, `payroll_integration`, `inventory_integration`, `caselog_scheduling`, `payer_master`. | Replace `SEED_*` / `SAMPLE_CASES` / `BASELINE_*` defaults with props/builders fed by `liveCaseLogAnalyticsService.js` + read-only DB tables. |
| **C. Genuine External EDI / GL / Connector Views** | ~10 | `edi_837_ingestion`, `edi_835_remittance`, `carc_rarc_model`, `denials_model`, `appeals_workflow`, `missing_secondary`, `hst_integration`, `clearinghouse_integration`, `accounting_integration`, `vendor_invoice_import`, `excel_csv_import`, `integration_framework` | Keep scoped to external EDI/CSV/API ingestion; display honest `0` / `N/A (No 835/GL Feed)` when no batch is uploaded. |
| **D. Reference / QA Harnesses / Ops Playbooks / Legacy Stubs** | ~42 | `financial_dictionary`, Module 18 QA Harnesses (`master_qa_plan`, `golden_dataset`, `*_test_cases`, `rls_tenant_isolation`, `performance_test_plan`, `uat_plan`, `security_test_plan`, `release_checklist`), Module 19 Ops Playbooks (`customer_onboarding`, `data_migration_checklist`, `support_incident_process`, `backup_disaster_recovery`, `change_management`, `customer_success_roi`, `instruction`, `help`; plus `facility_configuration` & `user_and_role_setup` enriched with live counts), and unlinked legacy stubs (`financial`, `reports`, `data`). | Leave intact as reference/QA suites; never pollute deterministic test harnesses with live PHI case logs. |

---

## Shared Aggregation & Honest External-Field Architecture

### 1. Shared Engine: `src/services/liveCaseLogAnalyticsService.js`
Single deterministic entry point importing canonical primitives (and reused by `src/utils/executiveKpiBreakdowns.js` and `src/services/moduleAnalysis/index.js` so metrics match across all tabs):
- **Case Normalization Primitives:** `getCaseRevenue(s)`, `getCaseCosts(s, includeOverhead)`, `getCaseDurationMins(s)`, `getEffectiveTurnoverMins(s)`, `resolveSurgeonName(s, surgeonsList)`, `resolveRoomCapacityMinutes(operatingRooms, orBlockSchedule, timeframe)`.
- **Domain Builders (Pure Functions):**
  - `buildLivePayerMetrics(surgeries, payers, payerContracts)`
  - `buildLiveCptEconomics(surgeries, cptCodes)`
  - `buildLiveVendorImplantCosts(surgeries, caseImplantUsage, facilityImplantPricing)`
  - `buildLiveCpSatInputs(surgeries, operatingRooms, orBlockSchedule, targetDate)`
  - `buildLiveCaseLedgerAndMargins(surgeries, facilitySettings)`
  - `buildLiveManagementPnlAndCash(surgeries, facilityOpexConfig)`
  - `buildLiveDecisionActions(surgeries, orMetrics, supplySummary)`
  - `buildLiveDataQualityAudit(surgeries, patients, auditLogs)`
  - `buildLiveRcmAndLeakage(surgeries, patients, cptCodes, payerContracts)`
  - `buildLiveEnterpriseReports(surgeries, surgeonsList, orBlockSchedule, payerMetrics, cptMetrics)`

### 2. Honest Handling of Uncaptured External Fields

| External / Uncaptured Domain | Source Gap in `surgeries` | Required UI & Math Behavior | Truth Badge Label |
| :--- | :--- | :--- | :--- |
| **835 CARC/RARC Denials & Appeals** | No clearinghouse 835 ERA rejection lines in `surgeries`. | Display `0` / `N/A (No 835 Feed)` for CARC-coded denials; surface insurance/auth `cancellation_reason` cases separately as **Pre-DOS Auth Cancellations**. | `Live Case Logs` (RCM core) / `Reference / Baseline Model` (EDI 835/CARC tabs) |
| **Days-to-Pay / Adjudication Lag** | No remittance `paid_at` timestamp on most case rows. | Compute real DOS-to-payment days only for rows with `paid_at`/`remittance_date`; otherwise display `N/A (No 835 Remittance Date)`. | `Live Case Logs` |
| **DOS AR Aging & Unreconciled Balances** | No bank lockbox cash posting feed. | Bucket open/unpaid `surgeries` by `today - date` (`0-30`, `31-60`, `61-90`, `90+`) using `expected_reimbursement - write_off` with badge note `DOS-Based Estimate (No Lockbox Feed)`. | `Live Case Logs` |
| **GL Fixed OpEx & Budget Targets** | `surgeries` captures variable supplies/implants/meds/trays & case labor/room cost, not facility rent/G&A/debt service. | Aggregate live case revenue & direct costs from `filteredSurgeries`; source Fixed OpEx, Debt Service, & Budget Targets from clearly labeled editable **Facility Baseline Inputs** (`localStorage`-persisted, zero DB writes). | `Live Case + Facility Inputs` |

---

## Wave Execution Plan (Waves 0–4)

### Wave 0 — Foundation Engine, Truth Badges & Unit Harness
- **T0.1** | `backend-specialist` | `@clean-code`, `@nodejs-best-practices` | **P0** | Deps: None
  - **INPUT:** `src/utils/executiveKpiBreakdowns.js`, `src/services/moduleAnalysis/analysisHelpers.js`
  - **OUTPUT:** Create `src/services/liveCaseLogAnalyticsService.js` with pure normalization primitives and domain builder signatures; export `buildLiveCaseMetricsSummary` for shared reuse.
  - **VERIFY:** `node --test tests/live-case-log-analytics.test.js` passes deterministic assertions on empty, cancelled, pro-bono, and multi-payer cases.
- **T0.2** | `frontend-specialist` | `@frontend-architecture`, `@clean-code` | **P0** | Deps: T0.1
  - **INPUT:** `src/utils/executiveKpiBreakdowns.js` (`getTabDataTruthBadge`), `src/App.jsx`
  - **OUTPUT:** Add `LIVE_CASE_PLUS_INPUTS_TABS` set returning `{ label: 'Live Case + Facility Inputs', ... }` (Maestro teal/slate/amber palette — zero purple) and update `LIVE_CASE_TABS` helper exports for each wave.
  - **VERIFY:** `node --test tests/command-center-tabs.test.js` + `npm run lint` pass.

### Wave 1 — Already-Live Fallback Cleanups + Phase B3–B8 (Payer/CPT/Vendor) & CP-SAT Optimizer
- **T1.1** | `frontend-specialist` | `@clean-code`, `@nextjs-react-expert` | **P1** | Deps: T0.1
  - **INPUT:** `src/App.jsx:522,534,1171-1195,1518-1526,1566,1659`, `src/components/CommandCenter.jsx:101-105,235`, `src/components/OrUtilizationMetricsView.jsx:85,87`, `src/components/BlockUtilizationMetricsView.jsx:94-95`, `src/components/TurnoverMetricsView.jsx:79-80`, `src/components/RecoverableCapacityView.jsx:86-87,97-99`
  - **OUTPUT:** Remove `turnoverCount % 3 === 0` synthetic late starts, `* 35` gap heuristic, `* 20` turnover override, `2 * 8 * 60` fixed room denominator (compute from `operating_rooms` / `or_block_schedule`), static `cptTableData` seed fallback, and hardcoded `64m`/`24m` facility averages in `App.jsx`. Use real `actual_start_time > start_time`, real consecutive `wheels_out -> wheels_in` deltas, `s.turnover_time`, and `cancelled_at` lead-time calculations.
  - **VERIFY:** `node --test tests/executive-drilldown-and-fixes.test.js tests/or-utilization-metrics.test.js tests/turnover-metrics.test.js tests/recoverable-capacity.test.js` pass.
- **T1.2** | `backend-specialist` | `@clean-code`, `@nodejs-best-practices` | **P1** | Deps: T0.1
  - **INPUT:** `src/services/payerIntelligenceService.js`, `src/services/payerContractPerformanceService.js`, `src/services/cptIntelligenceService.js`, `src/services/cptEconomicsService.js`, `src/services/cptDenialPaymentService.js`, `src/services/vendorCostComparisonService.js`, `src/services/cpSatSchedulerService.js`
  - **OUTPUT:** Add pure live-builder methods in `liveCaseLogAnalyticsService.js` (and optional `buildLive*` adapters) computing payer volume/revenue/underpayment/honest-`N/A` DTP, CPT unit economics/margin-per-OR-hour, vendor/implant spend variance from `case_implant_usage` + `facility_implant_pricing`, and real `operating_rooms` + scheduled/backfill cases for CP-SAT.
  - **VERIFY:** `node --test tests/payer-intelligence.test.js tests/cpt-economics.test.js tests/vendor-cost-comparison.test.js tests/cp-sat-scheduler.test.js` pass.
- **T1.3** | `frontend-specialist` | `@frontend-architecture`, `@clean-code` | **P1** | Deps: T1.1, T1.2
  - **INPUT:** `src/App.jsx:6127-6208`, `PayerIntelligenceView.jsx`, `PayerContractPerformanceView.jsx`, `CptIntelligenceView.jsx`, `CptEconomicsView.jsx`, `CptDenialPaymentView.jsx`, `VendorCostComparisonView.jsx`, `CpSatSchedulerView.jsx`
  - **OUTPUT:** Pass live props (`surgeries={filteredSurgeries}`, `payers`, `payerContracts`, `cptCodes={cptCodesList}`, `operatingRooms`, `orBlockSchedule`, `caseImplantUsage`, `facilityImplantPricing`, `activeFacility`) from `App.jsx` and replace `SEED_*` initializers when live props are present; preserve clean empty states when a facility has 0 cases. Update `LIVE_CASE_TABS` in `executiveKpiBreakdowns.js`.
  - **VERIFY:** `npm run build` + `npm run lint` succeed with zero runtime errors.

### Wave 2 — Financial Engine (Phases 71–77) & CFO Dashboard (Phases E0–E7)
- **T2.1** | `backend-specialist` | `@clean-code`, `@nodejs-best-practices` | **P1** | Deps: T0.1
  - **INPUT:** `src/lib/caseFinancialLedgerService.js`, `src/services/contributionYieldService.js`, `src/services/financialCompletenessService.js`, `src/services/calculationVersioningService.js`, `src/services/managementPnlService.js`, `src/services/budgetVarianceService.js`, `src/services/rollingForecastService.js`, `src/services/cashForecastService.js`, `src/services/breakEvenService.js`, `src/services/scenarioModelingService.js`, `src/services/boardReportingService.js`, `src/services/roiValueReportService.js`
  - **OUTPUT:** Implement `buildLiveCaseLedgerAndMargins` & `buildLiveManagementPnlAndCash` in `liveCaseLogAnalyticsService.js` deriving per-case charge/write-off/cost/contribution/OR-hour yield from `filteredSurgeries`, and combining live case variable P&L with explicit client-side Facility Fixed-OpEx / Budget inputs.
  - **VERIFY:** `node --test tests/case-financial-ledger.test.js tests/management-pnl.test.js tests/break-even.test.js tests/cash-forecast.test.js` pass.
- **T2.2** | `frontend-specialist` | `@frontend-architecture`, `@clean-code` | **P1** | Deps: T2.1
  - **INPUT:** `src/App.jsx:5840-5884,6325-6375`, `CaseFinancialLedgerView.jsx` (remove `SAMPLE_CASES`), `CaseCostModelView.jsx`, `FacilityFinancialSettingsView.jsx`, `ContributionMarginEngineView.jsx`, `ContributionPerOrHourView.jsx`, `FinancialCompletenessView.jsx`, `CalculationVersioningView.jsx`, and all 8 CFO E0–E7 views (`ManagementPnlView.jsx`..`RoiValueReportView.jsx`).
  - **OUTPUT:** Wire live `filteredSurgeries` + `activeFacility` + editable `Facility Fixed-OpEx` drawer/inputs; replace `SEED_MANAGEMENT_PNL_PERIODS`, `BASELINE_NAPLES_OPERATING_DATA`, `BE2026_M10_BASE` as primary data with live case rollups + labeled facility inputs. Update `LIVE_CASE_TABS` & `LIVE_CASE_PLUS_INPUTS_TABS`.
  - **VERIFY:** `npm run build` + `npm run lint` pass.

### Wave 3 — Decision Intelligence (D0–D6), AI Analyst (C0–C5), & Integrations/Master Enrichment
- **T3.1** | `backend-specialist` | `@clean-code`, `@nodejs-best-practices` | **P2** | Deps: T1.2, T2.1
  - **INPUT:** `src/services/nextBestActionService.js`, `src/services/recommendationPriorityService.js`, `src/services/recommendationEvidenceService.js`, `src/services/recommendationApprovalService.js`, `src/services/decisionLedgerService.js`, `src/services/recommendationOutcomeService.js`, `src/services/realizedValueService.js`, `src/services/aiAnalystService.js`
  - **OUTPUT:** Refactor `aiAnalystService.js` tool execution to accept live `appContext` (`filteredSurgeries`, `surgeonsList`, `payers`, `cptCodesList`, `orBlockSchedule`) and query `liveCaseLogAnalyticsService.js` instead of `SEED_*` imports; build `buildLiveDecisionActions` generating ranked actions directly from live cancellation leakage, room turnover variance, implant cost outliers, and block underutilization.
  - **VERIFY:** `node --test tests/ai-analyst-architecture.test.js tests/next-best-financial-action.test.js tests/realized-value-calculation.test.js` pass.
- **T3.2** | `frontend-specialist` | `@frontend-architecture`, `@clean-code` | **P2** | Deps: T3.1
  - **INPUT:** `src/App.jsx:6213-6320,6388-6439`, `NextBestFinancialActionView.jsx`..`RealizedValueCalculationView.jsx`, `AIAnalystView.jsx`, `AIToolGatewayView.jsx`, `AIToolDefinitionsView.jsx`, `AIEvidenceCitationsView.jsx`, `AIHallucinationRulesView.jsx`, `ImportValidationView.jsx`, `SisIntegrationView.jsx`, `PayrollIntegrationView.jsx`, `InventoryIntegrationView.jsx`, `CaseLogSchedulingView`, `PayerMasterView`
  - **OUTPUT:** Pass live context props from `App.jsx` to D0–D6 & C0–C5 views; enrich `payroll_integration` with live `staff` table counts, `inventory_integration` with `case_implant_usage`, `sis_integration`/`import_validation` with real `surgeries` provenance metrics, `payer_master` with live case volume/revenue, and add `"Load From Live Case Logs"` in `caselog_scheduling`.
  - **VERIFY:** `npm run build` + `npm run lint` pass.

### Wave 4 — Data Quality (G0–G5), RCM & Leakage (80–99), & Enterprise Reporting (H0–H9)
- **T4.1** | `backend-specialist` | `@clean-code`, `@nodejs-best-practices` | **P2** | Deps: T0.1, T1.2, T2.1
  - **INPUT:** `src/services/dataQualityFrameworkService.js`, `src/services/caseCompletenessService.js`, `src/services/dqFinancialCompletenessService.js`, `src/services/importExceptionQueueService.js`, `src/services/duplicateMatchingService.js`, `src/services/sourceProvenanceService.js`, `src/lib/revenueLeakageService.js`, `src/services/unbilledCaseService.js`, `src/services/missingChargeService.js`, `src/services/underpaymentService.js`, `src/services/implantCarveoutService.js`, `src/services/arAgingService.js`, `src/services/claimsService.js`, `src/services/reconciliationService.js`, `src/services/dailyAdminBriefService.js`..`boardPackageReportService.js`
  - **OUTPUT:** Add `buildLiveDataQualityAudit`, `buildLiveRcmAndLeakage`, and `buildLiveEnterpriseReports` in `liveCaseLogAnalyticsService.js` scanning `surgeries`, `patients`, `audit_logs`, `cpt_codes`, and `payer_contracts` for missing CPT/cost/timestamps, duplicate patient+DOS+CPT anomalies, unbilled/zero-revenue completed cases, underpayments vs contract, implant carveout gaps, DOS AR aging, and live H1–H9 executive briefs.
  - **VERIFY:** `node --test tests/data-quality-framework.test.js tests/revenue-leakage-engine.test.js tests/ar-aging.test.js tests/daily-admin-brief.test.js tests/board-package-report.test.js` pass.
- **T4.2** | `frontend-specialist` | `@frontend-architecture`, `@clean-code` | **P2** | Deps: T4.1
  - **INPUT:** `src/App.jsx:5889-6045,6451-6558`, G0–G5 views, live-core RCM/Leakage 80–99 views (`RevenueLeakageView.jsx`, `UnbilledCaseDetectionView.jsx`, `MissingChargeDetectionView.jsx`, `UnderpaymentDetectionView.jsx`, `PaymentVarianceValidationView.jsx`, `ImplantCarveoutDetectionView.jsx`, `RevenueOpportunityPriorityView.jsx`, `RecoverableRevenueWorkqueueView.jsx`, `ClaimsModelView.jsx`, `ArAgingView.jsx`, `PatientBalancesView.jsx`, `ReconciliationEngineView.jsx`, `PayerUnderpaymentPatternsView.jsx`, `RecoveryEvidenceTimelineView.jsx`, `PatientArRecoveryView.jsx`, `DenialRecoveryPrioritizationView.jsx`, `PaymentAdjustmentView.jsx`), and H0–H9 reporting views (`ReportingArchitectureView.jsx`..`BoardPackageReportView.jsx`).
  - **OUTPUT:** Wire live props from `App.jsx`; label DOS-estimated AR & non-835 claims honestly; keep `edi_837_ingestion`, `edi_835_remittance`, `carc_rarc_model`, `denials_model`, `appeals_workflow`, `missing_secondary` cleanly scoped to uploaded EDI batches with `0` / `N/A (No 835 Feed)` defaults. Update `getTabDataTruthBadge` and verify parity with `ModuleOverviewAnalysisView`.
  - **VERIFY:** `npm run build` + `npm run lint` pass.

---

## Parallel Agent Assignment & Dependency Graph

```
Wave 0 (T0.1 backend-specialist -> T0.2 frontend-specialist)
   ├──▶ Wave 1: T1.1 (frontend-specialist: cleanups) || T1.2 (backend-specialist: B3-B8 + CP-SAT) ──▶ T1.3 (frontend-specialist: wire App.jsx & B3-B8/CP-SAT)
   ├──▶ Wave 2: T2.1 (backend-specialist: 71-77 + E0-E7) ──▶ T2.2 (frontend-specialist: wire App.jsx & 71-77/E0-E7)
   ├──▶ Wave 3: T3.1 (backend-specialist: D0-D6 + AI C0-C5) ──▶ T3.2 (frontend-specialist: wire App.jsx & D0-D6/C0-C5/F-enrich)
   └──▶ Wave 4: T4.1 (backend-specialist: G0-G5 + RCM 80-99 + H0-H9) ──▶ T4.2 (frontend-specialist: wire App.jsx & G/RCM/H)
          └──▶ Final Phase X (test-engineer + security/lint/build verification)
```

- **File Ownership Guard:** In parallel waves, `backend-specialist` edits only `src/services/**`, `src/lib/**`, and `tests/**`; `frontend-specialist` edits `src/components/**`, `src/utils/executiveKpiBreakdowns.js`, and `src/App.jsx` (with `App.jsx` prop-wiring merged cleanly per wave); `test-engineer` owns regression & contract tests in `tests/*.test.js` without altering production logic.

---

## Phase X: Final Verification & Exit Criteria

1. **Automated Unit & Regression Suite (`test-engineer`):**
   - `npm test` (`node --test tests/**/*.test.js`) — 100% pass with zero skipped assertions, including new tests for `liveCaseLogAnalyticsService.js`, honest `N/A (No 835 Feed)` handling, and zero-case empty states.
2. **Lint & Production Build:**
   - `npm run lint` (`eslint .`) — 0 errors.
   - `npm run build` (`vite build`) — clean bundle with 0 unresolved imports.
3. **Security, Static & Style Audits:**
   - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .` — 0 critical/high findings.
   - `python .agents/skills/lint-and-validate/scripts/lint_runner.py .` — pass.
   - **Maestro Zero-Purple Check:** Verify zero purple/violet hex codes (`#7c3aed`, `#8b5cf6`, `#a855f7`, `purple`, `violet`) in any modified `.jsx`/`.css`/`.js` file.
   - **Zero-DB-Write Check:** Verify zero new Supabase `.insert()`, `.update()`, `.upsert()`, `.delete()`, or SQL migration files added across all modified modules.
   - **Truth Badge Audit:** Verify `getTabDataTruthBadge(tab)` matches actual data source for every Wave 1–4 route and agrees with `ModuleOverviewAnalysisView`.

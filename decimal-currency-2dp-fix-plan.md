# App-Wide 2-Decimal Currency Display & Precision Plan

> **Created by:** `/orchestrate` Phase 1 (3 parallel read-only specialist audits)
> **Root Cause (Case `2391`: `$1,580.97` → `$1,581`):** `src/components/SurgeryScheduler.jsx:93-100` defines a local `formatCurrency` using `minimumFractionDigits: 0, maximumFractionDigits: 0` (39 call sites). **Every Supabase money column is already `NUMERIC(12,2)` / `NUMERIC(14,2)`** — no DB schema migration is needed.
> **Status:** ⏸ Awaiting user approval (`Y/N`) + format style choice before Phase 2 edits.

---

## Default Format Recommendation
- **Uniform 2 decimals (recommended for accounting/RCM clarity):** `{ minimumFractionDigits: 2, maximumFractionDigits: 2 }` → `$1,580.97`, `$4,100.00`, `$0.00` *(matches `UnderpaymentDetectionView`, `DenialsModelView`, `RevenueLeakageView`, `ReimbursementInspectorModal`, `Chatbot.jsx`, and `src/reporting/export/format.js`)*.
- **Alternative ("up to 2 decimals"):** `{ minimumFractionDigits: 0, maximumFractionDigits: 2 }` → `$1,580.97`, `$4,100`, `$0`.
- **Intentionally preserve (confirm):** Keep the existing whole-dollar 350% CPT `gross_charge` auto-calculation rule in `supabase.js`, `cptFileParser.js`, `CPTManagement.jsx`, `CPTUpload.jsx`, and SQL migrations `017`/`151`/`199` unless requested otherwise.

*All non-currency integers (counts, days, minutes, hours, units, durations, health scores, timestamps, percentages) remain unchanged.*

---

## Track 1 — Shared Formatters & Core Services
*Owner: Backend/Engine Specialist*

1. **Shared Utils:**
   - `src/utils/hospitalUtils.js:265-272` (`formatCurrency`) — upgrade from `0/0` to 2-decimal formatting (also automatically fixes `AIAnalystModal.jsx`).
   - `src/utils/executiveKpiBreakdowns.js:7-14` (`formatCurrency`), `26-30` (`formatSignedCurrency`) — remove `Math.round()`, format to 2 decimals.
   - `src/utils/executiveKpiBreakdowns.js:392, 423, 443, 456, 469, 476, 2040, 2049, 2052-2054, 2071-2072, 2085, 2144-2146, 2155, 2218, 2224, 2228-2233` — replace `Math.round(...)` on money fields with existing `round2(...)`.
2. **Services & Assistant SHA Formatters:**
   - `src/services/liveCaseLogAnalyticsService.js:1406, 1628, 1733, 1734, 1843, 1844, 3585, 3642, 3660, 3678, 7246, 7247, 7260, 7261` — remove `Math.round` and enforce 2-decimal `toLocaleString`.
   - `src/services/assistantDomainQueryService.js:55-59` (`fmtUsd`)
   - `src/services/assistantOptimizationService.js:37-41` (`fmtUsd`)
   - `src/services/assistantProactiveService.js:22-26` (`fmtUsd`)
   - `src/services/notificationCenterService.js:15-16` (`fmtMoney`)
   - `src/services/realtimeAgentRunner.js:15-16` (`fmtMoney`)
   - `src/services/moduleAnalysis/analysisHelpers.js:35-43` (`formatMoney(amount, decimals = 2)`)
   - `src/services/dailyAdminBriefService.js:489`, `src/services/monthlyCfoReportService.js:465`, `src/services/weeklyLeakageReportService.js:606`
3. **Calculation `Math.round` → `round2`:**
   - `src/services/cashForecastService.js:246-254`
   - `src/services/cptEconomicsService.js:220-222`
   - `src/services/rollingForecastService.js:200, 222, 539, 543, 557, 570`
   - `src/services/moduleAnalysis/analyzers/{rcmAndLeakageAnalyzers,aiGovernanceAnalyzers,cfoFinancialAnalyzers,clinicalAndProviderAnalyzers,dashboardAndSchedulingAnalyzers,payerAndVendorAnalyzers}.js`

---

## Track 2 — `SurgeryScheduler.jsx`, Core Ops & Surgeon/Claims UI
*Owner: Core UI Specialist*

1. **`src/components/SurgeryScheduler.jsx:93-100`** — update `formatCurrency` (fixes all 39 call sites including Case `2391` Cards view, List view, Month header, CPT picker, billing modal) + line `1280` note string.
2. **Inline currency rounding / bare `.toLocaleString()` / `.toFixed(0)`:**
   - `src/components/CommandCenter.jsx` (`revPerHour`/`marginPerHour` L244-245 + 14 display hits + chart tooltip)
   - `src/components/SurgeonFinancialScorecardView.jsx` (31 hits)
   - `src/components/SurgeonImplantVarianceView.jsx` (22 hits)
   - `src/components/SurgeonIntelligenceView.jsx` (14 hits)
   - `src/components/SurgeonPortal.jsx` (4 hits)
   - `src/components/CptDenialPaymentView.jsx` (8 hits)
   - `src/components/ClaimsModelView.jsx` (6 hits)
   - `src/components/ClaimScrubberWorkbench.jsx:564`
   - `src/components/CPTAgentTestRunner.jsx:201`
   - `src/components/PayerMasterDirectory.jsx:433`
   - `src/components/ArAgingView.jsx` (7 hits)
   - `src/components/AccountingIntegrationView.jsx` (3 hits)
   - `src/components/ModuleOverviewAnalysisView.jsx` (6 hits)
   - `src/components/ReimbursementInspectorModal.jsx:300`
   - `src/components/RevenueOpportunityPriorityView.jsx:430`
3. **Dollar Input Steps (`step="1"` → `step="0.01"`):**
   - `src/components/MedicareRateExplorer.jsx:2918`
   - `src/components/FinancialTestCasesView.jsx:1129`

---

## Track 3 — Report & Financial Local Formatters (18 views)
*Owner: Reports & Finance UI Specialist*

Update local 0-decimal `formatCurrency` / `fmtCurrency` / `formatUsd` helpers (plus 2 `Math.round` data calcs in `SurgeonScorecardReportView.jsx:150-151,185-186` and `CptEconomicsReportView.jsx:143`):
- `BoardPackageReportView.jsx`, `BreakEvenView.jsx`, `BudgetVarianceView.jsx`, `CashForecastView.jsx`, `CptEconomicsReportView.jsx`, `CptEconomicsView.jsx`, `CptIntelligenceView.jsx`, `CustomerSuccessRoiView.jsx`, `DenialArReportView.jsx`, `ManagementPnlView.jsx`, `OrBlockReportView.jsx`, `PayerContractPerformanceView.jsx`, `PayerIntelligenceView.jsx`, `PayerScorecardReportView.jsx`, `RealizedValueCalculationView.jsx`, `RollingForecastView.jsx`, `ScenarioModelingView.jsx`, `SurgeonScorecardReportView.jsx`.

---

## Track 4 — Verification
1. Add regression tests verifying `$1,580.97` renders as `$1,580.97` (not `$1,581`) across `hospitalUtils`, `executiveKpiBreakdowns`, `assistantDomainQueryService`, `assistantOptimizationService`, `liveCaseLogAnalyticsService`, and `SurgeryScheduler` (plus `0` / `.00` behavior matching the user's chosen option).
2. Run ESLint on modified files, affected `node --test` suites, `security_scan.py .` (confirm baseline `176`), and `npm run build`.

# ASCANALYST — Duplicate Functionality Report

## 1. Full Duplicates (3 — Safe to Remove/Redirect)
1. **`ai_agent` (`src/App.jsx:8098`) vs `ai_ops_analyst` (`src/App.jsx:8355`):** Both render `<AIOperationsAnalyst />`. **Action:** Keep `ai_ops_analyst`, redirect/remove `ai_agent`.
2. **`dq_financial_completeness` (`src/App.jsx:7633`, `<DqFinancialCompletenessView />`) vs `financial_completeness` (`src/App.jsx:6622`, `<FinancialCompletenessView />`):** Both measure financial completeness across cases. **Action:** Consolidate into `financial_completeness` + `data_quality_framework`.
3. **`reports` (`src/App.jsx:6489`):** 10-line legacy stub linking to `daily_admin_brief` and `monthly_cfo_report`. **Action:** Route directly to `report_center`.

## 2. Partial Duplicates & Consolidation Map (9 Required Overlap Areas)
| Overlap Pair | Evidence | Shared Engine | Recommendation |
|---|---|---|---|
| **Executive Dashboard vs Enterprise Reporting** | `dashboard` (`App.jsx:4935`), `reporting_architecture` (`ReportingArchitectureView.jsx`), `report_center` (`ReportCenterView.jsx`) | `generateReport` / `liveCaseLogAnalyticsService` | Make `report_center` the single reporting hub; keep `dashboard` for live KPIs; fold `reporting_architecture` into Admin/Governance |
| **Surgeon Intelligence vs Surgeon Performance** | `surgeon_intelligence` (`SurgeonIntelligenceView.jsx`), `surgeons` (`App.jsx:5684`) | `surgeonIntelligenceService` / `SurgeonProfilePage` | Keep both as distinct workflows (operational table vs 5-pillar retention scoring), linked via drilldown |
| **Surgeon Financial Scorecard vs Surgeon Scorecard Report** | `surgeon_financial_scorecard` (`SurgeonFinancialScorecardView.jsx`), `surgeon_scorecard_report` (`SurgeonScorecardReportView.jsx`) | `surgeonFinancialScorecardService` / `PR-13` | Merge formal edition/export into `PR-13` in Report Center; keep live interactive scorecard |
| **OR Utilization vs OR Block Utilization** | `OrUtilizationMetricsView.jsx:60` & `BlockUtilizationMetricsView.jsx:74` | `buildLiveOrAndBlockUtilization` (`540`m active-OR-day) | Keep both (different business questions: Room `540`m capacity vs Surgeon block allocation), remove inline `or` tab duplication |
| **Block Schedule Master vs OR Block Schedule** | `BlockScheduleModelView.jsx` (`or_block_definitions`), `ORBlockSchedule.jsx` (monthly calendar) | `fn_ops_schedule` (`184`) | Keep linked (`onOpenDateCalendar`), present as `Block Rules` vs `Block Calendar` under Surgery & Scheduling |
| **Revenue Leakage vs Underpayment Recovery** | `RevenueLeakageView.jsx:42` & `UnderpaymentDetectionView.jsx:40` + 10 adjacent RCM sub-tabs | `buildLiveRcmViewPayloads` | Consolidate 23 flat RCM sidebar items into 6 business-oriented RCM views with sub-tabs |
| **Financial Completeness vs Data Quality Framework** | `FinancialCompletenessView.jsx`, `DqFinancialCompletenessView.jsx`, `DataQualityFrameworkView.jsx` | `buildLiveDataQualityAudit` | Remove `dq_financial_completeness` duplicate; unify under Data Quality |
| **Scheduling Optimization vs Next Best Case Matcher** | `CaseLogScheduler.jsx`, `CpSatSchedulerView.jsx`, `NextBestCaseView.jsx` | `OptimizationEngine`, `cpSatSchedulerService`, `nextBestCaseService` | Group under `Scheduling Optimization` with tabbed solver modes (Template / CP-SAT / Backfill) |
| **Overview & AI Analysis Pages vs Executive Analytics** | `ModuleOverviewAnalysisView.jsx` (`App.jsx:4897`), `showPerformanceOverview` (`:5687`), `showCancellationsOverview` (`:6223`), `AIAnalystView.jsx`, `BusinessAnalysis.jsx` | `aiAnalystService` / `moduleCatalog.js` | Standardize on `ModuleOverviewAnalysisView` and `AIAnalystView` (`Ask ASCANALYST`) |

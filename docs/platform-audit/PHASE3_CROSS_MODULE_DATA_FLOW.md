# Phase 3 — Cross-Module Data Flow & Drilldown Architecture

**Audit Baseline:** Commit `90b7589`

---

## 1. Authoritative Data Flow Layers

1. **Source Layer (Supabase PostgreSQL + RLS):**
   - Core tables: `facilities`, `surgeries`, `surgeons`, `patients`, `staff`, `or_rooms`, `or_block_definitions`, `claims`, `edi_835_remittances`, `case_implant_usage`, `financial_inputs`, `operational_inputs`, `audit_logs`.
   - Reporting SQL views (Migration 187): `vw_case_financials_base`, `vw_ar_aging_base`, `vw_or_utilization_base`, `vw_surgeon_allocation_base`, `vw_dq_integrity_checks`.
2. **Domain & Aggregation Layer:**
   - `src/utils/financialMetricEngine.js` (pure deterministic formulas & accounting basis rules)
   - `src/services/liveCaseLogAnalyticsService.js` (single aggregation layer transforming `surgeries` + `financial_inputs` + `operational_inputs` into module payloads for 83 components)
   - `src/reporting/generateReport.js` + `src/reporting/data/datasetLoader.js` (166 report templates `PR-01`–`PR-166`)
3. **Presentation & Workspace Layer (`src/App.jsx` + `src/components/*.jsx`):**
   - `src/data/navigationConfig.js` (11 business groups, RBAC `canRoleSeeNavItem`, `TAB_ALIASES`)
   - `src/utils/metricDefinitionRegistry.js` + `src/components/TermTooltip.jsx` (280 plain-English definitions)

---

## 2. Actionable Drill-Down Paths (Target Stage C Wiring)

| KPI / Trigger | Source Workspace | Target Drilldown Workspace & Tab | Context Carried |
|---|---|---|---|
| **Cancelled Cases Count** | Executive Dashboard / Case Mgmt | Surgical Case Management → `Cancellations` | `facilityId`, `dateRange`, `status=Cancelled` |
| **Surgeon Revenue / Margin** | Surgeon Intelligence | Financial Intelligence → `Case Ledger` | `facilityId`, `dateRange`, `surgeonId` |
| **High Implant Cost Variance** | Surgeon Intelligence | Supply & Implant Intelligence → `Case Usage` | `facilityId`, `dateRange`, `surgeonId` |
| **Low Block Utilization** | OR Capacity & Utilization | Block Management → `Block Utilization` / `Releases` | `facilityId`, `dateRange`, `operatingRoomId` |
| **Underpayment Variance ($)** | Payer / Executive Dashboard | Revenue Cycle Management → `Underpayments & Recovery` | `facilityId`, `dateRange`, `payerId` |
| **OR Turnover / Delays** | OR Capacity & Utilization | Scheduling Intelligence → `Turnover Analysis` | `facilityId`, `dateRange`, `operatingRoomId` |
| **Data Quality / Completeness Flags** | Report Center (Data Readiness) | Data Quality & Integration → `Case & Financial Completeness` | `facilityId`, `period`, `exceptionType` |

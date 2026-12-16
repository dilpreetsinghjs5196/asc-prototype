# Phase 3 — Complete Page & Route Inventory

**Audit Baseline:** Branch `audit/platform-ux-optimization`, Commit `90b7589`  
**Source of Truth:** `src/App.jsx`, `src/data/navigationConfig.js`, `src/components/*.jsx`, `src/services/*.js`, `src/utils/financialMetricEngine.js`, `src/services/liveCaseLogAnalyticsService.js`

---

## 1. Verified Codebase Counts (Commit `90b7589`)

| Inventory Dimension | Count | Source / Evidence |
|---|---:|---|
| **`App.jsx` `activeTab` Routes** | **167** | Distinct `activeTab === '...'` branches in `src/App.jsx` (plus `surgeon_management` orphaned header title = **168** identifiers) |
| **Customer-Facing Primary Sidebar Items** | **58** (59 `tabId` entries) | `NAVIGATION_GROUPS` (11 collapsible business groups) in `src/data/navigationConfig.js` |
| **Consolidated `subTabs` in `navigationConfig.js`** | **70** | Secondary tabs nested inside the 58 primary items (`129` total unique nav tabs) |
| **Route Aliases (`TAB_ALIASES`)** | **3** | `ai_agent -> ai_ops_analyst`, `dq_financial_completeness -> financial_completeness`, `reports -> report_center` |
| **Unmapped `App.jsx` Routes (Not Yet in `navigationConfig.js`)** | **36** | Includes `patients`, 6 AI governance views, 2 recommendation views, 4 report views, 14 Phase 18/19 QA & Ops playbooks, 6 legacy/utility tabs (`financial`, `cpt`, `supply`, `data`, `help`, `profile`, `surgeon_management`), `calculation_versioning`, `board_reporting`, `reporting_architecture`, `variance_validation`, `recovery_cases` |
| **JSX Components (`src/components/*.jsx`)** | **179** | Active UI views, modals, and sub-components |
| **Service Modules (`src/services/*.js`)** | **124** | Domain, integration, AI, and analytics services |
| **Canonical Calculation Engines** | **2** | `src/utils/financialMetricEngine.js` (19 exports) & `src/services/liveCaseLogAnalyticsService.js` (34 exports, used by 83 components) |
| **Components with `MOCK_`/`SEED_`/`SAMPLE_` Constants** | **12** | Isolated fallback/sample constants when live props are absent |
| **Services with `SEED_`/`MOCK_` Constants** | **38** | Seed arrays used as default parameter fallbacks |

---

## 2. Inventory by Business Navigation Group

### Group 1: Executive Command Center (`executive_command_center`)
| Route (`tabId`) | Primary / SubTab | Component | Primary Service / Engine | Intended User | Data Status | Standalone Needed? |
|---|---|---|---|---|---|---|
| `dashboard` | Primary | `CommandCenter` / Executive Dashboard | `liveCaseLogAnalyticsService`, `financialMetricEngine` | CEO, CFO, Admin | Live + Fallback Banner | Yes (Workspace #1) |
| `business_analysis` | SubTab (`dashboard`) | `BusinessAnalysis` | `liveCaseLogAnalyticsService` | CEO, CFO | Live | Merge as tab in Executive Dashboard |
| `executive_overview` | Primary | `ModuleOverviewAnalysisView` | `moduleCatalog`, `liveCaseLogAnalyticsService` | Admin, CFO | Live | Keep as Executive Overview / Tab |
| `revenue_leakage` | Primary | `RevenueLeakageView` | `buildLiveRcmViewPayloads` | CFO, RCM Lead | Live | Consolidate into RCM / Exec Alerts |
| `next_best_financial_action` | SubTab (`revenue_leakage`) | `NextBestFinancialActionView` | `buildLiveDecisionActions` | CFO, Admin | Live + Seed | Merge into Alerts / AI Intelligence |
| `opportunity_priority` | SubTab (`revenue_leakage`) | `RevenueOpportunityPriorityView` | `buildLiveDecisionActions` | CFO | Live + Seed | Merge into Alerts / AI Intelligence |
| `recoverable_revenue_workqueue` | SubTab (`revenue_leakage`) | `RecoverableRevenueWorkqueueView` | `buildLiveRcmViewPayloads` | Biller, CFO | Live | Merge into RCM Recovery Tab |

### Group 2: Surgery & Scheduling (`surgery_scheduling`)
| Route (`tabId`) | Primary / SubTab | Component | Primary Service / Engine | Intended User | Data Status | Standalone Needed? |
|---|---|---|---|---|---|---|
| `cases` | Primary | `CaseLogScheduler` | `supabase` (`surgeries`), `liveCaseLogAnalyticsService` | Scheduler, Admin | Live | Yes (Workspace #4: Surgical Case Mgmt) |
| `case_master` | SubTab (`cases`) | `CaseMasterView` | `supabase` (`surgeries`) | Scheduler, Biller | Live | Merge as tab in Surgical Case Mgmt |
| `case_cpt_codes` | SubTab (`cases`) | `CaseCptCodesView` | `supabase` | Coder, Biller | Live | Merge as tab in Surgical Case Mgmt |
| `or_schedule` | Primary | `SurgeryScheduler` | `supabase` (`surgeries`), `liveCaseLogAnalyticsService` | Scheduler, Charge Nurse | Live | Keep in Surgical Case Mgmt / Schedule |
| `block_schedule` | Primary | `ORBlockSchedule` | `blockScheduleModelService`, `fn_ops_schedule` | Scheduler, Admin | Live + Seed | Consolidate into Workspace #6 (Block Mgmt) |
| `block_schedule_master` | SubTab (`block_schedule`) | `BlockScheduleModelView` | `blockScheduleModelService` | Admin | Live + Seed | Merge as tab in Block Mgmt |
| `scheduling_optimization` | Primary | `CaseLogScheduler` / Optimizer | `OptimizationEngine` | Scheduler | Live | Yes (Workspace #7: Scheduling Intelligence) |
| `cp_sat_optimizer` | SubTab | `CpSatSchedulerView` | `cpSatSchedulerService`, `buildLiveCpSatInputs` | Scheduler | Live + Seed | Merge as tab in Scheduling Intelligence |
| `next_best_case` | SubTab | `NextBestCaseView` | `nextBestCaseService` | Scheduler | Live + Seed | Merge as tab in Scheduling Intelligence |
| `cancellations` | Primary | Cancellations View | `liveCaseLogAnalyticsService` | Scheduler, Admin | Live | Merge as tab in Surgical Case Mgmt |
| `block_releases` | SubTab (`block_utilization`) | `BlockReleaseEventsView` | `blockReleaseEventsService` | Scheduler | Live + Seed | Merge as tab in Block Mgmt |

### Group 3: Surgeons & Workforce (`surgeons_workforce`)
| Route (`tabId`) | Primary / SubTab | Component | Primary Service / Engine | Intended User | Data Status | Standalone Needed? |
|---|---|---|---|---|---|---|
| `surgeons` | Primary | `SurgeonManagement` / `SurgeonProfilePage` | `supabase`, `liveCaseLogAnalyticsService` | Admin, Medical Director | Live | Merge into Workspace #2 (Surgeon Intelligence) |
| `surgeon_intelligence` | Primary | `SurgeonIntelligenceView` | `surgeonIntelligenceService` | CEO, Admin | Live + Seed | Yes (Workspace #2: Surgeon Intelligence) |
| `surgeon_financial_scorecard` | Primary | `SurgeonFinancialScorecardView` | `surgeonFinancialScorecardService` | CFO, Surgeon | Live | Merge as tab in Surgeon Intelligence |
| `surgeon_implant_variance` | Primary | `SurgeonImplantVarianceView` | `surgeonImplantVarianceService` | Materials Mgr, CFO | Live | Merge as tab in Surgeon Intelligence |
| `staff` | Primary | `StaffManagement` | `supabase` (`staff`) | Clinical Manager | Live | Yes (Workspace #3: Clinical Workforce) |
| `room_staffing_windows` | SubTab (`staff`) | `RoomStaffingWindowsView` | `roomStaffingWindowsService` | Clinical Manager | Live | Merge as tab in Clinical Workforce |

### Group 4: OR Operations (`or_operations`)
| Route (`tabId`) | Primary / SubTab | Component | Primary Service / Engine | Intended User | Data Status | Standalone Needed? |
|---|---|---|---|---|---|---|
| `operating_rooms` | Primary | `OperatingRoomModelView` | `operatingRoomModelService` | Admin, Charge Nurse | Live + Seed | Merge as tab in Workspace #5 (OR Capacity) |
| `or_utilization` | Primary | `OrUtilizationMetricsView` | `buildLiveOrAndBlockUtilization` (`540m` rule) | Admin, COO | Live + Seed | Yes (Workspace #5: OR Capacity & Utilization) |
| `block_utilization` | Primary | `BlockUtilizationMetricsView` | `buildLiveOrAndBlockUtilization` | Admin, Scheduler | Live + Seed | Yes (Workspace #6: Block Mgmt) |
| `turnover_metrics` | Primary | `TurnoverMetricsView` | `turnoverMetricsService` | Charge Nurse, Admin | Live | Merge as tab in Scheduling / OR Capacity |
| `booking_accuracy` | SubTab (`turnover_metrics`) | `BookingAccuracyView` | `bookingAccuracyService` | Scheduler | Live + Seed | Merge as tab in Scheduling Intelligence |
| `duration_prediction` | Primary | `DurationPredictionView` | `durationPredictionService` | Scheduler | Live + Seed | Merge as tab in Scheduling Intelligence |
| `recoverable_capacity` | Primary | `RecoverableCapacityView` | `recoverableCapacityService` | Admin, Scheduler | Live | Merge as tab in OR Capacity & Utilization |

### Groups 5–11 & Unmapped Routes Summary
- **Financial Intelligence (Group 5):** `management_pnl`, `case_financial_ledger`, `case_cost_model`, `cpt_intelligence`, `cpt_economics`, `contribution_margin`, `contribution_per_or_hour`, `ot_costs`, `financial_inputs`, `budget_variance`, `rolling_forecast`, `cash_forecast`, `break_even`, `scenario_modeling` → Consolidate into **Workspace #8 (Financial Intelligence)** and **Workspace #11 (CPT Intelligence)**.
- **Revenue Cycle Management (Group 6):** `claims_model`, `edi_837_ingestion`, `edi_835_remittance`, `payment_adjustments`, `denials_model`, `appeals_workflow`, `carc_rarc_model`, `ar_aging`, `patient_balances`, `patient_ar_recovery`, `claim_scrubber`, `unbilled_cases`, `missing_charges`, `missing_secondary_payment`, `underpayment_detection`, `payer_underpayment_patterns`, `payment_variance_validation`, `payer_intelligence`, `payer_contract_performance`, `payer_master`, `medicare_rates` → Consolidate into **Workspace #9 (Revenue Cycle Management)** and **Workspace #10 (Payer Intelligence)**.
- **Contracts & Procurement (Group 7):** `implant_taxonomy`, `implant_vendors`, `implant_skus`, `vendor_component_mappings`, `facility_vendor_contracts`, `facility_implant_pricing`, `surgeon_preference_cards`, `vendor_invoice_import`, `vendor_cost_comparison`, `case_implant_usage`, `implant_carveout`, `cpt_implant_matrix` → Consolidate into **Workspace #12 (Supply & Implant Intelligence)**.
- **AI Intelligence (Group 8):** `ai_analyst`, `ai_ops_analyst`, `ai_tool_gateway`, `ai_benchmark_evaluation`, `recommendation_priority`, `recommendation_approval`, `decision_ledger`, `realized_value`, `roi_value_report` + 8 unmapped AI governance views → Embed contextual AI tabs inside domain workspaces; keep **Ask ASCANALYST** (`ai_analyst`) as central AI command center.
- **Reports (Group 9):** `report_center` (166 templates `PR-01`–`PR-166`), `daily_admin_brief`, `weekly_revenue_leakage_report`, `monthly_cfo_report`, `surgeon_scorecard_report`, `board_package_report` + 4 unmapped report views → Consolidate under **Workspace #14 (Report Center)**.
- **Data & Integrations (Group 10):** `sis_integration`, `hst_integration`, `clearinghouse_integration`, `accounting_integration`, `payroll_integration`, `inventory_integration`, `excel_csv_import`, `import_validation`, `upload_code_files`, `data_quality_framework`, `case_completeness`, `financial_completeness`, `import_exception_queue`, `duplicate_matching_rules`, `source_provenance`, `integration_framework` → Consolidate into **Workspace #13 (Data Quality & Integration)**.
- **Administration (Group 11):** `facility_financial_settings`, `facilities`, `operational_inputs`, `settings`, `users`, `roles`, `audit_logs`, `qa_plan` (+ 13 unmapped QA/Ops playbooks) → Consolidate into **Workspace #15 (Administration)**.

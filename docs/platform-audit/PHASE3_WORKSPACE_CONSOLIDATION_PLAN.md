# Phase 3 — Workspace Consolidation Plan (Stage B Proposal)

**Status:** Proposed for Management Approval (Stage B)  
**Baseline:** `90b7589` (`58` primary sidebar items, `70` subTabs, `36` unmapped routes = `167` routes)  
**Target:** Preserve the **11-group business-oriented sidebar** from Phase 2 while consolidating **167 scattered routes** into **15 interconnected Business Workspaces** with shared filter context, zero lost functionality, and 100% backward-compatible `TAB_ALIASES`.

---

## 1. Proposed 15 Business Workspaces

| # | Workspace | Nav Group | Consolidated Routes (Tabs Inside Workspace) | Primary User |
|---:|---|---|---|---|
| **1** | **Executive Dashboard** | Executive Command Center | `dashboard` (Overview), `business_analysis` (Trends), `executive_overview` (Platform Health), `next_best_financial_action` / `opportunity_priority` (Alerts & Actions) | CEO, CFO, Admin |
| **2** | **Surgeon Intelligence** | Surgeons & Workforce | `surgeon_intelligence` (Overview & Retention), `surgeons` (Profile & Directory), `surgeon_financial_scorecard` (Financial Performance), `surgeon_implant_variance` (Implant & Supply Variance), `surgeon_preference_cards` (Preference Cards), `surgeon_scorecard_report` (Formal Scorecard) | Admin, CFO, Surgeon |
| **3** | **Clinical Workforce** | Surgeons & Workforce | `staff` (Directory & Credentials), `room_staffing_windows` (Staffing Windows & Coverage) | Clinical Manager, Charge Nurse |
| **4** | **Surgical Case Management** | Surgery & Scheduling | `cases` (Case Log), `or_schedule` (OR Schedule), `case_master` (Case Lifecycle), `case_cpt_codes` (CPT Coding), `cancellations` (Cancellations & Reasons) | Scheduler, Coder, Admin |
| **5** | **OR Capacity & Utilization** | OR Operations | `or_utilization` (Utilization & 540m Rule), `operating_rooms` (Room Config), `recoverable_capacity` (Idle & Recoverable Capacity), `or_block_report` (Utilization Brief) | Admin, COO, Charge Nurse |
| **6** | **Block Management** | Surgery & Scheduling / OR Ops | `block_utilization` (Block Utilization), `block_schedule` (Block Calendar), `block_schedule_master` (Block Rules), `block_releases` (Releases & Open Pool) | Scheduler, Admin |
| **7** | **Scheduling Intelligence** | Surgery & Scheduling / OR Ops | `scheduling_optimization` (Overview & Optimizer), `cp_sat_optimizer` (CP-SAT Solver), `next_best_case` (Backfill Matcher), `duration_prediction` (P50–P90 Predictions), `booking_accuracy` (Booking Accuracy), `turnover_metrics` (Turnover & Delays) | Scheduler, OR Director |
| **8** | **Financial Intelligence** | Financial Intelligence | `management_pnl` (P&L Overview), `case_financial_ledger` (Case Ledger), `case_cost_model` (Cost Model), `contribution_margin` (Contribution Margin), `contribution_per_or_hour` (Margin / OR Hr), `budget_variance` (Budget vs Actual), `rolling_forecast` (Forecast), `cash_forecast` (13-Wk Cash), `break_even` (Break-Even), `scenario_modeling` (Scenarios), `financial_inputs` (Approved Inputs), `ot_costs` (Cost Settings) | CFO, Finance, Admin |
| **9** | **Revenue Cycle Management** | Revenue Cycle Management | `claims_model` (Claims & Scrubber: `claim_scrubber`, `unbilled_cases`, `missing_charges`), `edi_835_remittance` (EDI 837/835 & `payment_adjustments`), `denials_model` (Denials, `appeals_workflow`, `carc_rarc_model`), `ar_aging` (AR Aging, `patient_balances`, `patient_ar_recovery`), `revenue_leakage` (Leakage, `underpayment_detection`, `missing_secondary_payment`, `recoverable_revenue_workqueue`, `recovery_cases`, `payment_variance_validation`) | Biller, Coder, CFO |
| **10** | **Payer Intelligence** | Revenue Cycle Management | `payer_intelligence` (Scorecard & Mix), `payer_contract_performance` (Contract Performance & `payer_underpayment_patterns`), `payer_master` (Payer Directory), `medicare_rates` (Medicare Base Rates), `payer_scorecard_report` (Formal Payer Report) | CFO, Managed Care, Biller |
| **11** | **CPT Intelligence** | Financial Intelligence | `cpt_intelligence` (Volume & Mix), `cpt_economics` (CPT Economics), `cpt_denial_payment` (Denial & Payment), `cpt_economics_report` (Formal CPT Report) | CFO, Coder, Admin |
| **12** | **Supply & Implant Intelligence** | Contracts & Procurement | `case_implant_usage` (Case Usage & `implant_carveout`), `vendor_cost_comparison` (Cost Comparison & `facility_implant_pricing`), `implant_vendors` (Vendors, `facility_vendor_contracts`, `vendor_invoice_import`), `implant_skus` (SKUs, `implant_taxonomy`, `vendor_component_mappings`, `cpt_implant_matrix`) | Materials Mgr, CFO |
| **13** | **Data Quality & Integration** | Data & Integrations | `data_quality_framework` (DQI Overview), `case_completeness` (Case & `financial_completeness`), `import_exception_queue` (Exceptions & `duplicate_matching_rules`), `source_provenance` (Provenance), `sis_integration` (SIS/HST: `hst_integration`), `clearinghouse_integration` (Clearinghouse/GL/Payroll/Inventory), `excel_csv_import` (Imports, `import_validation`, `upload_code_files`), `integration_framework` (Health) | IT, Admin, Data Steward |
| **14** | **Report Center** | Reports | `report_center` (166 Templates + Data Readiness Center), `daily_admin_brief`, `weekly_revenue_leakage_report`, `monthly_cfo_report`, `board_package_report`, `denial_ar_report`, `board_reporting` | All Authorized Roles |
| **15** | **Administration** | Administration | `facility_financial_settings`, `facilities`, `operational_inputs`, `settings`, `users`, `roles`, `audit_logs`, `qa_plan` (+ QA/Ops playbooks & AI Governance tabs) | Super Admin, Facility Admin |

---

## 2. Impact Summary (Before vs. After Approval)
- **Top-level Customer Sidebar Items:** Reduced from **58** primary items → **15–22** clear business workspace entries inside the **11** existing collapsible groups.
- **Unmapped `App.jsx` Routes:** Reduced from **36** → **0** (every route mapped to a workspace tab or explicit alias).
- **Zero Lost Functionality:** Every existing component remains reachable via its workspace tab and legacy deep-link `TAB_ALIASES`.

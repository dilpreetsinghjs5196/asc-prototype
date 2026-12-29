# Enterprise Navigation & Route Matrix

> Generated directly from live `src/App.jsx` (170 route IDs), `src/data/navigationConfig.js` (9 groups: 8 customer-facing business areas + restricted Platform Administration), and 15 consolidated workspaces.

## Business Areas Summary

| # | Group ID | Business Area | Primary Items | Allowed Roles |
|---|---|---|---:|---|
| 1 | `executive_overview` | **Executive Overview** | 7 | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| 2 | `surgical_operations` | **Surgical Operations** | 11 | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| 3 | `surgeons_workforce` | **Surgeons & Workforce** | 5 | super_admin, org_admin, facility_admin, cfo, clinical_manager, surgeon |
| 4 | `financial_intelligence` | **Financial Intelligence** | 6 | super_admin, org_admin, facility_admin, cfo |
| 5 | `billing_collections` | **Billing & Collections** | 6 | super_admin, org_admin, facility_admin, cfo, biller, coder |
| 6 | `contracts_supplies` | **Contracts & Supplies** | 5 | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| 7 | `reports_analytics` | **Reports & Analytics** | 7 | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| 8 | `data_settings` | **Data & Settings** | 8 | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| 9 | `platform_administration` | **Platform Administration** | 5 | super_admin |

## Complete Route Matrix (170 Routes)

| Route ID | Page Label | Business Area | Consolidated Workspace | Route Type | Permitted Roles |
|---|---|---|---|---|---|
| `accounting_integration` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `ai_agent` | Ask ASCANALYST | Executive Overview | Administration & AI Governance | Alias → `ai_ops_analyst` | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler |
| `ai_analyst` | Ask ASCANALYST | Executive Overview | Administration & AI Governance | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler |
| `ai_benchmark_evaluation` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `ai_evidence_citations` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `ai_hallucination_rules` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `ai_human_approval` | AI Governance & Testing | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `ai_ops_analyst` | Ask ASCANALYST | Executive Overview | Administration & AI Governance | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler |
| `ai_permissions` | AI Governance & Testing | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `ai_test_cases` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `ai_tool_definitions` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `ai_tool_gateway` | AI Governance & Testing | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `ai_voice_architecture` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `appeals_workflow` | Denials & Appeals | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `ar_aging` | Accounts Receivable | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `audit_logs` | Security & Audit Logs | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `backup_disaster_recovery` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `block_releases` | Surgeon Block Scheduling | Surgical Operations | Block Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `block_schedule` | Surgery Calendar | Surgical Operations | Block Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `block_utilization` | Surgeon Block Scheduling | Surgical Operations | Block Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `board_package_report` | Quarterly Board Package | Reports & Analytics | Report Center | Canonical | super_admin, org_admin, facility_admin, cfo |
| `board_reporting` | Quarterly Board Package | Reports & Analytics | Report Center | Alias → `board_package_report` | super_admin, org_admin, facility_admin, cfo |
| `booking_accuracy` | Turnover & Delays | Surgical Operations | Scheduling Intelligence | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `break_even` | Scenario Planning | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `budget_variance` | Profit & Loss | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `business_analysis` | Operational Performance | Executive Overview | Executive Dashboard | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler |
| `calculation_versioning` | Financial Settings | Financial Intelligence | Administration & AI Governance | Canonical | super_admin, org_admin, facility_admin, cfo |
| `cancellations` | Cancellations | Surgical Operations | Surgical Case Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `carc_rarc_model` | Denials & Appeals | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `case_completeness_score` | Data Quality & Readiness | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `case_cost_model` | Case Profitability | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `case_implant_usage` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `case_ledger` | Case Profitability | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `caselog_scheduling` | Smart Scheduling | Surgical Operations | Scheduling Intelligence | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `cash_forecast` | Financial Forecasting | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `change_management` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `claim_scrubber` | Claims | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `claims_model` | Claims | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `clearinghouse_integration` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `contribution_margin_engine` | Case Profitability | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `contribution_per_or_hour` | Case Profitability | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `cp_sat_optimizer` | Smart Scheduling | Surgical Operations | Scheduling Intelligence | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `cpt` | Procedure Profitability | Financial Intelligence | CPT Intelligence | Alias → `cpt_economics` | super_admin, org_admin, facility_admin, cfo |
| `cpt_denial_payment` | Procedure Profitability | Financial Intelligence | CPT Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `cpt_economics` | Procedure Profitability | Financial Intelligence | CPT Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `cpt_economics_report` | Complete Report Library | Reports & Analytics | CPT Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `cpt_implant_matrix` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `cpt_intelligence` | Procedure Profitability | Financial Intelligence | CPT Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `cpt_manage` | Reimbursement Rates | Contracts & Supplies | CPT Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `customer_onboarding` | AI Governance & Testing | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `customer_success_roi` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `daily_admin_brief` | Daily Administrator Brief | Reports & Analytics | Report Center | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `dashboard` | Executive Dashboard | Executive Overview | Executive Dashboard | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| `data` | Data Quality & Readiness | Data & Settings | Data Quality & Integration | Alias → `data_quality_framework` | super_admin, org_admin, facility_admin, cfo, biller |
| `data_migration_checklist` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `data_quality_framework` | Data Quality & Readiness | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `decision_ledger` | Ask ASCANALYST | Executive Overview | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler |
| `denial_ar_report` | Complete Report Library | Reports & Analytics | Report Center | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `denial_prioritization` | Denials & Appeals | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `denials_model` | Denials & Appeals | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `dq_financial_completeness` | Data Quality & Readiness | Data & Settings | Data Quality & Integration | Alias → `financial_completeness` | super_admin, org_admin, facility_admin, cfo, biller |
| `duplicate_matching_rules` | Data Quality & Readiness | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `duration_prediction` | Surgery Duration Estimates | Surgical Operations | Scheduling Intelligence | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `edi_835_remittance` | Insurance & Patient Payments | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `edi_837_ingestion` | Claims | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `excel_csv_import` | Import Data | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `facility_configuration` | Facility Configuration | Data & Settings | — | Canonical | super_admin, org_admin, facility_admin, cfo |
| `facility_financial_settings` | Financial Settings | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `facility_implant_pricing` | Purchase Orders & Invoices | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `facility_management` | Multi-Facility Management | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `facility_vendor_contracts` | Vendor Contracts | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `financial` | Profit & Loss | Financial Intelligence | Financial Intelligence | Alias → `management_pnl` | super_admin, org_admin, facility_admin, cfo |
| `financial_completeness` | Data Quality & Readiness | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `financial_dictionary` | Help & Support | Data & Settings | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| `financial_test_cases` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `golden_dataset` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `help` | Help & Support | Data & Settings | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| `hst_integration` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `implant_carveout` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `implant_skus` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `implant_taxonomy` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `implant_vendors` | Vendor Contracts | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `import_exception_queue` | Data Issues | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `import_test_cases` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `import_validation` | Import Data | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `instruction` | Help & Support | Data & Settings | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| `integration_framework` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `inventory_integration` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `management_pnl` | Profit & Loss | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `master_qa_plan` | QA & Release Management | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `medicare_rates` | Reimbursement Rates | Contracts & Supplies | Payer Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `missing_charges` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `missing_secondary` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `monthly_cfo_report` | Executive Monthly Report | Reports & Analytics | Report Center | Canonical | super_admin, org_admin, facility_admin, cfo |
| `next_best_case` | Smart Scheduling | Surgical Operations | Scheduling Intelligence | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `next_best_financial_action` | Management Priorities | Executive Overview | Executive Dashboard | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `opportunity_priority` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `or` | Operating Room Scheduling | Surgical Operations | OR Capacity & Utilization | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `or_block_report` | Complete Report Library | Reports & Analytics | OR Capacity & Utilization | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `or_block_schedule` | Surgery Calendar | Surgical Operations | Surgical Case Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `or_model` | Operating Room Scheduling | Surgical Operations | OR Capacity & Utilization | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `or_utilization` | OR Utilization | Surgical Operations | OR Capacity & Utilization | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `ot_cost_manage` | Financial Settings | Financial Intelligence | OR Capacity & Utilization | Canonical | super_admin, org_admin, facility_admin, cfo |
| `overview` | Financial Overview | Executive Overview | Executive Dashboard | Canonical | super_admin, org_admin, facility_admin, cfo, viewer |
| `patient_ar_recovery` | Accounts Receivable | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `patient_balances` | Accounts Receivable | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `patients` | Patients | Surgical Operations | Surgical Case Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, biller |
| `payer` | Insurance Contracts | Contracts & Supplies | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `payer_contract_performance` | Insurance Contracts | Contracts & Supplies | Payer Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `payer_contract_test_cases` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `payer_intelligence` | Payer Performance | Billing & Collections | Payer Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `payer_master` | Insurance Contracts | Contracts & Supplies | Payer Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `payer_patterns` | Reimbursement Rates | Contracts & Supplies | Payer Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `payer_scorecard_report` | Complete Report Library | Reports & Analytics | Payer Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `payment_adjustments` | Insurance & Patient Payments | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `payroll_integration` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `performance_test_plan` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `profile` | My Profile | Data & Settings | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| `rcm_test_cases` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `realized_value` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `recommendation_approvals` | Ask ASCANALYST | Executive Overview | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler |
| `recommendation_evidence` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `recommendation_outcomes` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `recommendation_priority_model` | Ask ASCANALYST | Executive Overview | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler |
| `reconciliation_engine` | Insurance & Patient Payments | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `recoverable_capacity` | Available OR Capacity | Surgical Operations | OR Capacity & Utilization | Canonical | super_admin, org_admin, facility_admin, scheduler, cfo, clinical_manager |
| `recovery_cases` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `recovery_workqueue` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `release_checklist` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `report_center` | Complete Report Library | Reports & Analytics | Report Center | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `reporting_architecture` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `reports` | Complete Report Library | Reports & Analytics | Report Center | Alias → `report_center` | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller, scheduler, surgeon |
| `revenue_leakage` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `rls_tenant_isolation` | Security & Audit Logs | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `roi_value_report` | AI Governance & Testing | Platform Administration | — | Canonical | super_admin |
| `role_management` | Users & Permissions | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `rolling_forecast` | Financial Forecasting | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `room_staffing` | Operating Room Scheduling | Surgical Operations | Clinical Workforce | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `scenario_modeling` | Scenario Planning | Financial Intelligence | Financial Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo |
| `scheduler` | Surgical Case Logs | Surgical Operations | Surgical Case Management | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager, surgeon |
| `scheduling_optimizer_tests` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `security_test_plan` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `settings` | Facility Configuration | Data & Settings | Administration & AI Governance | Canonical | super_admin, org_admin, facility_admin, cfo |
| `sis_integration` | Connected Systems | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `source_provenance` | Data Source & History | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `staff_manage` | Clinical Workforce | Surgeons & Workforce | Clinical Workforce | Canonical | super_admin, org_admin, facility_admin, clinical_manager |
| `supply` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Alias → `case_implant_usage` | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `support_incident_process` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `surgeon_financial_scorecard` | Surgeon Financial Scorecards | Surgeons & Workforce | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, surgeon |
| `surgeon_implant_variance` | Implant & Supply Variance | Surgeons & Workforce | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, surgeon |
| `surgeon_intelligence` | Surgeon Intelligence | Surgeons & Workforce | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, surgeon |
| `surgeon_management` | Surgeon Directory | Surgeons & Workforce | Surgeon Intelligence | Alias → `surgeons_manage` | super_admin, org_admin, facility_admin, clinical_manager |
| `surgeon_preference_cards` | Implant & Supply Variance | Surgeons & Workforce | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, surgeon |
| `surgeon_scorecard_report` | Surgeon Performance Report | Reports & Analytics | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, surgeon |
| `surgeons` | Surgeon Intelligence | Surgeons & Workforce | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, surgeon |
| `surgeons_manage` | Surgeon Directory | Surgeons & Workforce | Surgeon Intelligence | Canonical | super_admin, org_admin, facility_admin, clinical_manager |
| `targets_governance` | Performance Targets | Executive Overview | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager |
| `turnover_metrics` | Turnover & Delays | Surgical Operations | Scheduling Intelligence | Canonical | super_admin, org_admin, facility_admin, scheduler, clinical_manager |
| `uat_plan` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `unbilled_cases` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `underpayments` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `upload_code_files` | Import Data | Data & Settings | Data Quality & Integration | Canonical | super_admin, org_admin, facility_admin, cfo, biller |
| `user_and_role_setup` | QA & Release Management | Platform Administration | — | Canonical | super_admin |
| `user_management` | Users & Permissions | Platform Administration | Administration & AI Governance | Canonical | super_admin |
| `variance_validation` | Revenue Recovery Worklist | Billing & Collections | Revenue Cycle Management | Canonical | super_admin, org_admin, facility_admin, cfo, biller, coder |
| `vendor_component_mappings` | Vendor Contracts | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `vendor_cost_comparison` | Implants & Surgical Supplies | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `vendor_invoice_import` | Purchase Orders & Invoices | Contracts & Supplies | Supply & Implant Intelligence | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, biller |
| `voice_commands` | Voice Commands | Executive Overview | — | Canonical | super_admin, org_admin, facility_admin, cfo, clinical_manager, scheduler, biller, surgeon, viewer |
| `weekly_revenue_leakage_report` | Revenue Recovery Report | Reports & Analytics | Report Center | Canonical | super_admin, org_admin, facility_admin, cfo, biller |

## Backward-Compatible Route Aliases (22)

| Legacy Alias | Canonical Route ID |
|---|---|
| `ai_agent` | `ai_ops_analyst` |
| `dq_financial_completeness` | `financial_completeness` |
| `reports` | `report_center` |
| `surgeon_management` | `surgeons_manage` |
| `financial` | `management_pnl` |
| `cpt` | `cpt_economics` |
| `supply` | `case_implant_usage` |
| `data` | `data_quality_framework` |
| `board_reporting` | `board_package_report` |
| `case_financial_ledger` | `case_ledger` |
| `block_metrics` | `block_utilization` |
| `cases` | `scheduler` |
| `profitability` | `cpt_economics` |
| `or_util_metrics` | `or_utilization` |
| `financial_reconcile` | `reconciliation_engine` |
| `surgeon_scorecards` | `surgeon_financial_scorecard` |
| `voice_command` | `voice_commands` |
| `assistant_commands` | `voice_commands` |
| `sha_commands` | `voice_commands` |
| `targets_hub` | `targets_governance` |
| `management_targets` | `targets_governance` |
| `clinical_quality_log` | `targets_governance` |

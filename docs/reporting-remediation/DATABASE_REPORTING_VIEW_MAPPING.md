# Database Reporting View Mapping (Phase 1D)

Method: full migration chain applied to real PostgreSQL (PGlite) [I]; each view's dependencies from `information_schema.view_table_usage`, `facility_id` column presence, and view-definition text checks; prod existence via anon HEAD probe [P]; frontend usage via ripgrep over `src/` [S].

## Summary
| Item | Count |
|---|---|
| Views in migration chain | 183 |
| Deployed in production (HEAD 200) | 175 |
| Not deployed (404) | 8: vw_ai_pending_action_queue, vw_ai_permission_compliance_summary, vw_dab_telemetry, vw_excel_csv_import_telemetry, vw_imp_qa_telemetry, vw_payer_patterns_summary, vw_payer_patterns_active, vw_perf_qa_telemetry |
| Referenced by frontend | 5: v_case_labor_cost_summary, v_cpt_codes_compat, v_patients_minimum_necessary, v_surgeon_performance_summary, vw_ftc_telemetry |
| security_invoker after 176 | 183 / 183 |
| Without facility_id (cannot be tenant-filtered by caller) | 3 |

## Findings
- **Grain:** most `vw_*` aggregate per facility/period or per case; none expose server-side pagination parameters — paging must be done by PostgREST `.range()` with deterministic ORDER BY.
- **Date filtering:** client loads all cases then filters in JS. Phase 1 adds server-side `startDate/endDate` + paging to `db.getSurgeries` (`fetchAllPages`), verified with 2,500 synthetic rows (`tests/db/pagination_reconciliation.test.js`, 4/4).
- **Correctness:** views were **not** reconciled against the canonical engine; they must not be wired into reports until each passes reconciliation. Financial views reading `surgeries` without a cancel filter are flagged for repair.
- **Shared datasets:** recommended path — one server-side case-financial dataset (view or RPC implementing the dictionary) consumed by all reports, instead of 179 independent views.

## Per-view table
| View | Domain | Deployed (prod) | Source tables (first 4) | facility_id | Date logic | Cancel logic | Frontend use | Phase 1 decision |
|---|---|---|---|---|---|---|---|---|
| v_case_labor_cost_summary | OR/Block | yes | case_staff_assignments, surgeries | yes | yes | yes | yes | IN USE - keep |
| v_cpt_codes_compat | CPT | yes | anatomical_organs, body_parts, body_systems, clinical_specialties | yes | yes | no | yes | IN USE - keep |
| v_legacy_surgeries_compat | Other | yes | operating_rooms, surgeries, surgery_financial_snapshots | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| v_patients_minimum_necessary | Other | yes | patients | yes | yes | no | yes | IN USE - keep |
| v_surgeon_performance_summary | Surgeon | yes | case_surgeons, surgeons, surgeries | yes | yes | yes | yes | IN USE - keep |
| vw_accounting_integration_telemetry | SIS/Data | yes | accounting_connector_configs, accounting_exception_logs, accounting_journal_batches, accounting_reconciliation_records | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_accounting_period_freeze_status | Other | yes | accounting_period_freezes, financial_calculation_versions | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_active_facility_financial_settings | Financial | yes | facilities, facility_financial_settings, facility_role_wage_rates | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_approval_queue_summary | AI | yes | ai_human_approvals | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_benchmark_suite_telemetry | Reporting/Telemetry | yes | ai_benchmark_runs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_circuit_breaker_health | Financial | yes | ai_tool_circuit_breakers, ai_tool_definitions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_citation_summary | AI | yes | ai_evidence_citations | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_consequential_execution_history | AI | yes | ai_consequential_executions, ai_human_approvals | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_guardrail_health | AI | yes | ai_hallucination_guardrails, ai_hallucination_intercept_logs | no | no | no | no | No tenant key - scope before exposing |
| vw_ai_hallucination_intercept_metrics | AI | yes | ai_hallucination_intercept_logs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_pending_action_queue | AI | NO | ai_action_boundaries, ai_proposed_actions | yes | no | no | no | Not deployed - do not wire |
| vw_ai_permission_compliance_summary | AI | NO | ai_permission_audit_logs | yes | no | no | no | Not deployed - do not wire |
| vw_ai_qa_telemetry | Reporting/Telemetry | yes | ai_qa_configs, ai_safety_proofs, ai_test_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_scenario_simulation_history | AI | yes | ai_scenario_simulations, facilities | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_security_audit_radar | AI | yes | ai_tool_execution_logs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_tool_catalog_summary | AI | yes | ai_tool_schemas | no | no | no | no | No tenant key - scope before exposing |
| vw_ai_tool_gateway_telemetry | Reporting/Telemetry | yes | ai_tool_executions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_tool_usage_summary | AI | yes | ai_tool_execution_logs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_unverified_citations | AI | yes | ai_evidence_citations | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ai_voice_session_telemetry | Reporting/Telemetry | yes | ai_voice_sessions, ai_voice_tool_invocations, ai_voice_transcripts | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_bdr_telemetry | Reporting/Telemetry | yes | bdr_configs, bdr_domain_tracks, bdr_recovery_controls | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_board_package_telemetry | Reporting/Telemetry | yes | board_package_sections, facility_board_packages | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_bpk_telemetry | Reporting/Telemetry | yes | bpk_configs, bpk_packages | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_break_even_telemetry | Financial | yes | break_even_specialty_benchmarks, facility_break_even_models | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_budget_vs_actual_telemetry | Financial | yes | budget_variance_analyses, facility_budgets | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_calculation_version_inventory | Other | yes | accounting_period_freezes, facility_financial_settings, financial_calculation_versions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_case_completeness_telemetry | Reporting/Telemetry | yes | case_completeness_audit_runs, case_completeness_configs, case_completeness_field_gaps, case_completeness_scores | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_case_cost_breakdowns | Financial | yes | case_direct_cost_items | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_case_financial_summaries | Financial | yes | case_financial_ledger_entries | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_case_profitability_matrix | Other | yes | case_contribution_margin_snapshots, surgeons, surgeries | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cash_forecast_telemetry | Financial | yes | cash_forecast_line_items, facility_cash_forecasts | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cer_telemetry | Reporting/Telemetry | yes | cer_configs, cer_report_editions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_chm_telemetry | Reporting/Telemetry | yes | chm_configs, chm_controls | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_claim_line_adjudication | RCM | yes | claim_lines | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_claims_rcm_summary | RCM | yes | claim_lines, claims, payers | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_clearinghouse_integration_telemetry | SIS/Data | yes | clearinghouse_claim_records, clearinghouse_connector_configs, clearinghouse_exception_logs, clearinghouse_transmission_batches | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_contract_renegotiation_pipeline | Payer | yes | payer_contract_performance_metrics | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_cpt_breakeven_and_yield_matrix | Financial | yes | cpt_economics_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cpt_denial_velocity_summary | RCM | yes | cpt_denial_payment_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cpt_economics_summary | CPT | yes | cpt_economics_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cpt_intelligence_summary | CPT | yes | cpt_intelligence_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cpt_margin_friction_radar | Financial | yes | cpt_intelligence_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_cpt_underpayment_leakage_radar | RCM | yes | cpt_denial_payment_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_csr_telemetry | Reporting/Telemetry | yes | csr_configs, csr_controls | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_dab_telemetry | Reporting/Telemetry | NO | dab_action_items, dab_configs, dab_daily_snapshots | yes | yes | no | no | Not deployed - do not wire |
| vw_dar_telemetry | RCM | yes | dar_configs, dar_report_editions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_data_quality_telemetry | SIS/Data | yes | dq_assessment_runs, dq_domain_scores, dq_exception_logs, dq_framework_configs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_decision_ledger_telemetry | Reporting/Telemetry | yes | decision_ledger_entries | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_denial_recovery_priorities_active | RCM | yes | denial_recovery_priorities | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_denial_recovery_priorities_summary | RCM | yes | denial_recovery_priorities | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_dmig_telemetry | Reporting/Telemetry | yes | dmig_checklist_items, dmig_configs, dmig_domain_tracks | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_dmr_telemetry | Reporting/Telemetry | yes | dmr_candidate_pairs, dmr_configs, dmr_golden_records, dmr_match_runs | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_edi_835_batch_summary | Other | yes | edi_835_remittance_batches | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_edi_835_exceptions_queue | Other | yes | edi_835_claim_payments, edi_835_remittance_batches, edi_835_remittance_exceptions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_edi_837_batch_summary | Other | yes | edi_837_ingestion_batches | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_edi_837_exceptions_queue | Other | yes | edi_837_ingestion_batches, edi_837_ingestion_exceptions, edi_837_staged_claims | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_excel_csv_import_telemetry | SIS/Data | NO | excel_import_batches, excel_import_provenance_records | yes | no | no | no | Not deployed - do not wire |
| vw_facility_completeness_scorecard | Reporting/Telemetry | yes | case_financial_completeness | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_facility_implant_savings_opportunities | Implant/Supply | yes | surgeon_implant_variances | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_facility_payer_risk_overview | Payer | yes | payer_intelligence_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_facility_roi_telemetry | Financial | yes | facility_roi_reports, roi_value_line_items | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_fcfg_telemetry | Reporting/Telemetry | yes | fcfg_config_items, fcfg_domain_audits, fcfg_profiles | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_financial_completeness_telemetry | Financial | yes | fin_case_margin_readiness, fin_completeness_configs, fin_completeness_exceptions, fin_period_trust_assessments | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ftc_telemetry | Reporting/Telemetry | yes | ftc_configs, ftc_reconciliation_proofs, ftc_test_cases | yes | no | no | yes | IN USE - keep |
| vw_gds_telemetry | Reporting/Telemetry | yes | gds_configs, gds_expected_assertions, gds_golden_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_hst_integration_telemetry | SIS/Data | yes | hst_case_mappings, hst_charge_items, hst_connector_configs, hst_milestone_events | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_imp_qa_telemetry | Reporting/Telemetry | NO | imp_batch_proofs, imp_qa_configs, imp_test_cases | yes | no | no | no | Not deployed - do not wire |
| vw_implant_carveout_active | Implant/Supply | yes | implant_carveout_discrepancies | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_implant_carveout_summary | Implant/Supply | yes | implant_carveout_discrepancies | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_import_exception_queue_telemetry | SIS/Data | yes | ieq_exception_items, ieq_owner_workloads, ieq_queue_configs, ieq_replay_batches | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_integration_framework_telemetry | SIS/Data | yes | integration_batches, integration_connectors | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_inventory_integration_telemetry | SIS/Data | yes | inventory_case_usage, inventory_connector_configs, inventory_exception_logs, inventory_item_master | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_management_pnl_telemetry | Financial | yes | management_pnl_periods, management_pnl_reconciliations, management_pnl_statement_lines | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_mcr_telemetry | Reporting/Telemetry | yes | mcr_configs, mcr_monthly_editions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_missing_secondary_active | Other | yes | missing_secondary_payments | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_missing_secondary_summary | Other | yes | missing_secondary_payments | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_mqa_telemetry | Reporting/Telemetry | yes | mqa_configs, mqa_qa_domains, mqa_release_blockers, mqa_test_runs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_nbfa_facility_telemetry | Reporting/Telemetry | yes | next_best_financial_actions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_obr_telemetry | Reporting/Telemetry | yes | obr_configs, obr_report_editions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_onb_telemetry | Reporting/Telemetry | yes | onb_blocker_logs, onb_checklist_tasks, onb_configs, onb_milestone_phases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_operating_room_facility_summary | OR/Block | yes | operating_rooms | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_operating_room_yield_summary | OR/Block | yes | case_or_yield_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_operating_rooms_active | OR/Block | yes | operating_room_equipment, operating_room_specialties, operating_rooms | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_opt_qa_telemetry | Reporting/Telemetry | yes | opt_constraint_proofs, opt_qa_configs, opt_test_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_actionable_slots_horizon | OR/Block | yes | operating_rooms, or_recoverable_capacity_slots | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_block_capacity_summary | OR/Block | yes | or_block_definitions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_block_definitions_active | OR/Block | yes | operating_rooms, or_block_definitions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_block_release_kpis | OR/Block | yes | or_block_release_events | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_block_releases_active | OR/Block | yes | operating_rooms, or_block_definitions, or_block_release_events | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_block_utilization_summary | OR/Block | yes | operating_rooms, or_block_definitions, or_block_utilization_period_ledgers | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_block_wastage_leaderboard | OR/Block | yes | or_block_utilization_period_ledgers | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_booking_accuracy_facility_summary | OR/Block | yes | or_case_booking_accuracy_logs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_cp_sat_daily_room_schedules | OR/Block | yes | or_cp_sat_scheduled_cases | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_cp_sat_run_summary | OR/Block | yes | or_cp_sat_optimizer_runs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_duration_models_by_cpt | OR/Block | yes | or_case_duration_prediction_models | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_duration_prediction_accuracy | OR/Block | yes | or_case_duration_predictions_log | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_nbc_backlog_readiness_summary | OR/Block | yes | or_next_best_case_backlog | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_next_best_case_top_rankings | OR/Block | yes | or_next_best_case_backlog, or_next_best_case_ranking_runs, or_next_best_case_recommendations | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_recoverable_capacity_facility_summary | RCM | yes | or_recoverable_capacity_slots | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_surgeon_block_compliance | OR/Block | yes | or_block_definitions, or_surgeon_block_utilization_snapshots | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_surgeon_scheduling_bias | OR/Block | yes | or_surgeon_booking_profiles | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_turnover_delay_attribution | OR/Block | yes | or_turnover_events | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_turnover_facility_summary | OR/Block | yes | or_turnover_events | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_or_utilization_facility_summary | OR/Block | yes | or_utilization_daily_snapshots | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_patient_ar_active | RCM | yes | patient_ar_recovery_cases | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_patient_ar_summary | RCM | yes | patient_ar_recovery_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_payer_completeness_summary | Payer | yes | case_financial_completeness, surgeries | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_payer_contract_performance_summary | Payer | yes | payer_contract_performance_metrics | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_payer_intelligence_summary | Payer | yes | payer_intelligence_metrics | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_payer_patterns_active | Payer | NO | batch_recovery_opportunities, payer_underpayment_patterns | yes | yes | no | no | Not deployed - do not wire |
| vw_payer_patterns_summary | Payer | NO | payer_underpayment_patterns | yes | yes | no | no | Not deployed - do not wire |
| vw_payment_variance_validation_summary | RCM | yes | payment_variances | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_payment_variances_active | RCM | yes | payment_variances | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_payroll_integration_telemetry | SIS/Data | yes | payroll_case_labor_allocations, payroll_connector_configs, payroll_exception_logs, payroll_shift_entries | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_pct_telemetry | Reporting/Telemetry | yes | pct_configs, pct_contract_rule_proofs, pct_test_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_perf_qa_telemetry | Reporting/Telemetry | NO | perf_qa_configs, perf_sla_proofs, perf_test_cases | yes | no | no | no | Not deployed - do not wire |
| vw_psr_telemetry | Reporting/Telemetry | yes | psr_configs, psr_report_editions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_actionable_denial_queue | RCM | yes | claims, patients, payers, rcm_claim_denial_interpretations | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_active_appeals_queue | RCM | yes | claims, patients, payers, rcm_appeal_evidence | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_appeals_settlement_analytics | RCM | yes | claims, payers, rcm_appeals | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_ar_aging_summary | RCM | yes | claims, patients, payers, surgeries | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_ar_payer_class_summary | RCM | yes | vw_rcm_ar_aging_summary | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_carc_frequency_analysis | RCM | yes | rcm_carc_master, rcm_claim_denial_interpretations | no | no | no | no | No tenant key - scope before exposing |
| vw_rcm_cash_posting_summary | Financial | yes | rcm_payment_batches, rcm_payment_transactions | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_denials_aging_and_deadlines | RCM | yes | claims, patients, payers, rcm_denials | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_denials_by_root_cause_kpi | RCM | yes | rcm_denials | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_discrepancy_worklist | RCM | yes | claims, patients, payers, rcm_reconciliation_discrepancies | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_leakage_opportunities_summary | RCM | yes | rcm_leakage_opportunities | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_leakage_surgeon_scorecard | RCM | yes | rcm_leakage_opportunities | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_missing_charges_active | RCM | yes | rcm_missing_charges | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_missing_charges_summary | RCM | yes | rcm_missing_charges | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_patient_balances_aging | RCM | yes | claims, patients, rcm_patient_balances | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_patient_collections_worklist | RCM | yes | rcm_patient_balances | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_qa_telemetry | RCM | yes | rcm_ledger_proofs, rcm_qa_configs, rcm_test_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_reconciliation_summary | RCM | yes | claims, patients, payers, rcm_reconciliation_records | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_unapplied_cash_ledger | Financial | yes | rcm_payment_batches | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_unbilled_aging_summary | RCM | yes | rcm_unbilled_cases | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_unbilled_cases_active | RCM | yes | rcm_unbilled_cases | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_underpayments_active | RCM | yes | rcm_underpayments | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rcm_underpayments_summary | RCM | yes | rcm_underpayments | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_realized_value_telemetry | Reporting/Telemetry | yes | realized_value_calculations | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_recommendation_approval_telemetry | Reporting/Telemetry | yes | recommendation_approvals | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_recommendation_evidence_summary | AI | yes | next_best_financial_actions, recommendation_evidence_items | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_recommendation_outcome_telemetry | Reporting/Telemetry | yes | recommendation_outcomes | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_recommendation_scoring_telemetry | Reporting/Telemetry | yes | recommendation_score_logs, recommendation_scoring_profiles | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_recoverable_revenue_workqueue_active | Financial | yes | recoverable_revenue_work_items, revenue_recovery_workqueues | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_recoverable_revenue_workqueue_metrics | Financial | yes | recoverable_revenue_work_items | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_recovery_cases_active | RCM | yes | recovery_cases, recovery_evidence | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_recovery_cases_summary | RCM | yes | recovery_cases | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_rel_qa_telemetry | Reporting/Telemetry | yes | rel_blocker_logs, rel_checklist_items, rel_gate_domains, rel_qa_configs | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_revenue_opportunities_active | Financial | yes | revenue_opportunity_priority_items | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_revenue_opportunities_summary | Financial | yes | revenue_opportunity_priority_items | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rls_qa_telemetry | Reporting/Telemetry | yes | rls_policy_matrix, rls_qa_configs, rls_test_cases | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rolling_forecast_telemetry | Reporting/Telemetry | yes | facility_rolling_forecasts, rolling_forecast_line_items, rolling_forecast_periods | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_room_staffed_capacity_summary | OR/Block | yes | room_staffing_windows | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_room_staffing_weekly_matrix | OR/Block | yes | operating_rooms, room_staffing_windows | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_rpt_telemetry | Reporting/Telemetry | yes | rpt_access_audit, rpt_configs, rpt_definitions, rpt_executions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_scenario_telemetry | Reporting/Telemetry | yes | facility_scenarios, scenario_specialty_impacts | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_sec_qa_telemetry | Reporting/Telemetry | yes | sec_qa_configs, sec_test_cases, sec_test_suites, sec_vulnerability_findings | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_sis_integration_telemetry | SIS/Data | yes | sis_case_mappings, sis_charge_items, sis_connector_configs, sis_milestone_events | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_specialist_workload_summary | Other | yes | recoverable_revenue_work_items | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_specialty_or_yield_matrix | OR/Block | yes | case_or_yield_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_spr_telemetry | Reporting/Telemetry | yes | spr_audit_chain, spr_configs, spr_ingestion_batches, spr_mapping_versions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_ssr_telemetry | Reporting/Telemetry | yes | ssr_configs, ssr_report_editions | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_sup_telemetry | Reporting/Telemetry | yes | sup_configs, sup_domain_tracks, sup_incident_tickets | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_cpt_profitability_ranking | Surgeon | yes | surgeon_cpt_financial_performance, surgeons | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_documentation_completeness | Surgeon | yes | case_financial_completeness, surgeons, surgeries | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_financial_scorecard_summary | Financial | yes | surgeon_financial_scorecards, surgeons | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_implant_variance_summary | Surgeon | yes | surgeon_implant_variances, surgeons | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_intelligence_active_alerts | Surgeon | yes | surgeon_intelligence_alerts, surgeons | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_intelligence_summary | Surgeon | yes | surgeon_intelligence_profiles, surgeons | yes | yes | yes | no | Candidate - reconcile vs canonical engine first |
| vw_surgeon_or_yield_benchmarks | OR/Block | yes | case_or_yield_metrics, surgeons | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_uat_qa_telemetry | Reporting/Telemetry | yes | uat_defect_logs, uat_persona_tracks, uat_qa_configs, uat_scenarios | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_urs_telemetry | Reporting/Telemetry | yes | urs_configs, urs_domain_tracks, urs_user_assignments | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_vendor_contract_compliance_radar | OR/Block | yes | vendor_product_sku_pricing | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_vendor_cost_variance_summary | OR/Block | yes | vendor_cost_comparison_metrics | yes | no | no | no | Candidate - reconcile vs canonical engine first |
| vw_vendor_invoice_telemetry | OR/Block | yes | vendor_invoice_batches, vendor_invoice_configs, vendor_invoice_exceptions, vendor_invoice_lines | yes | yes | no | no | Candidate - reconcile vs canonical engine first |
| vw_wlr_telemetry | Reporting/Telemetry | yes | wlr_configs, wlr_priority_opportunities, wlr_weekly_editions | yes | yes | no | no | Candidate - reconcile vs canonical engine first |

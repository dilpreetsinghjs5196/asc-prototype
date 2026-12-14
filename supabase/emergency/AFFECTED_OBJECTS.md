# Affected Objects — anonymous access (pre-176 schema as defined in this repository)

Derived by applying migrations 000–175 to a fresh PostgreSQL (PGlite) and querying privileges. **Production may differ** (dashboard-created objects, partial history). Confirm with `verify_anon_exposure.sql` before acting.

## Tables readable by anon through a fail-open / anon policy (29)

| Table | Tenant (facility_id) data | Exposing policies |
|---|---|---|
| `ai_evidence_sources` | no (reference) | p_ai_evidence_sources_all:ALL |
| `ai_hallucination_guardrails` | no (reference) | p_ai_guardrails_all:ALL |
| `ai_unknown_handling_templates` | no (reference) | p_ai_unknown_templates_all:ALL |
| `cpt_billing_rules` | no (reference) | rls_cbr_select:SELECT |
| `cpt_modifier_conflicts` | no (reference) | rls_cmc_select:SELECT |
| `cpt_modifier_master` | no (reference) | rls_cmm_select:SELECT |
| `excel_import_batches` | yes | rls_excel_import_batches_facility:ALL |
| `excel_import_exceptions` | yes | rls_excel_import_exceptions_facility:ALL |
| `excel_import_provenance_records` | yes | rls_excel_import_provenance_facility:ALL |
| `excel_import_staged_rows` | yes | rls_excel_import_staged_rows_facility:ALL |
| `excel_import_templates` | yes | rls_excel_import_templates_facility:ALL |
| `hst_case_mappings` | yes | rls_hst_case_mappings_facility:ALL |
| `hst_charge_items` | yes | rls_hst_charge_items_facility:ALL |
| `hst_connector_configs` | yes | rls_hst_connector_configs_facility:ALL |
| `hst_milestone_events` | yes | rls_hst_milestone_events_facility:ALL |
| `hst_provenance_ledger` | yes | rls_hst_provenance_ledger_facility:ALL |
| `hst_sync_batches` | yes | rls_hst_sync_batches_facility:ALL |
| `implant_product_families` | yes | implant_product_families_select:SELECT; implant_product_families_modify:ALL |
| `implant_product_skus` | yes | implant_product_skus_select:SELECT; implant_product_skus_modify:ALL |
| `implant_sku_distributor_mappings` | yes | implant_sku_distributor_mappings_select:SELECT; implant_sku_distributor_mappings_modify:ALL |
| `implant_vendor_component_mappings` | yes | ivcm_select_policy:SELECT; ivcm_insert_policy:INSERT; ivcm_update_policy:UPDATE; ivcm_delete_policy:DELETE |
| `import_validation_rules` | no (reference) | public_read_validation_rules:SELECT |
| `ncci_ptp_edits` | no (reference) | ncci_ptp_public_read:SELECT |
| `sis_case_mappings` | yes | rls_sis_case_mappings_facility:ALL |
| `sis_charge_items` | yes | rls_sis_charge_items_facility:ALL |
| `sis_connector_configs` | yes | rls_sis_connector_configs_facility:ALL |
| `sis_milestone_events` | yes | rls_sis_milestone_events_facility:ALL |
| `sis_provenance_ledger` | yes | rls_sis_provenance_ledger_facility:ALL |
| `sis_sync_batches` | yes | rls_sis_sync_batches_facility:ALL |

## SECURITY DEFINER functions executable by anon (97)

These bypass RLS when called. All are revoked from anon by `anon_access_containment.sql`.

- `calculate_surgery_financials(p_surgery_id bigint)`
- `calculate_surgery_financials(p_surgery_id bigint, p_freeze boolean)`
- `fn_admin_create_facility(p_name text, p_organization_id uuid, p_license_number text, p_timezone text, p_address text, p_city text, p_state text, p_zip text, p_phone text, p_tax_id text, p_npi text, p_apply_medicare_mppr boolean, p_designated_admin_id uuid, p_settings jsonb)`
- `fn_admin_reassign_user_facility(p_user_id uuid, p_from_facility_id uuid, p_to_facility_id uuid, p_new_role text, p_department text, p_title text)`
- `fn_admin_toggle_user_active(p_membership_id uuid, p_is_active boolean)`
- `fn_admin_update_facility(p_facility_id uuid, p_name text, p_license_number text, p_timezone text, p_address text, p_city text, p_state text, p_zip text, p_phone text, p_tax_id text, p_npi text, p_apply_medicare_mppr boolean, p_designated_admin_id uuid, p_status text, p_is_active boolean, p_settings jsonb)`
- `fn_amend_case_device(p_case_device_id uuid, p_field_name character varying, p_new_value text, p_reason_code character varying, p_justification text, p_actor_id uuid)`
- `fn_apply_claim_edit(p_edit_id uuid, p_user_id uuid)`
- `fn_approve_clean_claim(p_claim_id uuid, p_user_id uuid)`
- `fn_block_approved_contract_version_modification()`
- `fn_calculate_case_medicare_baseline(p_surgery_id bigint)`
- `fn_calculate_case_reimbursement(p_surgery_id bigint)`
- `fn_calculate_commercial_reimbursement(p_case_id text, p_contract_version_id uuid, p_dry_run boolean)`
- `fn_calculate_commercial_reimbursement(p_surgery_id bigint, p_contract_version_id uuid, p_dry_run boolean, p_case_id text)`
- `fn_calculate_expected_reimbursement(p_case_id text, p_contract_version_id uuid, p_dry_run boolean)`
- `fn_calculate_expected_reimbursement(p_surgery_id bigint, p_contract_version_id uuid, p_date_of_service date, p_payer_id uuid, p_dry_run boolean, p_recalculation_reason text, p_patient_copay numeric, p_patient_coinsurance_pct numeric, p_patient_deductible numeric)`
- `fn_calculate_mppr_reimbursement(p_facility_id uuid, p_payer_id uuid, p_dos date, p_lines jsonb, p_persist_snapshot boolean, p_surgery_id bigint)`
- `fn_capture_case_reschedule_event()`
- `fn_capture_case_status_event()`
- `fn_change_mapping_preference_tier(p_mapping_id uuid, p_new_tier character varying, p_rationale text)`
- `fn_commit_cpt_coding_candidate(p_candidate_id uuid, p_review_rationale text, p_override_modifiers text[], p_override_laterality character varying)`
- `fn_commit_cpt_import_batch(p_batch_id uuid)`
- `fn_commit_rate_schedule_version(p_batch_id uuid)`
- `fn_create_contract_amendment(p_parent_contract_id uuid, p_amendment_rationale text)`
- `fn_create_or_update_sku(p_sku_id uuid, p_facility_id uuid, p_vendor_id uuid, p_family_id uuid, p_component_id uuid, p_catalog_number character varying, p_product_name character varying, p_internal_sku character varying, p_description text, p_udi_di character varying, p_hcpcs_c_code character varying, p_secondary_hcpcs_code character varying, p_sterile_packaging character varying, p_laterality character varying, p_material_composition character varying, p_size_dimension character varying, p_duration_classification character varying, p_mri_safety_status character varying, p_latex_free boolean, p_list_price numeric, p_unit_of_measure character varying)`
- `fn_create_or_update_vendor(p_vendor_id uuid, p_facility_id uuid, p_vendor_code character varying, p_legal_name character varying, p_display_name character varying, p_vendor_type character varying, p_specialties text[], p_tax_id_ein character varying, p_duns_number character varying, p_fda_fei character varying, p_business_email character varying, p_business_phone character varying, p_website character varying, p_rep_name character varying, p_rep_email character varying, p_rep_phone character varying, p_notes text)`
- `fn_deactivate_implant_sku(p_sku_id uuid, p_rationale text)`
- `fn_deactivate_implant_vendor(p_vendor_id uuid, p_rationale text)`
- `fn_deactivate_vendor_component_mapping(p_mapping_id uuid, p_rationale text)`
- `fn_delete_or_archive_surgery(p_surgery_id bigint, p_reason text)`
- `fn_enforce_contract_approval_separation()`
- `fn_enforce_single_super_admin()`
- `fn_evaluate_charge_completeness(p_surgery_id bigint, p_user_id uuid)`
- `fn_flag_sku_recall(p_sku_id uuid, p_recall_class character varying, p_recall_date date, p_recall_reason text)`
- `fn_generate_claim_from_encounter(p_surgery_id bigint, p_user_id uuid)`
- `fn_get_financial_metric_definition(p_metric_code character varying)`
- `fn_get_public_tables()`
- `fn_interpret_cms_indicator(p_code character varying, p_dos date, p_payment_system character varying)`
- `fn_override_claim_finding(p_finding_id uuid, p_reason text, p_user_id uuid)`
- `fn_prevent_active_contract_delete()`
- `fn_prevent_audit_log_mutation()`
- `fn_prevent_circular_category_hierarchy()`
- `fn_prevent_facility_relocation()`
- `fn_prevent_facility_relocation_contracts()`
- `fn_protect_super_admin_delete()`
- `fn_reactivate_implant_sku(p_sku_id uuid)`
- `fn_reactivate_implant_vendor(p_vendor_id uuid)`
- `fn_reactivate_vendor_component_mapping(p_mapping_id uuid)`
- `fn_reconcile_case_device_totals(p_surgery_id bigint)`
- `fn_reconcile_device_margin(p_surgery_id bigint)`
- `fn_reject_cpt_coding_candidate(p_candidate_id uuid, p_rejection_reason text)`
- `fn_replace_super_admin(p_current_admin_id uuid, p_new_admin_id uuid, p_confirmation_phrase text)`
- `fn_resolve_asc_procedure_pricing(p_dos date, p_code character varying, p_facility_id uuid, p_payer_id uuid)`
- `fn_resolve_case_preference_card(p_facility_id uuid, p_surgeon_id bigint, p_cpt_code character varying, p_surgery_date date)`
- `fn_resolve_contract_rate(p_contract_version_id uuid, p_cpt_code character varying, p_facility_id uuid, p_date_of_service date, p_modifier_1 character varying, p_modifier_2 character varying)`
- `fn_resolve_cpt_clinical_taxonomy(p_code character varying, p_facility_id uuid)`
- `fn_resolve_cpt_implant_requirements(p_cpt_code character varying, p_facility_id uuid, p_dos date)`
- `fn_resolve_cpt_pricing(p_facility_id uuid, p_cpt_code character varying, p_dos date, p_payer_id uuid)`
- `fn_resolve_device_intensive_offset(p_cpt_code character varying, p_dos date)`
- `fn_resolve_edi_payer_id(p_facility_id uuid, p_payer_id uuid, p_clearinghouse character varying, p_transaction_scope character varying)`
- `fn_resolve_facility_wage_index(p_facility_id uuid, p_dos date)`
- `fn_resolve_medicare_base_rate(p_code character varying, p_facility_id uuid, p_dos date, p_wage_index_override numeric)`
- `fn_resolve_medicare_base_rate(p_dos date, p_cpt_code character varying, p_facility_id uuid, p_wage_index_override numeric)`
- `fn_resolve_mppr_rules(p_facility_id uuid, p_payer_id uuid, p_dos date)`
- `fn_resolve_payer_contract(p_facility_id uuid, p_payer_id uuid, p_plan_id uuid, p_date_of_service date, p_cpt_code character varying)`
- `fn_resolve_sku_price_hierarchy(p_facility_id uuid, p_sku_id uuid, p_surgery_date date)`
- `fn_restrict_active_category_deactivation()`
- `fn_review_facility_vendor_contract(p_contract_id uuid, p_action character varying, p_rationale text)`
- `fn_scrub_claim(p_claim_id uuid, p_user_id uuid)`
- `fn_scrub_claim_lines(p_surgery_id bigint)`
- `fn_search_implant_recalls(p_facility_id uuid, p_sku_id uuid, p_catalog_number character varying, p_lot_number character varying, p_serial_number character varying)`
- `fn_stage_rate_schedule_import(p_batch_id uuid, p_raw_rows jsonb)`
- `fn_sync_facility_designated_admin()`
- `fn_sync_surgery_implants_cost()`
- `fn_update_or_override_cpt_code(p_cpt_id bigint, p_facility_id uuid, p_updates jsonb)`
- `fn_upsert_facility_vendor_contract(p_contract_id uuid, p_facility_id uuid, p_vendor_id uuid, p_contract_number character varying, p_contract_name character varying, p_contract_type character varying, p_effective_from date, p_effective_to date, p_auto_renew boolean, p_renewal_notice_days integer, p_gpo_affiliation character varying, p_payment_terms_days integer, p_prompt_pay_discount_percent numeric, p_prompt_pay_days integer, p_fob_point character varying, p_freight_terms character varying, p_is_consignment boolean, p_consignment_reconciliation_frequency character varying, p_annual_volume_commitment_amount numeric, p_has_rebate_terms boolean, p_rebate_structure_type character varying, p_rebate_percentage numeric, p_notes text)`
- `fn_upsert_vendor_component_mapping(p_mapping_id uuid, p_facility_id uuid, p_vendor_id uuid, p_component_id uuid, p_preference_tier character varying, p_sourcing_model character varying, p_authorized_distributor_id uuid, p_contract_reference_number character varying, p_lead_time_days integer, p_consignment_stock_maintained boolean, p_effective_date date, p_termination_date date, p_clinical_notes text, p_governance_rationale text)`
- `fn_validate_case_child_tenancy()`
- `fn_validate_case_procedures(p_surgery_id bigint)`
- `fn_validate_case_staff_scheduling_conflict(p_facility_id uuid, p_staff_id bigint, p_date date, p_start_time time without time zone, p_duration_minutes integer, p_assigned_role text, p_exclude_surgery_id bigint)`
- `fn_validate_case_status_transition()`
- `fn_validate_contract_eligibility(p_facility_id uuid, p_vendor_id uuid, p_component_id uuid, p_sku_id uuid, p_procedure_date date)`
- `fn_validate_cpt_implant_mapping_integrity()`
- `fn_validate_procedure_line(p_surgery_id bigint, p_cpt_code character varying, p_units integer, p_modifiers text[], p_laterality character varying, p_line_id uuid)`
- `fn_validate_surgeon_scheduling_conflict(p_facility_id uuid, p_surgeon_id bigint, p_operating_room_id uuid, p_date date, p_start_time time without time zone, p_duration_minutes integer, p_exclude_surgery_id bigint)`
- `fn_verify_reimbursement_calculation_integrity(p_calculation_id uuid)`
- `get_auth_user_facilities()`
- `get_auth_user_organizations()`
- `get_auth_user_permissions(p_facility_id uuid)`
- `get_auth_user_role(p_facility_id uuid)`
- `handle_new_facility_user()`
- `has_permission(p_facility_id uuid, p_permission_code text)`
- `is_facility_accessible(p_facility_id uuid)`
- `prevent_facility_relocation()`
- `prevent_self_role_escalation()`
- `protect_last_facility_admin()`
- `user_has_facility_role(p_facility_id uuid, p_roles text[])`

## Notes
- 21 tables hold tenant data (SIS/HST integration staging, Excel import, implant catalog mappings). No table in this list has patient name/MRN/DOB columns by name, but SIS/HST staging payloads may contain PHI in JSON columns — treat as potential PHI exposure until proven otherwise.
- 5 reference tables (CPT/NCCI/validation rules) are SEC-1C-01 (low).
- 3 AI configuration tables allow anon ALL (write) under the pre-176 schema.

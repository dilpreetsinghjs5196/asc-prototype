# Database Schema, Supabase Objects & Data Mapping Audit

**Scope:** `supabase/migrations/` (`001`–`175` + `_down.sql`, `348` files), root SQL setup scripts, [src/lib/supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js), and frontend data-access patterns across `src/`.

---

## 1. Migration Structure & Schema Anomalies

- **File Count:** `175` up-migration scripts plus matching `_down.sql` rollbacks (`171` and `172` lack `_down.sql`).
- **Numbering Defects:**
  - **Duplicate `002` prefix:** `002_clinical_normalization.sql` and `002_rbac_roles_and_permissions.sql`.
  - **Missing `045` prefix:** jumps from `044_expected_reimbursement_engine.sql` directly to `046_financial_data_dictionary.sql`.
  - **Duplicate table DDL:** `033_consolidated_implant_phases_54_to_57.sql` re-runs `CREATE TABLE IF NOT EXISTS` for implant vendor/SKU tables already defined in `029`, `031`, `032`.
- **Standalone Root SQL (Outside `supabase/migrations/`):** `schema_setup.sql` (base 10 tables), `create_agent_tables.sql`, `create_ot_extra_cost_table.sql`, `add_block_templates_column.sql`, `alter_staff_table.sql`, `fix_primary_key_sequences.sql`.
- **Standalone Un-Deployed Sample:** `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/backend/staging.sql` (`sis_staging.connectors`, `sis_staging.batches`, `public.ingest_sis_staging`) is **not** part of `supabase/migrations/`.
- **Aggregate DDL Object Inventory:** **642** `CREATE TABLE` statements, **187** `CREATE [OR REPLACE] VIEW` definitions (`179` `vw_*`, `8` `v_*`), **163** `CREATE [OR REPLACE] FUNCTION` blocks, **110** `CREATE TRIGGER` statements, and **1,431** `ENABLE ROW LEVEL SECURITY` / `CREATE POLICY` blocks.

---

## 2. Domain-by-Domain Table & Usage Mapping

| Domain | Canonical DB Tables (`supabase/migrations/`) | Frontend Usage Status | Exact Gaps & Notes |
|---|---|---|---|
| **Core Tenancies & Settings** | `organizations`, `facilities` (`001`, `008`), `settings` (`schema_setup.sql:7`, `006`) | **Live Active** (`db.getFacilities`, `db.getSettings`) | `settings` has no normalized line-item OpEx / Debt / CapEx budget table read by CFO reports. |
| **RBAC & Audit** | `facility_memberships` (`001`), `permissions`, `roles`, `role_permissions` (`002_rbac`), `audit_logs` (`003`, `004`), `rpt_access_audit` (`138`) | **Hybrid Active** (`rbacService.js`, `db.getAuditLogs`) | No `user_roles` or `profiles` table; `rbacService` falls back to `localStorage` session role if RPC fails; `fn_log_export_audit_event` SQL schema mismatch (`005`). |
| **Cases & Clinical Ops** | `surgeries` (`schema_setup.sql`, `009`, `149`, `151`, `174`, `175`), `surgery_procedures` (`002_clinical`, `010`), `case_milestones` (`009`), `case_events` (`011`), `case_surgeons` (`013`), `case_staff_assignments`, `anesthesia_records` (`015`) | **`surgeries` Active; others mostly unused** | `surgeries` carries legacy columns; `174` & `175` columns pending apply in remote DB (handled via `executeWriteWithColumnFallback` in `supabase.js`); `002_clinical:75` references missing `s.operating_room_name`; `anesthesia_records.adverse_airway_event` unused. |
| **Patients** | `patients` (`schema_setup.sql`, `012`), `patient_external_identifiers` (`012`), `patient_insurance_coverages` (`041`), `v_patients_minimum_necessary` | **`patients` Active** | `App.jsx:1879` fetches full unmasked `patients` table instead of `v_patients_minimum_necessary` when user lacks PHI view permission. |
| **Surgeons & Pref Cards** | `surgeons` (`schema_setup.sql`, `013`), `surgeon_facility_affiliations`, `surgeon_privileges`, `surgeon_time_off`, `surgeon_preference_cards`, `surgeon_preference_card_revisions`, `preference_card_items/procedures/substitutions` (`034`) | **Hybrid + Broken Join** | `preferenceCardService.js:476` queries `surgeon:surgeons(first_name, last_name)` whereas DB columns are `firstname`, `lastname` → **HTTP 400 fallback** to mock arrays! Pref card readiness/reconciliation tabs are 100% seed. |
| **OR Rooms, Staffing & Blocks** | `operating_rooms` (`002_clinical`, `077`), `room_staffing_windows` (`078`), `or_block_schedule` (`schema_setup.sql`), `or_block_definitions` (`079`), `or_block_release_events` (`080`) | **Live Active** | Higher-numbered analytics snapshot tables `081`–`088` (utilization snapshots, booking accuracy logs, turnover events, recoverable slots, CP-SAT tables) are mostly unqueried; frontend recomputes from `surgeries`. |
| **Staff** | `staff` (`schema_setup.sql`), `staff_facility_affiliations`, `staff_credentials`, `staff_shifts`, `staff_time_off` (`015`) | **Live Active** (`staff`, `staff_time_off`) | `PayrollIntegrationView` maps `staff` + `surgeries.actual_labor_cost` client-side; `129_payroll_integration.sql` tables unused. |
| **CPT, CMS ASC & Payers** | `cpt_codes` (`schema_setup.sql`), `v_cpt_codes_compat`, `cms_asc_*` (`018`), `payers`, `payer_fee_schedules` (`002_clinical`), `payer_contracts`, `payer_contract_rate_schedules` (`041`–`044`) | **Live Active** (`cpt_codes`, `payers`, `payer_contracts`) | `044_expected_reimbursement` calculation tables are unused; reimbursement computed client-side or via `fn_calculate_case_reimbursement`. |
| **RCM: Claims & 835** | `claims`, `claim_lines`, `claim_scrub_*` (`024`, `054`), `edi_835_remittance_batches`, `edi_835_claim_payments` (`056`), `rcm_payment_batches/transactions` (`057`), `rcm_patient_balances` (`061`), `055`, `058`–`060`, `062`–`076` | **Split: 5 table groups read/written optionally; 15+ phase tables unused** | `db.updateSurgeryBillingAndPayment` writes to `surgeries` (and syncs `claims`). `055` (837), `058` (CARC), `059` (Denials), `060` (Appeals), `062`–`076` (AR/Underpayments/Carveouts/Recovery) are unused in live mode—frontend derives from `surgeries` & drops write mutations to in-memory/localStorage. |
| **Implants & Vendors** | `case_devices`, `case_device_amendments`, `case_implant_scans` (`023`, `035`), `implant_vendors`, `implant_product_skus`, `facility_vendor_contracts`, `facility_implant_price_schedules`, `implant_supplier_invoices` (`026`–`033`) | **Hybrid with Baseline Fallbacks** | **No tables named `case_implant_usage`, `implants`, or `vendors` exist**; `130_inventory_integration` & `131_vendor_invoice_import` tables are completely unused; `App.jsx` omits props to `VendorCostComparisonView`. |
| **Finance, GL, Forecast & Reports** | `ot_extra_cost` (`schema_setup.sql`), `114`–`121` (`management_pnl_*`, `facility_budgets`, `rolling_forecasts`, `cash_forecasts`, `break_even_models`, `scenarios`), `138`–`147` (`rpt_*`, H1–H9 tables) | **100% Unqueried by Reporting UI** | Zero `supabase.from(...)` calls in any `*ReportService.js` or CFO financial service (`114`–`121`, `138`–`147`). Live mode computes in browser JS using `surgeries` + `localStorage` `facilityOpexConfig`. |
| **SIS Sync & Data Quality** | `122`–`137` (`import_pipeline_*`, `excel_import_*`, `sis_*`, `hst_*`, `dq_*`, `case_completeness_*`, `fin_*`, `ieq_*`, `dmr_*`, `spr_*`), `165_data_migration_checklist` | **100% Unqueried by Frontend** | No `extraction_history` or `extractions` table exists; `125_sis_integration` & `132_data_quality_framework` are unused; Chrome Extractor writes directly to `surgeries` / `or_block_schedule`. |
| **Clinical Outcomes & Investor Accounting** | **NONE** (`adverse_airway_event` boolean on `015:400` only; **zero** complications, SSI, transfer, OAS CAHPS, debt, CapEx, or balance sheet tables) | **N/A (Absent)** | Strictly blocks clinical outcome reports (`I1–I6`, `I8`) and balance-sheet/valuation/DSCR reports (`A30`, `H14–H18`). |

---

## 3. Unused Server-Side Views (`179 vw_*` Views Ignored)

Out of **187** PostgreSQL views defined in `supabase/migrations/`, **only 4** are queried in `src/` (all inside [src/lib/supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js)):
1. `v_patients_minimum_necessary` (`supabase.js:375`)
2. `v_cpt_codes_compat` (`supabase.js:417,1889`)
3. `v_surgeon_performance_summary` (`supabase.js:1005`)
4. `v_case_labor_cost_summary` (`supabase.js:1696`)

**All 179 `vw_*` server-side aggregation views** (e.g., `vw_case_financial_summaries`, `vw_claims_rcm_summary`, `vw_or_utilization_facility_summary`, `vw_surgeon_financial_scorecard_summary`, `vw_mcr_telemetry`, `vw_rpt_telemetry`) are **completely bypassed** by the frontend.

---

## 4. Broken RPCs & Runtime Query Failures Observed

1. **`fn_generate_claim_from_encounter` (`024_claim_scrubbing_rules.sql:280-467`, called at `supabase.js:4218`):** Defaults `primary_payer_id` to `'00000000-0000-0000-0000-000000000001'::uuid`, which does not exist in seeded `payers` (`20000000-...`), triggering live `HTTP 409` foreign-key conflicts on initial dashboard load. Also omits `SET search_path` and `auth.uid()`/facility verification.
2. **`surgeon_preference_card_revisions` Join (`preferenceCardService.js:476`):** Requests `surgeon:surgeons(id, first_name, last_name, specialty)` when the DB columns are `firstname` and `lastname` (`schema_setup.sql:30-31`), causing `HTTP 400` PostgREST errors and fallback to `BASELINE_PREFERENCE_CARDS`.
3. **`fn_calculate_case_reimbursement` (`018_cms_asc_coverage_and_payment.sql:421-501`, called at `supabase.js:2362`):** `SECURITY DEFINER` without `SET search_path` or tenant authorization; fails when invoked in offline/Node environments.
4. **`fn_log_export_audit_event` (`005_security_privacy_hipaa.sql:130-168`, called at `supabase.js:4601`):** `INSERT` lists non-existent `audit_logs` columns (`event_id`, `actor_role`, `user_agent`, `status`, `created_at`), failing at runtime and falling back to `fn_log_manual_audit_event`.
5. **Un-Applied Pending Migrations (`174` & `175`):** Remote Supabase DB requires `174_case_billing_payment_sync.sql` and `175_patient_prepayment_tracking.sql` so normalized billing, remittance, secondary COB, and prepayment fields persist without `executeWriteWithColumnFallback` stripping columns.

---

## 5. Filtering Architecture Gap (Database vs. Client)

- **`db.getSurgeries(facilityId)` (`supabase.js:492-545`)** filters strictly by `facility_id` and accepts **no `startDate`, `endDate`, `status`, `surgeonId`, `payerId`, or `.range()` pagination**, implicitly inheriting PostgREST's 1,000-row response ceiling on growing facilities.
- All time filtering (`Day | Week | Month | Year | All`, `App.jsx:1130`) and entity filtering (surgeon, payer, CPT, OR, status) run **100% client-side in browser memory**.
- At least **13 child components** (`CommandCenter`, `SurgeonFinancialScorecardView`, `SurgeonIntelligenceView`, `SurgeonImplantVarianceView`, `OrUtilizationMetricsView`, `BlockUtilizationMetricsView`, `TurnoverMetricsView`, `BookingAccuracyView`, `DurationPredictionView`, `RecoverableCapacityView`, `NextBestCaseView`, `CaseImplantUsage`, `SurgeonPortal`, `Chatbot`) independently re-call `db.getSurgeries()` and re-aggregate rows in JavaScript rather than sharing a single canonical server-backed store.

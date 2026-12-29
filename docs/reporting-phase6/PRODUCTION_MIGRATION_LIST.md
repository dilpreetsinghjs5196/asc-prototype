# Report Center: Production Migration List

Status: prepared, **nothing applied**. Run `scripts/diagnostics/check_migration_state.sql` (read-only) in the
Supabase SQL editor first, then skip every migration it reports as `APPLIED`. Then run
`scripts/diagnostics/preflight_migration_risk.sql` (read-only) and resolve every `STOP` row.

All files are in `supabase/migrations/`. Apply in this order. Never run a `*_down.sql` file; those undo a migration.

| # | File | Adds | Effect on the live app |
|---|---|---|---|
| 1 | `173_backend_rls_and_function_hardening.sql` | Access-rule fixes | Tightens who can read and write claims and implants |
| 2 | `174_case_billing_payment_sync.sql` | Billing and payment columns on `surgeries` | Adds columns and value checks |
| 3 | `175_patient_prepayment_tracking.sql` | Prepayment columns on `surgeries` | Adds columns and value checks |
| 4 | `176_reporting_security_tenant_hardening.sql` | Per-facility access rules | **Large access change.** Views and shared catalogs now follow `facility_memberships`; users without an active row may lose access. Stops if no active administrator exists |
| 5 | `177_import_pipeline_status_width.sql` | Wider import status column | Minor |
| 6 | `178_export_authorization.sql` | Export permission check | New function only |
| 7 | `179_surgeon_performance_engine_alignment.sql` | Corrected surgeon view | **Surgeon revenue figures can change.** Stops if a facility time zone is invalid |
| 8 | `180_case_payment_posting.sql` | Payment posting functions | Blocks direct writes to the payment ledger |
| 9 | `181_report_center.sql` | Report permissions and history | Required by Report Center |
| 10 | `182_reporting_table_lockdown.sql` | Locks report history tables | Must run after 176 |
| 11 | `183_facility_financial_inputs.sql` | Financial inputs store | New tables |
| 12 | `184_operational_settings_authority.sql` | OR schedule functions, audit | Restricts who can edit OR settings. Needs 183 |
| 13 | `185_report_center_wave1_access.sql` | PR-26 to PR-36 | Report list rows |
| 14 | `186_report_center_wave2_access.sql` | PR-37 to PR-73 | Report list rows |
| 15 | `187_shared_reporting_datasets.sql` | **The 5 missing views** | Needs 047 and 179 |
| 16 | `188_report_center_wave3_access.sql` | PR-74 to PR-124 | Report list rows |
| 17 | `189_report_center_wave4_access.sql` | PR-125 to PR-130 | Report list rows |
| 18 | `190_report_center_wave4b_access.sql` | PR-131 to PR-166 | Report list rows |
| 19 | `191_enterprise_multi_facility_consolidation.sql` | Multi-facility reports | Off by default |
| 20 | `192_report_center_wave6_access.sql` | PR-167 to PR-172 | Report list rows |
| 21 | `193_fix_org_membership_policy_recursion.sql` | Fix for 191 | Must follow 191; without it, reads of the 191 tables fail |
| 22 | `194_enterprise_gate_and_timezone_guard.sql` | Fix for 191; time zone check | Rejects invalid facility time zones on save. Must follow 191 |
| 23 | `195_implant_recall_amendment_lock_fixes.sql` | Fix for 035: implant recall search, corrections, case lock | Locked cases reject direct edits; only admins, CFO and clinical managers can unlock. Needs 176 |

## Not in this list
- `171_remove_extra_surgeons.sql`: not needed for reports. Rewritten: deletes five named placeholder surgeons only if nothing is linked to them, and never changes a case. Copies of the original version are **unsafe**: they cancel every case of any surgeon with a matching last name.
- `172_allow_cancelled_to_scheduled_transition.sql`: 173 redefines the same function.

## Stop conditions
- Any `prereq` row is `MISSING`: stop. Older migrations are absent and this list is not enough.
- Status is `APPLIED` but history says `not recorded`: do not use `supabase db push`; it would try to run it again.
- Do not re-run 179 after 187 (fails: dependent view) or re-run 191 (fails: policy exists).
- If 176 is re-run, re-run 182 and 184 afterwards.

## Before production
Back up, rehearse on staging, and complete the gates in `PRODUCTION_ROLLOUT_PROCEDURE.md`.

## How this was checked
In-memory PostgreSQL (PGlite), synthetic schema: 001-191 applied without errors, the query reported the right state
after each of 171-191, and the chain also applied with 171, 172, 173 and 177 left out. Production may differ.

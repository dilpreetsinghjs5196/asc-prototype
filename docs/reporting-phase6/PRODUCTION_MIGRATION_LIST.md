# Report Center: Production Migration List

Status: prepared, **nothing applied**. Run `scripts/diagnostics/check_migration_state.sql` (read-only) in the
Supabase SQL editor first, then skip every migration it reports as `APPLIED`.

All files are in `supabase/migrations/`. Apply in this order. Never run a `*_down.sql` file; those undo a migration.

| # | File | Adds | Effect on the live app |
|---|---|---|---|
| 1 | `173_backend_rls_and_function_hardening.sql` | Access-rule fixes | Tightens who can read and write claims and implants |
| 2 | `174_case_billing_payment_sync.sql` | Billing and payment columns on `surgeries` | Adds columns and value checks |
| 3 | `175_patient_prepayment_tracking.sql` | Prepayment columns on `surgeries` | Adds columns and value checks |
| 4 | `176_reporting_security_tenant_hardening.sql` | Per-facility access rules | **Large access change.** Users without an active `facility_memberships` row may lose access |
| 5 | `177_import_pipeline_status_width.sql` | Wider import status column | Minor |
| 6 | `178_export_authorization.sql` | Export permission check | New function only |
| 7 | `179_surgeon_performance_engine_alignment.sql` | Corrected surgeon view | **Surgeon revenue figures can change** |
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

## Not in this list
- `171_remove_extra_surgeons.sql`: **deletes every surgeon whose name matches Arguelles, Baccaro, Backstrand, Gardner or Lieberman, and cancels all their cases.** Not needed for reports.
- `172_allow_cancelled_to_scheduled_transition.sql`: 173 redefines the same function.

## Stop conditions
- Any `prereq` row is `MISSING`: stop. Older migrations are absent and this list is not enough.
- Status is `APPLIED` but history says `not recorded`: do not use `supabase db push`; it would try to run it again.
- Do not re-run 179 after 187 (fails: dependent view) or re-run 191 (fails: policy exists).
- If 176 is re-run, re-run 182 and 184 afterwards.

## Before production
Back up, rehearse on staging, and complete the gates in `PRODUCTION_ROLLOUT_PROCEDURE.md`.

## Document mismatch to fix
`PRODUCTION_SECURITY_CONTAINMENT_RELEASE.md` names `177_reconcile_033_123.sql`,
`178_phi_export_minimum_necessary.sql` and `179_reporting_views_security_invoker.sql`. Those files do not exist
in this repository. The table above uses the real file names.

## How this was checked
In-memory PostgreSQL (PGlite), synthetic schema: 001-191 applied without errors, the query reported the right state
after each of 171-191, and the chain also applied with 171, 172, 173 and 177 left out. Production may differ.

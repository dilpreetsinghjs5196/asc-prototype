# Staging Validation Checklist (must pass before any production enablement)

Nothing below has been run. Docker and the Supabase CLI were not available locally; no browser automation was run.

## Database
- [ ] Apply migrations 001–181 to a fresh staging project; confirm 181 applies after 178/176/138 and that `181_report_center_down.sql` rolls back cleanly.
- [ ] `rpt_report_access` has 25 rows matching `REPORT_REGISTRY.json`.
- [ ] As each role (viewer, scheduler, biller, billing_rcm, finance, cfo, facility_admin, org_admin, super_admin), call `fn_authorize_report` for PR-01, PR-03, PR-19, PR-25 with and without PHI; compare with REPORT_ACCESS_CONTROL.md.
- [ ] Anonymous key: all 181 functions return permission denied.
- [ ] Cross-facility: a member of facility A cannot authorize, record or list runs for facility B.
- [ ] Harden or replace the GUC-based RLS policies from migration 138 (pre-existing risk).

## Application
- [ ] Build with `VITE_ENABLE_REPORT_CENTER=true` on staging only; confirm production build hides it.
- [ ] Generate each of the 25 reports in Chrome, Edge, Safari; download PDF/XLSX/CSV; open in Acrobat, Excel (Windows + Mac), Google Sheets; check totals against the preview.
- [ ] Print dialog: Letter and A4, headers/footers, page breaks.
- [ ] History row appears after each export; SHA-256 of the downloaded file equals the recorded value.
- [ ] Deny paths show readable messages (no membership, role, PHI disabled, audit failure).
- [ ] With `VITE_ENABLE_PHI_EXPORTS=false`, PR-03 exports never contain case_id / patient columns.

## Data
- [ ] Reconcile PR-02 and PR-19 against the facility's accounting close for one real month (staging copy, authorized personnel only).
- [ ] Confirm OpEx, budget, block schedule and forecast assumptions are entered by finance — not defaults.
- [ ] Move report inputs from browser storage to an audited server table before production.

## Dependencies
- [ ] Decide on exceljs → unzipper advisory (write-only use) and the dompurify advisory from `npm audit`.

## Approvals
- [ ] Security review of migration 181 and reportService.
- [ ] Finance sign-off of methodology per PRIORITY_REPORT_TEMPLATES.md.
- [ ] Separate written authorization to merge, deploy and enable.

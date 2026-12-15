# Reporting Security Verification (Phase 3)

Date: 2026-12-14. All results are from automated tests on PGlite and Node. **Staging and production were not accessed.**

| Control | Mechanism | Verified by |
|---|---|---|
| Facility isolation for report data | RLS 176 (`fn_rls_can_read/write/admin_facility`) | `tests/db/rls_isolation.test.js` (19) |
| Report access by role level | `fn_report_role_levels`, `fn_authorize_report` (181); client map equals server map | `reportAccess.test.js`, DB 181 tests |
| Export authorization and PHI gate | migration 178 + 181 decision + deployment flag (all three) | `reportService.test.js` |
| Audit before any file is released; fail closed | `reportService.exportReport` | `reportService.test.js`, `reportCenterWorkflow.test.js` |
| Report history and audit tables locked | 182 | `reporting_lockdown_182.test.js` (6) |
| Financial inputs: role split, no self-approval, no client DML, anon nothing | 183 + 184 | `financial_inputs_183.test.js` (9), `operational_settings_184.test.js` (6) |
| OR schedule tables: legacy any-member policy removed, anon revoked, writes limited to operations roles, audited | 184 | `operational_settings_184.test.js` |
| Viewers see operational inputs, not financial ones | `fn_fin_input_can_read_key` | `operational_settings_184.test.js` |
| No browser-stored figures used by reports | Report Center reads DB config only | code review + `financialInputs.test.js` ("never stale browser values") |
| No external services contacted by Report Center code | static scan | `reportAccess.test.js` |
| Report Center disabled in production unless enabled | env flag | `reportAccess.test.js` |
| Spreadsheet injection neutralised | CSV prefixing, XLSX text cells | `exporters.test.js`, CSV audit (0 unsafe cells) |
| Favorites / filters cannot grant access | access decided by role + server | `reportCenterWorkflow.test.js` |

## Security defects fixed in Phase 3

1. **Operating rooms writable by any facility member** (077 legacy `FOR ALL` policy), including viewers and billers. Fixed in 184.
2. **anon held all privileges** on the six OR schedule tables. Revoked in 184.
3. **Schedule changes were not audited.** 184 adds `ops_schedule_audit`.
4. Critical / high dependency advisories (see DEPENDENCY_SECURITY_REVIEW.md).

## Not verified

Real Supabase Auth JWTs, PostgREST behaviour, network-level controls, staging RLS on real data, browser behaviour. These require the staging run in STAGING_SETUP_AND_VALIDATION.md. The emergency containment script was **not executed**.

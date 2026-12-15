# Report Access Control

## Layers (server is authoritative)
1. **`fn_authorize_report(facility, report_id, include_phi)`** — migration 181, SECURITY DEFINER. Caller must be an authenticated member of the facility (`facility_memberships`); role must hold the report's access level (`rpt_report_access`). Reasons: `NOT_AUTHENTICATED`, `NOT_A_MEMBER`/`NO_MEMBERSHIP` (from 178), `UNKNOWN_REPORT`, `ROLE_NOT_PERMITTED`.
2. **PHI** — delegated to `fn_authorize_export` (migration 178, unchanged): only super_admin, org_admin, facility_admin, billing_rcm, biller. Requires also the deployment flag `VITE_ENABLE_PHI_EXPORTS` and an explicit user request. Aggregate reports never request PHI.
3. **CSV** — additionally passes through `secureCsvExport` and its own 178 check.
4. **Recording** — `fn_record_report_run` re-authorizes before writing history; denied attempts are written to `rpt_access_audit` as `ACCESS_DENIED`.
5. **UI** — `canRoleAccess` mirrors the server map only to dim/hide; a test asserts the client map equals the SQL map.

## Role × access level
| Role | OPERATIONAL | FINANCIAL | EXECUTIVE |
|---|---|---|---|
| super_admin, org_admin, facility_admin, cfo | ✔ | ✔ | ✔ |
| finance, billing_rcm, biller | ✔ | ✔ | |
| all other roles | ✔ | | |

## Grants
New functions: `EXECUTE` to `authenticated`, `service_role`; revoked from `PUBLIC`, `anon` (tested). `rpt_report_access`: RLS on, read-only for authenticated.

## Known pre-existing risk (not introduced here)
Migration 138 `rpt_*` RLS policies use the GUC `app.current_facility_id`, which a client can set. Phase 2 does not rely on them: all reads/writes go through SECURITY DEFINER functions that check membership. Hardening the 138 policies is listed in the staging checklist.

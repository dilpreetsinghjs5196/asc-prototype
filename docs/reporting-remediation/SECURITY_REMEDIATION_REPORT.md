# Security Remediation Report (Phase 1A)

**Status: implemented and integration-tested locally [I]. NOT deployed.** Production deployment requires separate approval (see PRODUCTION_DEPLOYMENT_CHECKLIST.md).

## Server-side boundary: migration 176 (additive, reversible)
File: `supabase/migrations/176_reporting_security_tenant_hardening.sql` (+ `_down.sql`). No historical migration edited.

1. **Backup** every policy it changes/drops into `public.security_policy_backup_176` (RLS on, privileges revoked) — enables exact rollback.
2. **Membership helpers** (SECURITY DEFINER, `search_path=public`): `fn_rls_can_read_facility`, `fn_rls_can_write_facility` (excludes viewer/read_only), `fn_rls_can_admin_facility` (super_admin, org_admin, facility_admin, cfo), `fn_rls_is_any_facility_admin`. Authorization comes from `facility_memberships`, never from a client-set GUC.
3. **Replace all `app.current_facility_id` policies** with `rls176_select/insert/update/delete`: by `facility_id`, or via the parent row's `facility_id` (single-column FK), else catalog rule (authenticated read, admin write).
4. **Remove write `USING (TRUE)` and `auth.uid() IS NULL` policies**; preference-card children scoped through `surgeon_preference_card_revisions.facility_id`.
5. **All public views → `security_invoker = true`** (RLS evaluated as caller).
6. **All public SECURITY DEFINER functions**: `search_path=public`, `REVOKE EXECUTE FROM PUBLIC, anon` (except RLS helper allowlist), grant to authenticated/service_role.
7. **Guarded RPCs**: `fn_assert_surgery_access(bigint, boolean)`; `fn_calculate_case_reimbursement` and `fn_generate_claim_from_encounter` renamed `*_unguarded_176` and wrapped by facility-checked versions (wrapper uses `COALESCE(auth.uid(), p_user_id)`).
8. **`fn_log_export_audit_event` rewritten** to insert only real `audit_logs` columns (action `EXPORT`, actor id/email/role, filters, correlation id); rejects anon and non-members.

Down migration restores backed-up policies and function names. It intentionally does **not** re-grant anon or revert `security_invoker` (would reopen confirmed holes).

## Before / after on real PostgreSQL [I]
| Metric | Before 176 | After 176 |
|---|---|---|
| Policies using `current_facility_id` | 426 (17 fail-open) | 0 |
| `USING (TRUE)` write policies | 46 TRUE total | 0 write |
| `auth.uid() IS NULL` policies | 10 | 0 |
| Definer fns executable by anon | 97 | 11 (RLS helpers only) |
| Views not security_invoker | 182 | 0 |

## Multi-tenant test matrix — `tests/db/rls_isolation.test.js` (17/17 pass)
Synthetic org, facilities A and B; users adminA, viewerA, billerA, adminB, outsider (`@example.test`). Verified: anon reads nothing; A reads only A; outsider sees none; cross-tenant update/insert/delete blocked; viewer cannot write; biller can; anon cannot call definer RPCs; cross-tenant archive RPC blocked; non-super-admin cannot call admin fn; cross-tenant reimbursement/claim RPCs raise FORBIDDEN; export audit works for member, rejects anon/outsider; no view leaks cross-tenant rows; down→up reversible.
Negative control (same tests, without 176): anon read and deleted SIS batches across facilities; anon archived facility-B case; adminA ran RPC on facility-B case.

## Client-side hardening (defense in depth, not the boundary)
| File | Change |
|---|---|
| `src/utils/sqlExporter.js` | PHI tables excluded from SQL dump (`EXCLUDED_PHI_RESTRICTED`); audit call fixed to object API. |
| `src/App.jsx` | `getPatients(facId, { useMaskedView: !canViewPHI })`. |
| `src/lib/rbacService.js` | On live backend, RPC failure → viewer permissions (no localStorage role escalation). |
| `src/lib/geminiLive.js` | Context passed through `deidentifyTextForAI` before AI. |

## Known gaps
- Production catalog not inspected (no privileged credentials) — 176 must be dry-run against a prod clone first.
- CSV exports in SurgeryScheduler / PatientBalancesView not yet gated/audited.
- Migrations 033/123 fail on fresh DB (VF-DB-02/03) — forward fixes needed.
- Edge Functions used by the extension are absent; their auth cannot be reviewed.

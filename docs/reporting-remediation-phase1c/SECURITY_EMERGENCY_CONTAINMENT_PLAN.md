# Security Emergency Containment Plan (Phase 1C, Step 4)

> **No production change has been executed.** Everything below requires explicit written approval from the system owner before it touches production.

## 1. Combined review of migrations 176, 177, 178 (local PostgreSQL, full chain)
`tests/db/security_matrix.test.js` (10 tests) + `rls_isolation.test.js` + `emergency_containment.test.js` — **all pass**.

| Requirement | Evidence | Result |
|---|---|---|
| No anonymous access | anon reads 0 rows from every relation except the 5-table reference allowlist (no facility/patient columns); anon cannot INSERT/DELETE; anon has no EXECUTE on non-helper SECURITY DEFINER functions | pass (see SEC-1C-01) |
| No cross-tenant access | every relation with `facility_id`: zero rows from other facility for a member | pass |
| No unauthorized destructive RPC | `fn_delete_or_archive_surgery` refused for other-tenant admin and outsider | pass |
| Legitimate users keep access | admin reads, updates, deletes via RPC in own facility | pass |
| Export authorization | `fn_authorize_export` → `allowed` / `phi_allowed` by role; outsider denied; anon cannot call | pass |
| Audit logs written | `fn_log_export_audit_event` adds an `audit_logs` row | pass |
| Views respect RLS | all public views `security_invoker = true` | pass |
| Service role / integrations | `service_role` reads all facilities | pass |
| Rollback does not reopen holes | 176 down tested: no anon or cross-tenant access afterwards | pass |

### 176 rollback hardening (Phase 1C)
The original 176 down migration restored every backed-up policy, including fail-open ones (`current_setting(...) IS NULL`, `USING (true)` writes, anon/PUBLIC reads). It now:
1. Identifies tables whose pre-176 policies include any fail-open/anonymous policy and **keeps their hardened `rls176_*` policies**.
2. Restores original policies only on all other (fail-closed) tables.
3. Keeps the `fn_rls_*` helpers while any `rls176_*` policy remains; keeps the backup table for review.
4. Up migration made idempotent for the preference-card policies so 176 can be re-applied after rollback.
Tested: down → up restores the exact original policy count.

### SEC-1C-01 (low) — anon-readable reference tables
`cpt_billing_rules`, `cpt_modifier_conflicts`, `cpt_modifier_master`, `import_validation_rules`, `ncci_ptp_edits` have `USING (true)` SELECT policies (migrations 021/024/123). No PHI or facility data. Recommend revoking anon in a follow-up migration (CPT content is AMA-licensed; public exposure may breach licence terms).

## 2. Minimal emergency containment (if production anon exposure is confirmed)
**Artifact:** `supabase/emergency/anon_access_containment.sql` — standalone, *not* part of the migration chain, contains no application changes.

What it does:
- Revokes all anon privileges on tables, sequences and functions in `public`.
- For objects granted to `PUBLIC`, first grants `authenticated` + `service_role` explicitly, then revokes `PUBLIC` (so signed-in users and integrations keep access).
- Alters default privileges so new objects are not anon-granted.
- Includes verification queries.

Verified on a pre-176 chain (`tests/db/emergency_containment.test.js`): exposure reproduced (anon reads `sis_sync_batches`), contained, authenticated privileges unchanged, script idempotent. Login is unaffected (membership read happens after `signInWithPassword` as `authenticated`).

### Execution procedure (requires approval)
1. Confirm exposure read-only: `curl -H "apikey: <anon>" <url>/rest/v1/sis_sync_batches?select=id&limit=1` from an approved workstation (no data retained).
2. Snapshot / PITR marker.
3. Owner approval recorded (ticket, name, time).
4. Run the script in a single transaction via SQL editor as `postgres`.
5. Run its verification queries; run the anon probe again (expect 401/empty).
6. Smoke test: sign in as a real user, open dashboard, case log, one export.
7. Record in incident log.

### Rollback of containment
**Do not blanket re-grant anon.** If a specific legitimate anonymous use is found, grant only that object, only SELECT, after review. A rollback that restores known anonymous access is prohibited.

## 3. Separation
Containment is in its own file/folder and is intended for its own commit; it carries no application or reporting changes.

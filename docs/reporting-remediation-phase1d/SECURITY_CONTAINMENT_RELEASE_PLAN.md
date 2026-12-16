# Security Containment Release Plan (independent of reporting)

Artifacts in `supabase/emergency/`, released separately from the reporting branch work:
| File | Purpose |
|---|---|
| `verify_anon_exposure.sql` | **Read-only** exposure check (privileges and policies granting anon/PUBLIC/fail-open access) |
| `AFFECTED_OBJECTS.md` | Objects exposed in the repo-defined pre-176 schema (29 anon-readable tables, tenant and reference) |
| `anon_access_containment.sql` | Minimal containment: revokes every anon table, view and function privilege in `public`; authenticated privileges unchanged; idempotent |

## Procedure
1. **Verify (read-only):** run `verify_anon_exposure.sql` against the target. Record the output. Production may differ from the repo.
2. **Approve:** written sign-off from the security owner **and** the system/data owner, plus a change ticket. Not executed without explicit authorization.
3. **Back up:** run `pg_dump --schema-only` plus a policy snapshot (`SELECT * FROM pg_policies`).
4. **Contain:** run `anon_access_containment.sql` in one transaction.
5. **Verify:** re-run `verify_anon_exposure.sql`; it must return zero exposed rows. Run the smoke sign-in for each role.
6. **Monitor:** watch PostgREST 401/403 rates for 24h.

## Expected impact on legitimate users
- Signed-in users: none. The authenticated policies are unchanged.
- Unauthenticated pages that read reference tables (CPT lists, AI guardrail templates) will get empty results or 401. Any such page must sign in first.
- Integrations using the anon key for tenant tables will stop working. They must use a service role on the server side.

## Secure recovery
Do not roll back by restoring the old anon policies. If legitimate access breaks, add a narrow `TO authenticated` policy for that object. The 176 rollback already skips fail-open policies (see MIGRATION_INTEGRITY_REPORT.md).

## Incident investigation checklist
- [ ] PostgREST / API gateway logs: anon-key requests to affected tables, with date range and source IPs
- [ ] Row counts that could have been read per tenant table
- [ ] Whether PHI-bearing tables were in the exposed set (HIPAA breach-risk assessment)
- [ ] Key rotation: anon key and any service key that was exposed client-side
- [ ] Notification decision record (legal / compliance)
- [ ] Post-incident review and regression test (`tests/db/emergency_containment.test.js`)

## Required approvals
Security owner, system/data owner, compliance/privacy officer (for the notification decision), and the release manager.

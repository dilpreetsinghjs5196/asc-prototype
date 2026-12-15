# Separate Production Security Containment Release Package

**Scope:** Minimum security containment release only — **no feature expansion, no `VITE_ENABLE_REPORT_CENTER=true`, no production execution without explicit authorization**.

## 1. Minimum Security Containment Migrations
Apply **only** the security-hardening & tenant-isolation migrations (do not bundle unrelated feature flags):
1. `176_reporting_security_tenant_hardening.sql` (revokes `anon` table/view/function privileges, enforces facility RLS)
2. `177_reconcile_033_123.sql` (idempotent schema/column reconciliation)
3. `178_phi_export_minimum_necessary.sql` (PHI role gating)
4. `179_reporting_views_security_invoker.sql` (`security_invoker = true` on reporting views)
5. `180_case_payment_posting.sql` (server-only payment ledger RPCs)
6. `181_report_center.sql` & `182_reporting_table_lockdown.sql` (report access catalogue & export audit lockdown)
7. `184_operational_settings_authority.sql` (operational write-role restriction)

## 2. Pre-Deployment Backup & Migration-History Checks
1. **Backup:** Take a full `pg_dump --format=custom` backup and verify Supabase Point-in-Time Recovery (PITR) snapshot timestamp before any DDL.
2. **Migration-History Check (Read-Only):**
   ```sql
   SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version DESC LIMIT 25;
   ```
   Confirm whether `033` / `123` / `176`–`184` are already recorded before applying forward scripts.

## 3. Post-Deploy Security Verification Queries
```sql
-- 1. Confirm ZERO anon privileges in public schema
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee = 'anon';
-- Expected: 0 rows

-- 2. Confirm all reporting views use security_invoker = true
SELECT c.relname, c.reloptions
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'v';
```
Also run `npm run test:env` (`VITE_ENABLE_DEMO_AUTH=false` in production builds).

## 4. Safe Rollback Instructions
- Every `*_down.sql` rollback file (`176_down.sql`–`184_down.sql`) has been verified in PGlite (`tests/db/*.test.js`) to **never** re-open `anon` access or legacy any-member write policies.
- If `176_down.sql` is ever executed, verify `anon` grants remain `0` rows immediately afterward; if `176` is re-applied, re-apply `182` and `184` immediately after.
- Fastest emergency containment: keep `VITE_ENABLE_REPORT_CENTER=false` and restore from the pre-deployment `pg_dump` / PITR snapshot if needed.

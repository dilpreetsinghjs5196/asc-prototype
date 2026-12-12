# Production Deployment Checklist

**Nothing has been deployed.** Each step below needs explicit approval.

## Before
- [ ] Review and commit branch `fix/reporting-remediation-phase1`; open PR; code review (security + DB reviewer).
- [ ] Take a full backup / PITR checkpoint of the production database.
- [ ] Create a staging clone from production; record `pg_policies`, `pg_proc` grants, view options (needs service-role/DB credentials — not used in Phase 1).
- [ ] Apply 176 to staging; confirm `security_policy_backup_176` populated.
- [ ] Run `npm run test:db` equivalents against staging: anon sees nothing; member reads own facility only; cross-facility RPCs raise FORBIDDEN; export audit row written.
- [ ] Smoke-test every role (super_admin, facility_admin, cfo, biller, scheduler, surgeon, viewer) in the app on staging.
- [ ] Confirm app tolerates `security_invoker` views (users without membership will see empty views — expected).
- [ ] Verify Edge Functions / service-role jobs still work (service_role bypasses RLS; definer fns still granted to service_role).
- [ ] Decide forward fixes for 033 (duplicate policy) and 123 (VARCHAR(24)).

## Deploy
- [ ] Maintenance window; apply 176 only.
- [ ] Deploy frontend build from the same commit.

## After
- [ ] Re-run anon HEAD probe: `sis_sync_batches` no longer counts for anon.
- [ ] Check `audit_logs` receives `EXPORT` rows.
- [ ] Monitor PostgREST 401/403 rates for 48h.

## Rollback
- [ ] Apply `176_reporting_security_tenant_hardening_down.sql` (restores prior policies/function names). Note: anon grants and `security_invoker` intentionally stay hardened.
- [ ] Redeploy previous frontend build.

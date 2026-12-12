# Production Security Deployment Plan (requires separate authorization)

**Nothing here has been executed.** All evidence is local PGlite. Production deployment of 176/177/178 needs explicit separate authorization.

## Urgency
Phase 1 found anonymous REST read access on production. Migration 176 closes it with membership RLS, security_invoker views and anon revokes. **Treat it as urgent**, and run it through staging first.

## Controlled sequence
1. **Approvals.** Security owner signs off on 176/177/178; DBA approves the 033/123 reconciliation.
2. **Backup.** Take a PITR snapshot and export the current `pg_policies`, grants and view definitions.
3. **Staging (sanitized/synthetic DB only).**
   - Apply the chain.
   - Run DB suite equivalents.
   - Anon probe of every table/view (expect denied).
   - Member vs non-member probe.
   - RPC checks: `fn_authorize_export`, `fn_log_export_audit_event`, `ingest_sis_staging`.
   - Browser E2E with synthetic users.
4. **Production pre-flight (read-only).**
   - Confirm 123 is not applied (table 404).
   - **Confirm every active user has a `facility_memberships` row, otherwise 176 locks them out.**
5. **Maintenance window**, in this order:
   - 176
   - 177
   - 178
   - frontend build with `VITE_ENABLE_PHI_EXPORTS=false` and `VITE_ENABLE_SQL_EXPORT=false`
6. **Verify.** Anon probe denied; each role logs in; facility switching works; exports are audited; reports spot-checked against the engine.
7. **Rollback.**
   - **Trigger:** lockout or a critical report failure.
   - **Actions:**
     - Apply the 178 down migration, then the 176 down migration (re-opens the exposure: emergency only).
     - 177 down is a no-op.
     - Redeploy the previous frontend build.
8. **Post-deploy.** Rotate the anon key if logs show scraping; review export audit events weekly; decide PHI-flag governance.

Never copy identifiable patient data into an unsecured staging environment.

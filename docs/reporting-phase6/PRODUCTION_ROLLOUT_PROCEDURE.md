# Production Rollout Procedure — ASCANALYST Report Center

**Current Production Gate:** `VITE_ENABLE_REPORT_CENTER=false` (kept disabled until all prerequisite gates below are signed off).

## 1. Mandatory Pre-Rollout Gates
1. **Security Containment Release Deployed:** Execute [PRODUCTION_SECURITY_CONTAINMENT_RELEASE.md](file:///d:/asc-prototype%20(2)/asc-prototype/docs/reporting-phase6/PRODUCTION_SECURITY_CONTAINMENT_RELEASE.md) (`176`–`182`, `184`) and verify `0` `anon` privileges and `security_invoker = true` on all public views.
2. **Hosted Staging Verification Passed:** Execute [STAGING_RUNBOOK.md](file:///d:/asc-prototype%20(2)/asc-prototype/docs/reporting-phase4/STAGING_RUNBOOK.md) against the designated non-production hosted Supabase project (`verify-hosted-staging.mjs`, live Auth/RLS/export/approval QA across all `166` templates).
3. **Continuum CFO Sign-Off:** Complete [CFO_ACCEPTANCE_CHECKLIST.md](file:///d:/asc-prototype%20(2)/asc-prototype/docs/reporting-phase6/CFO_ACCEPTANCE_CHECKLIST.md) with approved `fin_input_values` (`183`) and `fn_ops_schedule` (`184`).

## 2. Exact Rollout Sequence (After Approvals)
1. **Backup & PITR:** Capture `pg_dump --format=custom` and verify Supabase PITR snapshot.
2. **Apply Reporting Migrations (`183`, `185`–`191`):**
   - Verify `supabase_migrations.schema_migrations` history first.
   - Apply `183`, `185`–`191` in order (`*_down.sql` excluded).
   - Keep `enterprise_feature_flags.consolidated_reporting_enabled = FALSE` until multi-facility business acceptance.
3. **Enable Report Center Flag:**
   - Update production deployment environment variables:
     - `VITE_APP_ENV=production`
     - `VITE_ENABLE_DEMO_AUTH=false`
     - `VITE_ENABLE_REPORT_CENTER=true`
     - `VITE_ENABLE_PHI_EXPORTS=false` (until HIPAA minimum-necessary export sign-off)
4. **Build & Smoke Verify:**
   - Run `npm run test:env` and `npm run build` (confirm `dist/` contains `0` preview artifacts).
   - Deploy built `dist/` to the existing live ASCANALYST hosting target.
   - Verify `Report Center`, `Data Readiness Center`, `Financial Inputs Center`, `rpt_export_audit` logging, and role restrictions (`viewer` denied `FINANCIAL`/`EXECUTIVE` reports).

## 3. Immediate Rollback
Set `VITE_ENABLE_REPORT_CENTER=false` and redeploy `dist/` (or revert environment config) — `ReportCenterView` immediately renders the disabled notice without affecting clinical scheduling or billing workflows.

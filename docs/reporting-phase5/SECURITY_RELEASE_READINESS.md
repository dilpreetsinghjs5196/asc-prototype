# Security Release Readiness (Phase 5 Step 8)

**Status:** Reviewed locally; **NO production access, migration deployment, or push performed.**

## 1. Security Containment & Environment Guards
- **Dev-to-Prod Block:** `src/lib/env.js` & `vite.config.js` (`asc-dev-env-guard`) block `development`, `test`, `staging`, and any local Vite `DEV` server from connecting to production Supabase (`isutllqthmakvwgduaos`) or remote `*.supabase.co` without `VITE_ALLOW_REMOTE_DEV=true`.
- **Production Demo Auth:** `VITE_ENABLE_DEMO_AUTH` is unconditionally forced `false` in production builds (`tests/env.test.js` 12/12 passing).
- **Synthetic Preview Exclusion:** `vite.config.js` / `index.html` never reference `src/preview/` or `report-preview.html`; `dist/` verified to contain **0** preview artifacts.
- **Incident Checklist:** [PRODUCTION_INCIDENT_VERIFICATION_CHECKLIST.md](file:///d:/asc-prototype%20(2)/asc-prototype/docs/reporting-phase4/PRODUCTION_INCIDENT_VERIFICATION_CHECKLIST.md) prepared for authorized operator review.

## 2. Rollback & Migration Verification
- **Anonymous Access Check:** Scanned all `supabase/migrations/*_down.sql` files — **zero** rollback scripts grant `anon` access (`176_reporting_security_tenant_hardening_down.sql` explicitly keeps `rls176_*` fail-closed policies on any table whose pre-176 policy allowed `anon`/`PUBLIC` reads).
- **Migration Chain:** `001`–`189` validated in PGlite (known historical exceptions: `045` never existed; two files share prefix `002`).
- **Views (`179`, `187`):** All views use `WITH (security_invoker = true)`, `REVOKE ALL ... FROM anon`, `GRANT SELECT ... TO authenticated`.

## 3. Pre-Deployment Operator Gates
1. Full `pg_dump` backup & Supabase PITR snapshot prior to any migration.
2. Execute `STAGING_RUNBOOK.md` on an isolated non-production staging project (`verify-isolation.mjs`, `smoke-rest.mjs`, `138+` DB tests, live Auth browser QA).
3. Keep `VITE_ENABLE_REPORT_CENTER=false` until CFO & Security Officer sign-off.

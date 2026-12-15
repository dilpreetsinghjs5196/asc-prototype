# ASCANALYST Non-Production Staging Readiness Runbook (Step 10)

**Scope:** Dedicated non-production Supabase environment (Option A: local Docker + Supabase CLI; Option B: approved synthetic-only hosted staging project). Never link to production (`isutllqthmakvwgduaos`), never commit secrets, and use synthetic data only.

## 1. Prerequisites
- **Option A (Local Synthetic Stack):**
  - Install **Docker Desktop for Windows** (WSL 2 backend) and start Docker Engine.
  - Install Supabase CLI (or use `npx --yes supabase@latest --version`).
  - Node.js `20+` (`24.11` verified locally).
- **Option B (Approved Hosted Staging):**
  - Dedicated non-production Supabase project with empty DB and operator-held credentials.

## 2. Migration Chain & Historical Exceptions
- Forward migrations: `001` through `187` (`supabase/migrations/`).
- **Known Historical Exceptions (Predate Phase 4):**
  1. Migration number **`045`** has never existed (gap between `044` and `046`).
  2. Two files share prefix **`002`** (`002_*`).
  3. All `*_down.sql` rollback files must be excluded from forward CLI staging (`scripts/test-backend/stage-cli-workdir.mjs` handles this automatically into `.supabase-test/`).
  4. If `176` is ever re-run, re-apply `182` and `184` afterward.

## 3. Exact Setup & Seed Sequence
```powershell
# Option A: Automated local synthetic stack setup
powershell -ExecutionPolicy Bypass -File scripts\test-backend\setup-local.ps1

# Copy staging/test env template (zero secrets committed)
Copy-Item .env.test.example .env.test.local   # or .env.staging.example -> .env.staging.local
```
- Synthetic seed (`scripts/test-backend/generate-synthetic-seed.mjs`) creates `2,600` synthetic cases across `Facility A` and `Facility B` (`@synthetic.test` users only; zero PHI).

## 4. Mandatory Staging Verification Gates
1. **Database Isolation & Smoke Tests:**
   - `node scripts/test-backend/verify-isolation.mjs`
   - `node scripts/test-backend/smoke-rest.mjs`
   - `node --test --test-concurrency=1 tests/db/*.test.js` (includes `reporting_datasets_187.test.js`)
2. **Application & Browser Verification:**
   - Run `npx vite --mode test` against local `http://127.0.0.1:54321` (never against `.env` production).
   - Run `node scripts/reporting/verify-browser-preview.mjs` (or Playwright/Edge against staging) verifying all **73** templates (`PR-01`..`PR-73`).
3. **Security & Build Checks:**
   - `npm run test:env` (verifies production-in-dev block and `VITE_ENABLE_DEMO_AUTH=false` in prod)
   - `npm run build` (`dist/` must contain `0` preview files)
   - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py src/reporting`

# ASCANALYST Non-Production Staging Readiness Runbook (Step 10)

**Scope:** Dedicated non-production **hosted** Supabase staging project containing synthetic data only (Option A, **no Docker Desktop required**), or optional local Docker stack (Option B). Never link to production (`isutllqthmakvwgduaos`), never commit secrets, and use synthetic data only.

## 1. Prerequisites
- **Option A (Hosted Synthetic Staging — Recommended, Docker-Free):**
  - Dedicated non-production hosted Supabase project with empty DB and operator-held credentials (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, plus DB password/token for migration push).
  - Node.js `20+` (`24.11` verified locally).
- **Option B (Optional Local Docker Stack):**
  - Install Docker Desktop for Windows (WSL 2 backend) + Supabase CLI if local offline container testing is desired.

## 2. Migration Chain & Historical Exceptions
- Forward migrations: `001` through `189` (`supabase/migrations/`).
- **Known Historical Exceptions (Predate Phase 4):**
  1. Migration number **`045`** has never existed (gap between `044` and `046`).
  2. Two files share prefix **`002`** (`002_*`).
  3. All `*_down.sql` rollback files must be excluded from forward CLI staging (`scripts/test-backend/stage-cli-workdir.mjs` handles this automatically into `.supabase-test/`).
  4. If `176` is ever re-run, re-apply `182` and `184` afterward.

## 3. Exact Setup & Seed Sequence (Hosted Synthetic Staging)
```powershell
# 1. Stage ordered forward migrations + synthetic seed (2,600 cases, zero PHI) without Docker
node scripts/test-backend/verify-hosted-staging.mjs --prepare-only

# 2. Configure .env.staging.local from .env.staging.example (git-ignored; zero secrets committed)
Copy-Item .env.staging.example .env.staging.local
# Edit .env.staging.local with your approved staging URL, anon key, and ASC_STAGING_ALLOWED_URLS

# 3. Apply staged migrations (.supabase-test/supabase/migrations/) and seed (.supabase-test/supabase/seed.sql)
#    to the approved hosted staging project ONLY (via Supabase Dashboard SQL / supabase db push --workdir .supabase-test)
#    and deploy Edge Functions (gemini-proxy, ingest-sis-staging).
```
- Synthetic seed (`scripts/test-backend/generate-synthetic-seed.mjs`) creates `2,600` synthetic cases across `Facility A` and `Facility B` (`@synthetic.test` users only; zero PHI).

## 4. Mandatory Staging Verification Gates
1. **Target Guard, Isolation & REST/RLS/RPC Smoke Tests (Docker-Free):**
   - `node scripts/test-backend/verify-hosted-staging.mjs .env.staging.local` (runs `verify-isolation.mjs` + `smoke-rest.mjs`; refuses production `isutllqthmakvwgduaos` and legacy-dev `xeqbfrxoozaltcxvitfa`)
   - `node --test --test-concurrency=1 tests/db/*.test.js` (PGlite local DB suite, no Docker required)
2. **Application & Browser Verification:**
   - Run `npx vite --mode staging` against the approved hosted staging URL (never against `.env` production).
   - Run `node scripts/reporting/verify-browser-preview.mjs` verifying all templates (`PR-01`..`PR-130+`).
3. **Security & Build Checks:**
   - `npm run test:env` (verifies production-in-dev block and `VITE_ENABLE_DEMO_AUTH=false` in prod)
   - `npm run build` (`dist/` must contain `0` preview files)
   - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py src/reporting`

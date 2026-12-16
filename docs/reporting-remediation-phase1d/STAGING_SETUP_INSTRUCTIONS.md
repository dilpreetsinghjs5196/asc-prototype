# Staging / Isolated Test Backend Setup

Synthetic data only. No production access. Scripts refuse to run against non-isolated targets.

## Prerequisites (external, NOT available on the current dev machine)
| Dependency | Status on 2026-12-14 |
|---|---|
| Docker Desktop / Docker Engine (running) | **not installed** |
| Supabase CLI ≥ 1.200 (or `npx supabase@latest`) | **not installed** (npx fallback needs Docker) |
| Hosted staging project + credentials (optional alternative) | **not provided** |
| Node.js ≥ 20 | installed |

Until these are available, staging, Edge Function and browser E2E tests **have not run and must not be reported as passed.**

## Windows PowerShell
```powershell
# one-time
winget install Docker.DockerDesktop
scoop install supabase          # or rely on npx
# each run (from repo root)
powershell -ExecutionPolicy Bypass -File scripts\test-backend\setup-local.ps1
node scripts\test-backend\verify-isolation.mjs .env.test.local
node scripts\test-backend\smoke-rest.mjs .env.test.local
npx vite --mode test            # browser testing against 127.0.0.1:54321
```

## Linux / macOS
```bash
# one-time: install Docker, then
brew install supabase/tap/supabase   # or npx
# each run
bash scripts/test-backend/setup-local.sh
node scripts/test-backend/verify-isolation.mjs .env.test.local
node scripts/test-backend/smoke-rest.mjs .env.test.local
npx vite --mode test
```

## What the setup provides
Supabase Auth, PostgreSQL, PostgREST, RLS, all migrations including the payment RPCs (180), Edge Functions served by `supabase start`, and 2,600 synthetic cases across 2 facilities and 7 role users (`*@synthetic.test`, with a local-only password set by the script).

## Isolation guards
- The setup script exits with code 3 if `.env.test.local` points to a non-localhost URL.
- `verify-isolation.mjs` refuses unless `ASC_TEST_BACKEND_DATA=synthetic`, the URL is localhost or listed in `ASC_STAGING_ALLOWED_URLS`, the URL differs from the production URL in `.env`, and the backend contains only the synthetic marker facilities.

## Hosted staging (alternative)
Add the staging URL to `ASC_STAGING_ALLOWED_URLS`, set `ASC_TEST_BACKEND_DATA=synthetic`, and run `supabase db push --db-url <staging>` only after `verify-isolation.mjs` passes. Never reuse production keys.

# Staging Setup and Validation (Phase 3)

Status on 2026-12-14: **staging NOT run.** This machine has no Docker, no Supabase CLI and no browser automation backend; installing Docker Desktop needs administrator rights and was not authorized. No credentials, paid services or production systems were used. **No staging or browser verification is claimed.**

## What was verified locally instead

| Check | Result |
|---|---|
| Full migration chain on PGlite (PostgreSQL 16 in-process) | 186 files, 0 failures, ending 182 → 183 → 184 |
| DB tests (RLS, export authorization, report center, lockdown, financial inputs, operational settings, payments, ...) | 133 / 133 in 16 files |
| Unit / integration tests | 3,091 / 3,091 |

## Option A: local synthetic stack on Windows (needs a one-time admin install)

Prerequisites (performed by someone with administrator rights):

1. Install **Docker Desktop for Windows** (WSL 2 backend), reboot if asked, start Docker Desktop, and wait until it reports "Engine running".
2. Supabase CLI (no admin needed): either `npx --yes supabase@latest --version` (used automatically by the script), or with Scoop:
   ```powershell
   irm get.scoop.sh | iex
   scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
   scoop install supabase
   ```
3. Node.js 20+ (`node -v`; 24.11 used here).

Run, from `D:\asc-prototype (2)\asc-phase2` in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\test-backend\setup-local.ps1
```

The script refuses non-local URLs, generates the synthetic seed, stages a CLI-compatible copy of the migrations (excluding `_down` files) into `.supabase-test\`, runs `supabase start` and `supabase db reset`, sets passwords for `@synthetic.test` users only, writes `.env.test.local` with PHI and SQL exports **disabled**, runs `verify-isolation.mjs` and `smoke-rest.mjs`.

Then:

```powershell
npx vite --mode test        # app against the local synthetic stack
npm test                    # unit + PGlite DB suites
```

### Validation checklist for the stack

1. `supabase migration list --workdir .supabase-test` shows every version through **184** applied.
2. In SQL: `select count(*) from fin_input_catalog;` → 45; `select count(*) from pg_policies where tablename='operating_rooms' and policyname='Tenant Scoped Operating Rooms Access';` → 0.
3. Sign in as each synthetic role and repeat REPORT_CENTER_WORKFLOW_TEST_RESULTS.md in the browser.
4. Enter rooms, staffing windows, a closure and a block as the scheduler; confirm PR-17 / PR-18 show ACTUAL values and `ops_schedule_audit` rows.
5. Enter, submit and approve (as a different user) financial inputs; generate PR-19, PR-24 and PR-25; confirm values and history.
6. Export each priority report in all four formats; open them; confirm run history and audit rows.

## Option B: hosted staging project (needs approval)

Requires an approved, separate Supabase project with synthetic data only (never production), its URL listed in `ASC_STAGING_ALLOWED_URLS`, and credentials held by the operator (never committed). Apply migrations in order; after any re-run of 176, re-apply 182 and 184. Then run `verify-isolation.mjs` and `smoke-rest.mjs` against it and the checklist above.

## Blockers

| Blocker | Owner |
|---|---|
| Docker Desktop install (admin rights) | facility IT / developer |
| Approval for a hosted staging project | product owner |
| Browser E2E tooling (e.g. Playwright) install and approval | developer |

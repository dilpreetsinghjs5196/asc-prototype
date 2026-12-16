# Supabase Live Data Audit & Remediation Plan

**Branch:** `fix/reporting-remediation-phase1` (commit `9bfa002`)  
**Scope:** Phase 1 Root-Cause Audit & Phase 2 Remediation Plan (no `src/` files modified in Phase 1)

---

## 1. Root Causes: Why Live Supabase Data Is Not Showing on `localhost:5174` / `localhost:5173`

1. **Production Environment Guard Blocks `.env` / `.env.local` in Vite Dev (`vite.config.js` & `src/lib/env.js`)**
   - `.env` and `.env.local` currently target the production Supabase project (`https://isutllqthmakvwgduaos.supabase.co`).
   - `vite.config.js` (`devEnvGuardPlugin`, lines 5–17) calls `validateEnvironment({ ...loaded, DEV: true, PROD: false, VITE_DEV_SERVER: 'true' })` on `vite` serve startup.
   - `src/lib/env.js` (`validateEnvironment`, lines 75–82) throws `EnvironmentConfigurationError` whenever a non-production or local Vite dev server (`DEV: true` / `VITE_DEV_SERVER: 'true'`) points to `PRODUCTION_SUPABASE_REFS` (`isutllqthmakvwgduaos`), or points to any remote URL without `VITE_ALLOW_REMOTE_DEV=true`.
   - If `ENV_ERROR` is set at runtime, `src/main.jsx` (lines 11–12) renders `<ConfigErrorScreen error={ENV_ERROR} />` instead of `<App />`.

2. **Local Supabase Target (`http://127.0.0.1:54321`) Is Unreachable**
   - `.env.development.local` configures `VITE_SUPABASE_URL=http://127.0.0.1:54321` with `VITE_ENABLE_DEMO_AUTH=true`.
   - Because Docker Desktop is not installed on this machine, no local Supabase stack (Postgres, PostgREST, GoTrue) is running on `127.0.0.1:54321`.
   - Every `supabase.from(...)` and `supabase.auth.*` request fails with a connection error (`ERR_CONNECTION_REFUSED`).

3. **Silent Fallback to Mock Data (`DEFAULT_FACILITIES` & `INITIAL_SURGERIES`)**
   - `db.getFacilities()` (`src/lib/supabase.js:3091-3124`) catches any query/network error and silently returns `DEFAULT_FACILITIES`.
   - `App.jsx` initializes `surgeries` with `INITIAL_SURGERIES` (`src/App.jsx:1100`).
   - In `loadDatabaseData()` (`src/App.jsx:1996-2486`):
     - When `Promise.all([...])` rejects due to the unreachable local Supabase endpoint, the `catch` block (`src/App.jsx:2479-2482`) logs to the console and executes `setLoading(false); // fallback to mock data on error` with **no UI error banner**.
     - Even when queries succeed with 0 rows for the primary Naples facility (`00000000-0000-0000-0000-000000000002`), `src/App.jsx:2038-2042` returns early and keeps `INITIAL_SURGERIES` rendered.

4. **No `.env.staging.local` Exists**
   - Only `.env.staging.example` is present. Running Vite in staging mode without `.env.staging.local` falls back to `.env` / `.env.local` (production), which is blocked by `devEnvGuardPlugin`.

---

## 2. Code-Level & Configuration Gaps

| Area | Location | Gap Description |
| :--- | :--- | :--- |
| **Demo Auth vs. Real GoTrue JWT** | `src/lib/supabase.js:356-369`, `3346-3502` | `db.ensureAuthSession()` only runs when `ENV.enableDemoAuth === true` and hardcodes `admin@asc.com` / `admin123`. In fallback demo login, `localStorage.asc_auth_user` is saved even if GoTrue `signInWithPassword` fails, leaving `supabase.auth` without a JWT. When `ENV.enableDemoAuth === false` (staging), `ensureAuthSession()` is a no-op; a stale `localStorage.asc_auth_user` lets `App.jsx` bypass login while RLS rejects or empties all Supabase queries. |
| **Silent Mock Fallback in `App.jsx`** | `src/App.jsx:2038-2042`, `2479-2482` | `loadDatabaseData()` falls back to `INITIAL_SURGERIES` on network/RLS errors or empty primary facility data without surfacing any banner or indicator in the UI. |
| **Silent Fallback in `getFacilities()`** | `src/lib/supabase.js:3091-3124` | `getFacilities()` swallows Supabase errors and returns `DEFAULT_FACILITIES` without exposing connection/auth failure state. |
| **Report Center Migration 187 Views** | `src/components/ReportCenterView.jsx:232-250`, `353-355`; `src/reporting/dataset/datasetLoader.js:107-129` | `loadFacilityReportingBundle()` queries 5 Migration 187 views (`vw_case_financials_base`, `vw_ar_aging_base`, `vw_or_utilization_base`, `vw_surgeon_allocation_base`, `vw_dq_integrity_checks`) and fails closed on error. However, `ReportCenterView.jsx` only displays `sqlDataset.error` when the user clicks Generate (line 354), rather than showing an upfront connection/migration status banner. |
| **Remote Staging Dev Flag** | `src/lib/env.js:80-82`, `.env.staging.example:17` | Running a local Vite dev server against a remote non-prod staging Supabase project requires `VITE_ALLOW_REMOTE_DEV=true` in `.env.staging.local` alongside `VITE_APP_ENV=staging`. |

---

## 3. Safe Phase 2 Verification & Remediation Steps

> **Strict Guardrail:** Never bypass or weaken `src/lib/env.js` or `vite.config.js` production guards, and never connect local dev or staging to production (`isutllqthmakvwgduaos.supabase.co`).

### Step 1: Connect to a Valid Non-Production Backend
- **Option A — Remote Synthetic Staging Sandbox (recommended without Docker Desktop):**
  1. Ensure a dedicated **non-production, synthetic-only** staging Supabase project is provisioned with all migrations applied (including Migration 181 and Migration 187 reporting views).
  2. Create `.env.staging.local` (git-ignored) based on `.env.staging.example` with:
     - `VITE_APP_ENV=staging`
     - `VITE_SUPABASE_URL=<staging-project-url>`
     - `VITE_SUPABASE_ANON_KEY=<staging-anon-key>`
     - `VITE_ENABLE_DEMO_AUTH=false`
     - `VITE_ALLOW_REMOTE_DEV=true`
  3. Start Vite with `npm run dev -- --mode staging --port 5174` and authenticate via a real GoTrue user in the staging project.
- **Option B — Local Supabase CLI (if Docker Desktop is installed later):**
  1. Install Docker Desktop, then run `npx supabase start` and `npx supabase db reset` to apply migrations and seed data locally.
  2. Keep `.env.development.local` targeting `http://127.0.0.1:54321` and run `npm run dev -- --port 5174`.

### Step 2: Code Hardening (Phase 2 Implementation)
1. **Surface Live DB / Fallback Status in `App.jsx`:**
   - Track a `dbStatus` state (`{ mode: 'live' | 'mock_fallback', reason: string | null }`) in `loadDatabaseData()` (`src/App.jsx:1996-2486`) and render a clear, non-blocking banner when falling back to `INITIAL_SURGERIES` / `DEFAULT_FACILITIES` (e.g., unreachable endpoint, RLS/auth error, or empty facility).
2. **Validate Real GoTrue Session When Demo Auth Is Disabled:**
   - In `App.jsx` / `db.getSession()` (`src/lib/supabase.js:3515-3522`), when `!ENV.enableDemoAuth`, verify an active `supabase.auth.getSession()` exists before treating a cached `localStorage.asc_auth_user` as authenticated, preventing silent RLS failures from stale dev sessions.
3. **Proactive Reporting View Error Banner in `ReportCenterView.jsx`:**
   - Render `sqlDataset.error` in the Report Center header/status area as soon as `loadFacilityReportingBundle` fails (in addition to the `generate()` guard at line 353), clearly distinguishing unreachable backend, RLS denial, and unapplied Migration 187 views.

### Step 3: Verification Commands (Phase 2)
- `npm run test:env` — verify environment guards remain intact (`tests/env.test.js`).
- `npm run lint` — verify no lint regressions after Phase 2 edits.
- Browser verification on `localhost:5174` (`--mode staging` or local Supabase) confirming:
  - `db.getFacilities()` and `db.getSurgeries()` return live rows (no fallback banner).
  - `ReportCenterView` loads all 5 Migration 187 views (`sqlDataset.ok === true`).

# Local Supabase Fetch Diagnosis & Phase 2 Options Plan

> **Branch:** `fix/reporting-remediation-phase1` (commit `189b346`)  
> **Scope:** Phase 1 diagnosis and planning only. No source (`src/`) or environment (`.env*`) files were modified.

---

## 1. Root Cause Diagnosis

When running the Vite dev server at `http://localhost:5174/`, the application displays:

> **Live Supabase data unavailable — showing fallback sample data.**  
> `Target: http://127.0.0.1:54321 · Reason: TypeError: Failed to fetch`

### Verified Configuration & Code Flow
1. **`.env.development.local`** (non-secret values):
   - `VITE_APP_ENV=development`
   - `VITE_SUPABASE_URL=http://127.0.0.1:54321`
2. **Environment validation (`vite.config.js` & `src/lib/env.js`):**
   - `devEnvGuardPlugin` in `vite.config.js` (lines 5–17) invokes `validateEnvironment()` during `vite` serve.
   - `validateEnvironment()` in `src/lib/env.js` (lines 60–82) accepts `http://127.0.0.1:54321` as a valid local development endpoint.
3. **Runtime fetch failure & fallback (`src/App.jsx`):**
   - `loadDatabaseData()` attempts to query Supabase at `http://127.0.0.1:54321`.
   - Because Docker Desktop is not installed and no local Supabase instance is listening on `127.0.0.1:54321`, the browser's `fetch` rejects with `TypeError: Failed to fetch`.
   - The `catch (err)` block (`src/App.jsx`, lines 2485–2492) populates `dbFallbackNotice` with `targetUrl: REPORT_ENV.supabaseUrl` and `reason: err?.message`, and falls back to `INITIAL_SURGERIES` / built-in sample data.
   - The alert banner renders at `src/App.jsx` lines 4770–4808.

**Conclusion:** This is **not** a bug in `src/lib/env.js` or `vite.config.js`—the app is intentionally falling back to sample data because the configured local Supabase target (`http://127.0.0.1:54321`) is not running.

---

## 2. Current State of `.env.staging.local`

Verified non-secret values in `.env.staging.local`:
- `VITE_APP_ENV=staging`
- `VITE_SUPABASE_URL=https://isutllqthmakvwgduaos.supabase.co`

### Guardrail Impact
- `.env.staging.local` **still points to the production Supabase project** (`isutllqthmakvwgduaos`).
- `src/lib/env.js` (`PRODUCTION_SUPABASE_REFS = ['isutllqthmakvwgduaos']`, lines 16 and 75–77) and `vite.config.js` (`devEnvGuardPlugin`) **intentionally block** any non-production environment (`staging`, `development`, `test`, or any local Vite dev server) from connecting to `isutllqthmakvwgduaos`.
- Additionally, `src/lib/env.js` (lines 80–82) blocks local Vite dev servers from connecting to remote HTTPS Supabase URLs unless `VITE_ALLOW_REMOTE_DEV=true` is set for a non-production sandbox.
- Running `npx vite --mode staging` with the current `.env.staging.local` will fail environment validation by design.

---

## 3. Phase 2 Implementation Options

Choose one of the following paths (or both, depending on whether live staging data is needed locally):

### Option A: Connect an Isolated Non-Production Hosted Staging Project
Use this option if you need live Supabase reads/writes without Docker Desktop.

1. **Provision/identify a dedicated staging Supabase project** (must NOT use production ref `isutllqthmakvwgduaos` or legacy dev ref `xeqbfrxoozaltcxvitfa`).
2. **Update `.env.staging.local`:**
   - Set `VITE_APP_ENV=staging`
   - Set `VITE_SUPABASE_URL` to the non-production staging project `https://<staging-ref>.supabase.co`
   - Set `VITE_SUPABASE_ANON_KEY` to the staging project's anon key
   - Set `VITE_ALLOW_REMOTE_DEV=true` (required by `src/lib/env.js:80-82` when serving a remote non-production URL via local Vite dev server)
3. **Run in staging mode:**
   - Execute `npx vite --mode staging`
4. **Verification:**
   - Confirm `devEnvGuardPlugin` passes without bypassing `src/lib/env.js` or `vite.config.js` guards.
   - Confirm `dbFallbackNotice` banner clears (`setDbFallbackNotice(null)` at `src/App.jsx:2483`) and live staging data loads.

### Option B: Improve Offline Demo / Fallback Banner UX in `src/App.jsx`
Use this option if local development should continue working offline without Docker or a remote staging DB.

1. **Keep `.env.development.local` unchanged** (`VITE_SUPABASE_URL=http://127.0.0.1:54321`).
2. **Refine `src/App.jsx` (`catch (err)` at lines 2485–2492 and banner at lines 4770–4808):**
   - Detect when `REPORT_ENV.supabaseUrl` is a local endpoint (`127.0.0.1` or `localhost`) and `err` is a network fetch error (`Failed to fetch` / `TypeError`).
   - Display a clear, user-friendly **Offline Demo Mode** message (e.g., explaining that built-in sample data is active because no local Supabase instance is running on `127.0.0.1:54321`), rather than surfacing raw `TypeError: Failed to fetch`.
   - Optionally distinguish offline local mode (informational style) from unexpected remote DB errors (warning style).
3. **Verification:**
   - Run `npm run build` / `npx vite` and confirm the banner clearly communicates Offline Demo Mode when `127.0.0.1:54321` is unreachable, while still surfacing actual errors for remote targets.

---

## 4. Security & Guardrail Constraints
- **Never** print, commit, or expose `VITE_SUPABASE_ANON_KEY` or any secret.
- **Never** bypass or weaken `src/lib/env.js` or `vite.config.js` production guards (`isutllqthmakvwgduaos`).

# Incident Verification Checklist: 10-Minute Accidental Local-to-Production Supabase Connection

**Incident Summary:** During local UI preview on `http://localhost:5174/` (caused by `5173` being occupied by `preview:reports`), `.env` / `.env.local` in `D:\asc-prototype (2)\asc-prototype` contained the production Supabase URL (`isutllqthmakvwgduaos.supabase.co`). Because `src/lib/env.js` previously only blocked `xeqbfrxoozaltcxvitfa` in production builds and did not block production URLs in local development, the local Vite dev server ran for ~10 minutes with `.env` pointing to production.

## 1. Immediate Containment (Completed Locally)
- [x] Stopped the local Vite dev server (`task-4367` on `http://localhost:5174/`) immediately.
- [x] Added explicit non-production environment guard in `src/lib/env.js` blocking `development`, `test`, and `staging` from targeting `isutllqthmakvwgduaos` or `VITE_PRODUCTION_SUPABASE_URL`, and blocking `DEV` servers from targeting remote `*.supabase.co` without `VITE_ALLOW_REMOTE_DEV=true`.
- [x] Added Vite dev-server startup guard (`asc-dev-env-guard`) in `vite.config.js` so `vite` / `npm run dev` refuses to start if `.env` points to production Supabase.
- [x] Provided separate environment templates: `.env.development.example`, `.env.test.example`, `.env.staging.example`, `.env.production.example` (zero secrets).

## 2. Production Verification Checklist (Authorized Operator Only — Do Not Run From Local Dev)
Before resuming any production-adjacent work, an authorized production administrator should verify via the Supabase Dashboard / Audit Logs:

1. **Auth & Session Logs (`auth.audit_log_entries`):**
   - Check the 10-minute window for any unexpected sign-ins, demo-auth attempts, or token refreshes from the developer workstation IP.
   - Confirm whether `VITE_ENABLE_DEMO_AUTH=true` in `.env` triggered any demo user login against production or if only read queries occurred.
2. **Database Write & Mutation Audit:**
   - Inspect `audit_logs` / `clinical_audit_logs` / `ops_schedule_audit` / `fin_input_audit` / `report_export_audit` (if deployed) for any `INSERT`, `UPDATE`, or `DELETE` during the 10-minute window.
   - Inspect `surgeries`, `claims`, `payments`, `patients`, `operating_rooms`, `block_schedules`, and `facility_settings` `updated_at` timestamps in that 10-minute window.
   - Note: During the browser preview, `POST /rest/v1/rpc/fn_generate_claim_from_encounter` returned `409` (x5) and `surgeries?select=...` returned CORS errors (`Origin: http://localhost:5174` blocked by `Access-Control-Allow-Origin: http://localhost:5173`). Confirm in Supabase API logs whether any `POST`/`PATCH`/`DELETE` succeeded (`2xx`) during that window.
3. **API & Edge Function Logs:**
   - Review Supabase PostgREST (`rest/v1`) logs for the 10-minute window filtered by `Origin: http://localhost:5174`.
   - Confirm no PII/PHI was exported or written to local files during the preview.
4. **Credential Hygiene & Local `.env` Remediation:**
   - Replace local `.env` and `.env.local` on developer machines with `.env.test.local` / `.env.development.local` pointing strictly to `http://127.0.0.1:54321` (local synthetic stack).
   - Rotate any exposed anon/service keys if policy requires rotation after an unintended local connection.
   - Keep `VITE_ENABLE_DEMO_AUTH=false` in all non-local environments.

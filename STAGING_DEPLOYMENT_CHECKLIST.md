# Staging Deployment Checklist

> Follow in order before authorizing any customer pilot or production cutover. **Do NOT merge to `main` or deploy without explicit approval.**

## Pre-Deploy (Local Complete)
- [x] Dedicated branch `feat/enterprise-ux-presentation-redesign` active (base `80d77d649abb85ba2746950db2dabd6950a9fdc4`).
- [x] Production Vite build green (`2.24s`, `-65.6%` initial gzip transfer).
- [x] `dist/.htaccess` security headers & SPA routing verified present.
- [x] `dist/data/assistant-voice-commands-10k.json` (`10,000` questions) verified present.
- [x] No Google `AIza...` key or `service_role` JWT in `dist/assets/*.js`.
- [x] `gemini-proxy` hardened (mandatory `facilityId`, rate limit `25/min/user`, metadata-only audit log).
- [x] `send-assistant-email` fixed (`facility_memberships.is_active = true`).
- [x] `Settings.jsx` table-extraction `innerHTML` replaced with safe DOM nodes.

## Staging Upload & Secret Setup (Requires Authorization)
- [ ] Review & commit scoped changes on `feat/enterprise-ux-presentation-redesign` (keep unrelated work separate).
- [ ] Rotate previously exposed Gemini API key in GCP / AI Studio.
- [ ] Configure Supabase Edge Function secrets:
  - `GEMINI_API_KEY`
  - `RESEND_API_KEY` + `ASSISTANT_EMAIL_FROM`
  - `ALLOWED_ORIGINS` (exact staging/prod origins)
- [ ] Deploy Edge Functions:
  - `supabase functions deploy gemini-proxy`
  - `supabase functions deploy send-assistant-email`
- [ ] Confirm `VITE_GEMINI_API_KEY` is **unset** in staging/production build environment.
- [ ] Optionally apply `npm override` or update `recharts` to resolve `es-toolkit` GHSA-mc5p-3gj7-h877 (`>=1.53.1`).
- [ ] Upload `dist/` (including hidden `.htaccess` file!) to Hostinger staging root.
- [ ] Reload `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix.zip` in Chrome for SIS testing.

## Staging Acceptance Gate
- [ ] Verify HTTP headers via `curl -sI https://<staging-domain>/`.
- [ ] Run live browser QA across all **8 business areas** (desktop, tablet, mobile, light & dark modes).
- [ ] Test **9-role** login & cross-facility denial with synthetic accounts.
- [ ] Verify Lighthouse FCP / LCP / INP metrics on HTTPS staging.
- [ ] Confirm Accounting/HST/Clearinghouse display honest `DISCONNECTED` / `UNVERIFIED` status.
- [ ] Smoke-test PDF, Excel, CSV export & Print window under CSP.
- [ ] Verify Assistant SHA text chat via `gemini-proxy` and `Full Test Library 10,000` tab.

## Rollback Plan
1. Restore previous Hostinger `dist/` snapshot immediately if any runtime/header issue occurs.
2. Check out base branch: `git checkout feat/phase4-enterprise-ux-redesign` (or reset branch to `80d77d649abb85ba2746950db2dabd6950a9fdc4`).
3. Reverse database migrations `198`/`199` only if needed using paired `*_down.sql` scripts.

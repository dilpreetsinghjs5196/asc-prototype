# Remaining Production Blockers

## P0 / Security & Infrastructure Blockers (Require User/Admin Credentials)
1. **Exposed Gemini API key rotation + `gemini-proxy` Edge Function deployment:** `supabase/functions/gemini-proxy` currently returns `404` on live Supabase. Rotate the exposed key and deploy the proxy so no Gemini API key ships in frontend bundles.
2. **Email delivery Edge Function:** Deploy `supabase/functions/send-assistant-email` with `RESEND_API_KEY`, `ASSISTANT_EMAIL_FROM`, and `ALLOWED_ORIGINS` (Assistant SHA currently generates safe Zero-PHI draft cards + `mailto:` / Copy Brief).
3. **Hostinger HTTP security headers (`.htaccess`):** Configure CSP, HSTS, `X-Frame-Options` / `frame-ancestors`, and `Referrer-Policy` (`security_scan.py` flags `security_headers_config: false`).
4. **Live deployment of updated artifacts:**
   - Upload latest `dist/` bundle (`dist/assets/index-TQ_jHPQD.js`, `dist/assets/index-BHC8z0HW.css`) to `asc-management.japnaazsoftware.com`.
   - Reload/reinstall **`ASCANALYST SIS Unified Connector v6.5.1`** from [ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix.zip](chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix.zip) on each laptop and disable legacy `v1.0.0`.

## P1 / External Integration Credentials (Honest Disconnected States)
5. **Accounting ERP (NetSuite / QuickBooks / Sage / Workday / Dynamics 365):** Disconnected (`accountingIntegrationService.js` remediated to stop returning fake HTTP 200 / fake `$42,800` posts). Requires server-side OAuth credentials.
6. **Clearinghouse (837/835 EDI), HST, Inventory, Payroll:** Sandbox/mock seed markers remain (`22–35` markers per file). Requires vendor sandbox/production credentials before marking live.
7. **Clinical Quality / CMS ASCQR Feeds:** Hospital transfers, SSI rates, and complication metrics require clinical EMR feeds beyond ordinary surgical case logs.

## P2 / Code Hygiene (Non-Blocking)
8. **Pre-existing ESLint warnings/errors** in untouched lines (`App.jsx`, `gemini.js`, `executiveKpiBreakdowns.js:855-1112`, `CommandCenter.jsx`, `RevenueOpportunityPriorityView.jsx`, `cashForecastService.js`, `rollingForecastService.js`, `analysisHelpers.js`, `roomStaffingWindowService.js:277`, unused test imports).
9. **Baseline `security_scan.py` findings (`176` total)** — primarily `.env*` local secrets, diagnostic scripts, and `db.exec(...)` inside PGlite DB unit tests (0 findings added by this branch).
10. **Whole-dollar 350% CPT `gross_charge` business rule** (`supabase.js`, `cptFileParser.js`, `CPTManagement.jsx`, `CPTUpload.jsx`, migrations `017`/`151`/`199`) intentionally left rounding to whole dollars; confirm if 2 decimals are desired.
11. **Unverified 10,000-question paraphrase sweep** — 400-question catalog verified 100%; full 10,000-line prompt file should be run in a dedicated batch eval job.

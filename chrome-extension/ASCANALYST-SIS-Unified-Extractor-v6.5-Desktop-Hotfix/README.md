# v6.3 compatibility hotfix
Disable earlier versions; extract ZIP, load unpacked, open SIS Schedule Grid, click extension icon on SIS, enter exact facility name and confirm authorization. Click Open case & ledger workspace; it opens a separate tab and pins the verified SIS tab for this browser session. Keep SIS open. For a new browser session repeat selection. SIS host permission is now required at installation; cloud permission remains optional. Do not enable PHI uploads until backend validation. If facility verification fails, send a redacted screenshot of the SIS header and error; no facility check has been bypassed.

# ASCANALYST SIS Unified Extractor v6.2 RC — 1 December 2026

## New in v6.2
- Optional count-checked tracker pagination in Background Sync. Only a unique visible count range such as `Showing 1–20 of 60 records` and a uniquely labelled enabled `Next page` / `Go to next page` button are accepted. Counts, contiguous ranges, page limits and facility/route identity are checked. Unsupported controls, virtualized tables, empty sets and inconsistent counts stop safely. No financial certification is implied. Leave pagination off if the live SIS surface has not been validated.
- Resume failed module after reauthenticating manually in SIS: reopens the registered route from page one, retaining previously completed modules within the current Chrome session. No password storage or MFA automation. Partial page records are not committed as a completed module.
- Native report intake: select an authorized CSV export, choose a report type, explicitly map columns, attest facility/date scope, optionally enter source count, and export encrypted provisional data. 18 report schemas are available; these are proposed canonical intake schemas, not verified SIS export layouts. Original CSV is not retained by the extension. No automatic generation, downloads, XLSX/PDF parsing or cloud ingestion of these new report packages. Financial totals and source identity are unverified. Source file SHA-256 and field evidence included.
- The earlier ledger, Excel, case history, future bookings, tracker staging and daily scheduling code remains integrated.

## Installation
Extract the ZIP; disable old versions; load the directory containing manifest.json via Chrome Developer mode. Bind to one authorized facility. Use Case & Ledger for cases and date ranges; Smart Sync for trackers; Native SIS reports for manual CSV intake. Start with synthetic or approved test data. Do not enable production cloud processing before backend approval.

## Release gates
Live SIS authentication, actual count/Next-page controls, automatic tracker date filters, native report generation and formats, claim/835 ingestion, deployment, current F/G integration, tenant and cash reconciliation, and real browser testing remain open. No production certification. See RELEASE-GATES.md.

## Prior v6.1 instructions (retained; version references below are historical)

# ASCANALYST SIS Unified Connector v6.1.0 — Engineering Release Candidate

This package merges the **user-supplied v4.27** case/Patient Ledger/Excel extractor with the **v6.0 RC** tracker and background worker. It does not contain v4.28–4.30 source. No live facility data, credentials, tokens or customer-specific settings are bundled. Do not install on a clinical production workstation until the acceptance checklist is complete.

## 1. Install and connect (local review first)
1. Extract the ZIP to a permanent folder. In Chrome, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the folder containing `manifest.json`.
2. Back up any needed exports from older extensions under your facility policy. Disable older extraction/scheduling extensions during the pilot to prevent concurrent SIS navigation or duplicate uploads. Do not delete old exports until verified. Use a dedicated, managed, encrypted Chrome profile for each facility.
3. Sign in to your authorized SIS account in that profile, including any normal MFA. Open SIS Schedule Grid. The extension uses the authenticated browser session; it does not collect SIS passwords or bypass authentication. If SIS expires, sign in again before resuming.
4. Click the ASCANALYST extension icon. Under **Connect your facility**, enter the exact displayed facility name and confirm authorization. Enter the ASCANALYST facility UUID in the top section if cloud use is needed (otherwise leave it blank). Click **Verify and bind current SIS facility**, grant only the required SIS origin permission. Binding requires an exact visible header/banner/nav text match; if SIS renders the facility name elsewhere, the build will stop safely. Do not weaken the check or substitute another facility's name.
5. Each profile binds to one facility and SIS origin. Use a separate profile for another facility. A facility UUID may be added later to a local-only binding. Do not switch facilities inside an active extraction session.

## 2. Choose an extraction workflow
| Workspace | How to run | Output |
|---|---|---|
| Single case | Open selected case / Facesheet; click Case & Ledger workspace > Extract > Run automatic extraction | Patient Ledger transactions; review and export |
| Daily | Open target date on SIS Schedule Grid; Case & Ledger > Daily > Process all scheduled surgeries | Case log, transactions, audit CSV |
| Monthly | Select first available date of chosen month; Case & Ledger > Monthly | Monthly case and audit CSV; session checkpoint |
| Date range | Case & Ledger > Monthly > Custom historical date range; select a valid range up to 93 calendar days and open first requested available date in SIS | CSV and audit; skipped/unverified dates not zero. A date that SIS cannot align to requires manual review. Resume only from an unprocessed day; export partial days before restarting. |
| Excel | Case & Ledger > Excel; select existing case log and extraction source | Reviewed updated **2026-specific** workbook, with insertion approval. Other years use CSV. Check actual formulas/totals independently. |
| Future bookings | Case & Ledger > Cloud > Scan next 60 days now | Booking snapshot and coverage CSV; no implied revenue |
| Tracker capture | Open relevant SIS tracker; choose matching named module in home; Capture current tracker, then Save verified route | Visible-row partial staging; encrypted export |
| Background trackers | Open background sync workspace; select verified modules and authorize capture | Background job, counts, errors and encrypted batch export |

Tracker modules: Financial Clearance, Cases to Code, Charge Entry, Insurance Billing, Patient Statements, Balance/Reconciliation, Inventory Reconciliation, Revenue Cycle Management, Remittance Posting, Case Requests, RFI. Register each route by actually opening and successfully capturing its page in SIS. Route registration is exact origin/path and facility scoped; URLs with query strings or fragments are rejected by tracker background capture. No guessed SIS endpoints. Tracker page/filter coverage, pagination and native report outputs remain unverified.

## 3. Scheduled capture
Background tracker workspace: set facility-local time and IANA timezone, select registered routes, confirm authorization, enable daily capture. Keep Chrome running and SIS signed in. Module checkpoints survive popup closure and service-worker restarts within the browser session; they do not survive a browser restart. Review or discard prior results; acknowledged, error-free auto-staged batches may roll forward on the next scheduled day. The original ledger scheduler is separately configured in Cloud settings, uses America/New_York (Naples), and attempts the prior day; it does not assume weekends are empty. Do not overlap ledger, booking and tracker runs. The old ledger workflow remains dependent on long-lived browser navigation; its MV3 restart/recovery is not equivalent to the tracker worker. Use small runs until validated.

## 4. Cloud setup (administrator and staging environment only)
- Before PHI processing, confirm authorization, vendor terms, applicable BAAs, retention, security and tenant-scoped backend permissions. Keep cloud disabled until these are verified.
- In Case & Ledger > Cloud, configure the exact Supabase project URL, **publishable/anon** key, bound facility UUID and authorized account. Save configuration (grant project origin permission). Sign into Supabase. Access and refresh tokens are session-only; the SIS login is separate. No service-role key belongs in Chrome.
- The inherited `/functions/v1/ingest-cases`, `/sync-bookings`, `/export-cases` contracts must be reviewed against the actual current ASCANALYST backend. These routes were not deployed/tested here. Do not enable legacy automatic uploads until server-side facility authorization, idempotency and canonical import rules pass QA.
- For tracker staging, deploy the reviewed `backend/staging.sql` and `backend/ingest-sis-staging/index.ts` to a test project. Register the connector ID displayed in the background workspace to the correct authenticated user and facility. See `INGESTION-CONTRACT.md`. This v6.1 sample requires facility UUID in the batch and returns authoritative facility UUID in the acknowledgement.
- Background workspace: select **Stage reviewed batch with connected account** after consent. For daily automation, explicitly enable automatic staging; it only attempts completed tracker module runs with no capture errors, all still `PARTIAL_UNCERTIFIED`. Signed-in cloud user, bound facility, consent, backend registration and permission are required. Failure retains review data. Reauthenticate/retry manually if cloud session expired. Advanced manual token upload is limited to the configured project and bound facility. No canonical promotion is implemented.

## 5. Data and release precautions
- Session storage holds captured patient records, monthly/range checkpoints, booking snapshots and Supabase auth tokens. Local storage holds configuration and limited run metadata. Session storage is not an encrypted durable vault; Chrome close/restart can lose unexported results. Browser/profile storage quotas may limit long backfills. Old installed versions may retain PHI; follow approved purge policy for old extensions.
- Tracker export uses AES-256-GCM with a passphrase of at least 16 characters and PBKDF2-SHA256. Legacy CSV, JSON and XLSX exports are not encrypted by this extension. Save only to approved protected destinations. Do not email PHI or provide patient-bearing debug screenshots to developers.
- Facility banner matching and client guards are defense-in-depth only. Server-side membership, connector revocation, RLS and authoritative facility mapping remain mandatory. No automatic SIS sign-in, credential capture or MFA bypass is included.
- No tracker balance is a payment event; no claim totals or scheduled bookings certify revenue. Patient Ledger amounts require reconciliation, identity matching and source validation. Unsupported/scanned PDF layouts fail rather than guess. Native report download formats, tracker pagination/date controls, line-level claims/835s, detailed coding, actual OR/implant/supply reports and current F/G canonical imports still need authorized fixtures and validation.
- This release is not production-certified. See `VALIDATION.md` and `ACCEPTANCE-CHECKLIST.md`.

## v6.4 facility verification hotfix
Recognizes case/whitespace variations, explicit facility labels, common application headers and visible selected facility controls. Exact normalized name and bound origin remain mandatory; arbitrary body text and patient tables do not qualify. If still blocked, provide a cropped screenshot of only the current facility control (no PHI). No live SIS DOM was available for this fix.

## v6.5 desktop layout hotfix
The Case & Ledger, Native Report Intake and Smart Sync pages now use a centered responsive desktop workspace (up to 1288 CSS pixels wide), with page scrolling, readable controls and consistent version labels. The toolbar popup remains compact. Report intake and Smart Sync use two columns on desktop and one column on small screens. Open the extension icon on the authorized SIS tab to bind/change the SIS connection. This release does not change extraction, authentication, cloud staging or facility verification logic. Stop active extraction before reloading or replacing the extension. Existing session data may be lost on reload; export completed results first.

# SIS Data Coverage, Extractor Extensions & Test Coverage Audit

**Scope:** `chrome-extension/` (Live Bridge v1.0 & Unified Hotfix v6.5), [src/services/sisChromeExtractorService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/sisChromeExtractorService.js), [src/components/SisChromeExtractorPanel.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SisChromeExtractorPanel.jsx), Data Quality/Integration modules (`122`–`137`, `165`), Category J (`J1–J22`), and `tests/` (`188` files).

---

## 1. Dual Chrome Extension Architecture

Two distinct Manifest V3 Chrome extensions coexist under `chrome-extension/`:

1. **Live DOM Bridge (`chrome-extension/` — `manifest.json` v1.0.0):**
   - **Mechanism:** User opens SIS in Chrome and clicks Scan; popup injects `chrome-extension/extractors/sisCompleteExtractor.js` via `chrome.scripting.executeScript` (`popup.js:83-93`) and captures same-origin iframes (`collectAccessibleDocs`), HTML `<table>`, ARIA grids (`[role="grid"]`), and Schedule Grid blocks via geometric `getBoundingClientRect` room/time matching (`extractScheduleGridEntities`, `L101-230`).
   - **Scopes:** `blocks`, `cases`, `preferenceCards`, `billingAndClearance` (`FINANCIAL_CLEARANCE`, `INSURANCE_BILLING`, `PATIENT_STATEMENTS`, `BALANCE_RECONCILIATION`, `REMITTANCE_POSTING`).
   - **Delivery:** Transfers JSON into `SisChromeExtractorPanel.jsx` via `chrome.tabs.sendMessage` (`SIS_PUSH_TO_ASC`), `window.sessionStorage.setItem('asc_sis_staged_payload')`, and `window.postMessage` (`asc_bridge.js`), or manual clipboard/file upload.
   - **Pagination Limitation:** `extractPaginationInfo` (`L419-532`) detects multi-page grids and emits a UI warning banner, **but only scrapes the currently visible DOM page** (requires manual page-by-page scanning).
2. **Unified Desktop Hotfix (`chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/` — v6.5.0):**
   - **Mechanism:** Combines automated Case/Patient Ledger/Monthly/Range (up to 93 days)/60-day Booking scrapers (`ledger-worker.js`, `batch.js`, `range.js`, `pdf-ledger.js` using native `DecompressionStream` — fails closed on scanned PDFs) with 11 Smart Sync tracker schemas (`worker.js`, `adapters.js`, `coverage.js`).
   - **Facility Lock (`binding.js:11-29`):** Enforces 1 active facility per Chrome profile via visible SIS header/DOM match.
   - **Encryption Support:** Seals payloads as `ASCANALYST_ENCRYPTED_V1` (AES-256-GCM, PBKDF2-SHA256 600k iterations in `core.js#seal`), which [sisChromeExtractorService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/sisChromeExtractorService.js#L863-L899) decrypts client-side (`decryptAscAnalystEncryptedPayload`).
   - **Broken Cloud Upload Endpoints:** `ledger-cloud.js` calls `/functions/v1/ingest-cases`, `/functions/v1/export-cases`, and `/functions/v1/sync-bookings`; `auto-stage.js` calls `/functions/v1/ingest-sis-staging`. **None of these 4 Edge Functions exist in `supabase/functions/`** (`supabase/functions/` contains only `gemini-proxy`). Included `backend/staging.sql` and `backend/ingest-sis-staging/index.ts` are standalone un-deployed samples.

---

## 2. Frontend Staging, Reconciliation & Persistence Gaps

- **Strong Ephemeral Diff Engine:** `sisChromeExtractorService.js` (`computeSisStagingDiff`, `L1629-1943`) runs a 29-field bidirectional diff against live Supabase `surgeries`, `orBlockDefinitions`, `orBlockSchedule`, `operatingRooms`, `surgeons`, `patients`, and `payers`, tagging `ALIGNED`, `FIELD_MISMATCH`, `MISSING_COSTS_OR_TIMESTAMPS`, `MISSING_IN_ASC`, and non-destructive `MISSING_IN_SIS`.
- **Direct Writes to `surgeries` (Non-Destructive):** `commitApprovedSisSync` (`L2178-2323`) persists approved rows via `db.addSurgery`, `db.updateSurgery`, `db.updateSurgeryBillingAndPayment`, `orBlock*`, and `preferenceCardService.importSisPreferenceCards`. Trigger `trg_audit_surgeries` (`003_audit_and_snapshots.sql:172-175`) logs row-level edits to `public.audit_logs`.
- **Zero Batch/Extraction Persistence (`J1–J4`, `J14–J18`, `J20–J22`):**
  - **No `extraction_history` or `extractions` table exists anywhere in `supabase/migrations/`.**
  - Tables created in `122_integration_framework.sql`–`137_source_provenance.sql` and `165_data_migration_checklist.sql` (`sis_sync_batches`, `sis_connector_configs`, `import_pipeline_batches`, `dq_assessment_runs`, `dq_exception_logs`, `dmr_*`) are **never queried or written by any frontend service**.
  - Consequently, `SisIntegrationView`, `ImportValidationView`, `ImportExceptionQueueView`, `DataQualityFrameworkView`, `DuplicateMatchingRulesView`, `SourceProvenanceView`, `ExcelCsvImportView`, and `DataMigrationChecklistView` all fall back to volatile in-memory state (`lastSisSyncReceipt`, `chrome.storage.session`) or hardcoded dates (`lastSuccessfulSyncAt = '2026-02-24T12:30:00Z'`). On page reload, sync receipts, resolved exceptions, duplicate merges, and DQI runs vanish.
- **Masking & Silent Omission Defects (`J7–J10`):**
  - Blank `procedureName` defaults to `'SIS Imported Procedure'` (`sisChromeExtractorService.js:206, 2008`) instead of flagging missing procedure text.
  - Unresolved `resolvedSurgeon === null` inserts `surgeon_id: null` with plain text `doctor_name`; unresolved `resolvedPayer === null` omits `primary_payer_id` without explicit `UNMAPPED_PAYER` / `UNMAPPED_SURGEON` queue alerts in `SisChromeExtractorPanel.jsx`.
  - Valid-format CPT codes absent from `cpt_codes` render as `CPT <code>` without raising an unmapped-CPT exception ticket in `buildLiveDataQualityAudit`.
- **Critical Timezone Drift (`J19`):**
  - `sisCompleteExtractor.js:52` & `sisChromeExtractorService.js:2003` use UTC (`new Date().toISOString().slice(0, 10)`).
  - `sisChromeExtractorService.js:80-83` parses local dates then calls `.toISOString().slice(0, 10)` (UTC day-shift risk after 7–8 PM ET!).
  - `liveCaseLogAnalyticsService.js` mixes browser-local `new Date(iso + 'T00:00:00').getDay()` (`L840`), UTC `T00:00:00Z` (`L885`), and a hardcoded naive `'2026-12-10'` reference date (`L135`).
  - `v6.5/ledger-worker.js:35-59` hardcodes `'America/New_York'`.
- **Data Freshness Dropped Live (`J18`):** `dataQualityFrameworkService.js:267` defines a `TIMELINESS` dimension (15% weight), but `buildLiveDataQualityAudit` (`liveCaseLogAnalyticsService.js:3600-3605`) replaces the 6 dimensions with 4 and **drops `TIMELINESS` & `UNIQUENESS` completely**.

---

## 3. Automated Test & Verification Coverage (`tests/` — 188 Files, 3,105 Tests)

1. **Test Runner & Scope:** `package.json` runs `node --test tests/**/*.test.js` across **188** files containing **3,105** `test`/`it` cases, plus 7 isolated Node test scripts (`164` assertions) inside the `v6.5` extension folder excluded from `npm test`.
2. **Real Integration Blind Spots:**
   - **0 Live Database / SQL Execution Tests:** Migrations `001`–`175`, RLS policies, and PL/pgSQL RPCs (`fn_*`) are checked only via `fs.readFileSync` substring/regex assertions — never executed against PostgreSQL. Even the 18 test files importing `supabase.js` run with `ENV = {}` (`try/catch` unconfigured Proxy) and fall back to in-memory seed arrays.
   - **0 DOM / React Render Tests:** No `jsdom`, `@testing-library/react`, `Playwright`, or `Puppeteer` harness exists in `package.json` (`12` views were crashing at runtime in Chrome despite `node --test` reporting green on mock service tests!).
   - **0 Live Chrome / SIS E2E Tests:** `v6.5/VALIDATION.md` confirms unpacked Playwright testing failed to detect the extension service worker and `chrome://extensions/` was policy-blocked; real SIS pages, scanned vs text PDF ledgers, and missing Edge Functions remain unverified end-to-end.

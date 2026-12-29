# SIS Per-Surgery Extraction Fix Plan

**Status:** Phase 1 Complete — Awaiting User Approval (`Y/N`) before editing any code  
**Branch:** `feat/enterprise-ux-presentation-redesign`  
**Audit Source:** Phase 1 `SIS Extraction Pipeline Explorer` (`research` subagent)

---

## Executive Summary — Why Assistant SHA Misses Per-Surgery Details

Every symptom reported traces to **6 concrete root causes** in the Assistant SHA → Bridge → v6.5 Chrome Extension → App pipeline:

1. **Grid-Only Scraping (`CPT: None`, `$0.00`):** `compare_sis_vs_asc_date` and `verify_surgical_cases_against_sis` (`src/App.jsx:2581-2750`) only call `requestSisDateExtract()`, which scrapes **Schedule Grid tile text only** (`shaParseGridRows`, `sha-bridge-worker.js:80-175`). It **never** opens Case Details, Facesheet, or Patient Ledger per surgery — so `cptCodes`, payer, anesthesia, billed/paid amounts, and actual times are never captured.
2. **Single-Day-Only Deep Extraction:** `extract_sis_case_ledgers` (`assistantControlRegistry.js:456-468`, `1904-1955`) accepts only **one date**, even though `batch.js` (`startMonth`/`runMonth`) and `range.js` (`startRange`/`runRange`) already support month/range runs. No SHA bridge action exposes month/range ledger start.
3. **Extracted Fields Dropped in Transit:** Even when Case Details extracts `primaryInsurance`, `refPhysician`, `anesthesia`, and `orTimeBooked`, `shaHandleGetLedgerBatchStatus` (`sha-bridge-worker.js:1656-1686`) omits top-level `primaryInsurance`/`refPhysician`, `mapV65UnifiedRecordIntoDatasets` (`sisChromeExtractorService.js:1330-1365`) drops `anesthesia`/`refPhysician`/`orTimeBooked`, and `batch.js:488-493` zeroes out `invoice` for any status other than literally `'COMPLETE'`.
4. **Mid-Batch Aborts & Divergent MRN Regexes:** `batch.js:295-298` (`scheduleSnapshot`) uses a weaker MRN regex than `gridCases()` (`batch.js:23-41`), causing false `"missing queued MRNs"` errors. Any single `returnToOriginalSchedule()` failure (`batch.js:591`) **halts the entire day** and skips all remaining cases.
5. **No CPT / Diagnosis / Intra-Op Tab Reading:** `extractCaseDetails()` (`batch.js:158-218`) and `shaExtractOpenCaseDetails()` (`sha-bridge-worker.js:2285-2367`) only scan basic popup labels — CPT codes are only ever guessed from the Patient Ledger PDF later. Future/unbilled cases (like December 2026) produce zero CPT codes.
6. **Timeout, Cap & Connectivity Mismatches:**
   - `sisLiveAgentBridge.js:534-536` times out at **120s** for `>7` days while `Chatbot.jsx`/`gemini.js`/`geminiLiveAudio.js` allow **180s** — and `sha-bridge-worker.js:667-671` waits up to **18s/day** (up to 558s for 31 days!).
   - `bookingGridProbe` (`ledger-cloud.js:404-418`) marks `loading = true` for ANY visible spinner anywhere on the page, causing `"didn't stabilize within ten seconds"` timeouts.
   - `MAX_SAFE_VISUAL_REF_ID` is **60** in `sisLiveAgentBridge.js:21` vs **80** in `sha-bridge-worker.js:12` (elements 61–80 silently stripped/rejected).
   - `geminiLiveAudio.js:23` compacts tool responses to `14,000` chars (slicing case arrays to `15`/`8` items on busy months).
   - `EXTENSION_PING_TIMEOUT_MS = 3500` with single 250ms retry drops waking MV3 workers into `"live browser connectors offline"`.
   - Two unpacked extensions (`chrome-extension/` v1.0.0 and `ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix` v6.5.1) match identical URLs and share `asc_sis_staged_payload`.

---

## Phase 2 Implementation Tracks (Parallel After Approval)

### Track A — Bridge Timeouts, Stability & Element Cap Alignment (`backend-specialist` / app bridge)
- **Files:** `src/services/sisLiveAgentBridge.js`, `src/lib/geminiLiveAudio.js`, `src/services/assistantControlRegistry.js`
- **Changes:**
  1. Align `requestSisDateExtract` timeout (`>= 180000ms`) and chunk multi-week ranges (`<= 7 days` per extension round-trip) with per-chunk merging so 31-day scans never hit timeouts.
  2. Align `MAX_SAFE_VISUAL_REF_ID` (`60` → `80`) to match `SHA_MAX_SAFE_ELEMENTS`.
  3. Increase/retry `EXTENSION_PING_TIMEOUT_MS` cleanly for waking MV3 workers and emit a clear diagnostic when legacy v1 extension conflicts or tab needs refresh.
  4. Raise `buildDeidentifiedVerificationReport` finding cap or summarize overflow clearly while preserving Zero-PHI rules; keep `PARTIAL_GRID_ONLY` explicitly flagged so Assistant SHA never presents `$0.00` / `CPT: None` grid-only rows as complete.
  5. Extend `extract_sis_case_ledgers` tool declaration to accept `startDate` / `endDate` / `period` (calling the new range batch bridge action when multi-day).

### Track B — v6.5 Chrome Extension Core Fixes (`extension-specialist` / `backend-specialist`)
- **Files:** `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js`, `batch.js`, `ledger-cloud.js`, `pdf-ledger.js`, `adapters.js`
- **Changes:**
  1. Unify MRN extraction across `gridCases()`, `scheduleSnapshot()`, and `shaParseGridRows()` into a single consistent helper so `returnToOriginalSchedule()` never falsely aborts mid-batch.
  2. Make `runBatch()` recoverable per case: retry `alignGridDate` before halting; keep partial `caseDetails` on `NEEDS_REVIEW` cases instead of dropping extracted fields; preserve `invoice` whenever present regardless of status string.
  3. Expose `START_LEDGER_RANGE` / month batch action in `sha-bridge-worker.js` reusing existing `batch.js` / `range.js`.
  4. Extend `extractCaseDetails()` / `shaExtractOpenCaseDetails()` to extract CPT codes, ICD-10 diagnosis, and actual/intra-op timestamps when present on the Case Details dialog/tabs (even before an invoice PDF exists), and preserve `primaryInsurance`, `refPhysician`, `anesthesia`, `orTimeBooked`, `caseIdStatus`, `caseIdReason`, and `failedStage` in `shaHandleGetLedgerBatchStatus`.
  5. Scope `bookingGridProbe` loading selector in `ledger-cloud.js` to the calendar/grid container instead of the entire `document`.
  6. Derive `pdf-ledger.js` column X-boundaries from actual PDF header positions when available (keeping existing coordinates only as fallback).
  7. Replace silent `catch {}` blocks in `shaBuildVisualExtraction` / `shaHandleCaptureTracker` with structured error fields for diagnosability.

### Track C — App Field Mapping, Non-Destructive Refresh & Tests (`frontend-specialist` + `test-engineer`)
- **Files:** `src/services/sisChromeExtractorService.js`, `src/App.jsx`, `src/components/SurgeryScheduler.jsx`, `tests/sis-extraction-fixes.test.js`
- **Changes:**
  1. Preserve `primaryInsurance`, `refPhysician`, `anesthesia`, `orTimeBooked`, `caseIdStatus`, `caseIdReason`, and `failedStage` inside `mapV65UnifiedRecordIntoDatasets()`, and persist `endTime` where supported.
  2. In `App.jsx` (`verifySurgicalCasesAgainstSis`), log/surface optional ledger batch merge errors instead of swallowing them silently, and clearly instruct Assistant SHA when results are `PARTIAL_GRID_ONLY` to offer/trigger `extract_sis_case_ledgers`.
  3. In `SurgeryScheduler.jsx`, replace `window.location.reload()` after loading staged SIS cases with a non-destructive state refetch so Assistant SHA stays connected.
  4. Add `tests/sis-extraction-fixes.test.js` covering:
     - `MAX_SAFE_VISUAL_REF_ID === SHA_MAX_SAFE_ELEMENTS` (`80`)
     - `requestSisDateExtract` timeout parity & `<=7` day chunking
     - `gridCases` vs `scheduleSnapshot` MRN parity
     - `mapV65UnifiedRecordIntoDatasets` preserving `primaryInsurance`, `refPhysician`, `anesthesia`, `orTimeBooked`
     - `PARTIAL_GRID_ONLY` reporting when CPTs/prices are missing
     - Legacy v1 vs v6.5 diagnostic clarity

---

## Out of Scope / Safety Guardrails
- **HIPAA Zero-PHI preserved:** No raw patient names, MRNs, SSNs, or DOBs sent to Gemini.
- **No deletion of legacy `chrome-extension/` folder** without user confirmation (will document clearly to disable v1.0.0 in `chrome://extensions` and load only `v6.5.1`).
- **No DB migrations or destructive changes** to existing Supabase records.
- **No production deploy / merge to `main`.**

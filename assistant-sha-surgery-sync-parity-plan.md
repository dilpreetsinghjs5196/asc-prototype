# Assistant SHA Surgery Extraction & DB Sync Parity Plan

> **Task:** Check if Assistant SHA can fetch each surgery per **month** or per **day** from SIS and match against our ASC database (`public.surgeries`) just like **OR Block Schedule**, and plan full parity fixes.
> **Phase:** Phase 1 — Audit complete, plan created (awaiting user approval before editing code).

---

## 1. Current State Summary: Block Schedule vs. Surgical Cases

| Capability | OR Block Schedule (Benchmark) | Surgical Cases (Today) |
|---|---|---|
| Fetch per **Day** or **Full Month (31d)** via Assistant SHA | **Yes** (`extract_sis_block_schedule`) | **Partial** — `check_sis_date_data`, `compare_sis_vs_asc_date`, `verify_surgical_cases_against_sis` exist, **but killed at 28s!** |
| `period: 'day' \| 'week' \| 'month'` / `year` / `month` params | **Yes** (`normalizeSisBlockDateRange`) | **No** — requires explicit `startDate` / `endDate` |
| Outer AI timeout (Text + Live Voice + Chatbot) | **135s** | **28s BUG** — regex omits all 3 surgery date-range tools |
| Fast `#crIconAddDay` stepping in extension | **Yes** (skips closed days cleanly) | **No** — `EXTRACT_DATE_GRID` uses `alignGridDate` and thrashes on closed days |
| Smart surgeon matching (surname + canonical/ID fallback) | **Yes** (`findSurgeon` + `sameSurgeonRecord`) | **Partial** — `isSameSurgeon` lacks canonical/ID fallback for legacy `surgeon_id: null` rows |
| Non-operative guard (`"Prysi vacation"`, `"closed"`) | **Yes** (`SKIPPED_NON_BLOCK`) | **No** |
| Overlap `CONFLICT` detection & replace toggle | **Yes** | **No** |
| Unmatched surgeon / patient guard at commit | **Yes** (skips unmatched + reports error) | **No** (can insert orphan surgery rows with null `patient_id` / `surgeon_id`) |
| Safe `UPDATE` without dropping fields or `$0` overwrites | **Yes** | **NO — 2 critical bugs** (see Section 2) |
| 1-Click Review & Load Card inside page | **Yes** (`ORBlockSchedule.jsx`) | **No** — redirects to `SisIntegrationView.jsx`, **0** SIS UI inside `SurgeryScheduler.jsx` |
| Full-month deep Case Details + Ledger PDFs | N/A | **No** — `extract_sis_case_ledgers` is **single-day only** (`MONTH_START`/`RANGE_START` exist in extension UI only) |
| `Zero-PHI` guarantee to AI | **Yes** | **Yes** (note: `caseFindings` capped at 40 cases/month) |

---

## 2. Critical Bugs Confirmed by 3 Auditors

1. **28-Second Timeout Kills Multi-Day Surgery Tools**
   - [Chatbot.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/Chatbot.jsx#L333-L354), [gemini.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/gemini.js#L365), [geminiLiveAudio.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/geminiLiveAudio.js#L47)
   - All three use `/extract_sis|ledger_batch|capture_sis_tracker/i ? 135000 : 28000`, omitting `check_sis_date_data`, `compare_sis_vs_asc_date`, and `verify_surgical_cases_against_sis`.
2. **Silent Drop of Non-Billing Fields on Surgery `UPDATE`**
   - [sisChromeExtractorService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/sisChromeExtractorService.js#L2971-L2977): `persistSurgeryPatch` routes the **entire** patch to `db.updateSurgeryBillingAndPayment` whenever *any* billing key is present.
   - `normalizeSurgeryBillingPatch` ([supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js#L220-L370)) strips ALL schedule/clinical fields (`date`, `or_room`, `start_time`, `actual_start_time`, `actual_end_time`, `duration_minutes`, `turnover_time`, `cpt_codes`, `procedure_name`, `doctor_name`, `surgeon_id`, `patient_id`, `payment_model`, `specialty`, `case_number`).
3. **`$0` Overwrites of Existing Non-Zero Billing/Discount/Cost Values**
   - `buildCaseSparseUpdatePayload` ([sisChromeExtractorService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/sisChromeExtractorService.js#L2876-L2907)) uses `!= null` instead of `> 0` for numeric currency fields (`discount_amount`, `expected_reimbursement`, `billed_amount`, `insurance_paid`, `patient_paid`, `supplies_cost`, `implants_cost`, etc.), allowing unbilled `$0` rows to wipe real ASC values.
4. **Stale Surgeon Matching & Missing Conflict/Non-Op/Patient Guards**
   - `isSameSurgeon` ([sisChromeExtractorService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/sisChromeExtractorService.js#L2283-L2292)) lacks canonical/ID fallback (`"BURMEISTER"` vs `{ surgeon_id: null, doctor_name: "Dr. William Burmeister" }`).
   - `parseCaseTableRow` skips `discountAmount`.
   - `CASE_NUMBER` tier doesn't guard against two SIS rows matching one DB row; `DATE_SURGEON_ROOM_TIME` greedily matches when `startTime` is missing.
   - No `isNonSurgeonBlockLabel`, no time/OR `CONFLICT` detection, no `UNMAPPED_PATIENT` exception, no `payment_model` Self-Pay flip guard.
5. **No 1-Click Staged Review & Load Card Inside Surgical Cases**
   - [SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx) has zero SIS pull/staging/review UI (unlike [ORBlockSchedule.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/ORBlockSchedule.jsx)).
6. **Extension Grid Speed & Legacy `STAGED_STORAGE_KEY` Crash**
   - `shaHandleExtractDateGrid` ([sha-bridge-worker.js](file:///d:/asc-prototype%20(2)/asc-prototype/chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js#L449-L470)) uses `alignGridDate` instead of `#crIconAddDay`, drops `endTime` from `rawTables[]`.
   - Legacy [chrome-extension/asc_bridge.js](file:///d:/asc-prototype%20(2)/asc-prototype/chrome-extension/asc_bridge.js#L2) lacks an IIFE wrapper (the v6.5 hotfix copy *is* already IIFE-safe).
   - `sisLiveAgentBridge.js:1592` stamps `'6.5.0'` instead of `'6.5.1'`.
7. **Stale Test Fixture**
   - [tests/sis-chrome-extractor.test.js](file:///d:/asc-prototype%20(2)/asc-prototype/tests/sis-chrome-extractor.test.js#L192-L225): mock block lacks `resolvedSurgeon`, failing `receipt.inserted` (`0 !== 1`).

---

## 3. Proposed Phase 2 Fix Plan (After User Approval)

### Group A — Tool Timeouts, Date-Range Parity & Bridge
1. **`Chatbot.jsx`, `gemini.js`, `geminiLiveAudio.js`**: Expand long-running SIS tool timeout regex to include `check_sis_date_data`, `compare_sis_vs_asc_date`, and `verify_surgical_cases_against_sis` (bump ceiling to `180000ms` for 31-day + optional tracker).
2. **`assistantControlRegistry.js` & `sisLiveAgentBridge.js`**:
   - Add optional `period` (`day` | `week` | `month`), `year`, `month` params to `check_sis_date_data`, `compare_sis_vs_asc_date`, and `verify_surgical_cases_against_sis` (reusing `normalizeSisBlockDateRange`).
   - Add dedicated `stageSisCasesForScheduler` (`asc_sis_staged_cases_payload` + `CustomEvent('asc_sis_cases_staged')`) mirrored to `asc_sis_staged_payload`.
   - Update `'6.5.0'` → `'6.5.1'` in `stageSisPayloadForReview`.
   - Add `openSurgeryScheduler` option so Assistant SHA can open **Surgical Cases** directly with the 1-click staged review card ready!

### Group B — Safe, Accurate Surgery Matching & Commit
3. **`src/services/sisChromeExtractorService.js`**:
   - Fix `persistSurgeryPatch`: split `patch` into `corePatch` (→ `db.updateSurgery`) and `billingPatch` (→ `db.updateSurgeryBillingAndPayment` with `{ strictColumns: true }`) so NO schedule/clinical/`payment_model` field is ever silently dropped!
   - Fix `buildCaseSparseUpdatePayload`: guard currency fields (`discount_amount`, `expected_reimbursement`, `billed_amount`, costs, paid/pending/balance) so unbilled `$0` SIS rows never overwrite existing non-zero ASC values.
   - Protect existing `Self_Pay` / `Cosmetic_Fixed` `payment_model` from being flipped to `Insurance` by stray payer text.
   - Upgrade surgical case `isSameSurgeon` to match OR Block Schedule's canonical/ID fallback (`findSurgeon` + `canonicalOwnerKey`), check `isUnmatched` in Tier 1 `CASE_NUMBER`, stop greedy match when `startTime` is missing in Tier 3, filter non-operative labels (`SKIPPED_NON_CASE`), detect overlapping room/time `CONFLICT`s, and emit `UNMAPPED_PATIENT` / block unmatched-surgeon commits (with manual override dropdown).
   - Extract `discountAmount` in `parseCaseTableRow` when present.

### Group C — 1-Click SIS Review & Load Card Inside Surgical Cases
4. **`src/components/SurgeryScheduler.jsx` + `src/components/SurgeryScheduler.css`**:
   - Mirror `ORBlockSchedule.jsx`'s proven UX:
     - Compact **SIS Surgery Sync** toolbar (`Day` / `Week` / `Full Month` pills + date picker + **`Pull SIS Surgeries`** button).
     - Listens to `asc_sis_cases_staged` (triggered by Assistant SHA or the button).
     - **1-Click Staged Surgeries Review & Load Card** showing summary pills (`Extracted`, `Matched`, `New`, `Updates`, `Already Synced`, `Conflicts`, `Unmatched Surgeon/Patient`, `Skipped`), expandable table with manual surgeon override dropdowns & conflict replace toggle, **`Clear Staged`**, and **`Load N Matched Surgeries into Case Log`**.
   - Auto-switches Monthly Case Logs to the extracted month.

### Group D — Chrome Extension Speed & Legacy Fix
5. **`chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/sha-bridge-worker.js`**:
   - Upgrade `shaHandleExtractDateGrid` to fast `#crIconAddDay` forward stepping (skipping closed days cleanly like `EXTRACT_BLOCK_SCHEDULE`) and include `endTime` in `rawTables[]`.
6. **`chrome-extension/asc_bridge.js`** (legacy):
   - Wrap top-level declarations in an IIFE so accidental dual-extension loads cannot throw `Identifier 'STAGED_STORAGE_KEY' has already been declared`.

### Group E — Tests & Verification
7. Update `tests/sis-chrome-extractor.test.js:192-198` (add `resolvedSurgeon` so block commit test passes) and add regression tests for:
   - `persistSurgeryPatch` preserving non-billing fields alongside billing fields
   - `$0` non-overwrite guard on `discount_amount` / `expected_reimbursement` / costs
   - Canonical surgeon fallback & `Self_Pay` preservation on case diffs
   - Timeout regex covering all 3 surgery range tools (`180s`)
   - `period: 'day'|'week'|'month'` normalization on surgery tools
8. Run relevant test suites, ESLint, `security_scan.py .`, and `npm run build`.

*(Note: Deep multi-day Case Details + Patient Ledger PDF click-through via Assistant SHA is intentionally kept as a separate follow-up phase since `MONTH_START`/`RANGE_START` require an async job runner taking several minutes.)*

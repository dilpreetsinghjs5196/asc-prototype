# SIS Extension & Assistant SHA End-to-End Fix Plan

> **Created by:** `/orchestrate` Phase 1 (3 parallel read-only specialist audits)
> **Scope:** Chrome Extension (`v6.5.1` + legacy `v1.0` + `.zip`), Assistant SHA ↔ SIS Live Bridge (`App.jsx`, `Chatbot.jsx`, `gemini.js`, `assistantControlRegistry.js`, `sisLiveAgentBridge.js`), and SIS Parsing / Matching / Reconciliation / Staging UI (`sisChromeExtractorService.js`, `SurgeryScheduler.jsx`, `ORBlockSchedule.jsx`, `SisChromeExtractorPanel.jsx`).
> **Status:** ⏸ Awaiting user approval (`Y/N`) before Phase 2 implementation.

---

## Executive Summary

3 specialist agents identified **46 verified findings** (**12 P0 Critical**, **19 P1 High**, **15 P2 Medium**) explaining:
1. Why Assistant SHA reports **"Live browser connectors are offline"** (swallowed `unifiedVerify` errors, 2s deep-probe race, `ok: true` cloud fallback hiding offline state, `38s` vs `180s` timeout conflict, stale `.zip`, legacy `v1.0` confusion, `https://localhost` origin rejection).
2. Why **navigation & staging break** (`stageSisCasesForScheduler` / `stageSisBlocksForCalendar` hijack route back to `sis_integration`, `verifySurgicalCasesAgainstSis` duplicates cases instead of merging, `SisChromeExtractorPanel` re-selects HIGH-exception rows, `SurgeryScheduler` / `ORBlockSchedule` wipe staged state on partial errors).
3. Why **extracted data doesn't match properly** (extension scrapes `.block-event` blocks as cases, swaps positional tile fields, ignores `idx` in `clickGridCase`, aborts whole day on MRN-less tile, swallows `alignGridDate` failures; `App.jsx` `mappedSurgeries` drops `case_number` / `operating_room_id` / `surgeons` / `patient_mrn`; `SurgeryScheduler` passes `payers: []`; `sisChromeExtractorService.js` has greedy standalone `billingRows` matching, `$0` wipes, `Self_Pay` flips, `"BASILE"` overwriting `"Dr. Basile Andrea"`, reversed-name/middle-initial misses, MRN leading-zero misses, missing `surgeon_id` on manual override, and `strictColumns: false`).

---

## Track 1 — Chrome Extension (`v6.5.1` & Packaging)
*Owner: Extension & Worker Specialist*

### P0 Fixes
1. **`ledger-cloud.js:278,357` — Exclude block-time events from surgical cases:**
   - Prefer `.fc-timegrid-event.case-event`; exclude `.block-event` and filter non-case labels so surgeon blocks are never staged as surgeries.
2. **`ledger-cloud.js:335-339` & `sha-bridge-worker.js:85-89` — Smarter tile parsing:**
   - Require MRN label/pattern context instead of first standalone 2–12 digit line; detect `Dr.` / `Last, First` surgeon patterns before positional fallback for `patientName` / `procedure` / `surgeon`.
3. **`batch.js:72-75` — Fix `clickGridCase(tabId, mrn, idx)`:**
   - Prefer `els[idx]` when it matches escaped `mrn`; fall back to scanning only unprocessed tile indices.
4. **`batch.js:481` & `sha-bridge-worker.js:1397-1525` — Non-aborting ledger batch + range status:**
   - Quarantine MRN-less tiles as `NEEDS_REVIEW` instead of aborting the whole day in `startBatch()`; expose `monthState`/range status safely in `shaHandleGetLedgerBatchStatus`.
5. **`sha-bridge-worker.js:450-481,500-519` — Real `alignGridDate` & `#crIconAddDay` error handling:**
   - Stop swallowing `alignGridDate()` failures as `skipped_closed`. Mark failed/stalled `#crIconAddDay` dates as `unavailable` and `continue` (no 10s wait on wrong date).

### P1 / P2 Fixes
6. **`sha-bridge-worker.js:232-238,304-324` — Actionable `shaHandlePing({ deep: true })`:**
   - Capture `lastVerifyError` and `timedOut` instead of silently returning `tabConnected: false`.
7. **`sha-bridge-worker.js:1445-1450` — Check `waitForVerifiedBookingGrid()` result** before calling `startBatch(tabId)`.
8. **`sha-bridge-worker.js:15-17,44-49` & `manifest.json:23-39` — Allow `https://localhost` / `https://127.0.0.1`.**
9. **`sha-bridge-worker.js:12,1779,1815-1900` — Reserve `shaScanZeroPhiDom()` element slots** for date arrows, Facesheet, active modal, surgery cards, tabs, and pagination before sidebar links.
10. **`batch.js:291,302,479` — Real dedup key (`appointment_id` or `mrn + raw`), ISO-normalized date comparison in `returnToOriginalSchedule`, drop hardcoded `/Gemini/` path assumption.**
11. **`range.js:5` — Allow backward alignment** via `alignGridDate(tab.id, next)`.
12. **`ledger-worker.js:6,14` & `batch.js:742-761` — Add `sender.id` / extension-origin checks** on legacy listeners; remove dead `chrome.storage.local` read at `ledger-worker.js:14`.
13. **Legacy `chrome-extension/manifest.json:6-11` — Add `tabs`/`host_permissions`** (or clearly mark deprecated) and **rebuild `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix.zip`** after all edits.

---

## Track 2 — Assistant SHA ↔ SIS Live Bridge ↔ `App.jsx`
*Owner: Backend/Bridge Specialist*

### P0 Fixes
1. **Fix Navigation Hijack (`sisLiveAgentBridge.js:1584-1591,1637,1702`, `App.jsx:2052-2058`):**
   - Add `broadcastExtensionEvent` / `skipAutoNavigate` flag so `stageSisBlocksForCalendar()` and `stageSisCasesForScheduler()` do **not** trigger `App.jsx`'s global `setActiveTab('sis_integration')` override.
2. **Preserve matching keys in `App.jsx` `mappedSurgeries` (`App.jsx:3119-3123,3146,3190-3266`):**
   - Forward `case_number`, `operating_room_id`, `operating_rooms`, `surgeons`, `patient_mrn`, `prior_auth_status`, and `pre_op_diagnosis`.
   - Fix `formatDoctorName(null)` returning `'Unknown'` (return `''` so `surg.doctor_name` fallback actually runs).
3. **Merge (never duplicate) ledger/tracker records in `verifySurgicalCasesAgainstSis` (`App.jsx:2764-2785`):**
   - Match & enrich existing grid cases by `caseId` / `date+mrn` / `date+orRoom+startTime` instead of pushing raw records into `mergedPayload.records`; fix date-range overlap check and guard missing bounds.
4. **Fix `gemini.js` `turnDeadline` (`gemini.js:324,329,351-353,393`):**
   - Exclude long-running SIS tool execution time from the `38s` `turnDeadline` (extend deadline after each SIS tool call) and give post-extraction synthesis adequate timeout.

### P1 / P2 Fixes
5. **Offline fallback honesty (`sisLiveAgentBridge.js:565-591`, `App.jsx:2617`, `assistantControlRegistry.js:1726-1727,1787`):**
   - Return `ok: false` (`status: 'OFFLINE'`, `offlineFallback: true`) when live connectors are offline and `0` cloud-staged batches exist; always include `ping.actionableError` prominently.
6. **Accept standalone `date` param (`assistantControlRegistry.js:1688-1698,1744-1754,1999-2009`):**
   - Route `safeArgs.startDate || safeArgs.date` properly in `check_sis_date_data`, `compare_sis_vs_asc_date`, and `verify_surgical_cases_against_sis`.
7. **Stop swallowing `local.error` & prevent `source` overwrite (`sisLiveAgentBridge.js:503,595,656,787,840`).**
8. **Zero-PHI summary completeness (`sisLiveAgentBridge.js:89-125,1264-1275,1346-1369`):**
   - Add `sourcesChecked` and `error` to `SAFE_DIFF_FIELDS`; compute `extractionQuality` accurately; include safe non-PHI fields (`procedureName`, `cptCodes`, `payerName`, `durationMinutes`, `startTime`, `endTime`, `billedAmount`, `paidAmount`) in `buildDeidentifiedVerificationReport`.
9. **Sync `Chatbot.jsx` after SIS commits (`Chatbot.jsx:379-388,400,640`):**
   - Invalidate `Chatbot.jsx`'s 5-minute DB cache on `asc_sis_cases_staged` / SIS commit events and preserve `actionBadge` in `handleControlToolCall`.

---

## Track 3 — Parsing, Matching, Reconciliation & Staging UI
*Owner: Matching & Frontend Specialist*

### P0 Fixes
1. **Fix standalone `billingRows` matching (`sisChromeExtractorService.js:2425-2490`):**
   - Reuse `findSurgeon`, `findPatient`, `isSameSurgeon`, and `matchedSurgeryIds`; require `candidates.length === 1` for `(date, surgeon)` fallback; attach `existingPaymentModel` and `existingNotes`.
2. **Protect financials & `Self_Pay`/`Cosmetic_Fixed` on standalone billing updates (`sisChromeExtractorService.js:2446-2475,2902-2941,3112-3129`):**
   - Add `> 0` non-wipe guards consistently, enforce `existingIsSelfPay` protection, and pass `{ isSelfPay }` to `persistSurgeryPatch` in step 3.
3. **Pass live `payers` and `dateRange` into `SurgeryScheduler.jsx` (`SurgeryScheduler.jsx:152-163,246-252`):**
   - Load `db.getPayers(facilityId)` (or accept prop from `App.jsx`) and pass `dateRange: stagedSisCases.stagedMeta`.
4. **Stop `SisChromeExtractorPanel.jsx` from overwriting `cleanMatchIds` selection (`SisChromeExtractorPanel.jsx:387-390,718-733`):**
   - Preserve explicit `cleanMatchIds` selection when loading a cloud batch so HIGH-severity exception rows are never auto-selected.

### P1 / P2 Fixes
5. **Preserve full `doctor_name` (`sisChromeExtractorService.js:1868-1874,2760,2823`):**
   - Use `formatCanonicalSurgeonName(item.resolvedSurgeon)` on insert; never overwrite multi-token `existing.doctor_name` (e.g. `"Dr. Basile Andrea"`) with bare `"BASILE"`.
6. **Fix `findSurgeon` & `isSameSurgeon` (`sisChromeExtractorService.js:1609-1615,2267-2281`):**
   - Check swapped `"Last First"` order (with middle initials), use `String(...)` ID equality, remove unused 2nd arg, fix dead string fallback.
7. **Align diff vs commit guards (`sisChromeExtractorService.js:1818-1834,1941-1955,2834-2867,3228-3243`):**
   - Apply non-zero and `existingIsSelfPay` guards during diffing so no permanent fake `UPDATE`s / HIGH `FIELD_CONFLICT`s appear.
8. **Persist `surgeon_id` on manual `overrideSurgeonName` (`sisChromeExtractorService.js:3055,3088,3099`).**
9. **Upgrade `reconcileCasesAndBilling` (`sisChromeExtractorService.js:1733-1790`):**
   - Resolve surgeons via `findSurgeon` and add unique `(date, normalizedMrn)` join before falling back to `unmatchedBilling`.
10. **Fix `normalizeCaseRecord` `paymentStatus` derivation (`sisChromeExtractorService.js:612-621`):**
    - Pass merged `patientPaid` (including `patientPrepayment`) into `derivePaymentStatus`.
11. **Stop clearing staged state on partial errors (`SurgeryScheduler.jsx:345-355`, `ORBlockSchedule.jsx:254-264`):**
    - Only clear staged data when `receipt.errors.length === 0`; avoid blind `window.location.reload()` hiding error banners.
12. **Default `strictColumns` safely in `persistSurgeryPatch` (`sisChromeExtractorService.js:2959-2962`).**
13. **P2 polish:**
    - Normalize MRN leading zeros/prefixes & reject ambiguous name-only matches (`findPatient`, Tier 2).
    - Always extract `mrnSegment` from `rec.title` when `mrn` is empty; do not assign ambiguous `totalBalance` to `insurancePending` on Self-Pay/Cosmetic cases (`L1116-1124,1290,1386-1398`).
    - Use `normalizeDateISO` / `normalizeTimeHHMM` in `blockRows` (`L2171-2191`).
    - Add `|| s.name` fallback in `ORBlockSchedule.jsx:108`.
    - Add `discount_amount` & `payment_model` to `billingRows` comparable (`L2443-2476`).
    - Wire or remove unused `preOpDiagnosis`; handle UTC ISO offsets in `normalizeTimeHHMM` (`L160-175`).
    - Require `pk.length >= 3` in `findPayer` substring fallback (`L1645-1649`).

---

## Track 4 — Tests, Security Scan & Packaging
*Owner: Test & QA Specialist*

1. Add unit tests covering:
   - `"Last First"` names (`"Dr. Basile Andrea"` vs `"BASILE"`, with/without middle initials) and non-overwrite of `doctor_name`.
   - 4-digit MRNs (`"2288"`, `"2340"`, `"2385"`), leading-zero/prefix variants, MRN extraction from `title`.
   - Standalone `billingRows` multi-case same-day guard, `matchedSurgeryIds` exclusion, `$0` non-wipe, `Self_Pay`/`Cosmetic_Fixed` protection.
   - `overrideSurgeonName` persisting `surgeon_id`.
   - `patientPrepayment` → `paymentStatus` derivation.
   - `blockRows` timestamped dates & unpadded times.
   - `strictColumns` default in `persistSurgeryPatch`.
   - Offline fallback returning `ok: false` + `actionableError`.
   - Standalone `date` param validation in `assistantControlRegistry.js`.
   - Non-hijack `stageSisCasesForScheduler` / `stageSisBlocksForCalendar`.
   - `verifySurgicalCasesAgainstSis` dedup merge (no duplicate cases).
2. Rebuild `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix.zip` from updated `v6.5.1` folder.
3. Verify:
   - `node --check` on every `.js` file in `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/`
   - `node --test tests/sis-chrome-extractor.test.js tests/assistant-surgery-sync-parity.test.js tests/billing-payment-modal.test.js`
   - `eslint` on all edited JS/JSX files
   - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .` (confirm no new findings vs baseline `176`)
   - `npm run build`

---

## Verification Constraints
- **Zero-PHI to AI** (45 CFR §164.514): patient names/MRNs/DOBs stay strictly local in browser staging.
- **Zero-Purple Ban** in any UI changes.
- **No Git commit/push** without explicit user request.
- After build & `.zip` rebuild: user must **reload the unpacked `v6.5.1` extension** (or reinstall from new `.zip`) and **upload latest `dist/`** to Hostinger (`asc-management.japnaazsoftware.com`).

# Quarterly CPT Date-of-Service (DOS) Pricing Plan

> **Task:** Fix quarterly CPT pricing (`Q1`–`Q4`) across the entire system so adding/updating a Q2/Q3/Q4 price never overwrites Q1, every surgery prices strictly by its **Date of Service (`surgery.date`)**, and analytics / Assistant SHA / SIS sync all read the right quarterly rate.
> **Phase:** Phase 1 — Audit complete, plan created (awaiting user approval before editing code).

---

## 1. Confirmed Findings (Cross-Verified by 3 Auditors)

| Layer | Current Status | Critical Bugs / Gaps |
|---|---|---|
| **DB Schema (`017`, `018`, `022`)** | **Ready** | `cpt_code_versions` + `cms_asc_releases` (`Q1`–`Q4`) + overlap trigger (`022`) already exist! **Gap:** `public.surgeries` has no quarter/version stamp (line-level `surgery_procedures` does). |
| **DB Writes (`supabase.js` + RPC `151`)** | **BROKEN (data loss!)** | `_syncCptMasterAndVersion` (`2173-2191`), `syncVersionRate` (`2284-2305`), `updateCPTCode` date patch (`2246-2251`), AND SQL RPC `fn_update_or_override_cpt_code` (`151:247-260`) update `cpt_code_versions` by `(cpt_master_id, facility_id)` with **NO date filter** — editing one quarter overwrites **ALL** quarters! |
| **DOS Fallbacks (`supabase.js`)** | **Broken** | `resolveASCProcedurePricing` fallback (`2561-2565`) & `syncSurgeryProcedures` missing-ID lookup (`4088-4099`) ignore `dos` and `facility_id`; `resolveCPTPricing` fallback (`2036-2055`) omits `facility_id`. |
| **`App.jsx` Loader** | **Broken** | `App.jsx:3096` calls `db.getCPTCodes(currentFacId)` with `dos = null, includeTerminated = false` — terminated Q1 historical rows are stripped on load! |
| **`SurgeryScheduler.jsx`** | **Broken** | All 5 lookups (`handleEdit`, `handleSubmit`, `handleCptChange`, `calculateSurgeryFinancials`, preview) use flat `cptCodes.find(c => c.code === code)` ignoring `surgery.date`. **`handleSubmit` overwrites historical `expected_reimbursement` on save**! CPT dropdown uses `key={c.code}` (duplicate keys for multi-quarter rows). |
| **`financialMetricEngine.js`** | **Safe (snapshot-only)** | Reads frozen `surgery` values only — stays accurate once upstream writers freeze DOS-resolved prices. |
| **`liveCaseLogAnalyticsService.js`** | **Broken** | Flat `buildCptCatalogMap` (`line 1050`, first row wins) used by `groupCasesByPayer`, `getCptWeightsForCase`, `aggregateCasesByCpt`, `buildLivePayerContractPerformance`, and `buildLiveRcmAndLeakage` (`$3,200` fallback!). |
| **`CPTManagement.jsx` / `CPTUpload.jsx` / `MedicareRateExplorer.jsx`** | **Missing Q1–Q4 UX** | No Q1/Q2/Q3/Q4 quick presets, no "Create New Quarterly Version" action, `CPTUpload.jsx` hardcodes `today` & only accepts `.xlsx/.xls`, `MedicareRateExplorer.jsx` ignores selected quarter & hardcodes `dos = today`. |
| **Assistant SHA (`Chatbot.jsx`, `assistantDomainQueryService.js`)** | **Flat lookup** | Loads `includeTerminated: false`; `.find()` / `Map` collapses multiple quarterly rates to 1; `parseQueryFilters` doesn't parse `"Q1 2026"`–`"Q4 2026"`; prompt omits `effective_date` / `termination_date`. |
| **`sisChromeExtractorService.js`** | **No catalog check** | Compares raw numbers vs existing `surgeries` row only; no DOS-effective quarterly rate lookup or variance flag. |

---

## 2. Proposed Phase 2 Implementation Plan (After Approval)

### Foundation — Single Pure Helper + Multi-Quarter Write Fixes
1. **New shared pure helper: `src/utils/cptPricingVersion.js`**
   - `getQuarterForDate(isoDate)` → `{ year, quarter: 'Q1'|'Q2'|'Q3'|'Q4', label: '2026 Q4', startDate, endDate }`
   - `getQuarterDateBounds(year, quarter)` → `{ effectiveDate, terminationDate }` (`Q1`: Jan 1–Mar 31, `Q2`: Apr 1–Jun 30, `Q3`: Jul 1–Sep 30, `Q4`: Oct 1–Dec 31)
   - `buildCptVersionIndex(cptCodes)` → `Map<CODE, version[]>` sorted by `effective_date DESC` (preferring facility-specific rows over global `facility_id IS NULL`)
   - `resolveCptVersionForDate(cptIndexOrList, code, dos, facilityId)` → returns exact version active on `dos` (`effective_date <= dos && (!termination_date || termination_date >= dos)`), never falling back blindly to a different quarter's rate when none matches!
   - `getCptRateForDate(cptIndexOrList, code, dos, facilityId)` → numeric rate + quarter badge metadata.
2. **Fix multi-quarter clobber bugs in `src/lib/supabase.js`**
   - Fix `_syncCptMasterAndVersion`: match `cpt_code_versions` by `(cpt_master_id, facility_id, effective_date)` (and insert a **new** row when the effective date differs instead of overwriting an existing quarter!).
   - Fix `updateCPTCode` (`datePatch` + `syncVersionRate`): scope strictly by `legacy_cpt_id` OR original `(effective_date, termination_date)` so editing Q2 never touches Q1/Q3/Q4!
   - Fix `resolveASCProcedurePricing` fallback, `resolveCPTPricing` fallback, and `syncSurgeryProcedures` missing-ID lookup to filter strictly by `dos` and `facility_id`.
3. **New forward-only SQL migration: `supabase/migrations/199_fix_cpt_version_date_matching.sql`** (+ `_down.sql`)
   - Fixes `fn_update_or_override_cpt_code` so its `UPDATE public.cpt_code_versions` matches `legacy_cpt_id = p_id` OR `(effective_date = v_old_effective_date)` instead of clobbering every quarter for `(cpt_master_id, facility_id)`. *(User runs migration `199` in Supabase SQL Editor after deploy.)*

### Core — App Loader, Surgery Scheduler, Analytics & Assistant SHA
4. **`src/App.jsx`**:
   - Load `db.getCPTCodes(currentFacId, { includeTerminated: true })` so historical Q1/Q2/Q3 versions remain available for DOS lookups on past surgeries (while default views still filter active codes cleanly).
   - Keep `cptTableData` scoped cleanly without clobbering other quarters in `handleUpdateCPT`.
5. **`src/components/SurgeryScheduler.jsx`**:
   - Resolve CPT prices strictly by `formData.date` / `surgery.date` using `resolveCptVersionForDate` in `handleCptChange`, `handleEdit`, `handleSubmit`, `calculateSurgeryFinancials`, and the summary revenue preview.
   - Stop `handleSubmit` from silently overwriting frozen `procedureLines` / historical `expected_reimbursement` on save when the user didn't change the date or CPT codes.
   - Fix duplicate React keys in the CPT dropdown (`key={c.id || `${c.code}-${c.effective_date || ''}`}`), filter/prefer DOS-active version for `formData.date`, and display a small **`2026 Q4 Rate`** badge next to the selected CPT rate!
6. **`src/services/liveCaseLogAnalyticsService.js`**:
   - Replace flat `buildCptCatalogMap` with `buildCptVersionIndex` and pass `s.date` (DOS) in `groupCasesByPayer`, `getCptWeightsForCase`, `aggregateCasesByCpt`, `buildLivePayerContractPerformance`, and `buildLiveRcmAndLeakage` — so Q1 cases always benchmark against Q1 rates and Q2 against Q2!
7. **Assistant SHA (`src/components/Chatbot.jsx` & `src/services/assistantDomainQueryService.js`)**:
   - Load `db.getCPTCodes(facId, { includeTerminated: true })`.
   - Add explicit `Q1 2026`–`Q4 2026` parsing in `parseQueryFilters`.
   - Resolve CPT catalog & MPPR rates by each surgery's `s.date` (DOS) and mention active quarter/effective window in CPT answers and prompt context!
8. **CPT Management & Upload UI (`src/components/CPTManagement.jsx`, `src/components/CPTUpload.jsx`, `src/components/MedicareRateExplorer.jsx`)**:
   - Add **Q1 / Q2 / Q3 / Q4** quick-fill preset pills + year selector in the Add/Edit modal (`CPTManagement.jsx`) and a **"New Quarter Version"** button that pre-fills the CPT code & next quarter dates without overwriting the existing row!
   - Add **Target Quarter / Effective Date / Termination Date** picker + `.csv` support in `CPTUpload.jsx` so uploading Q2/Q3/Q4 schedules terminates prior rows cleanly at the day before `effective_date` instead of hardcoding `today`!
   - Pass selected release's `effective_start_date` as `dos` in `MedicareRateExplorer.jsx` (`handleRunCalculation` + `fetchRates`).

### Tests & Verification
9. **New `tests/quarterly-cpt-dos-pricing.test.js`** verifying:
   - `getQuarterForDate` / `getQuarterDateBounds` for all 4 quarters + leap/year-boundary dates.
   - `resolveCptVersionForDate` returns Q1 rate for `2026-02-15`, Q2 rate for `2026-05-10`, Q4 rate for `2026-12-21`, prefers facility override over global, and fails closed when no version covers DOS.
   - Static & unit guards verifying `supabase.js` `_syncCptMasterAndVersion` / `updateCPTCode` + migration `199` never clobber other quarters.
   - `liveCaseLogAnalyticsService.js` benchmarks Q1 vs Q2 cases against their respective quarterly rates.
   - `assistantDomainQueryService.js` parses `Q1 2026`–`Q4 2026` and resolves CPT rate by DOS.
10. Run relevant test suites, ESLint, `security_scan.py .`, and `npm run build`.

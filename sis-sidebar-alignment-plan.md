# SIS Complete Case-Log Alignment & Sidebar Data Truth Plan

> **Scope:** Plan only (Phase 1). No application `.js`, `.jsx`, `.css`, or `.sql` files are modified in this phase.
> **Core Guarantees:** Strictly non-destructive database operations (zero deletes on existing `surgeries` or `or_block_schedule`/`or_block_definitions`), Companion Chrome Extension + In-App Staging Preview & Conflict Diff UI targeting **SIS Complete Cloud EHR**, and Maestro Zero-Purple UI compliance.

---

## 1. Executive Summary & Sidebar Data Truth Audit Scorecard

An audit of all **158 sidebar menu items** in `src/App.jsx` (`L2326–3544`) and the SIS Complete Chrome Extractor (`src/services/sisChromeExtractorService.js`, `src/components/SisChromeExtractorPanel.jsx`, `src/lib/supabase.js`) shows a sharp split between live case-log-driven analytics and legacy/baseline-seeded modules:

| Category | Count | Truth Status | Summary & Verified Evidence |
| :--- | :---: | :--- | :--- |
| **Category A** (Live + `timeFilter`) | **8** (+4 hidden filter) | **Accurate (Live DB + Filtered)** | `dashboard`, `overview`, `or`, `surgeons`, `cancellations`, `surgeon_intelligence`, `surgeon_financial_scorecard`, `surgeon_implant_variance` consume `filteredSurgeries` (`src/App.jsx:1096`). Four more (`scheduler`, `business_analysis`, `ai_ops_analyst`, `ai_agent`) receive `filteredSurgeries` but have header `timeFilter` controls hidden at `src/App.jsx:4034`. |
| **Category B** (Live DB, Unfiltered / Field Bugs) | **21** | **Partial / Stale Filter / Field Mismatch** | Modules fetch live `db.getSurgeries()` directly on mount (ignoring `filteredSurgeries` and `timeFilter` in `App.jsx:4034`), notably the 8 OR Scheduling engines (`block_releases`, `or_utilization`, `block_utilization`, `booking_accuracy`, `turnover_metrics`, `duration_prediction`, `recoverable_capacity`, `next_best_case` at `App.jsx:6002–6053`). Confirmed field-name bugs in `BookingAccuracyView.jsx:65–66` (`s.scheduled_duration \|\| s.duration`), `RecoverableCapacityView.jsx:70` (`c.duration \|\| 90`), and `SurgeonProfilePage` (`App.jsx:390`, `1697–1960` using unfiltered `surgeonsDetails`). |
| **Category C** (Mock / Baseline / Fallback Arrays) | **85+** | **Simulated / Disconnected from `surgeries`** | Views render `SAMPLE_CASES` (`CaseImplantUsage.jsx:35–63`), `PREFERENCE_CARDS` (`App.jsx:316, 5300`), `WAITLIST_CASES` fallback (`App.jsx:310, 5394`), `cptTableData` default static seed (`App.jsx:1512`), `CaseLogScheduler.jsx`, and Phase 11–17 simulated services across RCM, Payer/CPT/Vendor Intelligence, CFO/P&L, Reporting, Data Quality, and Clearinghouse/HST/SIS baseline adapters. |
| **Category D** (System / Admin / QA / Docs) | **~44** | **Non-Case-Log Operational / Reference** | Facility/user/role/audit management, AI governance docs, QA test plans (`*_test_cases`, `*_test_plan`), onboarding checklists, and settings—expected not to aggregate case logs directly, though some should display a clear scope badge. |

### Key SIS Alignment Diagnosis
Even when SIS Complete data is extracted via `chrome-extension/extractors/sisCompleteExtractor.js` and committed through `commitApprovedSisSync` (`src/services/sisChromeExtractorService.js:588–739`), **case logs do not cleanly align with `surgeries` or downstream sidebar KPIs** because:
1. `commitApprovedSisSync` (`L669`) writes `or: c.orRoom` instead of `or_room` + `operating_room_id`, and overwrites `procedure_name`, `cpt_codes`, `specialty`, `turnover_time`, `surgeon_id` with fallback defaults on updates.
2. `computeSisStagingDiff` (`L365–582`) inspects only 4 case fields (`status`, `duration_minutes`, `start_time`, `expected_reimbursement`), ignoring `patients` (`patient_id`), `payers` (`primary_payer_id`), `cpt_codes`, `procedure_name`, `specialty`, actual timestamps (`actual_start_time`, `actual_end_time`, `actual_duration_minutes`), `turnover_time`, full cost fields (`medications_cost`, `tray_cost`, `actual_labor_cost`, `actual_room_cost`, `write_off`, `is_probono`), and `cancellation_reason` / `cancellation_reason_text`.
3. Diffing is **unidirectional** (SIS → ASC only): it cannot detect `MISSING_IN_SIS` (cases in ASC DB absent from the SIS extract) or classify `ALIGNED` vs `FIELD_MISMATCH` vs `MISSING_COSTS_OR_TIMESTAMPS`.
4. `SisChromeExtractorPanel.jsx:250–255` omits `preferenceCardService` (and `src/lib/preferenceCardService.js` lacks `importSisPreferenceCards`), so all staged preference cards are silently skipped.

---

## 2. Workstream 1: Sidebar Live Case-Log Wiring & Filter Alignment

**Goal:** Ensure every primary scheduling, clinical, KPI, and financial sidebar page reflects live `surgeries` + `timeFilter`, fix schema field bugs, eliminate hardcoded mock leakage in Tier 1 views, and transparently label remaining simulated/reference views.

### Priority Tier 1 Fixes

1. **Unify `timeFilter` Visibility & Prop Injection (`src/App.jsx`)**
   - Remove the 8 OR Scheduling KPI views (`block_releases`, `or_utilization`, `block_utilization`, `booking_accuracy`, `turnover_metrics`, `duration_prediction`, `recoverable_capacity`, `next_best_case`) plus `scheduler`, `business_analysis`, `ai_ops_analyst`, and `ai_agent` from the `timeFilter` hide-list at `src/App.jsx:4034`.
   - Pass `surgeries={filteredSurgeries}`, `allSurgeries={surgeries}`, `activeFacility={activeFacility}`, `timeFilter={timeFilter}`, and `filterDate={filterDate}` from `src/App.jsx:6002–6053` into all 8 Category B components (`BlockReleaseEventsView`, `OrUtilizationMetricsView`, `BlockUtilizationMetricsView`, `BookingAccuracyView`, `TurnoverMetricsView`, `DurationPredictionView`, `RecoverableCapacityView`, `NextBestCaseView`), while keeping self-fetch fallback only if `surgeries` prop is omitted.

2. **Fix Duration & Room Schema Bugs in Category B Views**
   - **`src/components/BookingAccuracyView.jsx:64–88`:** Replace `s.scheduled_duration || s.duration` (`L65`) and `s.actual_duration || s.duration` (`L66`) with canonical columns:
     - `scheduledMins = Number(s.duration_minutes ?? s.scheduled_duration ?? s.duration ?? 60)`
     - `actualMins = Number(s.actual_duration_minutes ?? s.actual_duration ?? scheduledMins)`
     - Resolve `cpt_code` via `Array.isArray(s.cpt_codes) ? s.cpt_codes[0] : (s.cpt_code || s.code || 'GENERAL')` and `room_number` via `s.or_room || s.or || 'OR 1'`.
     - Recompute `caseLogs` and `surgeonProfiles` reactively whenever `surgeries` prop (from `filteredSurgeries`) updates.
   - **`src/components/RecoverableCapacityView.jsx:62–72`:** Replace `Number(c.duration || 90)` (`L70`) with `Number(c.actual_duration_minutes || c.duration_minutes || c.duration || 60)` and match room keys against `s.or_room || s.or || s.room_name` using normalized room keys (`OR 1` ≡ `1`).
   - **Sibling Category B views (`OrUtilizationMetricsView.jsx`, `BlockUtilizationMetricsView.jsx`, `TurnoverMetricsView.jsx`, `DurationPredictionView.jsx`, `BlockReleaseEventsView.jsx`, `NextBestCaseView.jsx`):** Audit and accept `filteredSurgeries` + `timeFilter` props so KPI cards and tables reflect the active header timeframe instead of all-time DB rows.

3. **Filter-Aware `SurgeonProfilePage` (`src/App.jsx:390`, `1697–1960`)**
   - Derive `filteredSurgeonsDetails` (or parameterize `surgeonsDetails` computation with `filteredSurgeries`) so selecting `Day` / `Week` / `Month` / `Year` updates `SurgeonProfilePage` KPIs (`Cases Done`, `Avg Turnover`, `Net Margin`, `payerMix`, `cptBreakdown`, `recentCancellations`) instead of showing stale all-time aggregates.

4. **Eliminate Tier 1 Mock Fallbacks (`CaseImplantUsage`, `cpt`, `supply`, `cancellations`)**
   - **`src/components/CaseImplantUsage.jsx:35–117`:** Replace `SAMPLE_CASES` with live `db.getSurgeries(activeFacility?.id)` (or passed `filteredSurgeries`), mapping `patientName` from `s.patients`, `surgeonName` from `s.doctor_name || s.surgeons`, `cptCode` from `s.cpt_codes?.[0]`, `procedureName` from `s.procedure_name`, and `date` from `s.date`. Retain a clearly labeled empty-state/demo fallback only when zero DB cases exist.
   - **`src/App.jsx:5206–5259` (`cpt` — Case Profitability):** Compute live CPT rollups directly from `filteredSurgeries` (grouping by primary CPT code for volume, avg `actual_duration_minutes || duration_minutes`, avg `turnover_time`, billed/expected revenue, direct supplies/implants/meds/trays, labor/room costs, and contribution margin) merged with `cptTableData` fee/Medicare schedules so numbers move dynamically with case logs and `timeFilter`.
   - **`src/App.jsx:5277–5380` (`supply` — Supply Chain):** Replace static `$84,500` / `+14.8%` / `92 / 100` KPI cards and hardcoded `PREFERENCE_CARDS` (`L5300`) with live aggregations from `filteredSurgeries` (`supplies_cost`, `implants_cost`, `medications_cost`, `tray_cost` vs preference card standards from `preferenceCardService`).
   - **`src/App.jsx:5394` (`cancellations` waitlist fallback):** Replace `WAITLIST_CASES` fallback with an explicit empty-state or `nextBestCaseService` live candidates rather than silent mock rows.

5. **Data Source Truth Badges (Live vs. Reference/Simulated)**
   - Add a lightweight header/subtitle data-source indicator (`Live Case Logs` in emerald/teal vs. `Reference / Baseline Model` in slate/amber — zero purple) in `src/App.jsx` for all Category A/B/C tabs so operators immediately distinguish live `surgeries`-backed views from Category C Phase 11–17 strategic/reference modules (`CaseLogScheduler`, `management_pnl`, `budget_variance`, etc.) while Category C modules are progressively migrated in later phases.

---

## 3. Workstream 2: Bidirectional Case-Log Alignment Engine in SIS Extractor

**Goal:** Turn the SIS Chrome Extractor (`src/services/sisChromeExtractorService.js` + `src/components/SisChromeExtractorPanel.jsx` + `chrome-extension/extractors/sisCompleteExtractor.js`) into a true bidirectional case-log reconciliation & alignment engine that resolves every `surgeries` column cleanly and never overwrites or deletes existing records unexpectedly.

### A. Schema, Foreign-Key & Field Resolution Fixes (`src/services/sisChromeExtractorService.js`)

1. **Canonical Room Mapping (`or_room` + `operating_room_id`)**
   - Fix `commitApprovedSisSync` (`L669`): stop writing `or: c.orRoom`. Write `or_room: item.resolvedRoom?.room_name || normalizeOrLabel(c.orRoom)` and `operating_room_id: item.resolvedRoom?.id || null` (keeping compatibility with `App.jsx:1131, 1735` and `supabase.js:189`).
2. **Sparse Update Patches (Zero Blind Overwrites)**
   - On `matchedExistingId` updates (`L685–688`), build `updatePayload` containing **only** fields actually extracted and non-empty in the SIS row (or explicitly changed in `diffs`), never overwriting existing `procedure_name`, `cpt_codes`, `specialty`, `turnover_time`, or `surgeon_id` with fallback strings (`'SIS Imported Procedure'`, `'General Surgery'`, `null`).
   - On new inserts (`L689–691`), apply defaults only when required by DB constraints.
3. **Patient, Payer & CPT Resolution**
   - Extend `SisChromeExtractorPanel.jsx:85–121` (`loadExistingFacilityContext`) to load `db.getPatients(targetFac)` and `db.getPayers(targetFac)`.
   - In `computeSisStagingDiff`, resolve:
     - `resolvedPatient` (`patient_id`) by MRN exact match first, then normalized `firstname + lastname` / `Last, First`.
     - `resolvedPayer` (`primary_payer_id`) by normalized payer name against `payers`.
     - `cpt_codes` array normalization (uppercase, deduplicated 5-char CPT tokens).
4. **Full 20+ Field Coverage in Extraction, Diffing & Commit**
   - Expand `classifyTableIntoDatasets` (`L257–284`), `computeSisStagingDiff` (`L463–558`), and `commitApprovedSisSync` (`L663–715`) to parse, diff, and patch all core `surgeries` fields:
     - **Identity & Clinical:** `case_number`, `date`, `or_room`, `operating_room_id`, `surgeon_id`, `doctor_name`, `patient_id`, `primary_payer_id`, `procedure_name`, `cpt_codes`, `specialty`, `status`, `cancellation_reason` / `cancellation_reason_text`.
     - **Timestamps & Durations:** `start_time`, `duration_minutes`, `actual_start_time`, `actual_end_time`, `actual_duration_minutes`, `turnover_time`.
     - **Financials & Costs:** `expected_reimbursement`, `supplies_cost`, `implants_cost`, `medications_cost`, `tray_cost`, `actual_labor_cost`, `actual_room_cost`, `write_off`, `is_probono`, `prior_auth_status`.
   - **Merge `billingAndClearance` with `cases`:** When both a case row and a billing row share `caseNumber` (or `date + surgeon`), merge billing/cost/auth fields into a unified case reconciliation view before commit to avoid duplicate or conflicting `updateSurgery` calls.
5. **Wire Preference Cards End-to-End**
   - Implement `importSisPreferenceCards(facilityId, prefRows)` in `src/lib/preferenceCardService.js` (non-destructive upsert into active preference cards / baseline store).
   - Pass `preferenceCardService` into `commitApprovedSisSync` at `src/components/SisChromeExtractorPanel.jsx:250–255`.

### B. Bidirectional Case-Log Alignment Engine (`computeSisStagingDiff` + UI)

1. **Five-State Bidirectional Alignment Classification**
   - Extend `computeSisStagingDiff` (`src/services/sisChromeExtractorService.js`) to reconcile extracted SIS cases against all ASC DB `surgeries` within the extracted date window (or explicit date-range filter) and assign each case an alignment status:
     - `ALIGNED` — Present in both SIS & ASC DB with matching core identity, room, surgeon, timestamps, CPTs, and costs.
     - `FIELD_MISMATCH` (maps to safe `UPDATE` / `CONFLICT`) — Present in both, with field-level diffs (`start_time`, `actual_duration_minutes`, `or_room`, `cpt_codes`, `status`, `expected_reimbursement`, `supplies_cost`, `implants_cost`, etc.).
     - `MISSING_COSTS_OR_TIMESTAMPS` — Matched in both, but ASC record is missing critical operational/financial fields (`actual_duration_minutes`, `actual_start_time`/`actual_end_time`, `supplies_cost`, `expected_reimbursement`, `primary_payer_id`, or `patient_id`) needed for accurate Category A/B analytics.
     - `MISSING_IN_ASC` (`NEW`) — Present in SIS extract, absent from ASC `surgeries` (ready for non-destructive insert).
     - `MISSING_IN_SIS` — Present in ASC `surgeries` for the extracted date window, absent from SIS extract (flagged for review/export or manual cancellation check — **never auto-deleted**).
2. **`SisChromeExtractorPanel.jsx` Alignment Matrix UI**
   - Add an **Alignment Summary Bar** (`Aligned %`, `Field Mismatch`, `Missing Costs/Timestamps`, `Missing in ASC (New)`, `Missing in SIS`) and filter pills (`All`, `Needs Alignment`, `Missing in SIS`, `Aligned`) in `src/components/SisChromeExtractorPanel.jsx`.
   - Add a **Case-Log Alignment Audit Export** (CSV/JSON report) showing side-by-side SIS vs. ASC DB values per `case_number` and `date`, using teal/emerald/amber/slate tokens compliant with Maestro Zero-Purple policy.

---

## 4. Phase 2 Multi-Agent Execution Plan & Exit Verification Criteria

### Parallel Agent Workstreams (Phase 2)

| Agent | Assigned Scope & Target Files | Key Deliverables |
| :--- | :--- | :--- |
| **`backend-specialist`** | `src/services/sisChromeExtractorService.js`, `src/lib/preferenceCardService.js`, `src/lib/supabase.js` (read/query helpers if needed) | Fix `or_room`/`operating_room_id`, sparse updates, patient/payer/CPT resolution, 20+ cost/timestamp fields, `cases`+`billingAndClearance` merge, bidirectional `computeSisStagingDiff` (`ALIGNED`, `FIELD_MISMATCH`, `MISSING_COSTS_OR_TIMESTAMPS`, `MISSING_IN_ASC`, `MISSING_IN_SIS`), and `importSisPreferenceCards`. |
| **`frontend-specialist`** | `src/App.jsx`, `src/components/BookingAccuracyView.jsx`, `src/components/RecoverableCapacityView.jsx`, `src/components/CaseImplantUsage.jsx`, `src/components/OrUtilizationMetricsView.jsx`, `src/components/BlockUtilizationMetricsView.jsx`, `src/components/TurnoverMetricsView.jsx`, `src/components/DurationPredictionView.jsx`, `src/components/BlockReleaseEventsView.jsx`, `src/components/NextBestCaseView.jsx`, `src/components/SisChromeExtractorPanel.jsx`, `src/components/SisChromeExtractorPanel.css` | Un-hide `timeFilter` in `App.jsx:4034`; pass `filteredSurgeries` to Category B views; fix duration/room fields in `BookingAccuracyView` & `RecoverableCapacityView`; wire `CaseImplantUsage`, `cpt`, `supply`, `cancellations`, and `SurgeonProfilePage` to live `filteredSurgeries`; add Live vs Reference badges; pass `patients`/`payers`/`preferenceCardService` & render Bidirectional Alignment Matrix in `SisChromeExtractorPanel`. |
| **`test-engineer`** | `tests/sis-chrome-extractor.test.js`, new `tests/sidebar-case-log-alignment.test.js` | Unit/regression tests for bidirectional alignment statuses (`ALIGNED`, `FIELD_MISMATCH`, `MISSING_COSTS_OR_TIMESTAMPS`, `MISSING_IN_SIS`), sparse update patches (asserting existing fields are never clobbered), `or_room`+`operating_room_id` output, `deleteSurgery`/`deleteORBlockSchedule` never-called invariants, duration/margin filter parity, and Zero-Purple CSS/JSX assertions. |

### Exit Verification Criteria (Must Pass Before Completion)
1. **Unit & Regression Tests:** `npm test` (`node --test tests/**/*.test.js`) passes 100% including updated `tests/sis-chrome-extractor.test.js` and new sidebar/alignment tests.
2. **Lint & Static Analysis:** `npm run lint` (`npx eslint .`) exits with 0 errors.
3. **Production Build:** `npm run build` (`vite build`) succeeds cleanly with no broken imports or bundling errors.
4. **Kit Verification Scripts:** Run relevant workspace checks in `.agents/skills/` (`lint-and-validate/scripts/lint_runner.py`, `testing-patterns/scripts/test_runner.py`, `frontend-design/scripts/ux_audit.py` / `accessibility_checker.py` on modified UI components).
5. **Non-Destructive & Policy Guarantees:**
   - Verified zero calls to `deleteSurgery` or `deleteORBlockSchedule` in `sisChromeExtractorService.js` / `SisChromeExtractorPanel.jsx`.
   - Verified Maestro Zero-Purple compliance across all modified/added `.jsx` and `.css` files.
   - Manual/Playwright smoke check confirming `timeFilter` (`Day` / `Week` / `Month` / `Year` / `All`) dynamically updates Category A + B views, `SurgeonProfilePage`, `cpt`, `supply`, and `CaseImplantUsage`, and SIS Dry-Run / Extension payload renders the Bidirectional Alignment Matrix cleanly.

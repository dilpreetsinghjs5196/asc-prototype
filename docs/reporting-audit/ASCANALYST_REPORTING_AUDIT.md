# ASCANALYST Comprehensive Architecture & Reporting Audit

**Audit Scope:** Full-stack strictly read-only inspection of `d:\asc-prototype (2)\asc-prototype` across frontend UI, analytics services, SQL migrations (`001`–`175`), Supabase RPCs/views/RLS, Chrome extensions, export pipelines, security/HIPAA controls, and automated tests.  
**Audit Date:** 2026-12-11  
**Auditor Role:** Healthcare Analytics Architect, ASC Financial Analyst, Database Engineer, and Full-Stack Auditor.

---

## 1. System Scale & Architectural Topology

| Layer | Observed Count / Scale | Execution Pattern in Production | Key Files / Locations |
|---|---|---|---|
| **Frontend Components** | **334** `.jsx` files (`158` sidebar `.menu-item` routes in 15 groups) | React 19 SPA (`vite` v8) hosted client-side; no SSR | [src/App.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/App.jsx) |
| **Client Services & Libraries** | **123** `src/services/*` + **145** `src/lib/*` + **12** `src/utils/*` | Heavy client-side analytics ([liveCaseLogAnalyticsService.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/services/liveCaseLogAnalyticsService.js), 6,127 lines) paired with ~40 in-memory/seed phase services | `src/services/`, `src/lib/`, `src/utils/` |
| **Database Schema & Migrations** | **348** migration files (`175` up + rollbacks, missing `045`, duplicate `002`), **642** `CREATE TABLE` DDL blocks, **187** SQL views (`179 vw_*`), **163** PL/pgSQL functions, **110** triggers, **1,431** RLS statements | **Severely under-utilized by frontend:** only **4** `v_*` views and **0** `vw_*` aggregation views are queried in `src/` | `supabase/migrations/001`–`175`, [src/lib/supabase.js](file:///d:/asc-prototype%20(2)/asc-prototype/src/lib/supabase.js) |
| **Supabase Edge Functions** | **1** Edge Function (`gemini-proxy`) | Extension `v6.5` calls `/functions/v1/ingest-cases`, `export-cases`, `sync-bookings`, `ingest-sis-staging` — **none exist in `supabase/functions/`** | [supabase/functions/gemini-proxy/index.ts](file:///d:/asc-prototype%20(2)/asc-prototype/supabase/functions/gemini-proxy/index.ts) |
| **Chrome Extensions** | **2** coexisting MV3 extensions (`chrome-extension/` live DOM bridge v1.0 + `ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/`) | Live bridge pushes DOM tables/grids via `sessionStorage`/`postMessage` to `SisChromeExtractorPanel`; v6.5 stores state in volatile `chrome.storage.session`/`local` | `chrome-extension/` |
| **Exports & Scheduling** | `jspdf` (1 file, notes only), `xlsx` (1 file, patient list only), ~25 flat CSVs, 9 `window.print()`, 1 plaintext SQL dump | Enterprise reports H0–H9 emit metadata objects only (no files); `rpt_schedules` is UI/memory only (**0** `pg_cron` or email dispatchers) | [src/components/SurgeryScheduler.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/SurgeryScheduler.jsx), [src/components/PatientManagement.jsx](file:///d:/asc-prototype%20(2)/asc-prototype/src/components/PatientManagement.jsx) |
| **Automated Tests** | **188** `tests/*.test.js` files (**3,105** `test`/`it` cases) + isolated 7 extension test scripts | Built-in `node --test` assertions against in-memory/mock fixtures and `fs.readFileSync` regex checks; **0** live Supabase SQL/RLS/E2E or React DOM tests | `tests/` |

---

## 2. Inspection Methodology: Code Inspection vs. Runtime Verification

A core principle of this audit is separating **what exists in source code**, **what renders cleanly in a live browser (`http://localhost:5173/`)**, and **what has been verified against authoritative financial/clinical data**:

1. **Runtime Browser Sweep (Verified Earlier on `http://localhost:5173/`, `Naples Surgery Center`, 158 Sidebar Tabs):**
   - Initially caught `12` crashing pages hitting `ErrorBoundary` (due to live payload field mismatches in RCM/Scorecard/Scenario/Validation views) plus `BookingAccuracyView` & `RecoveryEvidenceTimelineView` React `<select>` `key` console errors and `PayerUnderpaymentPatternsView` subtab crash. All `13` were patched locally and verified rendering with `0` React runtime errors on `localhost:5173/`.
   - Live browser network logs also surfaced **background Supabase failures** handled via silent UI fallbacks: `HTTP 409` on `POST /rest/v1/rpc/fn_generate_claim_from_encounter` and `HTTP 400` on `GET /rest/v1/surgeon_preference_cards?select=...,revisions:...` (caused by querying non-existent `surgeons.first_name`).
2. **Deep Static Code & SQL Audit (Current Deliverables):**
   - Inspecting underlying calculation math revealed that **clean rendering does not equal accurate reporting**. `BookingAccuracyView` renders 330 blank/undefined `<tr>` cells in live mode (camelCase JSX vs snake_case mapper), `BreakEvenAnalysisView` renders static hardcoded SVG coordinates (`$240k / 120 cases / $575k`) even when live data is passed, `App.jsx`'s Financial tab always shows `$0` for Direct Clinical Costs (`totalDirectCost` vs `totalDirectCosts`), and `DailyAdminBriefView` / `MonthlyCfoReportView` / `BoardPackageReportView` ignore facility OpEx settings because `loadFacilityOpexConfig()` is called without `facilityId`.

---

## 3. Core End-to-End Trace: Frontend Report -> Calculation -> Database

```
SIS Website (Chrome DOM)
   └─► chrome-extension/ (v1.0 Bridge or v6.5 Hotfix)
         └─► sisChromeExtractorService.js (29-field diff -> surgeries, or_block_schedule, preference_cards)
               └─► Supabase PostgreSQL (`surgeries` table — Migration 174 & 175 pending remote apply)
                     │
                     ▼  (Unbounded db.getSurgeries(facilityId): NO date filter, 1,000-row PostgREST cap)
               src/App.jsx (Pre-computes surg.revenue = expected_reimbursement - write_off, loads unmasked patients)
                     │
                     ├─► [179 SQL vw_* views in Postgres] ◄── 0 QUERIED IN src/ (Disconnected Backend Layer)
                     │
                     ├─► liveCaseLogAnalyticsService.js (6,127 LOC client aggregator)
                     │     ├─ Financial/P&L/Cash/Break-Even ─► Client-side math + localStorage facilityOpexConfig
                     │     ├─ RCM Queues & Billing           ─► Derived from surgeries (10 views drop live mutations)
                     │     ├─ OR / Block / Surgeon / Payer   ─► Live case math + hardcoded H1/H4/H5/H7 stubs
                     │     └─ Data Quality (DQI)             ─► Ephemeral memory (drops Timeliness/Uniqueness)
                     │
                     └─► 158 UI Routes ─► Mostly screen-only; 38.3% have partial CSV/Print/MD/1-PDF/1-XLSX; H0–H9 export stubs only
```

---

## 4. Major Systemic Architectural Themes

1. **Two-Tier System Split (Phase Documentation vs. Actual Live Runtime):** Modules 11–18 (`047`–`147` SQL migrations + `src/services/*ReportService.js`, `*IntegrationService.js`, `dataQuality*Service.js`) were built as rich, self-contained **client-side simulation engines** with matching DDL tables that were never wired into `src/lib/supabase.js`. Live data currently reaches ~60+ of those views solely through adapter functions inside `liveCaseLogAnalyticsService.js`, leaving actions/mutations writing back to ignored in-memory arrays or `localStorage`.
2. **Broken Row-Level Security (`app.current_facility_id`):** `572` Postgres RLS policies across migrations `023`–`170` filter `facility_id = NULLIF(current_setting('app.current_facility_id', true), '')::uuid`, yet **zero** code in `src/` or RPCs sets `app.current_facility_id`. Combined with unrevoked `SECURITY DEFINER` RPCs allowing `auth.uid() IS NULL` and `USING (TRUE)` preference card policies, activating those tables under real JWT auth would simultaneously break multi-tenant queries and leave destructive write paths exposed.
3. **Zero Clinical Outcomes & Zero Corporate Accounting GL/Balance Sheet Inputs:** Clinical complications, SSIs, hospital transfers, safety incidents, and OAS CAHPS (Category I) do not exist in `surgeries`, `chrome-extension/`, or `supabase/migrations/`. Likewise, 5-year pro formas, DCF valuations, working capital, true CapEx, bank cash balances, and debt service schedules lack source tables, blocking Category H investor/valuation reporting (`DATA BLOCKED` / `MISSING`).
4. **Severe Metric Inconsistency & Mislabeled Numbers:** Net Revenue is presented as `"Gross Revenue"` on the Executive Overview; OR suites are presented as `"ASC Facility Scorecard"`; Case Contribution Margin is presented as `"EBITDA"`; Expected Reimbursement (`expected_reimbursement`) is presented as `"Net Cash Collections"` on Surgeon Financial Scorecards; `ending_cash_usd` equals single-month accrual `mcEbitda` in Monthly CFO Reports; Clean Claim Rate has 4 competing definitions; and AR aging mixes 4-bucket (`90+`), 5-bucket, and 6-bucket schemas anchored to a hardcoded `'2026-12-10'` reference date.

---

## 5. Companion Deliverables in `docs/reporting-audit/`

1. [EXECUTIVE_SUMMARY.md](./EXECUTIVE_SUMMARY.md) — Exact counts, coverage % by category, Top 10 critical gaps, and verified vs inspected findings.
2. [REPORT_INVENTORY.csv](./REPORT_INVENTORY.csv) — Machine-readable 188-report inventory with 13 evidence columns.
3. [REPORT_COMPLETION_MATRIX.md](./REPORT_COMPLETION_MATRIX.md) — Complete A–J markdown matrix & 10-layer rubric.
4. [DATABASE_AND_DATA_MAPPING.md](./DATABASE_AND_DATA_MAPPING.md) — Migrations `001`–`175`, unused `vw_*` views, broken RPCs/joins, and client vs DB filtering audit.
5. [FINANCIAL_CALCULATION_AUDIT.md](./FINANCIAL_CALCULATION_AUDIT.md) — Formula-by-formula verification of revenue, prepayments, refunds, OpEx, EBITDA, cash, break-even, multi-CPT, and RCM/OR/Surgeon math.
6. [SIS_DATA_COVERAGE_AUDIT.md](./SIS_DATA_COVERAGE_AUDIT.md) — Chrome Extensions v1.0 & v6.5, Category J persistence gaps, timezones, and `tests/` coverage audit.
7. [REPORT_EXPORT_AUDIT.md](./REPORT_EXPORT_AUDIT.md) — PDF/XLSX/CSV/Print/SQL export inventory, compliance checks, and missing scheduler audit.
8. [REPORTING_SECURITY_AUDIT.md](./REPORTING_SECURITY_AUDIT.md) — RLS bypasses, `app.current_facility_id`, PHI exposure, audit logging failures, and AI prompt hygiene.
9. [DEVELOPMENT_GAP_ANALYSIS.md](./DEVELOPMENT_GAP_ANALYSIS.md) — Root-cause gap register grouped into 9 risk categories with P0–P3 priority.
10. [REPORTING_IMPLEMENTATION_ROADMAP.md](./REPORTING_IMPLEMENTATION_ROADMAP.md) — Sequenced P0→P3 remediation plan (to be executed only in a subsequent approved phase).

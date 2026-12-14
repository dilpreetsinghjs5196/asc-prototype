# ASCANALYST Enterprise Reporting Audit — Executive Summary

**Audit Date:** 2026-12-11  
**Workspace Audited:** `d:\asc-prototype (2)\asc-prototype` (`334` components, `123` services, `145` lib files, `348` SQL migration files, `188` test files, and `2` Chrome extensions)  
**Detailed Artifacts:** [ASCANALYST_REPORTING_AUDIT.md](./ASCANALYST_REPORTING_AUDIT.md) · [REPORT_INVENTORY.csv](./REPORT_INVENTORY.csv) · [REPORT_COMPLETION_MATRIX.md](./REPORT_COMPLETION_MATRIX.md)

---

## 1. Report Inventory & Status Distribution (Exact Counts)

Audited **188 requested reports** across Categories **A–J** against a strict **10-layer engineering rubric** (Required Source Data, DB Structure, Data Relationships, Backend Calculation Logic, API Integration, UI, Filtering, Access Control, Export Capability, and Automated Tests & Reconciliation):

| Status Classification | Count | Share of 188 | Definition Applied |
|---|---:|---:|---|
| **COMPLETE VERIFIED** | **0** | **0.0%** | None satisfy all 10 layers (server SQL execution, RBAC/RLS, compliant exports, and DB/E2E reconciliation). |
| **IMPLEMENTED UNVERIFIED** | **38** | **20.2%** | Live case-log logic & non-crashing UI verified in Chrome (`localhost:5173`), awaiting DB SQL views, exports & authoritative SIS/835 verification. |
| **PARTIALLY IMPLEMENTED** | **75** | **39.9%** | Core UI or partial calculation exists, but depends on global filter hacks, ephemeral/mock sub-tabs, or missing time-series/persistence. |
| **UI ONLY** | **5** | **2.7%** | Frontends (`G5`, `G10`, `G13`, `H5`, `J16`) backed only by `SEED_*` / `BASELINE_*` mock data or hardcoded timestamps. |
| **BACKEND ONLY** | **0** | **0.0%** | Among the 188 reports (`0` purely backend-only; however, **179 SQL `vw_*` views** and Modules 15–19 SQL tables sit unqueried in Postgres behind client-side code). |
| **INCORRECT** | **44** | **23.4%** | Implemented live reports containing verified formula, precedence, property-typo, stubbed zero/100%, or snake/camel rendering defects. |
| **MISSING** | **15** | **8.0%** | No schema, calculation, or interface (`A30`, `B11`, `C8`, `C22`, `E12`–`E15`, `F10`–`F11`, `H10`–`H11`, `H14`, `H18`, `J18`). |
| **DATA BLOCKED** | **11** | **5.9%** | Cannot be built accurately without clinical outcome tables (`I1`–`I6`, `I8`), balance-sheet/debt/CapEx feeds (`H15`–`H17`), or line-level 835 implant remittances (`G7`). |
| **NOT APPLICABLE** | **0** | **0.0%** | Every requested category belongs in ASCANALYST scope. |
| **TOTAL REPORTS IDENTIFIED** | **188** | **100.0%** | `A:30 · B:23 · C:22 · D:19 · E:15 · F:14 · G:13 · H:20 · I:10 · J:22` |

---

## 2. Verified Domain Coverage Scorecard

| Domain / Dimension | Count | Weighted Completion % | Primary Coverage Bottleneck |
|---|---:|---:|---|
| **Overall Verified Complete Coverage** | **188** | **0.0%** (`40.6%` weighted partial/unverified) | Client-only JS calculations (`179 vw_*` SQL views unused), `0` real Postgres/E2E tests, `572` broken RLS policies, minimal exports. |
| **Financial Reporting Coverage (Category A)** | **30** | **41.0%** | `18 INCORRECT` (`expected_reimbursement - write_off` double deduction, `$0` Direct Cost typo, static Break-Even SVG, OpEx `facilityId` bug, `ending_cash === EBITDA`). |
| **RCM Reporting Coverage (Category B)** | **23** | **48.3%** | DSO hardcoded `0`, 4 Clean Claim formulas, collapsed `91–120`/`120+` in `arAgingClaims`, lossy `REJECTED -> DENIED`, zeroed live denial rates in H5/CPT Denial. |
| **Operational Reporting Coverage (Categories C + D)** | **41** | **50.7%** (`C: 50.2%`, `D: 51.3%`) | Cancelled cases leak into CommandCenter/Overview KPIs; BookingAccuracy/CaseCompleteness/BlockReleases key mismatches; prime-time/FCOTS stubs; no Reschedule DB workflow. |
| **Surgeon Analytics Coverage (Category E)** | **15** | **39.3%** | `"Net Cash Collections"` uses `expected_reimbursement`; `netCollections === billedCharges`; missing Growth (`volumeGrowthPct=0`), EBITDA, Quotas, Forecasts. |
| **Insurance & Payer Analytics Coverage (Category F)** | **14** | **46.4%** | Missing MoM/QoQ denial/underpayment trends & facility Payer Profitability; H5 zeroes denials; `expectedNet` overloaded as Allowed Amount. |
| **Inventory & Implant Coverage (Category G)** | **13** | **35.8%** | `App.jsx` omits `caseImplantUsage`/`facilityImplantPricing` to `VendorCostComparisonView`; `VendorInvoiceImport` & depot stock are 100% mock; broken `surgeons.first_name` join. |
| **Executive & Investor Coverage (Category H)** | **20** | **26.3%** | Missing 5-year pro forma, Valuation, Working Capital, Consolidated Multi-Facility; DSCR/CapEx seed-only; ASC Facility Scorecard groups OR rooms. |
| **Clinical Quality & Compliance Coverage (Category I)** | **10** | **13.5%** | `7 DATA BLOCKED` (no complications, transfers, SSI, safety events, OAS CAHPS, or ASCQR clinical measures); only HIPAA access logs & basic cancellation enum/notes exist. |
| **Data Extraction & Integrity Coverage (Category J)** | **22** | **38.2%** | No `extraction_history` table; `125`/`132` tables unused; `v6.5` extension relies on volatile `chrome.storage.session` & 4 missing Edge Functions; UTC/local TZ bugs. |
| **Export & Scheduling Coverage** | **72/188** (`38.3%`) with partial triggers | **<15%** formatted compliance | `1` notes-only PDF (`jspdf`), `1` unformatted patient XLSX, `~25` flat CSVs (mostly unaudited), H0–H9 stubs only (0 files), `0` `pg_cron`/email schedulers. |

---

## 3. Code Inspection vs. Runtime-Verified Results

| Evidence Tier | Exact Scope & Verified Outcome |
|---|---|
| **Live Browser Runtime (`http://localhost:5173/`, `Naples Surgery Center`, read-only)** | **158 sidebar pages swept:** Initial sweep caught `12` crashing pages + `1` React `<select>` key error (`BookingAccuracyView`), plus secondary `PayerUnderpaymentPatternsView` subtab crash and `RecoveryEvidenceTimelineView` key warning. After local patches prior to this audit, all **13/13** previously failing views & subtabs rendered with `0 ErrorBoundary` crashes and `0` React JS runtime errors. Background network logs still show Supabase `HTTP 409` (`fn_generate_claim_from_encounter`) and `HTTP 400` (`surgeon_preference_cards` `first_name` join). |
| **Deep Static Code & SQL Inspection** | Revealed silent rendering/math defects not visible to error boundaries: `BookingAccuracyView` renders `330` undefined cells (camelCase JSX vs snake_case mapper), `BreakEvenAnalysisView` draws static hardcoded SVG (`$240k/120 cases`), `App.jsx` Financial tab prints `$0` Direct Cost, `MonthlyCfoReportView`/`BoardPackageReportView` miss `facilityId` OpEx, `ManagementPnlView` inverts expense variance color, `roiValueReportService` outputs `+-100%`, `572` RLS policies check unset `app.current_facility_id`, and `179 vw_*` SQL views sit unused. |
| **Automated Test Verification (`node --test` / Vite)** | Latest targeted pre-audit run passed `191/191` mock/unit tests (`50` suites) + `npm run build` (`3.17s–5.44s`). Full `83`-suite sample (`266/270`) had `4` pre-existing legacy doc/CSS purple failures. **Zero** live PostgreSQL migration/RLS execution tests and **zero** Playwright DOM E2E CI suites exist in `npm test`. |

---

## 4. Top 10 Critical Gaps

1. **[P0 Security / Multi-Tenancy]:** `572` Postgres RLS policies depend on unset `app.current_facility_id` (`023`–`170`), while destructive `SECURITY DEFINER` RPCs (`149`, `151`, `008`) accept `auth.uid() IS NULL` without `REVOKE FROM PUBLIC, anon`, preference card line items (`034`) allow `USING (TRUE)` across tenants, and plaintext `sqlExporter.js` + broken `fn_log_export_audit_event` violate HIPAA audit/export hygiene.
2. **[P0 Revenue & Cost Formula Integrity]:** `App.jsx` subtracts `write_off` from `expected_reimbursement`, `getCaseGrossCharge` prioritizes `expected_reimbursement` over `gross_charge`, `App.jsx:5538` shows `$0` Direct Cost (`totalDirectCost` vs `totalDirectCosts`), cancelled cases leak into Overview/CommandCenter revenue & `"EBITDA"`, and UI mislabels `netRevenue` as `"Gross Revenue"` and OR suites as `"ASC Facility Scorecard"`.
3. **[P0 CFO P&L, Cash, Break-Even & ROI Bugs]:** `loadFacilityOpexConfig()` omits `facilityId` in H1/H2/H3/H9, `ending_cash_usd === mcEbitda`, `13-week` cash ignores DSO/AR lag & checks Week 13 rather than trough covenant, `BreakEvenAnalysisView` renders static seed SVG, `RoiValueReportView` shows `+-100%`, and `ManagementPnlView` colors expense overruns green.
4. **[P0 Live vs. Mock / Ephemeral Mutation Split]:** `179 vw_*` SQL views and Modules `11`–`19` DB tables (`047`–`147`, `165`) are ignored; 14+ RCM/DQ views write user actions to ignored in-memory/`localStorage` stores while `App.jsx` lacks date-range pushdown (1,000-row cap) and remote Migrations `174`–`175` await deployment.
5. **[P0 Surgeon & Operational Accuracy Mismatches]:** `SurgeonFinancialScorecardView` labels `expected_reimbursement` as `"Net Cash Collections"`; `BookingAccuracyView`, `CaseCompletenessView`, `BlockReleaseEventsView`, and `NextBestCaseView` suffer property-name mismatches yielding blank/stale cells; H1/H5/H7 hardcode FCOTS=`100%` and denials=`0%`.
6. **[P1 SIS Extraction Persistence & Timezone Drift]:** No `extraction_history` table exists; `v6.5` extension relies on volatile `chrome.storage.session` and 4 missing Supabase Edge Functions (`ingest-cases`, `sync-bookings`, `export-cases`, `ingest-sis-staging`); mixed UTC vs local vs `'America/New_York'` dates create off-by-one-day drift.
7. **[P1 Missing Clinical Quality Source Data (`I1–I6`, `I8`)]:** Surgical complications, unplanned hospital transfers, SSIs, adverse events, patient safety incidents, OAS CAHPS, and CMS ASCQR clinical measures lack database capture and SIS extraction.
8. **[P1 Non-Existent Enterprise Export & Scheduler Engine]:** Enterprise reports H0–H9 generate metadata stubs with zero files; 24+ CSVs omit headers, totals, filters, and audit logging; `rpt_schedules` has zero `pg_cron` or email dispatch infrastructure.
9. **[P1 RCM Metric & Missing-Report Gaps]:** Inconsistent AR buckets (`4/5/6`), hardcoded `'2026-12-10'` reference date, `4` Clean Claim Rate formulas, lossy `REJECTED -> DENIED` collapse, zeroed `DSO`, and missing Denial Rate by Surgeon (`B11`), Payer Trends (`F10–F11`), Payer Profitability (`F12`), and Rescheduled Case workflow (`C8`).
10. **[P1 Corporate Accounting, Investor Valuation & Consolidated Multi-Facility Gaps]:** Missing live GL OpEx/AP/Bank feeds, CapEx & debt schedules, DSCR, Working Capital, 5-Year Pro Forma, Valuation, and cross-facility consolidated reporting (`H10`–`H11`, `H14`–`H18`).

---

## 5. Recommended Development Sequence

1. **Phase 0 (P0 Security & Schema Sync):** Repair `app.current_facility_id` / `USING (TRUE)` RLS policies and `SECURITY DEFINER` RPCs (`149`, `151`, `008`, `018`, `024`); apply `174` & `175`; fix `fn_generate_claim_from_encounter` (`409`), `preferenceCardService` `firstname` (`400`), `fn_log_export_audit_event`, plaintext `sqlExporter.js`, `App.jsx` PHI masking, and `geminiLive.js` sanitization.
2. **Phase 1 (P0/P1 Formula & Live Adapter Repair):** Unify Gross vs Allowed vs Net vs Cash (`App.jsx` + `liveCaseLogAnalyticsService.js`); fix `$0` Direct Cost, cancelled-case filters, `OpexConfig(facilityId)`, dynamic Break-Even SVG, Cash lag/covenant trough, ROI falsy fallback, Surgeon Actual Collections, AR 5-bucket/dynamic-date aging, DSO, prime-time util, and snake/camel view adapters.
3. **Phase 2 (P1 Server-Side `vw_*` Wiring, Sync Persistence & Real DB/E2E Tests):** Add DB date-range pagination to `db.getSurgeries`; connect `vw_*` reporting views; persist RCM/DQ/SIS sync runs in Postgres (`extraction_history` / `sis_sync_batches` / `125`–`137`); reconcile extension timezone/Edge Functions; add CI Postgres + Playwright suites.
4. **Phase 3 (P1/P2 Export & Scheduled Delivery Engine):** Build unified multi-page PDF/XLSX/CSV exporter with facility headers, filters, totals, HIPAA notices, and mandatory export audit logs; wire H0–H9 downloads and `pg_cron` + Edge Function email scheduler.
5. **Phase 4 (P1–P3 Missing Reports, Clinical Quality & Enterprise Finance):** Implement Reschedule workflow, Surgeon Denials/Targets/Growth/EBITDA/Forecast, Payer Trends & Payer Profitability, Unique Patient counts, Multi-Facility Consolidated reporting, Clinical Quality QAPI capture (`I1–I6`, `I8`), and GL/Debt/CapEx integration for DSCR, 5-Year Pro Forma & Valuation.

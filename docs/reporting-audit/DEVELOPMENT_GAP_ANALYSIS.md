# Development Gap Analysis (Grouped by Risk & Domain)

Grounded strictly in code inspection and live runtime sweeps across **188 reports**, `supabase/migrations/001`–`175`, `src/` (`334` components, `123` services), `chrome-extension/`, and `tests/`.

---

## 1. Critical Data Integrity Problems
- **[P0] Un-Applied Remote Migrations (`174`, `175`):** Remote Supabase DB does not yet enforce [174_case_billing_payment_sync.sql](file:///d:/asc-prototype%20(2)/asc-prototype/supabase/migrations/174_case_billing_payment_sync.sql) and [175_patient_prepayment_tracking.sql](file:///d:/asc-prototype%20(2)/asc-prototype/supabase/migrations/175_patient_prepayment_tracking.sql), causing `supabase.js` to drop billing/remittance/prepayment columns on save when missing remotely.
- **[P0] 1,000-Row PostgREST Ceiling & Client-Only Filtering:** `db.getSurgeries(facilityId)` (`supabase.js:492-545`) lacks date filters and pagination, risking silent data truncation above 1,000 cases.
- **[P0] Live-Mode Mutation Drop Across 12+ Modules:** Action buttons in `MissingChargeDetectionView`, `UnderpaymentDetectionView`, `PayerUnderpaymentPatternsView`, `MissingSecondaryPaymentView`, `PatientArRecoveryView`, `RevenueOpportunityPriorityView`, `RecoverableRevenueWorkqueueView`, `UnbilledCaseDetectionView`, `RevenueLeakageView`, `PaymentVarianceValidationView`, `ImportValidationView`, `ImportExceptionQueueView`, `DataQualityFrameworkView`, and `DuplicateMatchingRulesView` write to in-memory or `localStorage` stores ignored when `isLiveMode` is true.
- **[P0] Lossy Claim Rejection Normalization & Mixed Timezones:** `supabase.js:155` collapses `'REJECTED'`/`'REJECTED_CLEARINGHOUSE'`/`'REJECTED_PAYER'` into `'DENIED'`. `sisChromeExtractorService.js` and `liveCaseLogAnalyticsService.js` mix UTC `.toISOString().slice(0,10)`, local `T00:00:00`, hardcoded `'America/New_York'`, and naive `DEFAULT_REFERENCE_DATE = '2026-12-10'`.
- **[P1] Failing Background Queries (`HTTP 409` / `400`):** `fn_generate_claim_from_encounter` (`024:357`) hardcodes non-existent payer UUID `'00000000-0000-0000-0000-000000000001'`; `preferenceCardService.js:476` queries non-existent `surgeons.first_name` instead of `firstname`.

---

## 2. Incorrect Financial & Operational Calculations
- **[P0] Revenue & Charge Double-Deduction / Precedence (`App.jsx:1931`, `liveCaseLogAnalyticsService.js:461-492`):** Pre-computing `surg.revenue = expected_reimbursement - write_off` and prioritizing `expected_reimbursement` inside `getCaseGrossCharge()` conflates Gross Charges, Contract Allowable, and Net Revenue.
- **[P0] `$0` Direct Clinical Cost Typo (`App.jsx:5538`) & Cancelled Cases in KPIs (`App.jsx:1342`, `CommandCenter.jsx:166`):** `fin.totalDirectCost` (undefined) renders `$0` instead of `summary.totalDirectCosts`; cancelled cases inflate Executive Overview & CommandCenter revenue/cost/margin totals; `netRevenue` is mislabeled `"Gross Revenue"`; OR suites are labeled `"ASC Facility Scorecard"`.
- **[P0] Broken Facility OpEx Config Wiring & P&L/Cash Bugs:** `MonthlyCfoReportView`, `DailyAdminBriefView`, `WeeklyRevenueLeakageReportView`, and `BoardPackageReportView` call `loadFacilityOpexConfig()` without `facilityId`. `FacilityBaselineInputsBar` lacks UI inputs for `monthlyVariableFacilityOpex`, `budgetDirectCost`, `monthlyDebtService`, `monthlyRent`, `platformInvestment`. `ending_cash_usd` equals `mcEbitda` (`opening_cash_usd=0`, `capex=0`, `DSO=0`); `CashForecastView` omits AR aging lag and checks Week 13 rather than trough covenant headroom; `ManagementPnlView` inverts expense variance color.
- **[P0] Static Hardcoded Break-Even Chart (`BreakEvenView.jsx:314-362`), ROI `+-100%` Bug (`roiValueReportService.js:91,113`), & Scenario `76m` Constant:** Live Break-Even SVG shows hardcoded `$240k/120 cases`; ROI falsy fallbacks force `-100%`; `AccountingIntegrationView.jsx:45,84` passes wrong args and reads `.ledger`.
- **[P0] Mislabeled Surgeon `"Net Cash Collections"` (`surgeonFinancialScorecardService.js:257-262`):** Sums `expected_reimbursement` on mixed completed + future scheduled cases while labeling it Net Cash Collections; `SurgeonIntelligenceService` sets `netCollections = billedCharges`.
- **[P0] Multi-CPT Allocation & MPPR Errors:** `executiveKpiBreakdowns.js:1030` attributes 100% to `cpt_codes[0]`; `aggregateCasesByCpt:1086` flags underpayment against partial weighted shares with no 50% MPPR factor.
- **[P1] RCM, OR & Scorecard Formula Bugs:** Live `buildLiveReportViewPayloads` hardcodes FCOTS=`100%`, H5 `denial_rate_pct=0`, `CptDenialPayment` `denialRatePct=0`, `ar_days_dso=0`, and `covenant_breaches=0`; `prime_time_case_minutes` includes non-prime hours; `ReconciliationEngineView` `BALANCED` status mismatches `FULLY_RECONCILED` KPI count; `arAgingClaims` collapses `91–120` & `120+` into `90+`.
- **[P1] Silent Live UI Field Mismatches (`BookingAccuracyView`, `CaseCompletenessView`, `BlockReleaseEventsView`, `NextBestCaseView`):** Pages render without throwing `ErrorBoundary` while displaying blank/zeroed cells or mock values due to camelCase/snake_case property mismatches.

---

## 3. Missing Data Integrations & Source Gaps
- **[P1] Clinical Quality Source Data (`I1–I6`, `I8`):** Zero tables, SIS extractor mappings, or UI forms for surgical complications, unplanned hospital transfers (`hospitalTransfersCount` hardcoded `0`), SSIs, general adverse events, patient safety incidents, OAS CAHPS / satisfaction, or CMS ASCQR clinical measures.
- **[P1] Corporate Accounting GL, Bank Feed, & Balance Sheet (`A21–A23`, `A30`, `H14–H18`):** No QuickBooks/NetSuite API or bank lockbox feed; no chart-of-accounts actual GL expense sync (`hasExternalGlOpex: false`); zero debt balance, CapEx ledger, depreciation schedule, equity, or working capital tables.
- **[P1] Non-Existent Supabase Edge Functions for Extension v6.5:** `/functions/v1/ingest-cases`, `/functions/v1/export-cases`, `/functions/v1/sync-bookings`, and `/functions/v1/ingest-sis-staging` are called by the v6.5 extension but do not exist in `supabase/functions/`.
- **[P1] Disconnected Line-Level 835, Vendor Invoices & Preference Cards:** `VendorCostComparisonView` receives empty `caseImplantUsage`/`facilityImplantPricing` props from `App.jsx`; `VendorInvoiceImportView`, `InventoryIntegrationView`, `Edi837IngestionView`, `ClearinghouseIntegrationView`, and `PayrollIntegrationView` ignore their `125–131` DB tables.

---

## 4. Missing Backend Functionality
- **[P0] 179 Unqueried `vw_*` SQL Views & Missing Batch Tables:** Frontend ignores 179 PostgreSQL reporting views and Module 15/16/18/19 tables (`114`–`147`, `165`), recomputing everything in browser JS.
- **[P1] Zero `extraction_history` Persistence & Zero Multi-Page Extension Scrape:** SIS sync runs, failures, reconciliation diffs, and DQI scans vanish on browser reload; live bridge scrapes 1 DOM page per click.
- **[P1] Missing Scheduled Report Runner:** `rpt_schedules` has no `pg_cron`, Supabase Edge Function, or email provider (Resend/SendGrid/SMTP).
- **[P1] Refunds & Adjustments Persistence:** Refund approvals in `PaymentAdjustmentView` have no live DB approval workflow.

---

## 5. Missing Report Interfaces & Metrics
- **[P1] Missing Analytics & Trends:** Rescheduled cases & reasons (`C8`, `C9`/part), Denial rate by surgeon (`B11`), Denial & underpayment MoM/QoQ trends (`F10`, `F11`), Facility-wide Payer Profitability (`F12`), True Staffed-Hour Utilization % (`D15`), Missing Payment / Unposted Remit queue (`J12`), Data Freshness SLA (`J18`), Multi-Facility Consolidated & True Facility Comparison (`H10`, `H11`), Unique Patients vs Total Case Count (`C22`).
- **[P2–P3] Surgeon & Long-Horizon Executive:** Surgeon EBITDA contribution (`E13`), Editable Surgeon Targets (`E14`), Surgeon Growth Trends (`E12` — `volumeGrowthPct=0` dead code), Surgeon Revenue Forecast (`E15`), 5-Year Pro Forma (`A30`, `H14`), Company Valuation (`H15`), Working Capital (`H18`), Live DSCR & CapEx (`H16`, `H17`).

---

## 6. Missing Export Functionality
- **[P1] Multi-Page Tabular PDF & Formatted Excel Engine:** Only 1 notes-only `jspdf` and 1 unformatted patient-roster `xlsx` exist. Enterprise reports H0–H9 have **zero file generation** (metadata stubs only).
- **[P1] Missing Report Metadata & HIPAA Notice:** 100% of exports lack applied filters, period headers, summary KPI banners, and confidentiality footers; 24+ CSVs lack totals rows and `logExportAuditEvent` calls.

---

## 7. Performance Issues
- **[P1] Redundant Unbounded Full-Table Queries:** `App.jsx` plus 13 independent child views fetch `db.getSurgeries()` without server-side aggregation, pagination, or date-range pushdown (`vw_*` unused), duplicating `useMemo` O(N) scans across 6,127 LOC in `liveCaseLogAnalyticsService.js`.

---

## 8. Security & Access-Control Issues
- **[P0] 572 Broken `app.current_facility_id` RLS Policies (`023`–`170`) & Residual `USING (TRUE)` (`034`, `102`, `103`, `123`).**
- **[P0] `auth.uid() IS NULL` & Missing `REVOKE EXECUTE FROM PUBLIC, anon` on Destructive `SECURITY DEFINER` RPCs (`149`, `151`, `008`, `018`, `024`).**
- **[P0] Active Plaintext `.sql` PHI Dump (`sqlExporter.js`), Broken `fn_log_export_audit_event` (`005`), & Unmasked `App.jsx` Patient Hydration (`L1879`) + Export CSVs (`SurgeryScheduler`, `PatientBalancesView`).**
- **[P1] `rbacService` `localStorage` fallback & broken `inviteUser`, plus un-deidentified `fullDatabaseContext` over browser WebSocket (`geminiLive.js:232`).**

---

## 9. Future Expansion Opportunities
- **[P2] Bidirectional HL7/FHIR / Clearinghouse 837/835/999/277CA Webhooks** replacing manual browser scraping.
- **[P2–P3] Automated Bank/ERP Connectors (QuickBooks/NetSuite/Plaid)** unlocking automated daily cash reconciliation, working capital, DSCR, and 5-year valuation models.
- **[P3] Real Playwright Browser + Ephemeral Postgres CI Pipeline** verifying SQL migrations, RLS tenant boundaries, and live DOM rendering on every PR.

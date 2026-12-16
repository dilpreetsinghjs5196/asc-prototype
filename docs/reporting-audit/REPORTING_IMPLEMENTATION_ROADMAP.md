# ASCANALYST Reporting Implementation Roadmap

**Constraint Reminder:** This roadmap defines the recommended sequence for a **future approved implementation phase**. No application code or database schema was modified during this audit beyond what was already present prior to the audit request.

---

## Phase 0 — Security, RLS Hardening, Schema Sync & Privacy Compliance (**P0 — Immediate Blockers**)

1. **Fix `app.current_facility_id` & Missing RLS Tenant Isolation:**
   - Replace the 572 unset `current_setting('app.current_facility_id', true)` RLS policies (`023`–`170`) with `auth.uid()`-backed `facility_memberships` checks (matching `173_backend_rls_and_function_hardening.sql`), or enforce setting `app.current_facility_id` inside a verified session wrapper RPC.
   - Replace `USING (TRUE)` policies on `preference_card_items/substitutions/procedures` (`034:416-443`) and `102`/`103`/`123` with facility-scoped policies.
   - Add `SET search_path = public`, `auth.uid()` + `facility_memberships` checks, and `REVOKE ALL ... FROM PUBLIC, anon` on `fn_delete_or_archive_surgery` (`149`), `fn_update_or_override_cpt_code` (`151`), `fn_admin_*` (`008`), `fn_calculate_case_reimbursement` (`018`), and `fn_generate_claim_from_encounter` (`024`).
2. **Repair Export Audit RPC, Plaintext SQL Dump & PHI Masking:**
   - Fix `fn_log_export_audit_event` (`005_security_privacy_hipaa.sql`) column mapping against `public.audit_logs`.
   - Disable/quarantine plaintext `sqlExporter.js` (or restrict to super-admin de-identified schema only).
   - Gate `App.jsx:1879` patient hydration via `v_patients_minimum_necessary` when `!canViewPHI`; gate & audit `SurgeryScheduler` and `PatientBalancesView` CSV exports; remove `localStorage` fallback & fix `inviteUser` in `rbacService.js`; sanitize `geminiLive.js:232` context via `deidentifyTextForAI`.
3. **Apply Pending Schema & Fix Runtime 400/409 Failures:**
   - Apply `174_case_billing_payment_sync.sql` and `175_patient_prepayment_tracking.sql` to remote Supabase DB.
   - Fix `fn_generate_claim_from_encounter` (`024:357`) fallback payer UUID mismatch (`HTTP 409`) and `preferenceCardService.js:476` `first_name` → `firstname` join (`HTTP 400`).

---

## Phase 1 — Financial, RCM, OR & Scorecard Calculation Integrity (**P0 / P1**)

1. **Unify Case Revenue & Charge Definitions (`App.jsx` & `liveCaseLogAnalyticsService.js`):**
   - Stop mutating `surg.revenue = expected_reimbursement - write_off` in `App.jsx:1931`; separate `billed_amount` (Gross Charge), `expected_reimbursement` (Contract Allowable), `write_off` (Contractual Adjustment vs Charity/Bad Debt), `net_collections` (Insurance + Patient Paid − Refunds), and `recognized_revenue`.
   - Fix `App.jsx:5538` `fin.totalDirectCost` → `fin.totalDirectCosts` (`$0` Direct Cost bug), filter out cancelled cases from `executiveOverviewMetrics` & `CommandCenter`, fix `"Gross Revenue"` & `"ASC Facility Scorecard"` mislabels, and pass `facilityId` into `loadFacilityOpexConfig(facilityId)` across H1/H2/H3/H9.
2. **Repair CFO, Break-Even, Cash Flow & ROI Calculations:**
   - Connect live `BreakEvenAnalysisView` chart to live CVP series (remove hardcoded `$240k/120 cases` SVG), include `variableFacilityCosts` in CVP/Rolling Forecast, fix `roiValueReportService` falsy `|| 42000` (`+-100%` bug), fix `scenarioModelingService` hardcoded `76m`, fix `ManagementPnlView` variance color polarity & `BudgetVarianceView` Gross vs Net budget targets, fix `CashForecastView` trough covenant & AR collection lag, and fix `AccountingIntegrationView` positional args.
3. **Fix RCM, Surgeon, OR & Live Field Alignments:**
   - Standardize **5-bucket or 6-bucket AR aging** across `arAgingClaims` & `DenialArReportView` (`0–30`, `31–60`, `61–90`, `91–120`, `120+`), replace hardcoded `'2026-12-10'` with dynamic/local facility date, unify timezone handling (`America/New_York` / facility IANA TZ across extension + JS), compute real DSO (`B12`) & 07:00–15:00 prime-time OR utilization (`D3`), restore real denial rates in `H5 Payer Scorecard` & `buildLiveCptDenialPayment`, fix `ReconciliationEngineView` `BALANCED` vs `FULLY_RECONCILED` mismatch, preserve `REJECTED` vs `DENIED` statuses, and fix `BookingAccuracyView` (snake/camel), `CaseCompletenessView` (`pillar_code`/`field_name`), `BlockReleaseEventsView`, `NextBestCaseView`, and `VendorCostComparisonView` missing props (`caseImplantUsage`, `facilityImplantPricing`).

---

## Phase 2 — Database-Backed Aggregation, Persistence & Automated Tests (**P1**)

1. **Wire Server-Side Pagination, Date Filtering & `vw_*` SQL Views:**
   - Add server-side `startDate`, `endDate`, `status`, `quarter`, and pagination to `db.getSurgeries` and eliminate duplicate `getSurgeries()` fetches across 13 child views.
   - Connect financial/RCM/OR/scorecard dashboards to Postgres `vw_*` aggregation views (validating SQL math matches TS unit tests).
2. **Replace Ephemeral Live Mutations & Build SIS Extraction History:**
   - Wire action modals (`MissingCharge`, `Underpayment`, `PayerPatterns`, `MissingSecondary`, `PatientAR`, `ROPS`, `Workqueue`, `Unbilled`, `Leakage`, `ImportValidation`, `IEQ`, `DuplicateMatching`) and `rpt_schedules` to persist in Supabase tables instead of in-memory/localStorage.
   - Add `sis_extraction_history` / wire `sis_sync_batches` (`125`), build pagination scanning in live Chrome extractor, surface `UNMAPPED_PAYER`/`UNMAPPED_SURGEON`/`UNMAPPED_CPT` queues explicitly, and deploy/remove orphaned `v6.5` Edge Function calls.
3. **Add Real DB & Browser E2E Verification:**
   - Add Playwright E2E smoke tests + CI Postgres migration/RLS verification (`npm run test:db` + `npm run test:e2e`) alongside existing unit tests.

---

## Phase 3 — Enterprise Export Engine & Scheduled Delivery (**P1 / P2**)

1. Build shared **Export Formatter Service** (`jspdf` tabular PDF + formatted `xlsx` multi-sheet workbook + compliant CSV + print header) embedding **Facility Name, Report Title, Period, Filters, Timestamp, KPI Summary, Detail Rows, Financial Totals, Confidentiality Banner**, and mandatory `logExportAuditEvent`.
2. Wire H0–H9 report views (`Daily Admin Brief` through `Board Package`) to real file generation + download.
3. Implement scheduled report execution via `pg_cron` + Supabase Edge Function (`dispatch-scheduled-reports`) + email provider (Resend/SendGrid) reading `public.rpt_schedules`.

---

## Phase 4 — Missing Operational, Quality & Executive/Investor Modules (**P1–P3**)

1. **RCM / Operational Additions (`P1`):** Rescheduled Case workflow & 9-enum Cancellation Reason selector in `SurgeryScheduler`, Denial Rate by Surgeon (`B11`), Denial/Underpayment Time-Series Trends (`F10–F11`), Facility-wide Payer Profitability (`F12`), Unique Patients vs Total Cases (`C22`), Staffing Utilization % (`D15`), Data Freshness SLA (`J18`), Multi-Facility Consolidated Switcher (`H10–H11`).
2. **Surgeon Analytics (`P2`):** Live `volumeGrowthPct` (`E12`), Editable Surgeon Targets/Quotas (`E14`), Surgeon EBITDA Contribution (`E13`), Surgeon Revenue Forecast (`E15`).
3. **Clinical Quality & Enterprise Finance Integrations (`P1–P3`):** Capture structured clinical outcomes (`I1–I6`, `I8`: complications, transfers, SSI, safety events, OAS CAHPS, ASCQR measures) in SIS Extractor & Postgres; integrate GL/Balance Sheet/Debt/CapEx feeds to unlock DSCR, CapEx, Working Capital, 5-Year Pro Forma (`A30`, `H14`), and DCF/Multiple Valuation (`H15`).

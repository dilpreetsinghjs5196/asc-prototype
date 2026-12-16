# ASCANALYST — Phase 5 Page-by-Page Acceptance Matrix

**Branch:** `feat/phase4-enterprise-ux-redesign`  
**Verified Against Build:** `vite build` (`dist/`) served at `http://localhost:4173/`  
**Verified Baseline:** `11` Navigation Groups (`57` sidebar items), `15` Consolidated Workspaces, `123` Workspace Tab Positions (`src/data/navigationConfig.js`), `16` Legacy Route Aliases (`TAB_ALIASES`), `18` Core UX Design Modules.

---

## 1. Status Legend

| Status | Meaning |
|---|---|
| `PASS_LIVE_CHROME` | Verified in live Chrome (`http://localhost:4173/`) as `admin` (`Facility Administrator`) with zero JS/React runtime errors, zero `NaN`/`undefined`, and verified live data or explicit empty state. |
| `PASS_STATIC_AND_TESTS` | Verified in `src/data/navigationConfig.js`, `src/App.jsx` route wiring, and automated unit/regression tests; not individually clicked beyond primary workspace verification. |
| `PARTIAL_BACKEND_404` | UI renders cleanly without crash, but live Supabase REST logged `HTTP 404` / `HTTP 400` on unapplied staging views/tables (awaiting authorized staging migration execution). |
| `BLOCKED_ON_STAGING_AUTH` | Role-based frontend visibility and unit tests verified, but live browser sign-in for non-admin roles (`Surgeon`, `Scheduler`, `Billing`, `Clinical Staff`, `CFO`, `Super Admin`) is blocked because those Auth accounts are not provisioned in the target Supabase project. |

---

## 2. Core 18 UX Design Modules — Live Chrome Verification Matrix

| # | Core Module (Design Ref) | Workspace & Sidebar Path | Observed Heading / Active Tab | Data Source & Calculation Check | Interaction & Visual Check | Status |
|---|---|---|---|---|---|---|
| 1 | **Executive Dashboard** | `executive_dashboard` (`Home > Center Overview`, 4 tabs) | `ASC Command Center` | Live `surgeries` (33 logged cases in Dec 2026); `Today's Top Actions (AI Co-Pilot)` + `Actionable Exception Worklist` wired to live `kpis`, `filteredSurgeries`, `cancelledCases` | KPI modal drilldowns, 6M trend prev/next, AI Co-Pilot & Exception Worklist CTAs (`Open Schedule Optimizer`, `Inspect`) all work | `PASS_LIVE_CHROME` |
| 2 | **Surgical Case Log** | `surgical_case_management` (`Cases & Scheduling > Surgical Cases`, 4 tabs) | `Surgery Log & OR Schedule` (`Surgical Case Log`, 10 visible rows) | Live `surgeries` table + case-level revenue/cost/duration fields | Search, filters, tab switch, modal/detail inspect verified | `PASS_LIVE_CHROME` |
| 3 | **Surgery Calendar** | `surgical_case_management` (`Cases & Scheduling > Surgery Calendar`, 4 tabs) | `OR Schedule` | Live `surgeries` + `or_block_schedule` | Calendar grid renders cleanly (417 chars summary, zero crashes) | `PASS_LIVE_CHROME` |
| 4 | **OR Utilization** | `or_capacity_utilization` (`OR Operations > Room Utilization`, 6 tabs) | `Operating Room Utilization Metrics & Governance` | Deterministic `buildLiveOrAndBlockUtilization` (`540m`/day active OR-days; 4 OR rows; `11,365` unused mins) | OR 1 drilldown modal (`#or-room-modal-title`) opens; `Daily Unused OR Time` renders 3 `.or-wise-group-card`s | `PASS_LIVE_CHROME` |
| 5 | **OR Block Management** | `block_management` (`OR Operations > Block Management`, 4 tabs) | `Block Utilization Metrics, Wastage & Rightsizing` (`Block Utilization`, 15 rows) | Live `or_block_schedule`, `or_block_definitions`, `surgeries` | Block utilization & wastage rows render cleanly | `PASS_LIVE_CHROME` |
| 6 | **Schedule Optimizer** | `scheduling_intelligence` (`Cases & Scheduling > Schedule Analysis`, 6 tabs) | `Case Log Scheduling Optimization` / `Configure ASC Parameters` | `OptimizationEngine.js` (`dailyCapacity = activeORs * dailyMinutes`) | `Active ORs: 1`, `Daily Minutes per OR: 540`, `Total Daily Minutes (All ORs): 540 mins (1 × 540m)`; `0m` turnover supported | `PASS_LIVE_CHROME` |
| 7 | **Surgeon Performance** | `surgeon_intelligence` (`Surgeons & Staff > Surgeon Performance`, 7 tabs) | `Surgeon Operational & Financial Intelligence` (`Overview & Retention`, 22 rows) | Live `surgeries` + `surgeons` | 22 surgeon rows; zero-case surgeons not falsely marked `At Risk` | `PASS_LIVE_CHROME` |
| 8 | **Clinical Workforce** | `clinical_workforce` (`Surgeons & Staff > Clinical Staff`, 2 tabs) | `Staff Directory` | Live workforce / staff directory state | Clean 2-tab render (617 chars, zero crashes) | `PASS_LIVE_CHROME` |
| 9 | **Financial Performance** | `financial_intelligence` (`Financial Performance > Profit & Loss`, 11 tabs) | `Management P&L & Reconciliation Boundaries` (`Management P&L`, 29 rows) | Authoritative `managementPnlService.js` + live case financials | 29 P&L rows with explicit reconciliation boundaries | `PASS_LIVE_CHROME` |
| 10 | **Case Financial Details** | `financial_intelligence` (`Financial Performance > Case Profitability`, 11 tabs) | `Case Financial Ledger` (`Case Ledger`) | Case-level charges, expected reimbursement, direct + implant costs | Clean render (3,431 chars) with drilldown support | `PASS_LIVE_CHROME` |
| 11 | **Procedure Profitability** | `cpt_intelligence` (`Financial Performance > Procedure Profitability`, 5 tabs) | `CPT Economics & Procedural Profitability` (`CPT Economics`, 17 rows) | Live `surgeries` + CPT reimbursement/cost model | 17 CPT rows render cleanly | `PASS_LIVE_CHROME` |
| 12 | **Billing & Collections** | `revenue_cycle_management` (`Billing & Collections > Claims`, 21 tabs) | `Claims Management & RCM Lifecycle` (`Claims Lifecycle`, 33 rows) | Live claims/payment/AR records; `Expected Net Revenue` separated from `Actual Collected` | 33 claim rows across 21 consolidated RCM tabs | `PASS_LIVE_CHROME` |
| 13 | **Insurance Contracts** | `payer_intelligence` (`Contracts & Supplies > Insurance Contracts`, 6 tabs) | `Payer Contract Performance & Negotiation Radar` (`Contract Performance`, 6 rows) | Live payer contracts & fee schedule records | 6 payer rows render cleanly | `PASS_LIVE_CHROME` |
| 14 | **Contracts & Supply Spending** | `supply_implant_intelligence` (`Contracts & Supplies > Implant & Supply Spending`, 11 tabs) | `Case Usage` (`Case #398: [Full Total: 0] INTRA-OP ACTIVE`) | Live implant/supply usage + catalog + vendor contracts | 11 tabs render cleanly | `PASS_LIVE_CHROME` |
| 15 | **Report Center** | `report_center` (`Reports > All Reports`, 6 tabs) | `Report Center` (`All Reports & Readiness`) | Consolidated report readiness & certification status | Clean 6-tab render | `PASS_LIVE_CHROME` |
| 16 | **Data Quality & Integrations** | `data_quality_integration` (`Data & Integrations > Data Health`, 16 tabs) | `Data Quality Framework & Governance` (`DQI Overview`, 4 rows) | `Six Canonical Data Quality Dimensions (Total Weight: 100%)` | UI renders cleanly; `8x HTTP 404` logged in background for unapplied staging DQI views | `PARTIAL_BACKEND_404` |
| 17 | **Facility Settings** | `administration` (`Settings > Facility Settings`, 14 tabs) | `System Configuration Settings` (`System Settings`) | Facility config & governance settings | 14 tabs render cleanly for `admin` | `PASS_LIVE_CHROME` |
| 18 | **ASCANALYST AI Analyst** | `executive_dashboard` / Global (`Home > Ask ASCANALYST`, 14 tabs) | `AI Analyst & Tool-Gated Intelligence Gateway` (`Ask ASCANALYST`) | `aiAnalystService.js` grounded in live facility totals & tool gateway | Prompt input, tool-gated responses, zero fabricated savings | `PASS_LIVE_CHROME` |

---

## 3. All 15 Consolidated Workspaces & 123 Tab Positions Coverage

| # | Workspace ID | Workspace Title | Tabs Count | Verified Status | Notes |
|---|---|---|---|---|---|
| 1 | `executive_dashboard` | Executive Dashboard | 4 | `PASS_LIVE_CHROME` | Includes new `Today's Top Actions (AI Co-Pilot)` + `Actionable Exception Worklist` |
| 2 | `surgeon_intelligence` | Surgeon Intelligence | 7 | `PASS_LIVE_CHROME` | 22 active surgeons verified |
| 3 | `clinical_workforce` | Clinical Workforce | 2 | `PASS_LIVE_CHROME` | Staff Directory + Utilization |
| 4 | `surgical_case_management` | Surgical Case Management | 4 | `PASS_LIVE_CHROME` | Case Log, Calendar, Cancellations, Patients |
| 5 | `or_capacity_utilization` | OR Capacity & Utilization | 6 | `PASS_LIVE_CHROME` | Room Matrix, Daily Unused OR Time, Yield, Drilldown |
| 6 | `block_management` | Block Management | 4 | `PASS_LIVE_CHROME` | Block Utilization, Wastage, Releases, Rightsizing |
| 7 | `scheduling_intelligence` | Scheduling Intelligence | 6 | `PASS_LIVE_CHROME` | Optimizer (`activeORs * dailyMinutes`), `0m` turnover fix reconciled |
| 8 | `financial_intelligence` | Financial Intelligence | 11 | `PASS_LIVE_CHROME` | Management P&L, Case Ledger, Rolling/Cash Forecasts, Scenarios |
| 9 | `revenue_cycle_management` | Revenue Cycle Management | 21 | `PASS_LIVE_CHROME` | Claims, EDI 837/835, Denials, AR, Revenue Recovery |
| 10 | `payer_intelligence` | Payer Intelligence | 6 | `PASS_LIVE_CHROME` | Contract Performance, Fee Schedules, Friction |
| 11 | `cpt_intelligence` | CPT Intelligence | 5 | `PASS_LIVE_CHROME` | CPT Economics, Cost Benchmarks |
| 12 | `supply_implant_intelligence` | Supply & Implant Intelligence | 11 | `PASS_LIVE_CHROME` | Case Usage, Catalog, Vendors, POs, Invoices |
| 13 | `data_quality_integration` | Data Quality & Integration | 16 | `PARTIAL_BACKEND_404` | UI passes; `8x HTTP 404` on unapplied staging DQI REST endpoints |
| 14 | `report_center` | Report Center | 6 | `PASS_LIVE_CHROME` | Daily Brief, Weekly Recovery, CFO, Board, Scorecards |
| 15 | `administration` | Administration & AI Governance | 14 | `PASS_LIVE_CHROME` | Facility Settings, RBAC, Audit Logs, AI Governance |
| **Total** | **15 Workspaces** | — | **123 Tabs** | **14 `PASS_LIVE_CHROME`, 1 `PARTIAL_BACKEND_404`** | All 16 `TAB_ALIASES` & 57 sidebar items map cleanly without crashes |

---

## 4. Role-Based Verification & Staging Blockers

| Role | Frontend Nav Rules (`canRoleSeeNavItem`) | Backend RLS (`npm run test:db`) | Live Staging Auth Sign-In |
|---|---|---|---|
| `Facility Administrator` (`admin@asc.com`) | Verified | Verified (`147/147` PGlite tests pass) | `PASS_LIVE_CHROME` |
| `Surgeon` | Verified in code/tests | Verified (`147/147` PGlite tests pass) | `BLOCKED_ON_STAGING_AUTH` (`400 Invalid login credentials`) |
| `Super Admin` | Verified in code/tests | Verified (`147/147` PGlite tests pass) | `BLOCKED_ON_STAGING_AUTH` (`400 Invalid login credentials`) |
| `Scheduler` | Verified in code/tests | Verified (`147/147` PGlite tests pass) | `BLOCKED_ON_STAGING_AUTH` (account not provisioned in Supabase Auth) |
| `Billing Staff` | Verified in code/tests | Verified (`147/147` PGlite tests pass) | `BLOCKED_ON_STAGING_AUTH` (account not provisioned in Supabase Auth) |
| `Clinical Staff` | Verified in code/tests | Verified (`147/147` PGlite tests pass) | `BLOCKED_ON_STAGING_AUTH` (account not provisioned in Supabase Auth) |
| `CFO / Finance Manager` | Verified in code/tests | Verified (`147/147` PGlite tests pass) | `BLOCKED_ON_STAGING_AUTH` (account not provisioned in Supabase Auth) |

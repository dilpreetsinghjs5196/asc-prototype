# ASCANALYST Full-App Responsiveness Audit & Fix Plan

Generated via 4-agent `/orchestrate` audit on `2026-12-23`:
- **Agent 1:** Shell, Navigation, Home & Global CSS Auditor (15 files)
- **Agent 2:** OR, Scheduling, Surgeons, Staff, Portal & SIS Auditor (36 CSS files)
- **Agent 3:** Finance, Billing, RCM, Contracts, Reports & QA Auditor (131 CSS files + 14 JSX inline checks)
- **Agent 4:** Live Multi-Viewport Chrome Visual Auditor (`17` pages × `5` viewports on `http://localhost:4173`)

---

## Executive Root Causes (Why Issues Cascade Everywhere)

1. **Fixed `260px` sidebar never collapses on tablet/mobile** (`src/index.css:82,221-229`, `src/App.jsx:3815`): Leaves only `508px` at `768×1024` and **`130px` (`106px` usable)** at `390×844` — zero hamburger/slide-over drawer exists.
2. **Docked Assistant SHA crushes `<main>` on standard laptops** (`src/components/Chatbot.css:8-22,688-728`, `src/App.jsx:1126`): `assistantOpen` defaults `true` at `>=1200px`, leaving only **`700px` at `1280×720`** and **`830px` at `1440×900`**. All page `@media` queries read **viewport width**, not `<main>` width (zero `@container` queries).
3. **`<main>` uses `overflow-x: clip`**, masking real clipped buttons/H1s/sections as `0px` doc overflow (`Management P&L` `Freeze Period` clipped at `973>960` and `967>768`; `Data Health` clipped at `857>768`).
4. **Header `H1` truncation across 7+ live pages at `1280×720`**: `.header-title-area` shrinks to `313px`, clipping `Room Utilization`, `Block Utilization`, `Patient Balances`, `Management P&L`, `Data Health`, `Insurance Performance`, and `SIS EHR Gateway`.
5. **84 / 167 (50.3%) component CSS files have 0 screen `@media` breakpoints** (62 in Finance/RCM/Reports + 22 in OR/Scheduling/SIS) plus **6 confirmed unscrollable tables** in both CSS & JSX.

---

## Phased Fix Plan (Awaiting Approval Before Editing)

### Phase 1 — Global Shell & Header (Fixes ~70% of live issues in one pass)
1. **Collapsible Sidebar Drawer (`<=1024px`)** in `src/App.jsx` & `src/index.css`:
   - Add mobile drawer state + hamburger button (`.mobile-menu-btn`) in `.header-top-row` + dimmed backdrop.
   - At `@media (max-width: 1024px)`: `.sidebar` becomes `position: fixed; transform: translateX(-100%); z-index: 1100;`.
2. **Assistant SHA Overlay Breakpoint & Container Queries**:
   - Switch Assistant SHA to fixed overlay drawer at `@media (max-width: 1360px)` (or default `assistantOpen` to `window.innerWidth >= 1440`) so `1280×720` laptops get full `1020px` usable width!
   - Add `container-type: inline-size` on `.main-content` / `.page-body` for gradual container-aware card reflow.
   - In `Chatbot.css`: change `.chatbot-lang-select` fixed `width: 195px` → `flex: 1 1 130px; min-width: 0; max-width: 195px;` and use `100dvh` with `100vh` fallback.
3. **Header / Title / Popover Wrapping (`src/index.css`, `src/App.jsx`)**:
   - Prevent `H1` right-clipping: allow `.header-top-row` clean wrapping at `<=1100px`, `.header-title-area { flex: 1 1 200px; min-width: 0; }`, allow `.header-utility-bar` `flex-wrap: wrap` on `<=640px`, add ellipsis truncation to facility button.
   - Add `max-height: 90dvh; overflow-y: auto;` on `.modal-content` and `max-width: calc(100vw - 24px)` on all dropdowns/popovers (`.header-display-popover`, `.header-account-dropdown`, `.searchable-select-popover`, facility & surgeon filter dropdowns).
4. **`CommandCenter.jsx` Quick Fixes**:
   - Remove inline `gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))'` (`L643`) so responsive `.kpi-row` `@media` rules take effect (or use `minmax(min(190px, 100%), 1fr)`).
   - Fix `.cc-profitability-chart` height (`185px` → `220px`) & `Top Surgeon Performance` `YAxis width` (`135` → `110`).
   - Add `flex-wrap: wrap` to `.kpi-card-header` (`L1280`) and `.cancel-recovery-header` (`L1549`).

### Phase 2 — Critical Live & Unscrollable Table Views
1. **`ManagementPnlView.css`** (live CRITICAL at `1280×720` & `768×1024`): Wrap action bar (`Reconciliation Audit`, `Export P&L Dossier`, `Freeze Period`), convert `.cfo-telemetry-ribbon: repeat(5,1fr)` → `repeat(auto-fit, minmax(min(100%, 180px), 1fr))`, collapse `.recon-math-grid` at `<=768px`, mobile drawer `width: 100%; max-width: 100vw`.
2. **`DataQuality` / `ImportValidationView.css` & `CaseCompletenessView.css`**: Fix `768×1024` clipping of `Data Quality Exceptions` cards/tabs/search; replace `minmax(380px, 1fr)` with `minmax(min(100%, 340px), 1fr)`.
3. **Wrap 6 confirmed unscrollable tables in `.table-responsive`**:
   - `RealizedValueCalculationView.jsx:460,630`
   - `AIHumanApprovalView.jsx:372`
   - `AIEvidenceCitationsView.jsx:451`
   - `AIHallucinationRulesView.jsx:341`
   - `CPTUpload.jsx:254`
   - `ReimbursementInspectorModal.jsx:264,409`
4. **Top 0-`@media` CRITICAL Financial/Forecast CSS files**:
   - `CashForecastView.css`, `RollingForecastView.css`, `BudgetVarianceView.css`, `RealizedValueCalculationView.css`, `AIHumanApprovalView.css`, `ImplantTaxonomyExplorer.css`, `CalculationVersioningView.css`, `ContributionPerOrHourView.css`, `FinancialCompletenessView.css`, `CptImplantMappingMatrix.css`.

### Phase 3 — OR, Scheduling, Surgeons, Staff, SIS & Shared Subtab Bars
1. Replace `minmax(350–420px, 1fr)` with `minmax(min(100%, 300px), 1fr)` in: `FacilityManagement.css`, `OperatingRoomModelView.css`, `SurgeonPreferenceCards.css`, `SisIntegrationView.css`, `ModuleOverviewAnalysisView.css`, `RevenueLeakageView.css`.
2. Add `min-width: 0; width: 100%;` on `<=640px` for `SisIntegrationView.css:77`, `HstIntegrationView.css:77,426`, `RecoverableRevenueWorkqueueView.css`, `NextBestCaseView.css:414`, `RecoverableCapacityView.css:309`, `AssistantVoiceCommandsView.css:99`.
3. Add `overflow-x: auto; max-width: 100%;` (or `flex-wrap: wrap`) to unwrapped subtab/filter bars across: `RoomStaffingWindowsView.css`, `TurnoverMetricsView.css`, `BookingAccuracyView.css`, `DurationPredictionView.css`, `InventoryIntegrationView.css`, `PayrollIntegrationView.css`, `CaseCompletenessView.css`, `NextBestCaseView.css`, `RecoverableCapacityView.css`, `CpSatSchedulerView.css`, `Surgical Cases` (`768px` clipped toolbar).
4. Fix `ORBlockSchedule.css:324-325` (`100vw/100vh` → `inset: 0`), `SurgeonPortal.css` mobile padding, `StaffManagement.css` modal overlay padding & 1-col form grid, `BlockUtilizationMetricsView.css` & `DurationPredictionView.css` mobile collapses, and `OperationalTargetsHub.jsx` section headers (`flexWrap: 'wrap'`).

### Phase 4 — Remaining Missed Sub-Grids, Inline JSX & Re-Verification
1. Add missing `<=640px` / `<=480px` rules to `PayerContractPerformanceView.css:717` (`.item-details`), `PayerIntelligenceView.css:896` (`.metrics-triad`), `PatientBalancesView.css`, `ArAgingView.css`, `ReconciliationEngineView.css`, and the 14 `*ReportView.css` / QA templates.
2. Clean up inline fixed widths & rigid grids in `PrebillCompletenessModal.jsx`, `CodingAssistantModal.jsx`, `RoleManagement.jsx`, `ClaimScrubberWorkbench.jsx`, `CPTManagement.jsx`, `Edi835RemittanceView.jsx`, `Edi837IngestionView.jsx`, `MedicareRateExplorer.jsx`, `SurgeryScheduler.jsx`.
3. Re-test live in Chrome across `1440×900`, `1280×720`, `1024×768`, `768×1024`, and `390×844` (after signing in for authenticated mobile verification), plus `npm run build` and existing unit tests.

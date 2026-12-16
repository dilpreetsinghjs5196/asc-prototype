# ASCANALYST Global Design System Enhancement Plan (`Clean Medical Executive Precision`)

## Goal
Elevate every page, shell chrome, dashboard, modal, and module stylesheet in ASCANALYST to a unified **Clean Medical Executive Precision** aesthetic with 100% Light/Dark theme parity, `--app-font-scale` responsiveness, tabular financial typography (`tabular-nums`), modern surface elevation, and **Zero Purple** (`purple`, `violet`, `indigo`, `fuchsia`, `magenta`, `#6366f1`, `#8b5cf6`, `#7c3aed`, `#4f46e5`, `#a855f7`, `#c084fc`, `#9333ea`, `#ec4899`, `#e0e7ff`) — with **zero business logic, calculation, or DB schema changes**.

## Approved Design System Decisions
- **A1 Aesthetic:** Clean Medical Executive Precision — crisp elevated card surfaces (`--bg-card`, subtle `1px` borders, layered `--shadow-card`), clinical slate neutrals, high-contrast sticky table headers, monospace/tabular figures, and clinical teal (`#0d9488` / `#14b8a6`), cobalt (`#2563eb` / `#3b82f6`), sky (`#0284c7` / `#38bdf8`), and emerald (`#059669` / `#10b981`) accents.
- **A2 Scope:** Global Shell + Dashboards + Core Modals/Auth + All Module/Report/CFO/RCM Stylesheets (zero formula/state changes).
- **A3 Polish Details:** Unified typography scale & `--app-font-scale` (`rem`) parity, `font-variant-numeric: tabular-nums`, modern table/badge/button/input styling, smooth `:hover` & accessible `:focus-visible` outlines, custom scrollbars, Recharts `minWidth={0}` sizing fix (`width(-1)` console warning elimination), and Light/Dark parity across every component.

## Static Test Invariants (Must Preserve)
1. `src/index.css`: preserve `.header-title-area` (`min-width: 0; overflow: hidden; text-overflow: ellipsis; flex-shrink: 0`), `.main-header` (`min-height: var(--header-height); flex-wrap: wrap`), `.app-brightness-overlay` (`pointer-events: none`, `--app-brightness`), and zero prohibited purple tokens from `.app-brightness-overlay` to EOF.
2. `src/components/Management.css`: preserve `.audit-viewer-container`, `.audit-diff-table`, `.badge-ai`, `.badge-insert`.
3. `src/components/SurgeonIntelligenceView.css` (and sibling Module 11 modal cards): preserve `.si-modal-card` (`max-height: 90vh; display: flex; flex-direction: column; overflow-y: auto`) and zero purple tokens.
4. `src/App.jsx` & component CSS/JSX: zero prohibited purple/violet/indigo/fuchsia/magenta tokens or hexes (while keeping any existing `PURPLE BAN:` documentation comments untouched so no unrelated docs break).

---

## Phase 2 Execution Tracks (2-Agent Waves, Non-Overlapping File Ownership)

### Wave 1
- **Track 1 — Core Design Tokens & Shell (`src/index.css`)** → *Agent: `phase2-frontend-engineer` (Track 1)*
  - [ ] Remove `--color-purple`, `--color-pink`, and purple gradient on `.logo-icon` (replace with teal-to-blue clinical gradient `#0d9488` -> `#2563eb`).
  - [ ] Add semantic executive tokens for Light & Dark themes: `--bg-card-subtle`, `--bg-table-head`, `--bg-hover`, `--radius-card`, `--radius-control`, `--focus-ring`, `--shadow-modal`, and soft status tint/border variables.
  - [ ] Apply `font-variant-numeric: tabular-nums` to KPI values, data tables, and badge counts; unify `.kpi-card`, `.dashboard-card`, `.sidebar`, `.menu-item`, `.btn-header`, `.btn-primary`, sticky `table thead th`, accessible `:focus-visible`, and sleek scrollbars.
  - [ ] Verify all static test invariants in `index.css` remain intact.

- **Track 2 — Core Auth, Modals, Chatbot, Portals & Inline Components (`Management.css`, `LoginPage.css`, `UserProfile.css`, `NotificationCenter.css`, `SurgeonPortal.css`, `UserManagement.css`, `FacilityManagement.css`, `Chatbot.css`, `AIAnalystModal.css`, `AIOperationsAnalyst.css`, `InstructionPanel.css`, `MetricCalculationModal.css`, `CaseTimelineModal.jsx`, `CommandCenter.jsx`, `ClaimScrubberWorkbench.jsx`, plus inline purple hex cleanups in `LoginPage.jsx`, `Settings.jsx`, `RoleManagement.jsx`, `PrebillCompletenessModal.jsx`, `CodingAssistantModal.jsx`, `SurgeryScheduler.jsx`, `FacilityManagement.jsx`, `SurgeonPortal.jsx`, `CPTManagement.jsx`, `PatientManagement.jsx`)** → *Agent: `phase2-backend-engineer` (Track 2)*
  - [ ] Replace all remaining purple/indigo/pink hexes & gradients in CSS/JSX above with clinical teal/cobalt/sky/amber accents (`#0d9488`, `#0284c7`, `#2563eb`, `#38bdf8`, `#14b8a6`).
  - [ ] Fix `Management.css` `.setting-data-table th` dark-bg/muted-text contrast bug and deduplicate duplicate modal CSS rules.
  - [ ] Fix undefined CSS custom properties in `AIOperationsAnalyst.css` (`--surface-color` -> `var(--bg-card)`, `--bg-color` -> `var(--bg-main)`, `--primary-color` -> `var(--color-blue)`) and Light/Dark parity in `InstructionPanel.css`, `AIAnalystModal.css`, `MetricCalculationModal.css`.
  - [ ] Pass `minWidth={0}` / clean container sizing in `CommandCenter.jsx` Recharts `ResponsiveContainer` wrappers to eliminate `width(-1)/height(-1)` console warnings, and apply `tabular-nums` + crisp focus/hover states.

### Wave 2
- **Track 3 — Legacy Module Dark/Light Parity & Scaling (`OrUtilizationMetricsView.css`, `BlockUtilizationMetricsView.css`, `CPTUpload.css`, `ImplantVendorMaster.css`, `ImplantProductSkuMaster.css`, `VendorComponentMappingMatrix.css`, `FacilityVendorContracts.css`, `FacilityImplantPricing.css`, `SurgeonPreferenceCards.css`, `CaseImplantUsage.css`, `PayerMasterDirectory.css`, `MedicareRateExplorer.css`, `OperatingRoomModelView.css`, `RoomStaffingWindowsView.css`, `CptImplantMappingMatrix.css`, `ORBlockSchedule.css`, `CaseCompletenessView.css`, `MissingChargeDetectionView.css`, `RevenueLeakageView.css`, `RecoverableRevenueWorkqueueView.css`)** → *Agent: `phase2-frontend-engineer` (Track 3)*
  - [ ] Fix broken dark-mode selectors in `OrUtilizationMetricsView.css` & `BlockUtilizationMetricsView.css`.
  - [ ] Replace dark-only hardcoded canvases (Implant/CPT modules) and light-only `#ffffff` overrides (`RoomStaffingWindowsView.css`, `CptImplantMappingMatrix.css`, `PayerMasterDirectory.css`, `MedicareRateExplorer.css`, `OperatingRoomModelView.css`, Leakage/Completeness views) with `--bg-card` / `--bg-main` / `--border-color` / `--text-primary` tokens.
  - [ ] Replace `.status-in_progress` `#e0e7ff` in `RecoverableRevenueWorkqueueView.css:537` with clinical sky tint, scope `ORBlockSchedule.css:399` under `[data-theme="dark"]`, and convert fixed `px` typography to scalable `rem` units respecting `--app-font-scale`.

- **Track 4 — Executive Reports, CFO Modeling & RCM Polish (`DailyAdminBriefView.css`, `WeeklyRevenueLeakageReportView.css`, `MonthlyCfoReportView.css`, `SurgeonScorecardReportView.css`, `PayerScorecardReportView.css`, `CptEconomicsReportView.css`, `OrBlockReportView.css`, `DenialArReportView.css`, `BoardPackageReportView.css`, `ReportingArchitectureView.css`, `ManagementPnlView.css`, `BudgetVarianceView.css`, `CashForecastView.css`, `RollingForecastView.css`, `BreakEvenView.css`, `ScenarioModelingView.css`, `BoardReportingView.css`, `RoiValueReportView.css`, `AppealsWorkflowView.css`, `ArAgingView.css`, `CarcRarcModelView.css`, `CaseCostModelView.css`, `CaseLogScheduler.css`, `ContributionMarginEngineView.css`, `DenialsModelView.css`, `FacilityFinancialSettingsView.css`, `PatientBalancesView.css`, `ReconciliationEngineView.css`, `UnbilledCaseDetectionView.css`)** → *Agent: `phase2-backend-engineer` (Track 4)*
  - [ ] Standardize sticky table headers, `tabular-nums` alignment on currency/percent/duration columns, elevated card surfaces, consistent Light/Dark parity, accessible `:focus-visible` states, and `--app-font-scale` `rem` typography across all report, CFO, and RCM views.

### Wave 3 (Final Verification — Last)
- **QA & Security Verification** → *Agent: `phase2-test-engineer`*
  - [ ] Zero-Purple audit across all `src/**/*.css` and `src/**/*.jsx` (excluding `PURPLE BAN:` comments).
  - [ ] `npx eslint --quiet` on all modified `.js`/`.jsx` files.
  - [ ] `node --test tests/*.test.js` full suite run.
  - [ ] `npm run build` production bundle verification.
  - [ ] `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .` security scan.

## Done When
- [ ] All 4 enhancement tracks completed with zero business-logic edits.
- [ ] Zero prohibited purple hex/token usages across `src/`.
- [ ] `node --test tests/*.test.js` passes 100%, `npm run build` succeeds cleanly, and Vite runtime console shows clean styling without layout regressions.

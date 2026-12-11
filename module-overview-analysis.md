# Implementation Plan: In-Depth Module Overview & AI Analysis

## Overview
Upgrade the shallow **"Overview & AI Analysis"** experience (currently present on only 10 of 167 routes in `src/App.jsx` as 2-sentence static summaries) into a **full executive diagnostic & recommendation suite** available across **all ~155 operational and analytical modules** (excluding pure utility/admin screens: `profile`, `help`, `instruction`, `settings`, `facility_management`, `user_management`, `role_management`, `audit_logs`, `upload_code_files`, `data`).

### User-Approved Scope & Architecture (Socratic Gate Decisions)
- **Module Scope:** All operational & analytical modules across Dashboard, Scheduling & OR Capacity, Patients, Operating Rooms, Providers, Clinical/Payers/Implants, Analytics, AI Center & Decisions, CFO Financials & Forecasting, RCM & Revenue Leakage, Enterprise Integrations, Data Quality, Reporting, QA & Production, and Operations Onboarding.
- **Analysis Engine (Hybrid):** Instant, zero-latency **deterministic deep analysis** computed from live facility/module state (`surgeries`, `surgeons`, `patients`, `cptCodes`, `orBlocks`, `waitlist`, `staff`, `otExtraCosts`, `settings`, plus domain services in `src/services/`), paired with an optional **"Generate Gemini Deep Dive"** button routed safely through `sendMessageToGemini` (`gemini-proxy` + `deidentifyTextForAI`, zero generative arithmetic).
- **Content Depth (Full Executive Suite):**
  1. **Module Health Score (0–100)** & Status (`Optimal` / `Attention` / `Critical`) + multi-paragraph Executive Thesis
  2. **Contextual KPI & Benchmark Scorecard** (4–6 metrics with targets, deltas, and variance status)
  3. **Root-Cause & Leakage Breakdown** (segmented drivers with volume, share %, dollar impact, severity)
  4. **Outlier & Anomaly Watchlist** (top offending cases, surgeons, payers, CPTs, claims, rooms, or governance gaps with evidence)
  5. **Benchmark Variance Table** (Current vs. Facility Target vs. Industry Benchmark + Dollar/Hours Gap)
  6. **Ranked Actionable Recommendations & 3-Step Playbooks** (priority `P0`/`P1`/`P2`, quantified `$` / `%` / hours impact, owner role, timeframe, concrete 3-step execution playbook, and one-click `"Open Target Action"` navigation)
  7. **Optional Live Gemini Deep Dive** (narrative executive synthesis grounded in deterministic metrics)
  8. **How This Module Works** (concise formula/workflow reference)
- **UI & Actions:** Unified top-right **"Overview & AI Analysis"** button in the global `.main-header` of `src/App.jsx` for every eligible module, plus upgraded triggers on the 10 existing modules (`cancellations`, `BlockReleaseEventsView`, `BlockScheduleModelView`, `BlockUtilizationMetricsView`, `BookingAccuracyView`, `CaseLogScheduler`, `OperatingRoomModelView`, `ORBlockSchedule`, `OrUtilizationMetricsView`, `RoomStaffingWindowsView`, `SurgeryScheduler`). Includes **Jump to Fix/Tab**, **Copy Brief**, **Export Markdown/JSON**, and **Print** (`window.print()`).

---

## Project Type
**WEB** — React 19 + Vite 8 + Supabase (`frontend-specialist` primary + `backend-specialist` for deterministic service/AI proxy integration + `test-engineer` for verification).

## Git Branch Convention
Per `.agents/memory/MEMORY.md`, create a dedicated branch before making code changes:
- Branch: `feat/module-overview-ai-analysis`

## Success Criteria
1. All ~155+ operational/analytical `activeTab` modules display a consistent top-right **"Overview & AI Analysis"** button that opens `<ModuleOverviewAnalysisView />`.
2. Every module renders module-specific, non-generic root-cause breakdowns, benchmark variances, outlier watchlists, and 3–6 ranked recommendations with quantified impact, owner, playbook steps, and actionable navigation.
3. No legacy `#6366f1` / purple/indigo/violet/magenta tokens remain in any Overview & AI Analysis UI (strictly Maestro Teal `#0d9488`, Emerald `#059669`, Blue `#2563eb`, Amber `#d97706`, Red `#dc2626`, Slate).
4. Optional Gemini Deep Dive safely calls `sendMessageToGemini` with `deidentifyTextForAI` and gracefully falls back if offline/unconfigured without blocking deterministic analysis.
5. `npm run build` succeeds with zero new errors, and `tests/module-overview-analysis.test.js` verifies 100% catalog coverage, zero purple tokens, deterministic schema invariants, and `App.jsx` wiring.

---

## Tech Stack
- **UI:** React 19, Lucide React icons, Maestro Clinical Design System CSS (`src/components/ModuleOverviewAnalysisView.css`)
- **Analysis Engine:** Pure ES modules under `src/services/moduleAnalysis/` (zero `node:crypto` imports so Vite browser builds emit zero externalization warnings)
- **AI Enhancement:** `src/lib/gemini.js` (`sendMessageToGemini`) + `src/utils/phiMasking.js` (`deidentifyTextForAI`)
- **Testing:** `node --test` (`tests/module-overview-analysis.test.js`)

---

## File Structure

```text
src/
├── services/
│   └── moduleAnalysis/
│       ├── index.js                              # Main dispatcher: analyzeModule(tabId, appContext)
│       ├── moduleCatalog.js                      # Canonical registry of all ~155+ operational modules & exclusions
│       ├── analysisHelpers.js                    # Shared scoring, formatting, benchmark, recommendation builders
│       └── analyzers/
│           ├── dashboardAndSchedulingAnalyzers.js # Dashboard, Executive Summary, Business Analysis + 17 Scheduling/OR modules
│           ├── clinicalAndProviderAnalyzers.js   # Patients, OR Performance/Costs, Surgeons, Staff, CPT, Medicare, Implants
│           ├── payerAndVendorAnalyzers.js        # Payers, Contracts, CPT Intelligence/Economics/Denials, Vendor Cost Comparison
│           ├── cfoFinancialAnalyzers.js          # Financial Performance, Ledger, Cost Model, Margin, P&L, Forecasts, Board, ROI
│           ├── rcmAndLeakageAnalyzers.js         # Claims, 837/835, Payments, CARC/RARC, Denials, Appeals, AR, 13 Leakage engines
│           ├── aiGovernanceAnalyzers.js          # AI Analyst, Gateway, Permissions, Citations, Hallucination, NBFA, Decision Ledger
│           └── enterpriseOpsAnalyzers.js         # Phase 15 Integrations (10), Phase 16 DQ (6), Phase 17 Reports (10), Phase 18 QA (13), Phase 19 Ops (8)
├── components/
│   ├── ModuleOverviewAnalysisView.jsx            # Shared executive UI + Gemini Deep Dive + Export/Print + Playbooks
│   ├── ModuleOverviewAnalysisView.css            # Maestro Clinical Design System styles (Zero-Purple, print-friendly)
│   └── [10 legacy Scheduling views]              # Updated to remove #6366f1 & route to unified analysis or upgraded card
└── App.jsx                                       # Global header button + overviewAnalysisTab state + Cancellations upgrade
tests/
└── module-overview-analysis.test.js              # Catalog completeness, deterministic output, Zero-Purple & App.jsx wiring tests
```

---

## Task Breakdown

### Task 1: Create Feature Branch & Shared Helper/Catalog Foundation
- **Agent:** `frontend-specialist` + `backend-specialist`
- **Skills:** `clean-code`, `frontend-architecture`
- **Files:** `src/services/moduleAnalysis/moduleCatalog.js`, `src/services/moduleAnalysis/analysisHelpers.js`
- **INPUT:** Complete `activeTab` list from `src/App.jsx` (167 routes; ~155 operational/analytical modules + excluded utility routes).
- **OUTPUT:** Canonical `MODULE_CATALOG` mapping every `tabId` to `{ id, title, domain, badge, subtitle, howItWorks, benchmarks, relatedTabs }` plus reusable `computeHealthScore`, `buildRecommendation`, `buildBenchmarkRow`, and `formatCurrency` helpers.
- **VERIFY:** Every non-utility `activeTab` in `src/App.jsx` has a catalog entry; helper unit checks pass.

### Task 2: Implement Domain-Specific Deep Analyzers (7 Domain Modules)
- **Agent:** `backend-specialist`
- **Skills:** `clean-code`, `architecture`
- **Files:** `src/services/moduleAnalysis/analyzers/*.js` & `src/services/moduleAnalysis/index.js`
- **Dependencies:** Task 1
- **INPUT:** Live `App.jsx` state (`surgeries`, `surgeons`, `patients`, `cptCodes`, `orBlocks`, `waitlist`, `staff`, `otExtraCosts`, `activeFacility`) + domain service telemetry exports (`src/services/*.js`).
- **OUTPUT:** Each of the 7 domain analyzer files produces rich, tailored `healthScore`, `healthStatus`, `executiveThesis`, `kpis`, `rootCauses`, `outliersAndAnomalies`, `benchmarkVariances`, `recommendations` (3–6 ranked recommendations with `$` / `%` impact, owner, timeframe, 3-step playbook, and `targetTab` action), and `howItWorks` for every module in its domain.
- **VERIFY:** Calling `analyzeModule(tabId, context)` returns a valid, non-empty analysis object with >= 3 ranked recommendations for all ~155 cataloged modules.

### Task 3: Build Shared `<ModuleOverviewAnalysisView />` & Zero-Purple CSS
- **Agent:** `frontend-specialist`
- **Skills:** `frontend-design`, `tailwind-patterns`, `clean-code`
- **Files:** `src/components/ModuleOverviewAnalysisView.jsx`, `src/components/ModuleOverviewAnalysisView.css`
- **Dependencies:** Task 2
- **INPUT:** Analysis contract from `analyzeModule()` + `sendMessageToGemini` (`src/lib/gemini.js`) + `deidentifyTextForAI` (`src/utils/phiMasking.js`).
- **OUTPUT:** Responsive, print-ready executive analysis view featuring:
  - Health score ring/badge & multi-sentence thesis
  - KPI & Benchmark scorecard grid
  - Root-Cause & Financial Leakage breakdown
  - Outlier & Anomaly table/cards
  - Ranked Recommendations with Priority badges, Quantified Impact, Owner/Timeframe, 3-Step Playbooks, and `"Go to Module / Action"` buttons
  - Optional `"Generate Gemini Deep Dive"` button (uses `deidentifyTextForAI` on the grounded summary prompt, handles offline/quota errors cleanly)
  - `"Copy Brief"`, `"Export Markdown"`, and `"Print"` controls
- **VERIFY:** Zero `#6366f1`, purple, violet, indigo, or magenta tokens in `.jsx` / `.css`; renders cleanly for both populated and empty datasets.

### Task 4: Wire Global Header Toggle in `src/App.jsx` & Upgrade 10 Legacy Views
- **Agent:** `frontend-specialist`
- **Skills:** `frontend-architecture`, `clean-code`
- **Files:** `src/App.jsx`, `src/components/BlockReleaseEventsView.jsx`, `BlockScheduleModelView.jsx`, `BlockUtilizationMetricsView.jsx`, `BookingAccuracyView.jsx`, `CaseLogScheduler.jsx`, `OperatingRoomModelView.jsx`, `ORBlockSchedule.jsx`, `OrUtilizationMetricsView.jsx`, `RoomStaffingWindowsView.jsx`, `SurgeryScheduler.jsx`
- **Dependencies:** Task 3
- **INPUT:** Existing `src/App.jsx` header (`lines 3814-3915`) and the 10 existing `showOverview` components.
- **OUTPUT:**
  - `overviewAnalysisTab` state in `src/App.jsx` (auto-resets on `activeTab` / `selectedSurgeon` / `activeFacility` change).
  - Global `"Overview & AI Analysis"` button in `.header-actions` for all cataloged modules.
  - When active, renders `<ModuleOverviewAnalysisView />` seamlessly inside `.main-content`.
  - All 10 existing views + `cancellations` either delegate `onOpenOverview` to the unified `<ModuleOverviewAnalysisView />` or render `<ModuleOverviewAnalysisView />` directly, eliminating `#6366f1` purple borders and shallow 2-sentence stubs while keeping existing `"Overview & AI Analysis"` button labels intact.
- **VERIFY:** Clicking `"Overview & AI Analysis"` works across all modules and preserves existing test expectations.

### Task 5: Automated Test Suite & Verification (Phase X)
- **Agent:** `test-engineer`
- **Skills:** `testing-patterns`, `verify-changes`, `lint-and-validate`
- **Files:** `tests/module-overview-analysis.test.js`
- **Dependencies:** Task 4
- **INPUT:** `moduleCatalog.js`, `analyzeModule()`, `ModuleOverviewAnalysisView.jsx/.css`, `src/App.jsx`.
- **OUTPUT:** Comprehensive test suite verifying:
  - 100% of operational `activeTab` routes in `App.jsx` are registered in `moduleCatalog.js`
  - Every cataloged module returns valid health score (`0..100`), >= 3 KPIs, >= 2 root causes, >= 2 benchmark rows, >= 3 actionable recommendations with playbooks
  - Zero `#6366f1` / purple/violet/indigo tokens in new files and updated 10 views
  - `App.jsx` wires `ModuleOverviewAnalysisView` and `overviewAnalysisTab`
- **VERIFY:**
  - `node --test tests/module-overview-analysis.test.js` passes 100%
  - `npm run build` exits `0` with zero new warnings
  - `npx eslint` on all created/modified files exits `0`
  - `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .` reports no new findings in modified files

---

## Phase X: Final Verification Checklist
- [x] Dedicated feature branch created (`feat/module-overview-ai-analysis`)
- [x] All operational modules covered in `moduleCatalog.js` & domain analyzers (160 modules)
- [x] Zero purple/violet/indigo hex tokens in new/updated UI
- [x] `node --test tests/module-overview-analysis.test.js` passes
- [x] `npm run build` succeeds
- [x] `npx eslint` passes cleanly on all new files and `src/App.jsx`
- [x] `security_scan.py` reports 0 findings in `src/services/moduleAnalysis` and `ModuleOverviewAnalysisView.jsx`

# Phase 3 — Dummy Data & Hardcoded Fallback Audit

**Audit Baseline:** Commit `90b7589` (Phase 2 already removed `MOCK_SUPPLY_BREAKDOWN` fallback from `src/App.jsx`)

---

## 1. Summary of Remaining Non-Production / Seed Constants
- **Components (`src/components/*.jsx`):** **12** files contain `SEED_` / `MOCK_` / `SAMPLE_` constants:
  - `ClaimScrubberWorkbench.jsx` (`SAMPLE_CLAIMS`)
  - `CPTAgentTestRunner.jsx` (`MOCK_SPECIALTIES`)
  - `AIPermissionsView.jsx`, `AIToolDefinitionsView.jsx`, `AIToolGatewayView.jsx` (`SEED_*`)
  - `CpSatSchedulerView.jsx`, `CptDenialPaymentView.jsx`, `CptEconomicsView.jsx`, `CptIntelligenceView.jsx`, `PayerContractPerformanceView.jsx`, `PayerIntelligenceView.jsx`, `VendorCostComparisonView.jsx` (`SEED_*` passed only as fallback when live `surgeries` payload is unavailable)
- **Services (`src/services/*.js`):** **38** files export `SEED_*` or `MOCK_*` arrays used as default parameter fallbacks (e.g. `surgeonIntelligenceService.js`, `managementPnlService.js`, `blockScheduleModelService.js`, `orUtilizationMetricsService.js`, `operatingRoomModelService.js`, `aiAnalystService.js`, `aiToolDefinitionsService.js`, `aiBenchmarkService.js`).

---

## 2. Remediation Rules for Stage C
1. **Strict Live-Data Default in Production:** When `surgeries` or Supabase queries return `0` rows (or fail), components must render an **explicit empty state** ("No surgical cases or approved financial inputs found for the selected facility and period") rather than silently falling back to `SEED_*` arrays.
2. **Isolate Test Fixtures:** Keep `SEED_*` constants exclusively for unit tests (`tests/*.test.js`) and gated preview/demo modes (`VITE_ALLOW_SYNTHETIC_PREVIEW === 'true'`, excluded in production builds by `src/lib/env.js`).
3. **Never Substitute Zero for Missing Data:** Missing implant costs, missing fee schedules, or unapproved GL expenses must display `Unavailable / Missing Input` with a direct link to the **Data Readiness Center** or **Financial Inputs Center**.

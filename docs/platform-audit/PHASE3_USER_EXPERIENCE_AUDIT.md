# Phase 3 — User Experience & Plain-English Self-Explanation Audit

**Audit Baseline:** Commit `90b7589`

---

## 1. Phase 2 UX Improvements Already Verified
- **11-Group Collapsible Sidebar (`src/data/navigationConfig.js` + `src/App.jsx`):** Replaced 15 phase-numbered/flat groups and 159 flat items with 11 business-oriented groups, `.app-breadcrumb` (`Group › Page`), and role-based filtering (`canRoleSeeNavItem`).
- **Centralized Tooltip & Metric Registry (`src/utils/metricDefinitionRegistry.js` + `src/components/TermTooltip.jsx`):** 280 glossary definitions normalized with `plainEnglishMeaning`, `calculationFormula`, `benchmarkOrTarget`, `dataSource`, and `limitations`, accessible via keyboard (`role="button"`, `aria-expanded`) and touch/hover.

## 2. Remaining UX Gaps Addressed in Stage C
1. **36 Unmapped Routes in `App.jsx`:** 29 real routes (e.g. `patients`, 6 AI governance views, 4 report views, QA playbooks) and 7 legacy stubs are not yet exposed inside `NAVIGATION_GROUPS` workspace tabs.
2. **Workspace Tab Bars & Shared Filters:** Switching between related views (e.g., `Surgeon Intelligence` → `Surgeon Financial Scorecard` → `Surgeon Implant Variance`) currently requires navigating the sidebar rather than clicking interconnected tabs that preserve `facilityId`, `dateRange`, and `surgeonId`.
3. **Plain-English Workspace Headers:** Standardize every workspace header with:
   - What this workspace does & why it matters to an ASC
   - Data freshness & completeness indicator
   - Actionable next steps when data is missing or thresholds are breached
4. **Contextual AI Integration:** Embed contextual AI explanations inside domain workspaces (Executive, Surgeon, OR Capacity, RCM) rather than isolating AI solely in standalone governance screens.

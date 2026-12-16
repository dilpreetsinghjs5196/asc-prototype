# ASCANALYST — UI/UX Improvement Plan

## 1. Standardized Page Architecture
Every analytics page should adopt the Maestro Clinical Design System layout (matching `ReportCenterView.css`, `MonthlyCfoReportView.css`, and `WeeklyRevenueLeakageReportView.css`, zero purple/violet/magenta/fuchsia tokens):
- **Header:** Page title, plain-English description, data-freshness & completeness badge, facility/date filters.
- **Summary Layer:** 3–5 elevated KPI cards (`tabular-nums`) with universal `?` / hover / keyboard-accessible metric tooltips from `ASCANALYST_METRIC_DEFINITION_REGISTRY.json`.
- **Detail & Action Layer:** Trend chart, sticky-header table, AI interpretation (grounded in live data), recommended actions, PDF/XLSX/CSV/Print exports, and collapsible methodology/source disclosure.

## 2. High-Impact UX Fixes Identified
1. **Sidebar Consolidation (`159` flat items → `11` collapsible business groups):** Hide Phase 15–19 technical labels from administrators; apply role-based visibility; fix `sidebarMenuSearchUtils.js:8` to recognize `.sidebar-section-label` and nested groups.
2. **Global Breadcrumbs & Route Preservation:** Add breadcrumb trail (`Group > Page > Sub-tab`) and keep backward-compatible `activeTab` aliases for all existing routes.
3. **Remove `MOCK_SUPPLY_BREAKDOWN` Fallback (`src/App.jsx:1632`):** Show an explicit empty/unavailable state when live supply data has 0 rows instead of sample breakdown numbers.
4. **Universal Tooltip Integration:** Wire `ASCANALYST_METRIC_DEFINITION_REGISTRY.json` (`280` terms) into `TermTooltip.jsx` / `GlobalGlossaryTooltipManager.jsx` with keyboard focus and mobile tap support.

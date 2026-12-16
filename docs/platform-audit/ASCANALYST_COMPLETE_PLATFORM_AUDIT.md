# ASCANALYST — Complete Platform Audit

**Branch:** `audit/platform-ux-optimization` (branched from `fix/reporting-remediation-phase1` at `833e057`)  
**Scope:** End-to-end codebase, navigation, data-source, calculation, security, and UX audit prior to structural consolidation.

## 1. Exact Codebase & Navigation Counts
- **JSX Components (`src/components/*.jsx`):** **179** (`169` imported in `src/App.jsx` + `10` helper/modal/sub-views)
- **Services (`src/services/*.js`):** **144**
- **Reporting Engine Modules (`src/reporting/**/*.js`):** **45** (`166` priority templates `PR-01`–`PR-166`, `178/188` inventory entries covered, `112` `AVAILABLE`)
- **Utilities (`src/utils/*.js`):** **19**
- **Database Migrations (`supabase/migrations/*.sql`):** **193** forward + **183** `_down.sql` rollbacks
- **Test Files (`tests/**/*.test.js`):** **243** (`3,296+` passing automated unit/DB tests)
- **Sidebar Navigation (`src/App.jsx:2831-4056`):** **15** flat top-level sections, **159** sidebar `.menu-item` entries (`0` collapsible groups), plus **7** non-sidebar `activeTab` routes (`financial`, `cpt`, `supply`, `reports`, `data`, `profile`, `help`) and **1** orphaned header title (`surgeon_management`).

## 2. Classification Summary (166 Total Routes)
| Category | Count | Evidence |
|---|---|---|
| Unique & Complete Functional Modules | **127** | Backed by `liveCaseLogAnalyticsService.js`, `financialMetricEngine.js`, `generateReport.js`, and Supabase tables/views |
| Partial Duplicates (Consolidation Candidates) | **26** | Overlapping Executive/Surgeon/OR/RCM/Reporting views sharing underlying services |
| Full Duplicates | **3** | `ai_agent` (`AIOperationsAnalyst` dup of `ai_ops_analyst`), `dq_financial_completeness` (dup of `financial_completeness`), `reports` (legacy 10-line stub) |
| External-Integration-Gated Modules | **11** | EDI 835/837, CARC/RARC, Clearinghouse, GL/Payroll/Inventory/Vendor AP, SIS/HST live feeds |
| Governance / Simulated Documentation Views | **22** | Phase 18 QA plans (`13`) + Phase 19 Operations playbooks (`8`) + `instruction` (`1`) |

## 3. Critical Architectural Findings
1. **Navigation Overload:** 159 flat sidebar items organized by development phases (`Phase 15`, `Phase 16`, `Phase 17`, `Phase 18`, `OPERATIONS (PHASE 19)`) overwhelm ASC administrators.
2. **Sidebar Search Bug (`src/utils/sidebarMenuSearchUtils.js:8`):** Queries `.sidebar-section-header, .menu-item` and misses `.sidebar-section-label` (`App.jsx:3968`), misclassifying Phase 19 items under Phase 18.
3. **Production & Staging Safety:** `.env` / `.env.local` point to production (`isutllqthmakvwgduaos`), properly blocked in local dev by `src/lib/env.js` and `vite.config.js`. Live DB fallback banners (`90d4158`) and 9-hr active-OR-day rules (`833e057`) are in place.

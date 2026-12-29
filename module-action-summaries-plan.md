# Module Summary & Action Plan — Enterprise ASC Optimization Guide

**Status:** Phase 1 Complete — Awaiting User Approval (`Y/N`) before editing any code  
**Branch:** `feat/enterprise-ux-presentation-redesign`  
**Audit Source:** Phase 1 `Module Summary & Actions Explorer` (`research` subagent)

---

## Goal

Give every ASC administrator a **simple, plain-English Summary & Best Actions page for each of the 8 customer-facing modules** so they immediately see:
1. **What is happening** (plain-English headline + 3–4 simple numbers, zero jargon).
2. **Exact best actions to take right now** — including **moving specific surgery times / closing idle room gaps / consolidating split ORs**, releasing low-fill blocks, backfilling cancellations, fixing missing CPTs/costs, cutting >25m turnovers, chasing denials/underpayments, and harmonizing implant/vendor costs — each with **case/OR/surgeon/CPT tag, $ or OR-hour impact, owner role, and a one-click button to go fix it**.
3. **Plain-English guide to every page inside the module** (1-line explanation of what each tab is for and when to use it).

We **reuse** the existing live engines (`buildOptimizationRecommendations`, `buildLiveDecisionActions`, `buildSystemWideAnalysis`, `analyzeModule`) instead of duplicating analytics logic, and keep `NAVIGATION_GROUPS` (`9` groups) and `MODULE_CATALOG` test contracts 100% intact.

---

## The 8 Customer-Facing Modules Covered

1. **Executive Overview** (`executive_overview`) — Center-wide optimization plan across all modules ("What should management fix this week?").
2. **Surgical Operations** (`surgical_operations`) — **Concrete surgery-time moves**, idle-gap tightening, room consolidation, block releases, >25m turnover fixes, cancellation backfill.
3. **Surgeons & Workforce** (`surgeons_workforce`) — Surgeon block allocation actions, case duration accuracy, implant cost variance, staffing alignment.
4. **Financial Intelligence** (`financial_intelligence`) — Uncosted cases to price, negative-margin/low-yield CPT reviews, break-even & cash-flow actions.
5. **Billing & Collections** (`billing_collections`) — Priority unbilled past cases, denials, contractual underpayments, aged AR & patient balances.
6. **Contracts & Supplies** (`contracts_supplies`) — Underperforming payer contracts, implant carve-outs, vendor price spreads, off-contract SKUs.
7. **Reports & Analytics** (`reports_analytics`) — Which flagship reports to review/export now based on active alerts and data readiness.
8. **Data & Settings** (`data_settings`) — Actionable data-readiness checklist (missing CPTs, missing costs, unlinked MRNs, SIS/integration status).

*(Platform Administration remains restricted super-admin only.)*

---

## Phase 2 Implementation Tracks (Parallel After Approval)

### Track A — Unified Plain-English Action & Schedule-Optimization Engine (`backend-specialist`)
- **Files:**
  - Create `src/services/moduleActionSummaryService.js`
  - Fix `src/services/assistantOptimizationService.js` (line `456`: `'payer_performance'` → `'payer_intelligence'`)
  - Fix `src/services/moduleAnalysis/analysisHelpers.js` (lines `97–99`: stop falling back to all unfiltered surgeries when a selected period legitimately has 0 cases)
- **What `moduleActionSummaryService.js` does (pure, deterministic, Zero-PHI):**
  - Reuses `buildOptimizationRecommendations(...)`, `buildLiveDecisionActions(...)` (enriched with `orRoom`, `date`, `targetTab`), and `analyzeModule(...)`.
  - Adds a deterministic **Surgery Time & Room Optimization** detector scanning active surgeries + staffed `07:00–16:00` room windows to produce concrete, human-readable actions:
    - **Pull surgery earlier / close idle gap** (e.g., *">45m idle gap before Case #X in OR 2 — shift start from 10:30 to 09:00 to free 90m afternoon capacity"*).
    - **Consolidate split rooms onto fewer ORs** (when 2+ rooms on the same day total `<= 480m` + turnover — frees an entire staffed OR team).
    - **Shift overrun case past 16:00** (when a surgery runs past the 7–4 shift end and another room on the same day has open capacity).
    - **Shorten >25m manual turnover** (specific room/day/case transitions).
  - Returns one consistent schema per module:
    ```js
    {
      moduleId, label, plainEnglishHeadline, statusTone, healthScore,
      keyNumbers: [{ label, value, tone, hint }],
      actions: [{
        id, priority: 'DO_FIRST' | 'DO_SOON' | 'MONITOR',
        title, plainAction, whyItMatters, entityTag,
        impactLabel, impactUsd, minutesSaved, ownerRole,
        targetTab, actionLabel, sourceType: 'live_schedule' | 'live_case' | 'live_optimization' | 'module_playbook'
      }],
      childPagesGuide: [{ tabId, label, oneLiner }],
      totalUpsideUsd, totalHoursRecovered, dataCaveats: []
    }
    ```
  - Strictly excludes future scheduled dates from billing/leakage counts and never sends raw PHI to AI.

### Track B — Reusable `ModuleActionSummaryView` UI & Navigation Wiring (`frontend-specialist`)
- **Files:**
  - Create `src/components/ModuleActionSummaryView.jsx` + `src/components/ModuleActionSummaryView.css`
  - Edit `src/App.jsx` (add `selectedSummaryModule` + `activeTab === 'module_summary'` route + complete `moduleAnalysisContext` with `payers`, `claims`, `staffList`, `otExtraCosts`, `approvedFixedOverhead`, `hiddenSurgeons`)
  - Edit `src/services/moduleAnalysis/moduleCatalog.js` (register `'module_summary'` so `tests/module-overview-analysis.test.js` stays green)
- **UX Design (Maestro Clinical Teal `#0F766E` / Deep Navy `#0F172A`, Zero-Purple, Light + Dark mode, Responsive):**
  - **Sidebar access:** Compact **"Summary & Actions"** button right inside each of the 8 expanded sidebar module groups (keeps `NAVIGATION_GROUPS.length === 9` and all existing primary tabs untouched!).
  - **Page structure:**
    1. Clean module header + **8-module quick switcher pills** (so an administrator can jump across all 8 module summaries effortlessly) + **"View Deep Technical Analysis"** link (opens existing `ModuleOverviewAnalysisView`).
    2. Plain-English **"What's Happening"** banner + **3–4 KPI cards** with data-confidence tags (`Actual` / `Est.` / `No Activity`).
    3. **"Best Actions to Perform"** filterable list (`All` / `Do First` / `Do Soon` / `Monitor`) with plain-English instruction, exact affected OR/surgeon/CPT/date tag, `$` and/or minutes saved, owner role, and **one-click action button** (`targetTab`).
    4. **"Whole-Center Optimization Impact"** summary card (total recoverable hours, upside $, and top actions across modules — without double-counting).
    5. Collapsible **"What Each Page in This Module Does"** plain-English directory linking directly to every child tab.

### Track C — Regression & Integrity Tests (`test-engineer`)
- **Files:**
  - Create `tests/module-action-summaries.test.js`
- **Assertions:**
  - All 8 customer-facing modules produce valid plain-English summaries, valid `targetTab`s, and non-NaN numbers (both populated and empty-period contexts!).
  - Empty selected period does **not** leak unfiltered historical surgeries into KPIs or actions.
  - Surgery-time optimization detector flags idle gaps, split-room consolidation, and >16:00 overruns accurately.
  - `assistantOptimizationService.js` no longer navigates to nonexistent `'payer_performance'`.
  - Zero-Purple check on `ModuleActionSummaryView.jsx` / `.css` and Zero-PHI check on action outputs.
  - Re-run `tests/navigation-and-registry.test.js`, `tests/module-overview-analysis.test.js`, `tests/assistant-optimization.test.js`.

---

## Non-Negotiable Guardrails
- Zero deletion/breakage of existing pages, tabs, or `NAVIGATION_GROUPS` (`9` groups).
- Zero-Purple Design Ban across all new JSX/CSS.
- Zero-PHI rule preserved (no raw patient names/MRNs/SSNs sent to AI; uses de-identified case/OR/surgeon labels only where needed).
- No dummy financial data in production — shows honest `No Activity` / `Unavailable` / `Est.` tags.
- No commits, merges to `main`, or production deploys without explicit authorization.

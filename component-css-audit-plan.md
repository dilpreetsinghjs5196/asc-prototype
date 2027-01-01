# Component CSS Quality Audit & Remediation Plan

**Scope:** All **168 CSS files** (`167` under `src/components/**/*.css` + `src/index.css`).  
**Branch:** `feat/enterprise-ux-presentation-redesign`  
**Status:** Phase 2 Complete & Verified — All 3 tracks executed (`!important`: `1,374 → 253` (−81.6%), `0` P0 dark-mode gaps, `3/3` bare element leaks fixed, `0` brace/purple/`<12px` errors, `42/42` tests, `0` new security findings, build `7.37s`).

---

## 1. Executive Summary (168 CSS Files Audited)

| # | Check | Severity | Files Affected | Hits | Verdict |
| --- | --- | --- | ---: | ---: | --- |
| 1 | Orphaned / unimported CSS files | — | **0** / 167 | 0 | ✅ CLEAN |
| 2 | Syntax / brace anomalies (`{}`, empty blocks, `;;`, bad hex) | — | **0** / 168 | 0 | ✅ CLEAN |
| 3 | Prohibited purple / violet / indigo / fuchsia / magenta / pink tokens | — | **0** / 168 | 0 | ✅ CLEAN *(74 rose red/danger hits excluded)* |
| 4a | **Hardcoded light/dark colors with NO `[data-theme="dark"]` override** | **P0 Critical** | **18** / 167 | 184 decls | ❌ **Broken in dark mode** *(7 severe, 11 minor)* |
| 4b | Hardcoded light/dark colors patched via dark `!important` blocks | P2 Med | **82** / 167 | 1,176 decls | ⚠️ Tech debt |
| 5 | Layout/clipping (`min-width >= 1000px`, modal overflow) | P2 Med | **18** wide · **1** modal | 22 | ⚠️ All 18 wide tables already have `overflow-x`; verify `.ledger-modal` scroll |
| 6 | **Excessive `!important` (`>= 5` declarations)** | **P1 High** | **41** / 168 | **1,374** | ❌ Worst: `RevenueOpportunityPriorityView.css` (129) |
| 7 | Font sizes `< 12px` outside `@media print` / `> 36px` | P3 Low | **0** `< 12px` · **4** `> 36px` | 0 / 4 | ✅ `< 12px` 100% clean *(4 large display metrics)* |
| 8 | **Unscoped global selector leaks (`.btn-*`, `.kpi-*`, `.modal-*`, bare elements)** | **P1 High** | **53** / 167 | **603** | ❌ Worst: `ImplantCarveoutDetectionView.css` (29), `PayerMasterDirectory.css` (bare `input:checked + .slider`) |

- **73 / 167** component CSS files are **effectively clean** (`48` strictly clean + `25` with responsive `@media` grids).
- **94 / 167** files have actionable improvements grouped into **3 strictly disjoint parallel tracks** below.

---

## 2. Worst Offenders Highlight

### P0 — Broken in Dark Mode (7 Severe Files, ZERO `[data-theme="dark"]` Rules)
1. `RealizedValueCalculationView.css` — **42** hardcoded decls (`#f8fafc`, `#0f172a`, `#ffffff`)
2. `AIToolGatewayView.css` — **28** hardcoded decls
3. `DecisionLedgerView.css` — **24** hardcoded decls
4. `AIPermissionsView.css` — **22** hardcoded decls
5. `RecommendationOutcomeTrackingView.css` — **18** hardcoded decls
6. `ChangeManagementView.css` — **16** hardcoded decls (0 CSS vars)
7. `CustomerSuccessRoiView.css` — **16** hardcoded decls (0 CSS vars)

### P1 — Bare Element & Global Class Collision Risk (Top Offenders)
- `PayerMasterDirectory.css`: bare `input:checked + .slider` + 21 generic selectors
- `ORBlockSchedule.css`: bare `input[type="time"]` dark rule + 18 generic selectors
- `ImplantCarveoutDetectionView.css` (29), `SurgeryScheduler.css` (25), `CaseCostModelView.css` (20), `RevenueOpportunityPriorityView.css` (19 + **129 `!important`**)

### P1 — Heavy `!important` Bloat (Top Offenders)
- `RevenueOpportunityPriorityView.css` (**129**), `SurgeryScheduler.css` (**97**), `BlockScheduleModelView.css` (**85**), `SurgeonImplantVarianceView.css` (**83**), `SurgeonIntelligenceView.css` (**80**), `SurgeonFinancialScorecardView.css` (**77**), `src/index.css` (**59**), `ImplantCarveoutDetectionView.css` (**58**)

### P2 — Modal & Wide-Table Verification
- `CaseFinancialLedgerView.css:599-602` — `.ledger-modal` (`overflow: hidden; width: 520px;` — confirm body scrolls on short viewports)
- `CashForecastView.css` (`1350px`/`1450px`) and `RollingForecastView.css` (`1200px`/`1350px`) — confirm wrapper nesting scrolls horizontally cleanly.

---

## 3. Phase 2 — Proposed Parallel Remediation (Zero File Overlap)

### Track A — P0 Dark-Theme & CSS Token Migration (**18 files**)
Replace hardcoded light/dark backgrounds & text with `var(--bg-card)`, `var(--bg-card-subtle)`, `var(--bg-table-head)`, `var(--text-primary)`, `var(--text-secondary)`, `var(--border-card)` and scope generic selectors inside the 4 overlapping files:
- **Severe (7):** `RealizedValueCalculationView.css`, `AIToolGatewayView.css`, `DecisionLedgerView.css`, `AIPermissionsView.css`, `RecommendationOutcomeTrackingView.css`, `ChangeManagementView.css`, `CustomerSuccessRoiView.css`
- **Minor (11):** `ReimbursementInspectorModal.css`, `SisChromeExtractorPanel.css`, `DataQualityFrameworkView.css`, `DqFinancialCompletenessView.css`, `GlobalGlossaryTooltipManager.css`, `ImplantTaxonomyExplorer.css`, `ImportExceptionQueueView.css`, `InventoryIntegrationView.css`, `PayrollIntegrationView.css`, `TermTooltip.css`, `VendorInvoiceImportView.css`

### Track B — P1 Global Selector Scoping + Co-located Token Cleanup (**49 files**, prioritized top 16 first)
Prefix unscoped generic selectors (`.btn-*`, `.kpi-*`, `.tab-btn`, `.modal-*`, `.form-group`, `.header-actions`, bare `input:checked + .slider`) under each component's root wrapper class; replace hardcoded light+dark `!important` pairs with CSS variables; verify `.ledger-modal` vertical scroll in `CaseFinancialLedgerView.css`.

### Track C — P1/P2 `!important` Reduction & Wide-Table Verification (**27 files**)
Convert hardcoded light base + `[data-theme="dark"] !important` blocks to semantic CSS tokens (drastically cutting `!important` across `Surgeon*`, `BlockSchedule*`, `CaseLogScheduler`, `CpSatSchedulerView`, `Edi835*`, `Edi837*`, `RecoverableCapacityView`, etc.), and confirm horizontal scroll wrappers on `CashForecastView.css` and `RollingForecastView.css`.

### Verification Gate (Track D)
- Re-run automated CSS audit script confirming **0 P0 dark-mode broken files**, **0 bare element leaks**, **0 purple tokens**, **0 `< 12px` regressions**.
- `node --test`, `security_scan.py .`, `npm run build`.
- Live browser spot-check in **both Light Mode and Dark Mode** on the worst fixed pages (`RealizedValueCalculationView`, `AIToolGatewayView`, `DecisionLedgerView`, `PayerMasterDirectory`, `ImplantCarveoutDetectionView`).

---

## 4. Non-Negotiable Constraints
- Preserve all component visual identity in light mode while fixing dark mode, scoping leaks, and `!important` bloat.
- Zero-Purple policy enforced.
- No business logic, calculation, or Supabase data changes.
- No commit/push until approved.

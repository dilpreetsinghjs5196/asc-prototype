# Typography & Font-Size Readability Upgrade Plan

**Request:** Increase font sizes across **ALL pages** of the application (user confirmed: *"i need you to do on all pages not 1 page"*), while fixing table overflow/clipping on `AR Aging` and redesigned dashboards.

**Status:** Completed — All tracks executed & verified (`42/42` tests, `0` new security findings, `0` elements `< 12px` across all 5 live-verified views, build `2.13s`).

**Branch:** `feat/enterprise-ux-presentation-redesign`

---

## 1. Root Cause Summary (Phase 1 Audit)

- **`src/index.css`:** **31** rules `< 12px` (`0.55rem`–`0.74rem`), **48** rules `< 12.8px`; `.text-2xs` is `11px` (`0.6875rem`), `.text-xs` is `12px` (`0.75rem`).
- **Redesigned executive dashboards (inline JSX + CSS):** Heavy use of **`9px–11.8px` (`0.56rem–0.74rem`)** across labels, KPI subtext, bucket cards, pills, and mini-tables:
  - `ArAgingView.jsx` (`24` rules `<12.8px`, `20` `<12px`) + `ArAgingView.css` (`11` `<12.8px`, `7` `<12px`, plus dead `text-[11px]` overridden by `!important`)
  - `SurgeonManagement.jsx` (`59` `<12.8px`, `26` `<12px`)
  - `PayerIntelligenceView.jsx` (`17` `<12.8px`, `11` `<12px`, donut label at `9px`!) + `PayerIntelligenceView.css` (`26` `<12.8px`, `15` `<12px`)
  - `Edi835RemittanceView.jsx` (`39` `<12.8px`, `29` `<12px`) + `Edi835RemittanceView.css` (`12` `<12.8px`, `5` `<12px`)
  - `ModuleActionSummaryView.css` (`25` `<12.8px`, `17` `<12px`)
- **Systemic app CSS:** `150/165` component CSS files have `< 12px` rules (`1,309` total `< 12px` declarations).
- **`AR Aging` right-edge clipping:** `.ar-table { min-width: 1100px }` with `12px 14px` padding and redundant `48px` container padding overflows typical laptop viewports (`~936–1092px` usable after the `260px` sidebar), clipping the **Actions / Log Touch** column.
- **`A±` header scaler (`src/utils/displayPreferences.js`):** Works properly (`85%–125%`, default `100%`). We will **not** alter `DEFAULT_FONT_SCALE` so `tests/display-preferences.test.js` stays green.

---

## 2. Target Typography Scale (at default `100%`)

| Role | Target Size | Replaces |
| --- | --- | --- |
| Micro-badges, eyebrows, footnotes, chart labels | **`0.75rem`–`0.78rem` (12–12.5px)** minimum | `0.55rem`–`0.72rem` (8.8–11.5px) |
| KPI labels, table headers, tabs, filter controls | **`0.8125rem` (13px)** | `0.65rem`–`0.75rem` (10.4–12px) |
| Body copy, table cells, buttons, inputs, sub-metrics | **`0.875rem` (14px)** | `0.74rem`–`0.8125rem` (11.8–13px) |
| Card / section headings | **`1rem`–`1.125rem` (16–18px)** | `0.84rem`–`0.88rem` (13.4–14px) |
| Page titles | **`1.45rem`–`1.625rem` (23–26px)** | `1.15rem`–`1.25rem` (18.4–20px) |
| Primary KPI numbers | **`1.5rem`–`1.875rem` (24–30px)** | `1.22rem`–`1.3rem` (19.5–20.8px) |

---

## 3. Phase 2 — Parallel Implementation Plan (After Approval)

### Track A — Global Foundation & App-Wide Readability Floor
- `src/index.css`:
  - Raise `.text-xs` (`0.75rem` → `0.8125rem`), `.text-2xs` (`0.6875rem` → `0.75rem`), and bump all sub-`0.75rem` rules (`< 12px`) to at least `0.75rem` (sidebar items, topbar controls, badges, table headers, muted labels).
  - Add safe CSS floor for general tables/buttons without altering `DEFAULT_FONT_SCALE` in `displayPreferences.js`.
- `src/components/ModuleActionSummaryView.css`:
  - Bump all 25 sub-`12.8px` rules (`0.68rem–0.78rem`) to the new scale (`0.75rem`–`0.875rem`).

### Track B — `AR Aging` & `835 Remittance` Dashboards + Table Clipping Fix
- `src/components/ArAgingView.jsx` & `src/components/ArAgingView.css`:
  - Upgrade all inline executive dashboard & KPI/bucket/table font sizes (`0.62rem–0.78rem` → `0.75rem–0.875rem`; headings `1rem+`, KPI values `1.45–1.65rem`).
  - Remove dead `text-[11px]` class at `L730` and `!important` override at `ArAgingView.css:569`.
  - Fix right-edge clipping: trim redundant horizontal padding on `.ar-aging-container`, lower `.ar-table` `min-width` (`1100px` → `900px`), tighten padding (`12px 14px` → `10px 9px`), allow `th` wrapping, make **Actions** column `position: sticky; right: 0`, and make the 3-column dashboard grid responsive.
  - Also clean up the broad dotted glossary underline on `AR Aging` headers if it's cluttering readability.
- `src/components/Edi835RemittanceView.jsx` & `src/components/Edi835RemittanceView.css`:
  - Upgrade all 39 inline + 12 CSS sub-`12.8px` rules to the target scale.
  - Fix `min-width` (`1100px` → `920px`) & sticky `Action` column so tables stay readable without clipping.
  - Fix queue sub-line `—` to display claim number (`c.claimNumber`) when `dos` is absent.

### Track C — `Surgeon Directory`, `Payer Intelligence` & Systemic CSS Floor
- `src/components/SurgeonManagement.jsx`:
  - Upgrade all 59 sub-`12.8px` rules (overview cards, hero/toolbar, scorecard, opportunity card, comparison bars, block allocation, credentialing table, modal tables) to the target scale (`0.75rem` floor, `0.8125–0.875rem` body/table).
  - Ensure `.custom-table` wrapper scrolls cleanly and buttons don't wrap awkwardly.
- `src/components/PayerIntelligenceView.jsx` & `src/components/PayerIntelligenceView.css`:
  - Upgrade all 17 inline + 26 CSS sub-`12.8px` rules to the target scale.
  - Enlarge Payer Mix donut (`104px` → `124px` outer, `66px` → `82px` inner) so `Billed` label at `0.75rem` fits cleanly.
  - Prevent middle KPI mid-number truncation (`repeat(auto-fit, minmax(215px, 1fr))` and allow 2-line wrapping on labels/subtext).
- **Safe systemic CSS floor script/pass** on the top remaining sub-12px component CSS files (`ReportCenterView.css`, `RecoverableCapacityView.css`, `PayerContractPerformanceView.css`, `CptEconomicsView.css`, `BreakEvenView.css`, `OperatingRoomModelView.css`, `FinancialCompletenessView.css`, `Chatbot.css`) bumping strictly `font-size` declarations below `0.75rem` (`12px`) up to `0.75rem`–`0.78rem` *(optional / included in Track C if approved)*.

### Track D — Verification & Live Browser Screenshot Check
- Run targeted tests: `tests/display-preferences.test.js`, `tests/ar-aging.test.js`, `tests/module-action-summaries.test.js`, `tests/navigation-and-registry.test.js`.
- Run `eslint` on modified JSX files, `security_scan.py .`, and `npm run build`.
- Re-open `http://localhost:4173` in the browser to capture before/after screenshots of `AR Aging` (confirming readable fonts **and** unclipped `ACTION` / `Log Touch` column!), `Surgeon Directory`, `Payer Intelligence`, `835 Remittance`, and `Summary & Actions`.

---

## 4. Non-Negotiable Constraints
- Keep `DEFAULT_FONT_SCALE = 100` in `src/utils/displayPreferences.js` (header `A±` stays functional from `85%–125%`).
- Zero-Purple color rule preserved across all modified files.
- No business logic, calculation, or Supabase data changes.
- No commit/push/merge until approved.

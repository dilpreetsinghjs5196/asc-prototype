# Report Center Visual Redesign Plan

**Status:** Phase 1 — Planning Only (No `src/` modifications yet)  
**Target Component:** `src/components/ReportCenterView.jsx`  
**New Stylesheet:** `src/components/ReportCenterView.css`  
**Design System:** Maestro Clinical Design System (`src/index.css` tokens, aligned with `src/components/MonthlyCfoReportView.css` and `src/components/WeeklyRevenueLeakageReportView.css`)

---

## 1. Current State & Diagnosis

`src/components/ReportCenterView.jsx` (551 lines) was recently upgraded with:
- **188 catalogued reports**, **166 priority templates** (`PR-01`..`PR-166`), and **112 AVAILABLE** reports
- **Data Readiness Center** tab (`activeTab === 'readiness'`) tracking input domains, approval status, missing periods, data sources, responsible roles, and dependent reports
- **Role-based access & PHI controls** (`canRoleAccess`, `requestPhi`, `describeReportDenial`), **Financial Inputs Center** integration, **SQL dataset bundle** loading, and **Report History** with SHA-256 checksums

However, `ReportCenterView.jsx` has **no dedicated CSS file** and relies on inline styles (`style={{ padding: 12 }}`, unstyled `<select>`/`<input>`, plain `<ul>`, hardcoded `#eef4ff` active item background, `#667085` text, and basic `.btn-header` buttons). Compared to `MonthlyCfoReportView.css` and `WeeklyRevenueLeakageReportView.css`, it lacks visual hierarchy, surface elevation, dark-theme token parity, iconographic affordances, and structured spacing.

---

## 2. Architecture & Design Constraints

1. **New Dedicated Stylesheet:** Create `src/components/ReportCenterView.css` using a `.rc-` class prefix (mirroring `.mcr-` and `.wlr-` conventions) and import it in `src/components/ReportCenterView.jsx`.
2. **Maestro Clinical Design System Tokens:** Use CSS variables from `src/index.css` (`--bg-main`, `--bg-card`, `--bg-card-subtle`, `--bg-card-hover`, `--bg-table-head`, `--bg-subtab`, `--border-color`, `--border-light`, `--text-primary`, `--text-secondary`, `--text-muted`, `--color-blue`, `--color-teal`, `--color-sky`, `--color-emerald`, `--status-*-bg`, `--status-*-border`, `--radius-card`, `--radius-control`, `--shadow-card`, `--focus-ring`) plus `[data-theme="dark"]` overrides so light and dark themes work seamlessly.
3. **Strict Purple-Ban Compliance:** Zero `#7c3aed`, `#8b5cf6`, `purple`, `violet`, `magenta`, or `fuchsia` tokens anywhere in `ReportCenterView.css` or `ReportCenterView.jsx`. All accents use clinical blue (`--color-blue`, `--color-sky`), emerald/teal (`#059669`, `--color-teal`, `--color-emerald`), amber (`--warning-color`), rose/red (`--danger-color`), and slate neutrals.
4. **Preserve All Functionality & Contracts:**
   - Keep all existing state hooks, `localStorage` keys (`FAV_KEY`, `RECENT_KEY`), `enabled` guard, `activeTab` (`'catalog' | 'readiness'`), `showInputs` (`FinancialInputsCenter`), `generate()`, `doExport()`, `regenerate()`, `refreshHistory()`, `refreshFinInputs()`, `refreshOps()`.
   - Preserve `role="status"` on the status message banner, `aria-pressed` / `aria-selected` / `aria-label` attributes where appropriate, and all security/permission/PHI notices and disabled-state tooltips (`Schedule delivery`).
   - Use `lucide-react` icons (already a dependency in `package.json`, `^1.17.0`) for crisp clinical iconography.

---

## 3. Section-by-Section Design Specification

### 3.1 Visual Hierarchy & Hero Header (`.rc-hero-bar`)
Replace the flat top `<div className="card" style={{ padding: 12 }}>` with a structured executive header modeled on `.mcr-header-bar`:
- **Left Identity Block (`.rc-hero-title`):**
  - Icon badge (`.rc-title-icon`): `40x40px` rounded-10 container with `FileBarChart2` (from `lucide-react`), styled with `--status-info-bg`, `--color-blue`, and `--status-info-border`.
  - Title (`h2`): `Report Center` with concise subtitle (`188 catalogued reports · 166 priority templates · Browser-local generation`).
- **Summary Metrics & Status Pills (`.rc-hero-metrics`):**
  - Compact stat chips for **Catalogued** (`effectiveSummary.total`), **Priority Templates** (`priority.length`), and **Status Breakdown Pills** (`AVAILABLE`, `PARTIALLY_AVAILABLE`, `REQUIRES_ADDITIONAL_DATA`, `UNDER_DEVELOPMENT`) using semantic Maestro status pills (`.rc-status-pill--available`, `--partial`, `--requires-data`, `--dev`) instead of inline border-only badges.
- **Segmented Tab Switcher (`.rc-subtabs`):**
  - Modeled on `.mcr-subtabs`: pill-container (`--bg-subtab`, `border: 1px solid var(--border-color)`, `border-radius: var(--radius-control)`).
  - Two tabs:
    - `Report Catalog` (with `LayoutGrid` or `BookOpen` icon)
    - `Data Readiness Center` (with `ShieldCheck` / `Database` icon and readiness count pill `completeConfigurableInputs/configurableInputs`)
  - Active tab uses `--bg-card`, `--color-sky` (or `--color-blue`), and `--shadow-sm`.
- **Delivery Security Notice (`.rc-hero-notice`):**
  - Subtle inline footer strip with `Lock` icon explaining that scheduled/emailed delivery is disabled until a secure backend is approved and files are generated locally in-browser.

### 3.2 Catalog Sidebar (`.rc-sidebar`)
Upgrade the `minmax(260px, 340px)` left panel into a responsive, scannable clinical report navigator:
- **Sticky Search & Filter Header (`.rc-sidebar-controls`):**
  - **Search Input (`.rc-search-wrap`):** Full-width input with leading `Search` icon (`lucide-react`), clear (`X`) button when non-empty, `--bg-input` background, `--border-color` border, and `--focus-ring` on focus.
  - **Category Filter (`.rc-select`):** Styled select matching `.mcr-select` (`height: 36px`, `border-radius: 8px`, dark-mode `<option>` support).
  - **Inventory Toggle (`.rc-toggle-row`):** Clean checkbox row (`Show all 188 inventory reports`) with count indicator (`visible.length` shown).
- **Recently Viewed Strip (`.rc-recent-strip`):**
  - Compact horizontal chip list of `recentIds` with `Clock` icon and pill buttons (`.rc-recent-chip`) that highlight on hover (`--color-sky` border).
- **Interactive Report Cards (`.rc-report-list` & `.rc-report-item`):**
  - Replace plain `<ul>` + `background: '#eef4ff'` buttons with card-like list items:
    - `3px` **left status accent bar** colored by `implementationStatus` (emerald for `AVAILABLE`, amber for `PARTIALLY_AVAILABLE`, orange-red for `REQUIRES_ADDITIONAL_DATA`, slate for `UNDER_DEVELOPMENT`).
    - Top row: Monospace report ID badge (`.rc-report-id`, e.g., `PR-01`) + favorite star indicator (`Star` icon filled in amber `#f59e0b` when favorited) + status pill.
    - Body: Report name (`font-weight: 600`, `var(--text-primary)`), truncated cleanly to 2 lines if needed.
    - **States:**
      - `:hover`: `--bg-card-hover`, subtle border highlight.
      - `.is-selected`: `--status-info-bg` background, `--color-blue` left accent/border, `--shadow-sm`.
      - `.is-restricted` (`!canRoleAccess`): `opacity: 0.55` with subtle `Lock` icon so users understand why access is restricted.
      - `:focus-visible`: `box-shadow: var(--focus-ring)` for full keyboard navigation.

### 3.3 Detail & Preview Workspace (`.rc-workspace`)
Transform the right-hand `<div className="card" style={{ padding: 12 }}>` into a structured executive workspace:
- **Empty State (`.rc-empty-state`):**
  - When `!selected`, display a centered empty state with `FileSearch` icon, clear heading (`Select a report from the catalog`), and helper text explaining priority templates vs. full inventory.
- **Workspace Header Bar (`.rc-detail-header`):**
  - Title (`h3`), monospace metadata chips (`reportId`, `inventoryId`, `accessLevel`, `v{reportVersion}`), and semantic status badges (`implementationStatus`, `validationStatus`).
  - **Favorite Toggle Button (`.rc-btn-favorite`):** Styled secondary button with `Star` icon (filled amber when active).
- **Description & Notices:**
  - Clean description paragraph (`--text-secondary`, `line-height: 1.5`).
  - **Data Completeness Notice (`.rc-notice-banner--warning`):** Styled callout with `AlertTriangle` icon, `--status-warning-bg`, `--status-warning-border`, and `3px` left accent.
  - **Access / Template Notice (`.rc-notice-banner--danger` / `--info`):** Clear alert styling when `!allowed` or `!generatable`.
- **Collapsible Methodology & Report Inputs (`.rc-accordion`):**
  - Styled `<details>` panels for `Source data & calculation methodology` and `Report inputs` with smooth chevron indicator, subtle `--bg-card-subtle` body, and inline `Financial Inputs Center` action button.
- **Filter Toolbar (`.rc-filter-grid`):**
  - Responsive CSS grid (`repeat(auto-fill, minmax(160px, 1fr))`) for Period, Start/End or Anchor date, dynamic `applicable` filters (`FilterField`), Paper (`letter`/`a4`), PDF edition (`detailed`/`executive`), and optional PHI checkbox (`.rc-phi-toggle` with `ShieldAlert` icon).
  - Uniformly styled `.rc-field` labels, `.rc-select`, and `.rc-input` controls (`height: 36px`, `border-radius: 8px`).
- **Action Bar (`.rc-action-bar`):**
  - **Primary CTA (`.rc-btn-primary`):** `Preview` button in clinical emerald (`#059669`, hover `#047857`, matching `.mcr-btn-primary`) with `Play` / `Eye` icon.
  - **Secondary Export Buttons (`.rc-btn-secondary`):** `PDF`, `Excel`, `CSV`, `Print` with `FileText`, `FileSpreadsheet`, `Download`, `Printer` icons.
  - **Disabled Future Action:** `Schedule delivery` with `CalendarClock` icon, `opacity: 0.55`, and preserved disabled tooltip.
  - **Status Feedback (`.rc-status-banner`):** `role="status"` banner styled with `--status-info-bg` / `--status-success-bg` for generation/export feedback.
- **Report Preview (`.rc-preview`):**
  - **Metadata Pill Row (`.rc-preview-meta`):** Completeness, period range, `As of`, and `Calc` version pills.
  - **Executive Summary (`.rc-exec-summary`):** Clean readable callout block.
  - **Elevated KPI Cards (`.rc-kpi-grid` & `.rc-kpi-card`):** Matching `.mcr-kpi-card` (`--bg-card`, `--border-color`, `--radius-card`, `--shadow-card`, `font-variant-numeric: tabular-nums` for values, semantic basis indicator).
  - **Polished Data Tables (`.rc-table-wrap` & `.rc-table`):** Sticky uppercase header (`--bg-table-head`), `tabular-nums`, row hover (`--bg-card-hover`), styled `<tfoot>` totals row (`--bg-card-subtle` / `--status-success-bg`, `font-weight: 600`), and row-cap footer note.
  - **Data Limitations & Assumptions:** Styled warning card for `missingData`/`dataQuality` and muted footer for `assumptions` and `methodology`.

### 3.4 Data Readiness Center (`.rc-readiness-panel`)
Upgrade the `activeTab === 'readiness'` card:
- **Header & Actions:** Title, subtitle with checked periods, and action buttons (`Open Financial Inputs Center` as `.rc-btn-primary` or `.rc-btn-secondary`, `Refresh Readiness` with `RefreshCw` icon).
- **Readiness Table (`.rc-table`):**
  - Sticky header, clean padding (`10px 12px`), row hover.
  - Semantic completion badges (`COMPLETE` → emerald, `EXTERNAL_REQUIRED` → slate, incomplete/missing → amber/warning).
  - Dependent report quick-jump chips (`.rc-dep-chip`) styled as compact interactive pills.
  - Action column buttons (`Enter / Import`, `Sync Ops Schedule`) styled as `.rc-btn-inline`.

### 3.5 Report History Card (`.rc-history-card`)
Upgrade the bottom Report History card:
- Header with `History` icon, title, and `Refresh` button.
- Empty/error state banner when no runs exist or backend is unavailable.
- Polished `.rc-table` with monospace `SHA-256` checksum cell (`.rc-mono-cell`), status/completeness pills, `tabular-nums` row counts, and `Regenerate` inline button.

---

## 4. Responsive Layout & Dark Theme Support

- **Desktop (`> 1024px`):** Two-column catalog grid `grid-template-columns: minmax(280px, 340px) minmax(0, 1fr)` with sticky/scrollable sidebar (`max-height: 75vh`).
- **Tablet / Mobile (`<= 1024px`):** Collapse catalog grid to single column (`1fr`), uncap sidebar `max-height` (or cap at `360px`) so the detail workspace is immediately accessible below.
- **Small Screens (`<= 640px`):** Stack hero bar metrics and tab switcher, wrap filter grid to `1fr`, and ensure horizontal scroll wrappers (`.rc-table-wrap`) on all tables.
- **Dark Theme (`[data-theme="dark"]`):** Ensure `<select option>` backgrounds, status badge contrast, and subtle card backgrounds use theme variables from `src/index.css`.

---

## 5. Verification Plan

After Phase 2 implementation (`ReportCenterView.css` + `ReportCenterView.jsx` class/icon updates):
1. **Purple-Ban Audit:** Search `src/components/ReportCenterView.css` and `src/components/ReportCenterView.jsx` for `#7c3aed`, `#8b5cf6`, `purple`, `violet`, `magenta`, `fuchsia` — must return **0 matches**.
2. **Unit & Integration Tests:** Run `npm test` (including `tests/reporting/appIntegration.test.js` and `tests/reporting/reportAccess.test.js`) to confirm zero regressions.
3. **Lint & Production Build:** Run `npm run lint` and `npm run build` to verify clean CSS/JSX syntax and Vite bundling.
4. **Visual / Manual Inspection:** Verify both Light and Dark themes (`[data-theme="light"]` / `[data-theme="dark"]`), Catalog tab (search, category filter, favorites, recent chips, report preview, KPI cards, tables, export buttons), Data Readiness Center tab, and Report History table at desktop (`1440px`) and tablet/mobile (`768px`) widths.

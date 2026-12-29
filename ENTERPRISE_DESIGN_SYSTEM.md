# Enterprise Design System

> Authoritative design specification implemented in [src/index.css](src/index.css) and [src/components/ui/DataConfidenceBadge.css](src/components/ui/DataConfidenceBadge.css).

## 1. Color Palette (Clinical Teal / Deep Navy — Zero-Purple Policy)

| Role | CSS Token | Light Mode | Dark Mode |
|---|---|---|---|
| Primary navigation | `--bg-sidebar` | `#0f172a` (Deep Navy) | `#090e17` |
| Primary actions | `--color-teal` / `--color-blue` | `#0f766e` (Clinical Teal) | `#14b8a6` / `#3b82f6` |
| Secondary text | `--text-secondary` | `#475569` (Slate) | `#94a3b8` |
| Page background | `--bg-main` / `--bg-app` | `#f1f5f9` | `#0f172a` |
| Card surface | `--bg-card` | `#ffffff` | `#1e293b` |
| Success | `--success-color` | `#15803d` | `#10b981` |
| Warning | `--warning-color` | `#d97706` | `#fbbf24` |
| Critical | `--danger-color` | `#b91c1c` | `#f87171` |

Prohibited colors across all UI components and stylesheets: purple, violet, indigo, magenta, fuchsia.

## 2. Typography Scale (`Inter`)

| Element | CSS Variable | Size |
|---|---|---|
| Page titles | `--text-page-title` | `1.625rem` (`26px`) |
| Section titles | `--text-section-title` | `1.125rem` (`18px`) |
| Standard body | `--text-body` | `0.875rem` (`14px`) |
| Table data | `--text-table` | `0.8125rem` (`13px`) |
| Primary KPI numerals | `--text-kpi` | `1.875rem` (`30px`) |

All currency values display uniformly to **2 decimal places** (`$1,580.97`, `$4,100.00`, `$0.00`).

## 3. Shared Components & Accessibility (WCAG 2.2 AA)

- **`DataConfidenceBadge`** ([src/components/ui/DataConfidenceBadge.jsx](src/components/ui/DataConfidenceBadge.jsx)): Renders icon + text label for all 7 statuses (`Verified Actual`, `Recorded Actual`, `Estimated`, `Forecast`, `Requires Review`, `Unavailable`, `No Activity`) — never relies on color alone.
- **`TermTooltip`** ([src/components/TermTooltip.jsx](src/components/TermTooltip.jsx)): Fixed-position portal popover supporting hover, keyboard focus, and mobile tap, now displaying value-type classification (`actual` / `estimated` / `forecast`), formula, benchmark, source, and limitations.
- **`WorkspaceTabBar`** ([src/components/WorkspaceTabBar.jsx](src/components/WorkspaceTabBar.jsx)): Contextual tab bar with "Why it matters", "Data & Sources", tab filtering, and drilldown context chips.
- **`DataTable`** ([src/components/ui/DataTable.jsx](src/components/ui/DataTable.jsx)): Shared tabular presentation component.
- **`MetricCalculationModal`** ([src/components/MetricCalculationModal.jsx](src/components/MetricCalculationModal.jsx)): Transparent drilldown calculator on KPI cards with light/dark support and Zero-Purple compliance.

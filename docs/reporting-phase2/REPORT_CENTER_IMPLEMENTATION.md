# Report Center Implementation

Tab `report_center` in `src/App.jsx` → `src/components/ReportCenterView.jsx`. Props: `activeFacility`, `surgeries` (the app's already RLS-scoped, facility-filtered cases), `userRole`, `enabled`.

## Feature flag
`VITE_ENABLE_REPORT_CENTER` (`src/lib/env.js`): production → off unless `'true'`; development → on unless `'false'`. When off, the tab shows a disabled notice and generates nothing.

## Screen
- Overview: catalogue size, priority template count, implementation-status counts, delivery notice.
- Left: search, 12 categories, "show all 188" toggle, favorites first, status badges; reports the role cannot open are dimmed.
- Right: report metadata (inventory id, access level, version, implementation and validation badges), period selector (types allowed by the template; CUSTOM start/end), only the filters the template declares, paper (Letter/A4), PDF edition (detailed/executive), PHI checkbox only on patient-level reports, report inputs (OpEx, budget, room hours, block schedule, forecast and valuation assumptions — browser-local, per facility, labeled MANUAL), Preview / PDF / Excel / CSV / Print, disabled "Schedule delivery".
- Preview: KPI cards with basis, tables (first 100 rows; totals cover all), data limitations, assumptions, methodology. PHI columns never render in preview.
- History: `fn_list_report_runs`; Regenerate re-runs a past period from current data.

## Storage
Favorites and report inputs in `localStorage` only (no patient data). No server persistence for inputs yet — see staging checklist.

## Not done / limits
- Not exercised in a real browser in this phase (no browser automation run). Build and unit tests only.
- Scheduled and emailed delivery intentionally disabled.
- Chart rendering in preview is tables only; charts appear in PDF.

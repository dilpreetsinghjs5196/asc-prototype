# Phase 3 Executive Summary

Date: 2026-12-14. Branch `feature/enterprise-reporting-engine` (worktree `asc-phase2`). **Nothing pushed, merged or deployed. Production not accessed. Synthetic data only.**

## Commits (local)

| Commit | Content |
|---|---|
| `1067005` | 3A visual QA fixes, Excel COM validation, CSV audit |
| `d39743d` | 3B migration 182: report history / audit lockdown |
| `36377f9` | 3C migration 183: facility financial inputs |
| `ea7cbcb` | 3D Financial Inputs Center, DB-backed report inputs |
| `d262e55` | 3E migration 184: authoritative operational settings; PR-17 no invented denominator |
| `49abffb` | 3F dependency remediation |
| `81c5839` | 3G PR-24/25 scenarios, annual values, FCFF disclosure, EV/EBITDA guard |
| `f906302` | 3H 75 regenerated samples + validation evidence |
| `b8579f3` | 3I browserless Report Center workflow tests |
| `4168895` | 3J edge-case reconciliation + acceptance matrix |
| `a4f2d15` | 3K backlog for 163 reports |
| (this commit) | 3L Phase 3 documents, updated inventory |

## Migrations

182, 183, **184** (new in this continuation), each with a down file. Full chain (186 files) applies on PGlite with 0 failures. Not applied to any hosted database.

## Tests and build

| Measure | Result |
|---|---|
| `npm test` (all) | **3,224 / 3,224 pass** (start of Phase 3 continuation: 3,188) |
| of which DB tests (PGlite) | 133 / 133 in 16 files |
| of which unit / integration | 3,091 / 3,091 |
| Browser E2E | **not run** (no browser automation backend) |
| Staging | **not run** (no Docker / Supabase CLI; admin install not authorized) |
| Build | pass |
| Lint | clean on all Phase 3 files; pre-existing problems remain elsewhere |

## Results by brief section

| § | Outcome |
|---|---|
| 1 Consolidation | One repository, two worktrees; integration procedure documented, not executed. Original worktree's developer changes untouched (now 39 entries: the developer kept working there). |
| 2 Operational inputs | DB-authoritative (184). Existing OR tables reused; schedule function; planning assumptions versioned with approval; browser store retired; utilization unavailable instead of defaulted. Two security holes closed (any-member writes; anon privileges). |
| 3 Financial approval | Confirmed by tests: finance enters, CFO/admin approve, no self-approval, history, approved-only, as-of reproduction, no browser fallback, incomplete forecast years stay missing. |
| 4 Dependencies | 22 → 5 advisories; 0 critical, 0 high; 5 moderate accepted (archiver/glob inside exceljs, unexploitable path). |
| 5 Workflows | 16 workflows covered at component/integration level; two-user determinism proven (values; XLSX bytes differ only by zip timestamps). |
| 6 PR-24/25 | Scenarios, historical, surgeon, payer, volume, financing, annual EV/equity, FCFF + WACC method, net debt once, EV/EBITDA guard, surgery-center scope. |
| 7 Reconciliation | 114 reconciled columns across preview/PDF/XLSX/CSV/print, 0 failures; 8 edge-case tests with hand-computed cents; matrix for 25 reports. No tolerances used. |
| 8 Staging prep | Windows instructions and validation checklist; blocked on Docker install and approval. |
| 9 Backlog | 163 reports, 12 template families: Ready 11, calculation 37, DB integration 105, source data 2, integrations 8. |
| 10 Samples | 75 files + manifest regenerated; 25/25 PDFs rendered (58 pages); 25/25 workbooks opened in **Microsoft Excel via COM** with 0 errors; 25/25 CSVs pass. Adobe Acrobat **not** used. |
| 11 Documents | 16 / 16 in `docs/reporting-phase3/`. |

## Discrepancies and defects found

1. PR-17 used an invented 10-hour room-day denominator → removed (184 / `d262e55`).
2. Operating rooms writable by any member; anon held all schedule-table privileges → fixed in 184.
3. Discount factor shown at one decimal → 4-decimal format (`f906302`).
4. CSV audit script miscounted rows (script defect only) → fixed.
5. XLSX bytes not reproducible across saves (zip timestamps) → documented; values identical.

## Data dependencies (before figures are real)

OR rooms, staffing windows, closures, blocks; approved opex, budget, cash balances, collection curves, debt, interest, capex, growth, working capital, tax, discount rates, terminal assumptions and scenario adjustments; 835 allowed amounts (not captured); clinical-quality and GL sources for 10 backlog reports.

## Staging blockers

Docker Desktop (admin install), approval of a staging project, browser E2E tooling.

## Production blockers

Code review and branch integration; staging verification of migrations 176–184 with real Auth; backup before apply; finance sign-off on PR-19 to PR-25 with approved inputs; facility schedule data entry; production flags stay off (PHI export, SQL export, Report Center, scheduled delivery) until approved.

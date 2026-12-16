# Report Center Workflow Test Results (Phase 3)

Date: 2026-12-14. **Level: component / integration tests in Node with injected server decisions.** The SQL decisions themselves are tested separately on PGlite. **Browser end-to-end tests were not run**: no browser automation backend (Playwright or equivalent) and no running Supabase stack are available on this machine. Nothing below claims browser or staging verification.

| Workflow (brief §5) | Test | Result |
|---|---|---|
| Search | `reportCenterWorkflow` › search, category, priority/all, favorites | pass |
| Category filter | same | pass |
| Facility selection | › facility, date and report filters (facility B sees only its cases; unknown facility sees none) | pass |
| Date selection | same (month periods, previous month differs) | pass |
| Report filters | same (surgeon filter narrows) + `reconciliation` › filters narrow consistently | pass |
| Favorites | › favorites-first ordering; › favorites never grant access | pass |
| Preview | document model generated and rendered by the preview; parity with exports in `reconciliation.test.js` | pass |
| PDF / Excel / CSV / print | › each audited, recorded with SHA-256, downloaded | pass |
| History | run records written per export (`recordRun`); listing via `fn_list_report_runs` in DB 181 tests | pass |
| Financial input create / submit / approve / reject | › financial inputs call the audited server functions; SQL rules in `financial_inputs_183` | pass |
| Excel / CSV import | `financialInputs.test.js` (mapping, money parsing, ACTUAL forecast refused, duplicates); `fn_fin_input_import` in DB tests | pass |
| Historical input version retrieval | › `loadReportConfig(asOfTimestamp)` passes `p_as_of`; DB test "inputs as of a past instant are reproducible" | pass |
| Unauthorized access | › unauthorized: nothing downloaded or recorded; `reportService` denial test | pass |
| Failed export logging | `reportService` › generation failure recorded as FAILED; › audit failure produces no file | pass |
| Missing source data | › empty dataset: EBITDA null, missing data listed | pass |
| Two users, same dataset → identical values | › identical documents, identical CSV bytes, identical XLSX cell values for PR-02, 08, 19, 24, 25 | pass |

Test file: `tests/reporting/reportCenterWorkflow.test.js` (8 tests). Supporting refactor: report list logic moved to `src/reporting/center/reportCatalog.js` so it can be tested without a browser.

## Finding

XLSX files of identical reports differ in raw bytes because exceljs writes current zip entry timestamps; values are identical. Core properties now use the report generation time.

## To run in a browser later (staging)

Sign in as finance, CFO, scheduler, viewer and an other-facility admin; repeat each row above in the UI against the staging stack; confirm downloads, history rows and the audit trail in the database.

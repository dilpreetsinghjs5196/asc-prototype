# Baseline Verification (Phase 2, Section 1)

Date: 2026-12-14. Isolated worktree `D:\asc-prototype (2)\asc-phase2`, branch `feature/enterprise-reporting-engine` created from `838f781` (`fix/reporting-remediation-phase1`). The original working directory and its uncommitted edits were not touched.

## Results at 838f781 (clean checkout, no uncommitted edits)
| Check | Result |
|---|---|
| `npm ci` (locked install) | **FAILED at baseline**: `package-lock.json` out of sync with `package.json` (`@emnapi/core`, `@emnapi/runtime`, `@emnapi/wasi-threads` missing / wrong version) |
| Lockfile repaired with `npm install`, then `npm ci` | succeeds; fix committed in checkpoint A |
| Unit tests `node --test "tests/*.test.js"` | 2,975 / 2,975 pass, 0 skipped, 0 todo |
| Database tests `node --test "tests/db/*.test.js"` | 102 / 102 pass, 0 skipped, 0 todo |
| `npm test` (all suites) | 3,077 / 3,077 pass |
| `npm run build` | success (chunk-size warning only) |

This also confirms that the committed baseline passes **without** the 11 uncommitted report-view and service edits.

## Dependency audit
`npm audit --omit=dev` at baseline: `dompurify ≤3.4.18` (high, through jsPDF), pre-existing. Phase 2 adds exceljs, which brings `unzipper` (Zip Slip, triggered only when *extracting* archives) and `uuid` (buffer bounds, v3/v5/v6 with a caller-supplied buffer). Mitigation: the report engine only *writes* workbooks and never calls exceljs read/load APIs; a test enforces this (`tests/reporting/exporters.test.js`). Tracked as a release item; see CHANGED_FILES_AND_MIGRATIONS.md.

## Review of uncommitted edits in the original working directory (not committed, not modified)
| File | Change | Assessment |
|---|---|---|
| BookingAccuracyView.jsx | snake_case fallbacks, unique option keys | Safe; recommend commit |
| MissingChargeDetectionView.jsx, UnderpaymentDetectionView.jsx | `Number(x ?? 0).toFixed(1)` | Prevents crash, but shows **0.0 for a missing score**; prefer "—" |
| ImportValidationView.jsx | `caseRef \|\| 'LIVE-CASE'`, `surgeonName \|\| '—'`, suggested value text | Acceptable; the placeholder ID should be visibly synthetic |
| PayerScorecardReportView.jsx | missing payer category shown as **'COMMERCIAL'** | **Reject**: mislabels unknown payers as commercial |
| SurgeonScorecardReportView.jsx | missing tier shown as **'ABOVE_BENCHMARK'** | **Reject**: invents a favorable performance rating |
| RecoverableRevenueWorkqueueView.jsx | missing tier shown as 'TIER_3_STANDARD' | Reject or relabel "Unclassified" |
| RecoveryEvidenceTimelineView.jsx | payer fallback 'Facility Cohort' | Acceptable if labeled as a grouping |
| PayerUnderpaymentPatternsView.jsx | refactor of avg / annualized values | Safe |
| ScenarioModelingView.jsx | exposes projected costs and deltas | Safe; needs a test |
| liveCaseLogAnalyticsService.js (+152/−51) | fallbacks `estimated_charge_recovery \|\| 450`, `recovery_probability \|\| 0.78`, `DEFAULT_REFERENCE_DATE` for missing dates of service, `'Assigned Surgeon'` | **Reject as written**: fabricates a $450 recovery, a 78% probability and dates of service. Missing values must be null / UNAVAILABLE (engine rule) |

Recommendation: the owning developer splits these. Commit the crash guards that render "—", and drop the fabricated defaults. The Phase 2 Report Center does not depend on any of these files.

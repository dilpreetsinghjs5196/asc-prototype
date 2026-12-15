# Integration and Visibility Plan (Phase 3 follow-up)

Date: 2026-12-14. **Status update, 2026-12-15: the local consolidation was approved and done (merge 0274bf0), and the synthetic preview runs at http://localhost:5173/report-preview.html. See LOCAL_INTEGRATION_REPORT.md. Nothing has been pushed, merged into main or deployed.** The text below is the original plan, kept as a record; where it says the preview is blocked or that the 184 rollback restores anonymous access, it is superseded.

## 1. Audit of the two worktrees (one repository)

| | Original worktree | Reporting worktree |
|---|---|---|
| Path | `D:\asc-prototype (2)\asc-prototype` | `D:\asc-prototype (2)\asc-phase2` |
| Branch | `fix/reporting-remediation-phase1` | `feature/enterprise-reporting-engine` |
| HEAD | `838f781` (13 commits ahead of `main`) | `d411ddf` (32 ahead of `main`; 19 ahead of `838f781`) |
| Uncommitted | **44 entries**: 36 modified, 8 untracked (was 12 at Phase 3 start, 39 at last count; the developer is still working) | none besides this plan's files |
| Running app | **Yes: Vite on http://localhost:5173 (pid 27024) serves this folder** | not running |

**Why the business owner sees nothing:** the app at localhost:5173 runs from the original folder. `838f781` has no Report Center (it was added in Phase 2 on the other branch). The completed work exists only on `feature/enterprise-reporting-engine`.

`838f781` is an ancestor of `d411ddf`, so the reporting branch already contains every Phase 1 commit. Integration needs no merge of divergent histories, only the developer's uncommitted work moved forward.

### Developer's uncommitted work (left untouched)

Modified (36): Chrome extension `batch.js`; `App.jsx`, `index.css`, `Management.css`; 23 report/view components (block utilization, booking accuracy, command center, duration prediction, facility financial settings, import validation, missing charges, OR utilization, payer scorecard, payer underpayment patterns, payroll integration, recoverable revenue, recovery timeline, room staffing windows, scenario modelling, Settings, surgeon financial scorecard (+css), surgeon implant variance (+css), surgeon intelligence (+css), surgeon scorecard report, underpayment detection); 6 services (live case log analytics, room staffing windows, SIS extractor, surgeon financial scorecard, surgeon implant variance, surgeon intelligence); `executiveKpiBreakdowns.js`; one test.
Untracked (8): `docs/reporting-audit/` (11 files, identical to the copies committed on the reporting branch apart from line endings), `src/utils/displayPreferences.js`, `src/utils/timeframeFilter.js`, three tests, two notes (`ui-layout-overflow-fix.md`, `week-of-month-filter.md`).

### Overlap and conflicts

| Area | Finding | Proposed resolution |
|---|---|---|
| `src/App.jsx` | Only file changed by both: reporting branch adds 19 lines (Report Center import, menu item, panel); developer changed 428+/138−. `git apply --check` of the developer's diff onto `d411ddf`: **applies cleanly**. | Keep both; verify the Report Center menu still renders after the developer's layout changes. |
| Other 35 modified files | Not touched by the reporting branch since `838f781`. | Carry over as-is. |
| `docs/reporting-audit/` | Same content in both. | Use the committed copy; no action. |
| Migrations | Reporting branch adds 181–184 (+down files). Developer's work has no migrations. | No conflict. |
| Dependencies | Reporting branch changed `package.json`/lock (Phase 3F). Developer's work does not touch them. | Run `npm install` in the original folder after integration. |
| Timeframe filter / display preferences (new developer utilities) | Independent of the reporting engine. Report Center uses its own `period.js`. | Later: decide whether Report Center adopts `timeframeFilter.js` (Phase 4 item, avoid two period helpers). |

## 2. Consolidation plan (requires approval; executed by or with the developer)

Goal: one ASCANALYST application on one branch, in the existing original folder. No new folders or worktrees.

1. **Developer commits their 44 entries** on `fix/reporting-remediation-phase1` (their own commit). Nothing of theirs is stashed, reset or discarded by me.
2. In the original folder: `git switch feature/enterprise-reporting-engine` is **not** possible while the other worktree holds it, so instead: `git merge --no-ff feature/enterprise-reporting-engine` into `fix/reporting-remediation-phase1` (fast-forward-equivalent; the only textual overlap is `App.jsx`, shown to apply cleanly).
3. `npm install` (Phase 3F lockfile), `npm test` (expect 3,224 + the developer's new tests), `npm run build`.
4. Restart the Vite server on 5173 so the owner sees the Report Center in the same app they already use.
5. After the developer confirms, the `asc-phase2` worktree can be removed with `git worktree remove` (developer's decision).
6. Push / PR to `main`, database migration on staging, and any deployment each need separate authorization.

Rollback: before step 2, record `git rev-parse HEAD`; to undo, `git reset --keep <that hash>` (keeps any uncommitted files). Database: no migration is applied by this plan. A future rollback of 184 must not restore anon privileges in production; its down file restores the pre-184 state, which included them, so production rollback must re-run the anon revocation afterwards.

## 3. Visible preview: status and blocker

| Item | Status |
|---|---|
| Report Center flag in development | on by default (`VITE_ENABLE_REPORT_CENTER !== 'false'` when not production) |
| Can the app run from `asc-phase2` with synthetic data? | **No, blocked.** The app requires a Supabase backend for sign-in, case data and every server decision (report authorization, export audit, run history, financial inputs). The only backend configured on this machine is the one in the original folder's `.env`, which may be a shared or production project and was **not** used. A local synthetic backend needs Docker Desktop (not installed; admin install not authorized). |
| What can be seen now | `docs/reporting-phase3/samples/index.html`: open it in any browser. Links all 75 sample files (PDF, Excel, CSV) for the 25 reports, with navigation path, filters, calculation check, required inputs and limitations. Synthetic data, clearly bannered. |
| Screenshots of report screens | none; no screen has been rendered against a database |

Demonstration items 1–18 (Report Center navigation, 188 entries, 25 templates, search/filter, PDF/Excel/CSV/print, history, financial inputs and approvals, operational inputs, cash flow, five-year projection, scenarios, valuation, missing-data warnings, facility restrictions): **each is implemented and covered by automated tests (unit, PGlite database, reconciliation); none is browser-verified.** Files for 5–8, 13–17 are viewable through the sample index. Items 9–12 and 18 need a running backend to be shown.

**Fastest way to show the owner the real screens:** approve one of: (a) install Docker Desktop and run `scripts\test-backend\setup-local.ps1` (local synthetic stack; then `npx vite --mode test` gives http://localhost:5173 with the Report Center, signed in as synthetic users); or (b) provide an approved non-production Supabase project URL to apply migrations 176–184 and synthetic seed.

## 4. Completion re-score (same rubric as the 40.6 % baseline)

Rubric: 10 layers × 10 points (10 full, 5 partial, 0 missing), as in `docs/reporting-audit/REPORT_COMPLETION_MATRIX.md`. Recomputing the original inventory gives **40.6 %**, confirming the method. Per-report results: `REPORT_COMPLETION_MATRIX_RESCORED.csv` (script `scripts/reporting/rescore-matrix.mjs`).

Reports delivered by a priority template (59 inventory rows covered by the 25 templates) score **70 %**: source data 5 (synthetic only), DB structure 5, relationships/RLS 10 (PGlite), calculation 10 (reconciled), API 5 (never run against Supabase), UI 5 (not browser-verified), filtering 5 (client-side), access control 10 (server-enforced), export 10, tests 5 (no E2E/staging). Other reports keep their original score (no new evidence).

| Measure | Baseline (2026-12-11) | Now |
|---|---|---|
| Weighted completion, 188 reports | 40.6 % | **48.6 %** |
| 59 template-covered rows | 44.3 % | 70.0 % |
| Verified complete (browser + staging + production) | 0 | **0** |
| Browser-verified | 0 | 0 |
| Staging-verified | 0 | 0 |
| Production-deployed | 0 | 0 |

A registry entry is not counted as a report; the 163 non-templated entries are unchanged.

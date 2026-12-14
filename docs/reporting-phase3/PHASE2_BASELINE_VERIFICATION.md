# Phase 2 Baseline Verification and Consolidation Status

Date: 2026-12-14. Scope: Phase 3 brief §1. Evidence is command output from this machine.

## 1. Where the work lives

| Item | Value |
|---|---|
| Repository | one git repository, two worktrees (not two codebases) |
| Original worktree | `D:\asc-prototype (2)\asc-prototype`, branch `fix/reporting-remediation-phase1` @ `838f781` |
| Reporting worktree | `D:\asc-prototype (2)\asc-phase2`, branch `feature/enterprise-reporting-engine` |
| Merge base with `main` | `c62d9f0` |
| `main` head | `c62d9f0` |
| Phase 3 start commit | `ea7cbcb` (migrations 182 and 183 committed) |
| Branch ahead of `main` | 31 commits |

`git worktree list` shows both folders attached to the same repository. Nothing has been merged, pushed or deployed.

## 2. Original worktree: uncommitted developer work (preserved, untouched)

At the start of Phase 3 the original worktree held **12** uncommitted entries. On 2026-12-14 it holds **39**: the additional entries (for example `src/utils/timeframeFilter.js`, `src/utils/displayPreferences.js`, `tests/timeframe-filter.test.js`, edits to `App.jsx`, `Settings.jsx` and several views) are **new work by the developer in that folder during this period**. Phase 3 only ran read-only `git status` there; no file in that worktree was edited, staged, stashed or reset by this work.

## 3. Baseline reproduced

| Check | Result |
|---|---|
| Migrations through 183 present and committed | yes (`182_reporting_table_lockdown`, `183_facility_financial_inputs`) |
| `npm test` at `ea7cbcb` | 3,188 / 3,188 pass |
| Build at `ea7cbcb` | pass |

## 4. Safe integration procedure (documented, NOT executed)

Integration requires separate authorization. Proposed order:

1. Developer commits or stashes their own work in the original worktree (their decision; never done on their behalf).
2. Merge `fix/reporting-remediation-phase1` to `main` through a reviewed pull request.
3. Rebase or merge `feature/enterprise-reporting-engine` onto the updated `main` in the `asc-phase2` worktree; resolve conflicts (expected areas: `src/App.jsx`, `ReportCenterView.jsx`, views touched by both branches, `package.json`/lockfile).
4. Re-run `npm test`, `npm run lint` on touched files, `npm run build`, and the PGlite migration chain (`tests/db`).
5. Apply migrations 176–184 on a **staging** project in order (see STAGING_SETUP_AND_VALIDATION.md), re-applying 182 and 184 after any re-run of 176.
6. Only then open a pull request from `feature/enterprise-reporting-engine` to `main`.

No new folder is needed; the existing `asc-phase2` worktree continues to be used. Do not delete either worktree while the other holds unmerged work.

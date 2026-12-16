# Local integration report (2026-12-15)

Branch `fix/reporting-remediation-phase1`, local only. Not pushed, not merged into main, not deployed; no remote database changed.

| Commit | Content |
|---|---|
| 7802701 | Developer's 54 files, preserved separately (tree identical to `refs/backup/dev-wip-full-2026-12-14`) |
| 0274bf0 | Merge of `feature/enterprise-reporting-engine`, no conflicts |
| b997af5 | Fix: Report Center now receives all facility cases, not only the globally filtered period |
| the commit adding this file | Preview corrections, PR-17 wording, evidence, documents |

## Validation in the original folder

| Check | Result |
|---|---|
| `npm test` | 3,262 / 3,262 pass (developer commit alone: 3,105 / 3,105) |
| Database tests (in-process PGlite, a subset of the above) | 134 / 134 pass |
| Production build | Pass; no preview code found in `dist` |
| Lint, files added or changed by the integration | Clean except `src/App.jsx`: 2 errors and 2 warnings, the same counts before and after |
| Migrations | 184 forward files. Number 045 has never existed; two files share 002. Both predate this work |
| 184 rollback | Tested: does not reopen anonymous access |
| Preview, headless Edge | 25/25 reports rendered; 75/75 PDF, Excel and CSV files saved; 188 listed; approval, role and facility refusals work; no console errors |

Tests and build ran on the working folder, which also held another tool's uncommitted design edits. Those edits are not in these commits.

## Problems found by the browser check and fixed

- Every CSV export was refused in the preview: the simulated backend lacked `fn_authorize_export`.
- PR-17 text said room-hours default to 10. They do not; the text now matches the calculation.
- Preview exports did not carry the synthetic-data label. They do now.
- PR-11 had no underpaid claims and PR-17 had incomplete schedules in the sample data.

## Limits

- Permissions in the preview are simulated. Real sign-in, staging and a live Supabase database were not tested.
- The only external requests from the preview are to Google Fonts (existing `src/index.css`).
- `.env` points to the production project: do not run `npm run dev` here without authorization.
- The synthetic centre loses money, so PR-24 and PR-25 show negative values. This is sample data, not a result.

Browser evidence: `evidence/browser-preview-results.json`, `screenshots/`.

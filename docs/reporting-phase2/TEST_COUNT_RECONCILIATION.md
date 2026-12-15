# Test Count Reconciliation (3,053 → 2,975)

## Finding: no tests were lost
"3,053 unit tests" in the Phase 1C hand-off was a mislabel. It was the **combined** count:

| Suite | Phase 1C hand-off | At 838f781 |
|---|---|---|
| Unit (`tests/*.test.js`) | 2,975 | 2,975 |
| Database (`tests/db/*.test.js`) | 78 | 102 |
| **Total** | **3,053** | **3,077** |

2,975 + 78 = 3,053 exactly. Phase 1D added 24 DB tests (19 payment posting, 4 migration integrity, 1 rounding rule), so the total rose to 3,077.

## Cause of the confusion
`npm test` runs `node --test tests/**/*.test.js`. Node's own glob expansion matches both `tests/*.test.js` and `tests/db/*.test.js`. The Phase 1D report quoted the unit-only run (2,975) and set it against the combined 3,053.

## Checks that nothing was removed, skipped or weakened
- `grep` for `.skip(`, `.todo(`, `{ skip`, `.only(` under `tests/`: none.
- Runner output at 838f781: `skipped 0`, `todo 0`, `cancelled 0` for both suites.
- `git diff 3b29c71 838f781 -- tests` (+2,661 / −41 lines): two test titles disappear, and both were **strengthened**, not removed:
  - `migration chain executes on real PostgreSQL; only known pre-existing defects fail` → `… with zero failures` (`tests/db/rls_isolation.test.js:54`); the known-defect allowance was removed.
  - `App.jsx displays canonical FSM statuses (…)` → `canonical FSM statuses are selectable in SurgeryScheduler and App.jsx shows structured cancellation reasons` (`tests/case-master-lifecycle.test.js:292`); broader assertion.

No coverage needed restoring.

## Going forward
Phase 2 reports counts per suite: unit, db and reporting (`tests/reporting/*.test.js`, included by `npm test`).

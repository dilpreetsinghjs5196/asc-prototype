# Workflow Test Results (Phase 1C, Step 7)

## Summary
| Layer | Status |
|---|---|
| Browser E2E against a live backend | **Not executed — blocked** (no Docker/Supabase CLI, no staging project) |
| Database + engine workflow tests on synthetic seed (real PostgreSQL, Supabase roles, RLS) | **Executed — 12/12 pass** |
| Route sweep (158 routes, unreachable backend) | **Executed** — 0 crashes, 0 undefined/NaN, all network failures explained |
| Full suites | `npm test` 3,053/3,053 · `npm run test:db` 78/78 · `vite build` pass |

## Workflow coverage (`tests/db/workflow_integration.test.js`, `synthetic_seed.test.js`, others)
| # | Workflow | Verified at DB/engine level | Evidence | Browser |
|---|---|---|---|---|
| 1 | SIS case import | auth, idempotency, duplicate/conflict, no canonical writes | `sis_staging.test.js` | pending |
| 2 | Case editing | biller edits open case; other-facility admin blocked | W2 | pending |
| 3 | Payment recording | admin posts full payment; revenue unchanged, cash updated | W3/W4 | pending |
| 4 | Partial payment | 50% posting; outstanding remains | W3/W4 | pending |
| 5 | Denial | denied flag; balance outstanding | W5 | pending |
| 6 | Patient prepayment | counted once (max of paid/prepaid) | W6 | pending |
| 7 | Reconciliation | no default “balanced”; needs 835 evidence | W7 | pending |
| 8 | Surgeon scorecards | facility-scoped; view = engine at 2,600 cases | W8, synthetic_seed | pending |
| 9 | Payer performance | RLS totals = facility totals | W9 | pending |
| 10 | Exports (authorized/unauthorized) | biller PHI yes; viewer PHI no; outsider no; anon cannot call | W10, security_matrix | pending |

| Edge case | Result | Evidence |
|---|---|---|
| Cross-facility access | denied | synthetic_seed role matrix, security_matrix |
| Anonymous access | denied (except SEC-1C-01 reference tables) | security_matrix |
| Date boundaries | future excluded until its facility-local date | W “date boundaries” |
| Timezone / DST | New York DST days and Phoenix resolve to correct local date | W, `timezoneReporting.test.js` |
| Missing data | expected stays null (not invented) | W “missing financial data” |
| Duplicate imports | duplicate transaction id dropped; SIS duplicate batch returns same ack | W refunds test, `sis_staging.test.js` |
| Refunds / recoupments | revenue unchanged; refunds 50 and recoupments 100 tracked | W refunds test |

## Defect found: WF-1C-01
Billers cannot update Completed/Billed/Void cases (migration 009 policy); payment posting silently did nothing. Client now raises `RLS_UPDATE_FILTERED`. Product decision outstanding.

## Route sweep
See `BROWSER_DEFECT_RESOLUTION.md` and `NETWORK_ERROR_INVENTORY.csv`. Targets vs actual:
| Target | Actual (local, no backend) |
|---|---|
| 0 undefined/NaN | **0** |
| 0 unexplained network failures | **0** (all = connection refused to deliberately absent backend) |
| 0 unauthorized access | **0** in DB tests |
| 0 failing tests | **0** |

## To complete
Start the test backend (`STAGING_ENVIRONMENT_SETUP.md`), then repeat the 10 workflows and sweep in the browser as `admin.a`, `biller.a`, `viewer.a`, `admin.b`, `outsider` and signed-out.

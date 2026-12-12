# Surgeon View Reconciliation — `v_surgeon_performance_summary` (Phase 1C, Step 3)

**Migration:** `supabase/migrations/179_surgeon_performance_engine_alignment.sql` (+ `_down.sql`). Additive (new number; 013 untouched). **Not deployed anywhere.**

## Defects in the previous definition (migration 013)
| # | Defect | Effect |
|---|---|---|
| 1 | Future (scheduled) cases counted as performed revenue | Revenue inflated by the forward schedule |
| 2 | Only `status='Cancelled'` excluded; `cancelled_at`, `deleted_at`, `is_active=false`, void/no-show ignored | Cancelled cases counted |
| 3 | Each `case_surgeons` row attributed 100% of the case | Multi-surgeon cases double counted |
| 4 | Collections used when expected reimbursement missing (silent basis switch) | Mixed accrual/cash totals |
| 5 | Duration/turnover defaulted to 60 / 15 minutes when missing | Fabricated averages |
| 6 | No `security_invoker` | View could bypass caller RLS |

## New definition (summary)
CTEs: `src` (facility-local today via `NOW() AT TIME ZONE facilities.timezone`) → `lifecycle` (engine exclusion list: cancelled/canceled/void/voided/deleted/no-show, `cancelled_at`, `deleted_at`, `is_active=false`, missing date; date > as-of = future) → `money` → `rev` (write-off split: contractual vs other adjustment, identical to `computeCaseFinancials`) → `cases` (performed / projected / recognized) → `attribution` (all `case_surgeons` rows per case normalised to 100%; else `surgeries.surgeon_id` at 100%).

- Actual revenue = recognized expected revenue of **performed** cases only.
- Projected revenue reported separately: `projected_case_count`, `projected_expected_revenue`.
- Collections reported separately: `total_attributed_collections`; never substituted for expected.
- Missing data counted, not invented: `cases_missing_revenue`, `cases_missing_actual_duration`; averages use actual durations only.
- `revenue_basis = 'EXPECTED'`, `as_of_date` exposed.
- `WITH (security_invoker = true)`; `REVOKE ALL FROM PUBLIC, anon`; `GRANT SELECT TO authenticated, service_role`.
- All pre-existing columns retained (no consumer break).

## Verification (local PostgreSQL 16 via PGlite, full migration chain)
| Test | Result |
|---|---|
| `tests/db/surgeon_view_179.test.js` — future/cancelled/`cancelled_at` excluded; projected separate | pass |
| 60/40 split with two `is_primary` rows: view total = engine total = 6,000; no duplication | pass |
| Collections 1,200 reported separately | pass |
| Avg duration 90 from actuals only (no 60/15 defaults) | pass |
| Authorization: member sees own facility; other tenant none; anon denied | pass |
| `tests/db/view_validation.test.js` surgeon check flipped from `FAIL_RECONCILIATION` (1B) to `PASS` | pass |
| `tests/db/synthetic_seed.test.js` — **2,600 synthetic cases, 2 facilities**: per-facility view case count = engine count, revenue within $0.60 (rounding) | pass |

## Down migration
Restores the 013 logic **but keeps** `security_invoker` and the anon revoke (does not reintroduce the RLS bypass).

## Outstanding
- Deploy to staging and compare against the UI surgeon scorecards with real (de-identified) data.
- Consumers that relied on inflated totals will show lower numbers; communicate before release.

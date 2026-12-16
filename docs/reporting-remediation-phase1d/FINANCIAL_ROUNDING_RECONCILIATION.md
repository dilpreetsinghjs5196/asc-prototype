# Financial Rounding Reconciliation ($0.60 surgeon residual)

## Finding
The $0.60 difference between the sum of surgeon rows in the surgeon SQL view (179) and the facility total in `financialMetricEngine.js` is caused by **per-row rounding of multi-surgeon allocation**. It is **expected and not a calculation defect.**

| Candidate cause | Verdict |
|---|---|
| Floating-point arithmetic | No. SQL uses NUMERIC; the engine works in integer cents at the boundaries |
| Per-case rounding | No. Case totals agree to the cent |
| Aggregation-level rounding | Contributing: each surgeon row is rounded once, at the end |
| Multi-surgeon allocation | **Root cause:** splitting a case among N surgeons produces fractional cents (1,000.00 / 3 = 333.333…) |
| SQL numeric precision | No. Allocation is carried at full NUMERIC precision |
| JavaScript currency calculation | No. Facility totals match the SQL case-level sums exactly |

## Rounding rule (now defined and tested)
1. Allocate case revenue to surgeons at full precision.
2. Round each surgeon's total **once**, half-up, to 2 dp.
3. Facility and organization totals are computed from **case-level** sums, never by adding surgeon rows.

## Bound
Each rounded row is off by at most $0.005, so the residual is ≤ 0.5¢ × (number of surgeon rows). The 2,600-case synthetic set has enough multi-surgeon rows for $0.60 to fall inside this bound. The bound follows from the rule; it is not an arbitrary tolerance.

Test: `tests/db/surgeon_view_179.test.js`, "rounding rule…" (1,000.00 split three ways: each row is 333.33 and the residual is within the derived bound).

## UI guidance
Surgeon scorecards that show a "total" row must take it from the case-level sum and label surgeon rows as allocated shares.

# Test Execution Results

All automated tests use synthetic data only (`@example.test` users, generated cases). Run date 2026-12-12, Node v24.11.1.

## Commands
- `npm test` — full suite (includes `tests/db/*`)
- `npm run test:db` — real-PostgreSQL suites (PGlite, full migration chain + 176)
- `npm run build`

## Summary
| Suite | Tests | Pass | Fail | Tier |
|---|---|---|---|---|
| Full suite, baseline (pre-change) | 2912 | 2885 | 27 | L |
| Full suite, after Phase 1 | 2964 | 2937 | 27 | L |
| **Newly introduced failures** | | | **0** | L |
| `tests/db/rls_isolation.test.js` | 17 | 17 | 0 | I |
| `tests/db/pagination_reconciliation.test.js` (2,500 rows) | 4 | 4 | 0 | I |
| `tests/financialMetricEngine.test.js` | 27 | 27 | 0 | L |
| `tests/timezoneReporting.test.js` (EST/DST) | 4 | 4 | 0 | L |
| `tests/live-case-log-analytics.test.js` | 24 | 24 | 0 | L |
| Build (`vite build`) | — | pass | — | L |

## Coverage of required test categories
| Category | Status |
|---|---|
| Real local PostgreSQL migrations | Done (175/177 apply; 033 & 123 genuine defects) |
| RLS / multi-tenant / roles | Done (2 facilities, 5 users, 4 roles) |
| Financial calculations, refunds/reversals, multi-CPT | Done (engine scenarios) |
| Date filtering, >1,000 rows, pagination | Done (PGlite) |
| Reconciliation KPI = detail = SQL | Done (pagination suite) |
| Timezone / DST | Done |
| Browser rendering | **Not run** (no E2E harness executed this phase) |
| Live vs mock | Partial (rbac live-mode fallback; no live DB calls) |
| Field mapping (SIS) | Partial (dates only) |
| Production validation | **Not done** — no deployment |

## Pre-existing failures (baseline, unchanged — not introduced by Phase 1)
Two of them (`approveCardRevision…`, `Phase 58 — preferenceCardService`) pass in isolation (`node --test tests/surgeon-preference-cards.test.js`: 29/29) after the join fix but fail in the full parallel run → order-dependent flake.

```
✖ 2. handleSubmit uses useCosmeticOverride for reimbursementSum, patientBillTotal, and saved cosmetic_facility_fee
✖ App.jsx displays canonical FSM statuses (In-OR, Pre-Op, PACU, Billed, Cancelled)
✖ approveCardRevision activates revision and enforces separation of duties
✖ matchGlossaryTermFromText accurately matches module headings/acronyms without false positives
✖ Phase 31 — Case Master Specification & Lifecycle Verification Suite
✖ Phase 58 — Client Service Layer (preferenceCardService.js)
✖ Phase 60 — Medicare ASC Base Rate Engine & Geographic Wage Index Suite
✖ Phase 85 — Denials Model & Management Engine Suite
✖ Phase 86 — Appeals Workflow & Dispute Management Engine Suite
✖ Phase 87 — Patient Balances, Aging & Collections Engine Suite
✖ Phase 88 — AR Aging, Definitions, Calculations & Work Queues Suite
✖ Phase 89 — Claim/Remittance/Payment Reconciliation Engine Suite
✖ Phase 90 — Revenue Leakage Engine Test Suite
✖ Phase 91 — Unbilled Case Detection Engine Test Suite
✖ Phase 92 — Missing Charge Detection Engine Test Suite
✖ Phase 93B — Recovery Evidence and Timeline Engine Test Suite
✖ Phase 93C — Recurring Payer Underpayment Patterns Test Suite
✖ Phase A2 — Block Schedule Model & Allocation Architecture Test Suite
✖ Phase A2 master specification documents exist and are complete
✖ Phase A3 — Block Release Events & Open-Pool Reallocation Engine Test Suite
✖ Phase A3 master specification documents exist and are complete
✖ Phase A4 — OR Utilization Metrics & Benchmarking Engine Test Suite
✖ Phase A4 master specification documents exist and are complete
✖ Phase A5 — Block Utilization Metrics & Rightsizing Engine Test Suite
✖ Phase A5 master specification documents exist and are complete
✖ Phase B0 — Surgeon Intelligence Framework Test Suite
✖ Phase B1 — Surgeon Financial Scorecard Test Suite
✖ Phase B2 — Surgeon Implant Variance Test Suite
✖ Plastic / Cosmetic Total Charge & Fee Override Regression
✖ should aggregate facility financial totals from seed scorecards
✖ should aggregate facility-wide metrics from seed profiles
✖ should calculate accurate facility-wide KPIs across seed variance records
✖ should detect all critical anomaly alerts for Dr. Aaron Jacobs
✖ should generate accurate surgeon scorecards categorized by specialty and leak type
✖ should maintain populated 85_DENIALS_MODEL.md specification
✖ should maintain populated 86_APPEALS_WORKFLOW.md specification
✖ should return zero alerts for top performer Dr. Marcus Vance
✖ should strictly forbid purple/violet/indigo/magenta/fuchsia tokens in PayerUnderpaymentPatternsView.css
✖ should strictly forbid purple/violet/indigo/magenta/fuchsia tokens in RecoveryEvidenceTimelineView.css
✖ should verify 87_PATIENT_BALANCES.md specification exists and has all required sections
✖ should verify 88_AR_AGING.md specification exists and has all required sections
✖ should verify 89_RECONCILIATION_ENGINE.md specification exists and has all required sections
✖ should verify 90_REVENUE_LEAKAGE_ENGINE.md specification exists and has all required sections
✖ should verify 91_UNBILLED_CASE_DETECTION.md specification exists and has all required sections
✖ should verify all seed variance records have complete mandatory fields
✖ should verify Phase 92 master markdown specifications exist in both directories
✖ SurgeryScheduler.jsx does not sum gross_charge into reimbursementSum
```

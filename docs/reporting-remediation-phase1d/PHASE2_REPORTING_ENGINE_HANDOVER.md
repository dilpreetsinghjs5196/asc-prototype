# Phase 2 Reporting Engine Handover

## Stable baseline
Branch `fix/reporting-remediation-phase1` at the Phase 1D commit (see `git log -1`). Baseline: 2,975 unit + 102 DB tests passing, build green, migrations 000–180.

## Contracts Phase 2 must keep
1. **Financial math:** `src/utils/financialMetricEngine.js` is the single source. No per-view arithmetic.
2. **Rounding:** allocate at full precision, round once per output row (half-up, 2 dp), take totals from case-level sums (FINANCIAL_ROUNDING_RECONCILIATION.md).
3. **Ledger:** writes only through `fn_post_case_payment` / `fn_decide_payment_correction`. Reports read `vw_case_financial_summaries`, which is reversal-aware.
4. **Tenant security:** every new view or RPC needs RLS / `security_invoker` and a test in `security_matrix.test.js`. No anon grants (`emergency_containment.test.js` enforces this).
5. **Exports:** go through `secureExport.js` and the 178 authorization.
6. **Migrations:** never edit a migration once it is deployed; use additive repairs. Rollbacks must not re-open fail-open policies.

## Test harness
`tests/db/pgHarness.mjs` (PGlite plus a prod-parity bootstrap) and `asUser(db, {role, uid, facility}, fn)` for RLS-realistic tests. Synthetic seed: `scripts/test-backend/generate-synthetic-seed.mjs`.

## Carried-over work
- Stand up staging (STAGING_SETUP_INSTRUCTIONS.md) and run browser E2E before Phase 2 features ship.
- Settle the 11 uncommitted report-view edits.
- Start from `docs/reporting-audit/REPORTING_IMPLEMENTATION_ROADMAP.md`; do not repeat the 188-report audit.

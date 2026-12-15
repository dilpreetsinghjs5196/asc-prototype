# Financial and Operational Input Migration Report

Date: 2026-12-14. Environment: PGlite (in-process PostgreSQL) only. **Not applied to staging or production.**

## Migrations added in Phase 3

| # | File | Down file | Purpose |
|---|---|---|---|
| 182 | `182_reporting_table_lockdown.sql` | yes | narrows report history / audit table policies |
| 183 | `183_facility_financial_inputs.sql` | yes | financial input store, approval workflow, import, history |
| 184 | `184_operational_settings_authority.sql` | yes | schedule-table lockdown + audit, `fn_ops_schedule`, OPERATIONAL input domain |

No previously deployed migration file was edited.

## Chain verification

`applyAllMigrations` (tests/db/pgHarness.mjs) applied **186 migration files with 0 failures**, ending `182 → 183 → 184`.

## DB test results (PGlite)

| Suite | Tests | Result |
|---|---|---|
| `financial_inputs_183.test.js` | 9 | pass (catalogue parity now includes `domain`) |
| `operational_settings_184.test.js` | 6 | pass |
| `reporting_lockdown_182.test.js` | 6 | pass |
| `rls_isolation.test.js` | 19 | pass (176 down/up re-applies 182 and 184) |

184 tests cover: legacy policy removed; viewer, biller, finance and other-facility admin cannot write rooms or staffing windows; scheduler can; anon has no grants; bulk table clearing refused for clients; audit row with old/new values and actor; audit hidden from viewers and append-only; `fn_ops_schedule` values for a staffed day (600), unstaffed day (null), all-day closure (0), overtime (660), before the effective date (null), weekly blocks with the closed day flagged; refusal for other facility, outsider and anon; operational assumption entry/approval split from finance; range check; forward-looking ACTUAL refused; viewer reads operational but not financial inputs; rollback refuses while operational inputs exist.

## Data migration from the browser

No automatic migration. Browser values are review candidates only (FINANCIAL_INPUT_ARCHITECTURE.md §5). Approved database rows are the only source used by reports.

## Rollback

1. `184_operational_settings_authority_down.sql` (blocked while OPERATIONAL inputs exist; does not restore anonymous grants, broad client privileges or the insecure legacy policy; corrected in 37762b9 and covered by tests/db/operational_settings_184.test.js).
2. Re-run `183_facility_financial_inputs.sql` (idempotent) to restore the 183 function bodies.
3. `183_..._down.sql` and `182_..._down.sql` if required, in reverse order.

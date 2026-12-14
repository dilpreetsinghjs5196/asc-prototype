# Financial and Operational Input Architecture (Phase 3)

Migrations: **183** (financial inputs), **184** (operational settings authority). Code: `src/reporting/inputs/`.

## 1. Principles

1. The database is the only authority for report inputs. Browser storage holds personal preferences only (favorites, filters, display).
2. Every input row is facility-scoped, versioned, sourced, classified (ACTUAL / ASSUMPTION / ESTIMATE) and approval-controlled.
3. Reports use **approved** rows only, effective as of the report date; a missing input leaves dependent lines UNAVAILABLE. Nothing is defaulted or carried silently from the browser.
4. Actual operating schedules and planning assumptions are kept apart.
5. Authorization is enforced in SQL (`SECURITY DEFINER` functions + RLS), not by hidden buttons.

## 2. Financial inputs (183)

| Object | Purpose |
|---|---|
| `fin_input_catalog` | 45 keys (38 financial, 7 operational after 184): group, unit, period kind, value kind, assumption-only flag, domain |
| `facility_financial_inputs` | one row per version: `lineage_id`, `version`, `supersedes_id`, value, unit, currency, `effective_date`, period / forecast year, source, classification, status, author / modifier / approver timestamps, review reason |
| `fin_input_events` | append-only history (SAVE, SUBMIT, APPROVE, REJECT, SUPERSEDE, IMPORT, DENIED) |
| `fin_input_import_batches` | file name, SHA-256, column mapping, counts |

Workflow: DRAFT → PENDING_APPROVAL → APPROVED or REJECTED (reason required). Approving a new version marks the previous APPROVED version SUPERSEDED at `clock_timestamp()`.

Rules enforced in SQL:

| Rule | Where |
|---|---|
| Finance / CFO / admins enter; CFO / admins approve | `fn_fin_input_permits` (184 version) |
| No self-approval (author or last modifier cannot approve) | `fn_fin_input_review` |
| Forward-looking keys must be ASSUMPTION | `fn_fin_input__insert` |
| Clients cannot write tables directly; anon has no access | RLS + grants |
| Reads follow FINANCIAL report access and membership | `fn_fin_input_can_read_key` |
| Historical reproduction: rows approved and not superseded at instant T | `fn_fin_inputs_effective(facility, as_of)` |
| Import is atomic; duplicates skipped; rows land as DRAFT | `fn_fin_input_import` |

## 3. Operational settings (184)

### 3.1 Actual schedules: existing tables reused (no new schedule tables)

| Need (brief §2) | Existing table |
|---|---|
| OR opening / closing hours, available OR hours, operating days | `room_staffing_windows` (per room, weekday, start/end, staffed minutes, effective dates) |
| Procedure room hours | `operating_rooms.room_type = PROCEDURE_ROOM` + its staffing windows |
| Closures, holidays, maintenance | `room_closure_events` (room or facility-wide, all-day or minutes) |
| Overtime / early close | `room_staffing_exceptions` |
| Surgeon block schedules, block allocation | `or_block_definitions` (owner, weekday, recurrence, minutes, effective dates) |
| Released block time | `or_block_release_events` |
| Turnover per room | `operating_rooms.standard_turnover_minutes` |

`fn_ops_schedule(facility, start, end)` returns, per room and date, staffed minutes plus exceptions minus closures. A date with no staffing window returns `available_minutes = null` (source `NO_STAFFING_WINDOW`), so utilization is UNAVAILABLE instead of using a default. Blocks are expanded by recurrence (WEEKLY, alternate weeks anchored on the effective start week, MONTHLY_n, ONE_TIME) with released minutes. Range is capped at 1,100 days.

### 3.2 Planning assumptions: 183 store, OPERATIONAL domain

| Key | Unit | Meaning |
|---|---|---|
| OPS_PLANNED_ROOM_HOURS_PER_DAY | HOURS | planned staffed hours per room-day (fallback denominator, labelled ASSUMPTION) |
| OPS_PLANNED_OPERATING_DAYS_PER_WEEK | DAYS | planning only |
| OPS_PRIME_TIME_START_HOUR / END_HOUR | HOURS | prime-time window |
| OPS_TURNOVER_MINUTES | MINUTES | label = room or `*` |
| OPS_MAX_CASES_PER_ROOM_DAY | CASES | capacity assumption |
| OPS_STAFFED_FTE | FTE | label = role |

Range checks: non-negative; hours ≤ 24, days ≤ 7, minutes ≤ 1,440.

### 3.3 Permissions

| Role | Schedule tables (write) | OPERATIONAL inputs | FINANCIAL inputs |
|---|---|---|---|
| super_admin, org_admin, facility_admin | yes | enter + approve | enter + approve |
| clinical_director | yes | enter + approve | no |
| clinical_manager, scheduler | yes | enter | no |
| cfo | no | read | enter + approve |
| finance | no | read | enter |
| billing_rcm, biller | no | read | read |
| viewer, read_only, coder, surgeon | no | read | no |
| other facility, outsider, anon | no | no | no |

Security fixes in 184: the 077 policy "Tenant Scoped Operating Rooms Access" (any member, FOR ALL) was removed; anon privileges on the six schedule tables were revoked; table-wide client privileges were revoked; every insert/update on the schedule tables, and every row removal, is written to `ops_schedule_audit` (old and new row, actor), readable by admins and the clinical director.

## 4. From database to report

```
fn_fin_inputs_effective(fac, as_of) -> toReportConfig()      -> config.{opexByMonth, budgetByMonth, cashFlow13, proForma, valuation, opsAssumptions}
fn_ops_schedule(fac, start, end)    -> toOperationalConfig() -> config.{roomAvailability, blockSchedule}
generateReport() -> providers -> document -> preview / PDF / XLSX / CSV / print
```

PR-17 denominator order: facility schedule (ACTUAL) → approved planned room hours (ASSUMPTION) → UNAVAILABLE. PR-18 blocks come from the facility schedule.

## 5. Browser data

`ReportCenterView` no longer stores operational inputs. The retired keys `ascanalyst.reportCenter.operationalInputs.<facility>`, `ascanalyst.reportCenter.inputs.<facility>` and `asc_facility_opex_config_<facility>` are only **read** by the review screen, which proposes candidates. A user must check, categorize and explicitly import them; imports land as DRAFT and still need approval. Nothing is uploaded automatically.

## 6. Ordering

Run 176 → 182 → 183 → 184. Re-apply 182 and 184 after any re-run of 176 (176 recreates generic write policies). Rollbacks: `184_..._down.sql` refuses to run while operational inputs exist; after it, re-run 183 to restore the 183 function bodies.

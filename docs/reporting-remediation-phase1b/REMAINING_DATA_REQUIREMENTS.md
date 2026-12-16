# Remaining Data Requirements

| Metric / report | Missing source data | Current behaviour |
|---|---|---|
| FCOTS | Actual patient-in-room time, room, scheduled start | "Insufficient data" |
| Booking accuracy | Recorded `actual_duration_minutes` | Cases without actuals excluded |
| Block release lead time | `cancelled_at`, cancellation reason code | "Not recorded" |
| Case completeness, staffing | Per-case staff assignments | Scored 0 |
| 13-week cash | Bank feed, payroll calendar, AP/vendor, debt and capex schedules, collection-rate history | Labelled assumptions; partial-forecast banner |
| Insurance timing | Remittance/paid dates | Null if none |
| Full reconciliation | 835 lines, contracted expected amount, split postings | `PARTIALLY_RECONCILED` with missing evidence listed |
| Break-even | Fixed OpEx (GL), variable cost per case | "Insufficient data" |
| First-pass denial rate | Claim submission/denial history | Not computed |
| Vendor cost comparison | `case_devices` unit cost, active SKU prices | Empty when absent |
| SIS endpoints | Source for `ingest-cases`, `export-cases`, `sync-bookings` | External dependency |
| Staging validation | Staging Supabase project plus sanitized/synthetic DB, local Supabase/Docker | Blocked |

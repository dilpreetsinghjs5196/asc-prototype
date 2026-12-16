# SIS Extraction Remediation (Phase 1E)

No SIS source records were read or modified. All tests use synthetic data.

| Area | Finding | Action | Tier |
|---|---|---|---|
| Timezone | Extractor normalized dates with `toISOString().slice(0,10)` (UTC) and used UTC "today" as default case date → evening Eastern cases shift to next day | `normalizeDateISO` and default dates now use facility timezone (`SIS_FACILITY_TIMEZONE`, default `America/New_York` for Naples; `setSisFacilityTimeZone()` exported). `tests/timezoneReporting.test.js` covers EST evening and both 2026 DST transitions (4/4) | L |
| Facility timezone source | `facilities.timezone` column exists | Callers should pass it via `setSisFacilityTimeZone`; not yet wired from the extractor panel | S |
| Edge Functions | Extension posts to `ingest-sis-staging`, `ingest-cases`, `export-cases`, `sync-bookings`; none exist in `supabase/functions/` | Not implemented (cannot verify auth/idempotency of code that is absent). Blocker for Live DOM Bridge integrity | S |
| Batch exposure | `sis_sync_batches` readable/deletable by anon (fail-open policy) [P count visible] | Fixed by migration 176 (undeployed) | I |
| Idempotency | No unique natural key enforced on staging rows in repo-visible code | Recommend unique `(facility_id, source_system, source_case_id)` + upsert in the Edge Function; reuse `sis_sync_batches` as batch ledger | S |
| v6.5 extractor | Field parsing reviewed only for dates | Full field-mapping test pending | S |

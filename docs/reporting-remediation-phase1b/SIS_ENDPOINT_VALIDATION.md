# SIS Endpoint Validation (Phase 1B, Step 8)

| Endpoint | Caller | Implementation | Status |
|---|---|---|---|
| `ingest-sis-staging` | extension `auto-stage.js` | `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/backend/ingest-sis-staging/index.ts` + `backend/staging.sql` | Exists in the extension package; **not** in `supabase/functions` (not deployed from this repo) |
| `sync-bookings` | extension `ledger-cloud.js:340` | none found in repo or sibling folders | **External dependency** |
| `ingest-cases`, `export-cases` | extension engine / contract | none found | **External dependency** |

`supabase/functions` contains only `gemini-proxy`. Nothing was re-implemented ("Do not duplicate an existing working endpoint"). The missing three may be deployed from another source; confirming that needs project access.

## `ingest_sis_staging`: local PGlite, synthetic data
`tests/db/sis_staging.test.js`: **8/8 pass**.

| Control | Result |
|---|---|
| Auth | RPC granted to service_role only; anon and authenticated get `permission denied`. The function requires a Bearer token verified via `/auth/v1/user` |
| Facility authorization | Enabled connector bound to user + facility + display name; wrong user, facility, name, disabled connector or null user are rejected |
| Idempotency / dedupe | PK `(facility_id, batch_id)`; replay leaves 1 row; same id with a different hash raises `idempotency conflict` |
| Validation | schema/status/hash checks, 5 MB cap; the function also enforces a 4.5 MB stream cap, ≤11 records and per-record digest |
| Isolation | `sis_staging` schema closed to anon/authenticated; no canonical case writes |
| Errors | Coarse codes, no internals leaked |

## Gaps
- No audit row per call and no history of rejected attempts.
- No retry hints (409/429).
- Connector authorization does not also check `facility_memberships`.
- The digest is key-order sensitive.
- The Deno Edge Function was not executed locally (no Deno runtime).

No live endpoint was called, and no PHI was sent.

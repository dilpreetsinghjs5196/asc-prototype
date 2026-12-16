# SIS Endpoint Specifications — `ingest-cases`, `export-cases`, `sync-bookings` (Phase 1C, Step 8)

## Findings
- **No source exists** in this repository for any of the three Edge Functions. `supabase/functions/` contains only `gemini-proxy`. The extension backend folder contains only `ingest-sis-staging` (+ `staging.sql`).
- Only caller: Chrome extension `chrome-extension/ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix/ledger-cloud.js` (lines 22, 25, 340). The web app does not call them.
- The extension README (line 51) states these are *inherited legacy contracts*, “not deployed/tested here”, and must not be enabled until facility authorization, idempotency and canonical import rules pass QA.
- Per the brief, no replacement functions were built. The specifications below are derived from the caller and are the acceptance contract for whoever implements or locates the server code.

## Common client behaviour
- Headers: `Content-Type: application/json`, `apikey: <anon key>`, `Authorization: Bearer <user access token>` (refreshed via `/auth/v1/token?grant_type=refresh_token`).
- Client-side guards (not security boundaries): config check; bound facility UUID must equal configured `facility_id` (`unifiedCloudGuard`); `allowPhi` consent required.

## Required server-side controls (all three)
1. `verify_jwt = true`; derive user from the JWT, never from the body.
2. Authorize `facility_id` against `facility_memberships` (active) and role; reject otherwise (403). Do not trust client guards.
3. Use the caller's JWT for DB access (RLS) or, if service role is unavoidable, re-check membership explicitly.
4. Bound payload sizes; validate schemas; reject unknown fields.
5. Audit every call (user, facility, counts, outcome) in `audit_logs`.
6. No anonymous access; CORS restricted to the extension origin.

## 1. `POST /functions/v1/ingest-cases`
Request:
```json
{ "facility_id": "uuid", "source": "daily", "date_label": "YYYY-MM-DD",
  "records": [{ "status": "COMPLETE|FAILED|…", "mrn": "string", "case_id": "string|null", "title": "string",
    "schedule_date": "YYYY-MM-DD", "case_details": {}|null, "invoice": {}|null, "stage": "string|null",
    "error": "string|null", "case_id_status": "string|null", "case_id_reason": "string|null", "invoice_status": "string|null" }] }
```
Response 200: `{ "accepted": int, "review": int, "failed": int, ... }`.
Client invariants: `!ok` → error with `error`; `failed > 0` → error; `accepted + review + failed` **must equal** `records.length` (else client treats ingestion as partially applied).
Server must: be idempotent per (facility, date_label, case_id/source id); stage, not write canonical financial tables; route identity on stable source IDs (not MRN+DOS); never publish partial days as complete.
PHI: contains MRN and invoice data → PHI handling, minimum necessary, encryption in transit, audit.

## 2. `POST /functions/v1/export-cases`
Request: `{ "facility_id": "uuid", "month": "YYYY-MM" }` (client validates regex `^\d{4}-(0[1-9]|1[0-2])$`).
Response 200: `{ "records": [ …same record shape as ingest… ] }`; error: `{ "error": "string" }`.
Server must: call `fn_authorize_export(facility_id, 'json', true)` (migration 178) and require `phi_allowed`; log via `fn_log_export_audit_event`; restrict to the facility; cap row count / paginate.

## 3. `POST /functions/v1/sync-bookings`
Request:
```json
{ "facility_id": "uuid", "range_start": "YYYY-MM-DD", "range_end": "YYYY-MM-DD", "days": ["YYYY-MM-DD"],
  "entries": [{ "schedule_date": "YYYY-MM-DD", "source_appointment_id": "string|null", "...": "tile fields" }],
  "failures": [{ "date": "YYYY-MM-DD", "reason": "string" }] }
```
Response 200: `{ "ok": true, "stored_appointments": int, "observed_days": int, "scan_id": "string" }`.
Client invariants: `ok === true`, `stored_appointments === entries.length`, `observed_days === days.length`; otherwise scan not marked complete.
Server must: treat dates in `failures` (incl. `DATE_NOT_VERIFIED`) as **unknown**, not “no bookings”; use `source_appointment_id` as identity (entries without it are ambiguous; never key on tile position/title); store a scan record per call.

## Recommendation
Prefer the reviewed `ingest-sis-staging` path (hash-verified, idempotent, service-role-only RPC, no canonical writes) and retire the three legacy routes, or implement them to this spec behind a feature flag in staging first.

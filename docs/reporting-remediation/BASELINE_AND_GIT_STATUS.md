# Baseline and Git Status

Evidence tier legend used across all remediation docs:
**[S]** static inspection · **[L]** local runtime (node/vite) · **[I]** integration (real PostgreSQL via PGlite with full migration chain) · **[P]** production read-only probe (anon key, HEAD/limit=0, no rows read).

## Repository
| Item | Value |
|---|---|
| Starting branch | `feat/live-rcm-prepayment-and-realtime-agents` |
| Starting commit | `a2cd136d1cb3e35229d19c9fb8b7077c5e63704c` |
| Remediation branch | `fix/reporting-remediation-phase1` (local only, **not pushed**) |
| Pre-existing uncommitted work | 11 modified components + `liveCaseLogAnalyticsService.js`, untracked `docs/reporting-audit/` — preserved and carried onto the branch, nothing reset or discarded |
| Node | v24.11.1 |
| Tooling present | npm, git. **Absent:** psql, docker, supabase CLI → local Postgres provided by `@electric-sql/pglite` (devDependency added) |
| Migrations | 348 files in `supabase/migrations` (up to 175, with `_down` pairs); new: 176 + 176_down |

## Architecture (verified) [S]
React 19 + Vite SPA; Supabase (PostgREST + RLS) as the only backend; report math is client-side (`src/services/liveCaseLogAnalyticsService.js`, ~6k lines, and `src/App.jsx`). One Edge Function in repo (`supabase/functions/gemini-proxy`). Chrome extension (`chrome-extension/`) posts to Edge Functions `ingest-sis-staging`, `ingest-cases`, `export-cases`, `sync-bookings` that **do not exist in the repo**.

## Deployed schema comparison [P]
Read-only anon HEAD probes against the configured Supabase project (no rows returned, key never printed):
- `surgeries`, `patients`, all `vw_*` reachable but anon sees 0 rows (RLS active).
- `audit_logs`, `surgery_procedures`, `payers` → 401 for anon.
- `import_pipeline_batches`, `management_pnl_statements` → **404 (migrations not deployed)**.
- 175 of 183 views exist in prod; 8 views → 404 (see DATABASE_REPORTING_VIEW_MAPPING.md).
- `sis_sync_batches` returned `content-range */3` to **anon** → production exposure of batch metadata (fixed by 176, not deployed).
- Migration 174 columns (`insurance_paid`, `billed_amount`, `claim_status`) present; 175 (`patient_prepayment`) not verified.
- Full catalog (pg_policies / pg_proc) could not be read: no service-role or DB credentials were used (authorized read-only scope only).

## Baseline tests and build [L]
| Run | Tests | Pass | Fail |
|---|---|---|---|
| Baseline (before any change) | 2912 | 2885 | 27 |
| After Phase 1 | 2964 | 2937 | 27 |

Baseline failures are recorded separately in TEST_EXECUTION_RESULTS.md. `npm run build` passed at baseline and after (chunk-size warning only).

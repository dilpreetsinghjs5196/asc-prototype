# Migration DBA Review — 033, 123, 177 (Phase 1C, Step 5)

> **Important:** It has **not** been independently verified whether 033 or 123 were applied in production. The 123 header note saying “never applied” came from a PostgREST 404 probe in Phase 1B and is **not proof**. The local OpenAPI/deployed snapshots in the scratchpad are empty. The DBA must run the queries in §4 before approving.

## 1. Migration 033 (`033_consolidated_implant_phases_54_to_57.sql`)
| | |
|---|---|
| Original SHA-256 (a2cd136) | `9545da7990587cec384ef181d9427c9cbf6af3942d1b3edc196bae1e09445996` |
| Current SHA-256 | `98f7e57c2e3347999848e32b6436d37ad6165a3f208c6ac3c3b11bf5959a67d4` |
| Git history | 790914f, 0d315ef |
| Change | Reconciliation note + `DROP POLICY IF EXISTS` before each of 29 `CREATE POLICY` |
| Reason | Re-running on a database where the policies exist failed with “policy already exists”, blocking fresh chain replays |
| Existing DBs | If 033 is recorded as applied, the CLI will not re-run it; no effect. Checksum differs from history (see §3). |
| Fresh installs | Runs cleanly; same end state |

## 2. Migration 123 (`123_import_validation_pipeline.sql`)
| | |
|---|---|
| Original SHA-256 (a2cd136) | `60755ea9656bbeae24ef102940a5511501238d253b74174d827cacda41cab687` |
| Phase 1B SHA-256 | `08acbb6078841f76a412dbc4e201c3df52371ebb52d2b2e454a08b573aa766c5` |
| Current (1C) SHA-256 | `2969201f273efbac3158c2022d75c5159ecac011927e534e64f010af2a71dbb5` |
| Git history | fef26b9 |
| Changes | (1B) `status VARCHAR(24)` → `VARCHAR(32)` because the seed inserts a 25+-char status; (1C) **reconciliation guard**: a `DO` block before the seed `INSERT` widens `import_pipeline_batches.status` to 32 if narrower |
| Why the guard | 123 has no `BEGIN/COMMIT`. Run non-transactionally, the original leaves a **partial state** (all objects at VARCHAR(24), only the seed failed). A retry skips the corrected `CREATE TABLE IF NOT EXISTS`, so the fix alone would not help; the guard repairs it. |
| Existing DBs (applied OK) | Impossible with original seed unless seed data differed; if recorded applied, no re-run |
| Existing DBs (partial) | Retry of current 123 succeeds; 177 then no-ops |
| Fresh installs | Created at 32 directly |

## 3. Migration 177 (`177_import_pipeline_status_width.sql`)
`DO` block: widens `status` to VARCHAR(32) only when `character_maximum_length < 32`; no-op otherwise. Handles: table absent (skip), 24 (widen), 32 (no-op). Tested in `tests/db/migration_compat.test.js` (6/6), including the partial-state path.

SHA-256: `9422fcfc123450e1369718503ee215caa324901d975e0dc45cabaa2a31d98329`.

## 4. History implications and required DBA checks
Editing applied migrations changes their checksum. The Supabase CLI records versions (not checksums) in `supabase_migrations.schema_migrations`, so an applied file will not re-run; drift only matters for tools that verify content.

Run read-only in each target environment:
```sql
SELECT version, name FROM supabase_migrations.schema_migrations
 WHERE version IN ('033','123','176','177','178','179') ORDER BY 1;
SELECT character_maximum_length FROM information_schema.columns
 WHERE table_schema='public' AND table_name='import_pipeline_batches' AND column_name='status';
SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename LIKE '%implant%';
SELECT count(*) FROM public.import_pipeline_batches;  -- seed present?
```
Decision table:
| Recorded 123? | status width | Action |
|---|---|---|
| no | table absent | apply 123 (current) then 177 |
| no | 24 (partial) | apply 123 (current; guard repairs) then 177 |
| yes | 24 | apply 177 |
| yes | 32 | 177 no-op |

## 5. Approval procedure
1. DBA runs §4 queries in staging and production (read-only), records output.
2. DBA reviews the diffs: `git diff a2cd136 -- supabase/migrations/033_* supabase/migrations/123_*`.
3. Apply to staging, run `npm run test:db` equivalents against staging, record.
4. Sign-off by DBA + system owner before production.

## 6. Supabase CLI compatibility note
`supabase/migrations` contains `_down.sql` files and two files with version prefix `002_`. The CLI would treat down files as migrations and rejects duplicate versions. Use `scripts/test-backend/stage-cli-workdir.mjs` (stages a CLI-compatible copy with unique versions in proven order) for local/staging; a permanent repo restructure is a separate decision.

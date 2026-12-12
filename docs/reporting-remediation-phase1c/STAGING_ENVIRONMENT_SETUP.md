# Test Backend / Staging Environment Setup (Phase 1C, Step 6)

## Status
| Item | State |
|---|---|
| Config, scripts, env template, synthetic seed | **Done** (committed-ready, see below) |
| Synthetic seed validated against the full migration chain | **Done** — real PostgreSQL 16 (PGlite) |
| CLI-staged chain validated | **Done** — 181 staged migrations + seed apply with 0 failures |
| Local Supabase Docker stack running | **Blocked** — Docker and Supabase CLI are not installed on this machine |
| Staging Supabase project | **Blocked** — needs a project + credentials from the owner |

## Files
| File | Purpose |
|---|---|
| `supabase/config.toml` | Local stack config (API 54321, DB 54322, Studio 54323, Inbucket 54324), signup disabled, edge runtime on, `verify_jwt=true` for functions |
| `scripts/test-backend/generate-synthetic-seed.mjs` | Deterministic synthetic seed → `supabase/seed/synthetic_seed.sql` |
| `scripts/test-backend/stage-cli-workdir.mjs` | Builds `.supabase-test/` (git-ignored): `schema_setup.sql` + legacy-column parity bootstrap + all up-migrations with unique versions in harness order, seed, `gemini-proxy` + `ingest-sis-staging` functions |
| `scripts/test-backend/setup-local.sh` / `.ps1` | Preflight (Docker present/running; refuses non-local URL) → seed → stage → `supabase start` → `db reset` → local-only passwords → writes `.env.test.local` |
| `.env.test.example` | Template; demo auth off, PHI/SQL export off, `ASC_TEST_BACKEND_DATA=synthetic` |
| `tests/db/synthetic_seed.test.js` | Proves volume, tenants, roles, isolation, view-vs-engine at 2,600 cases |
| `tests/db/workflow_integration.test.js` | DB-level workflow tests on the seed |

## Synthetic dataset (no real data)
- 1 org, **2 facilities**: Synthetic Eastern ASC (`America/New_York`), Synthetic Desert ASC (`America/Phoenix`, no DST).
- **7 users / roles**: super admin, facility A admin, biller, viewer; facility B admin, biller; outsider (no membership). Emails `*@synthetic.test`.
- 6 surgeons + 4 payers per facility (fictional).
- **2,600 cases** (deterministic PRNG): paid, partial, denied, prepaid, missing financial data, unpaid; cancelled + `cancelled_at`; future scheduled; DST days (2026-03-08, 2026-11-01); 70% with actual durations. No names, MRNs or DOBs.
- Load time in PGlite ≈ 20–30 s.
- Local-only password `LocalSynthetic-ChangeMe-2026` is applied **only** by the local setup script to the `@synthetic.test` users; never used on shared infrastructure.

## Isolation guarantees
- Setup scripts refuse to run when `.env.test.local` points to a non-localhost URL.
- `.env.test.local`, `.supabase-test/` are git-ignored; `.env.test.example` is explicitly un-ignored.
- Seed header: “SYNTHETIC TEST DATA ONLY … Never load into production.”

## Requirements to finish (external)
**Option A — local Docker (recommended, free):**
1. Install Docker Desktop (Windows: WSL2 backend) and start it.
2. Install Supabase CLI (`scoop install supabase`) or rely on `npx supabase@latest`.
3. Run `powershell -File scripts/test-backend/setup-local.ps1`.
4. `npx vite --mode test` and sign in as `admin.a@synthetic.test`.

**Option B — dedicated staging project:** owner creates a separate Supabase project (no production data), provides project ref + DB URL via a secrets manager, approves linking. Then follow `PRODUCTION_DEPLOYMENT_READINESS.md` §Staging plan.

## Known schema caveat (VF-DB-01)
Production has legacy columns created via dashboard that no migration creates (e.g. `surgeries.operating_room_name`, `surgeons.name`). The staging chain includes `tests/db/prod_parity_bootstrap.sql` so 002/015/041/050 run on a fresh DB. A real baseline migration capturing these columns is recommended before any fresh production-like install.

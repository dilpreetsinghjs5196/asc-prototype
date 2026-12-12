# Production Deployment Readiness (Phase 1C, Step 9)

> **Verdict: NOT READY for production.** No production deployment is authorized. Local verification is complete; staging verification has not started.

## Gate status
| Gate | Status |
|---|---|
| Unit suite | 3,053/3,053 pass |
| DB suite (real PostgreSQL via PGlite, full chain) | 78/78 pass |
| Build | pass |
| Security matrix (anon, cross-tenant, RPC, export, audit, views, service role, rollback) | pass locally |
| Synthetic volume test (2,600 cases, 2 facilities) | pass locally |
| Staging backend | **not provisioned** |
| Browser E2E on backend | **not run** |
| Production migration history verified (033/123) | **not done** — DBA queries required |
| WF-1C-01 product decision | **open** |
| Emergency containment approval | **pending owner decision** (only if exposure confirmed) |
| SIS legacy endpoints | **no source**; keep disabled |

## Staging deployment plan
1. **History inspection** — run `MIGRATION_DBA_REVIEW.md` §4 queries on production (read-only) and record. Identify last applied version.
2. **Schema install** — create a separate staging project; restore schema only (no data) from production, *or* build from `.supabase-test` staged chain (includes parity bootstrap). Compare `pg_dump --schema-only` diff against production.
3. **Migration order** — 176 → 177 → 178 → 179 (each in its own transaction, in that order); 123 per decision table first if needed. Record each in `schema_migrations`.
4. **Environment config** — `VITE_SUPABASE_URL/ANON_KEY` for staging only; `VITE_ENABLE_DEMO_AUTH=false`; PHI/SQL exports off; secrets in the host's secret store; Edge Function secrets via `supabase secrets set`.
5. **Membership validation** — every staging user has exactly the intended `facility_memberships` role; query for users with no membership and for admins across facilities.
6. **Synthetic data** — load `supabase/seed/synthetic_seed.sql` (never production data).
7. **Security tests** — run the security matrix queries against staging via `psql` as anon/authenticated/service_role; anon REST probes on all tables return empty/401.
8. **Browser tests** — 10 workflows + edge cases for each role; full route sweep; targets 0/0/0/0.
9. **Reconciliation** — surgeon view vs engine per facility; payer totals vs engine; record deltas (target 0, rounding ≤ $1).
10. **Performance** — view timings at 2,600+ cases (EXPLAIN ANALYZE `v_surgeon_performance_summary`); RLS helper function cost; target p95 < 1 s for dashboard queries.
11. **Recovery / rollback** — PITR enabled; rehearse 179 down, 178 down, 176 down on staging; confirm 176 down keeps hardened policies on fail-open tables and does not re-open anon access.
12. **Sign-off** — DBA, security, product owner; then a separate, explicitly approved production change window.

## Production change (future, separately approved)
Backup → maintenance notice → apply migrations in order → run verification queries → smoke test → monitor auth/RLS errors for 24 h → rollback criteria: any cross-tenant read, login failure, or export failure.

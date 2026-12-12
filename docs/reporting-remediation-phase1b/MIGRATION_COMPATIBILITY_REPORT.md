# Migration Compatibility Report (Phase 1B, Step 2)

All results come from **local PGlite 0.6.3** (real PostgreSQL engine) running the Supabase role shim in `tests/db/pgHarness.mjs`. None of this was verified against staging or production.

## Defects found in the original chain
| Migration | Original failure | Root cause |
|---|---|---|
| 033_consolidated_implant_phases_54_to_57.sql | `policy "..." already exists` (29 policies) | Re-creates policies already created by 029–032 without a drop-if-exists guard |
| 123_import_validation_pipeline.sql | `value too long for type character varying(24)` | Seeds status `COMPLETED_WITH_EXCEPTIONS` (25 chars) into `import_pipeline_batches.status VARCHAR(24)` |

`tests/db/migration_compat.test.js` reproduces both failures from the committed originals (`git show 3b29c71:<file>`).

## Remediation strategy
History is **not** silently rewritten. Two mechanisms are used:

1. **Bootstrap corrections (in place, behaviour-neutral, approval required).**
   - **033.** Adds a reconciliation header and a drop-if-exists guard before each of the 29 policy creations. All 29 policy bodies are identical to 029–032, so the resulting policy set is unchanged. An environment where 033 already ran is unaffected.
   - **123.** Widens the column to `VARCHAR(32)`. Production returns 404 for `import_pipeline_batches`, which means 123 never applied there, so no deployed history changes.
   - **Approval.** Both edits are flagged as a *migration reconciliation* needing DBA/owner approval before merge.
2. **Additive migration `177_import_pipeline_status_width.sql`.** This is an idempotent block that widens `status` to 32 only if the table exists with a width under 32. Its down migration is a documented no-op, because narrowing would truncate data.

Additive migration **178_export_authorization.sql** adds `fn_authorize_export` (Step 4). Its down migration removes the function.

## Verification (local)
| Scenario | Result |
|---|---|
| Fresh install, full chain 001→178 | 0 failures |
| 033/123/176/177 applied; width 32; seeded `COMPLETED_WITH_EXCEPTIONS` row present | pass |
| Upgrade from deployed-like state (033/123/176/177 skipped), then apply reconciled files | pass, width 32, 0 legacy `current_facility_id` policies |
| Idempotency: re-run reconciled 033 and 177 | pass |
| 177 widens VARCHAR(24); 177 down is a no-op | pass |
| 176 compatibility: RLS isolation, anon denial, export audit RPC | pass |
| 178: member / outsider / cross-tenant / anon / PHI-role matrix | pass |
| App build | `vite build` pass |

## Not verified
- Real Supabase staging or production (no credentials; production deployment not authorized).

# Migration Integrity Report

## Migration 176: what changed after its first local commit
First committed in `3b29c71`, then amended in `4e96ca9` (Phase 1C).

**Forward (`176_reporting_security_tenant_hardening.sql`), +6 lines:** `DROP POLICY IF EXISTS` for `rls176_pci_*`, `rls176_pcp_*` and `rls176_pcs_*` (preference card items, procedures and substitutions) before they are created. Impact: re-applying after a rollback is idempotent. No change in behaviour on a first apply.

**Rollback (`…_down.sql`), +56 / −20:** previously the rollback restored **every** backed-up pre-176 policy, which re-opened the anonymous-access exposure. Now any table whose pre-176 policies include (a) fail-open predicates (`current_setting(...) IS NULL`, `auth.uid() IS NULL`, `auth.role() IS NULL`), (b) unconditional writes (`USING/WITH CHECK true`), or (c) unconditional anon/PUBLIC reads **keeps its hardened rls176 policies**. Every other table gets its original policies back. Skipped policies stay in `security_policy_backup_176` for review.

## Deployment status of 176
- No remote branch contains `3b29c71` or later (`git branch -r --contains` is empty). The branch has never been pushed, so no CI/CD path could have applied it.
- **Decision:** treat 176 as undeployed. Keep the corrected local version; no repair migration is needed.
- **Residual risk:** a manual `psql` / dashboard apply cannot be ruled out from the repo. Before release, check `supabase_migrations.schema_migrations` on each target for version 176. If it is present, ship the rollback fix as an additive migration (181) instead of editing 176.

## Final checksums (SHA-256)
| File | SHA-256 |
|---|---|
| 176_reporting_security_tenant_hardening.sql | `ed7383d7e97d316b2ee1cdbd31c62a23436df4728e855ee7faf415ded4fa92a7` |
| 176_reporting_security_tenant_hardening_down.sql | `0f66d557da86cc014c0a230c17ec7c6a303e6ad9b9abb50b63d4b9b18177ef9d` |
| 180_case_payment_posting.sql | `c0c32f48e9cdaca6e8a7024046e70304fedd5d40d244a491c137f1bf34dec4e5` |
| 180_case_payment_posting_down.sql | `d2332462dad0d52342e823ee3d6349dd841d3599a93025946df2cec8e349cdcd` |

## Verification matrix (PGlite, real PostgreSQL)
| Check | Covered by | Result |
|---|---|---|
| Fresh install 000–180 | all DB suites | pass |
| Upgrade (pre-176 schema with data, then 176–180) | `migration_integrity_1d.test.js` | pass |
| Re-application (176 and 180 applied twice) | `migration_integrity_1d`, payment test 19 | pass |
| Secure rollback: 176 down does not re-open anon access | `migration_integrity_1d`, `emergency_containment.test.js` | pass |
| Secure rollback: 180 down keeps ledger data and server-only writes | payment test 19 | pass |
| Existing role permissions | `security_matrix.test.js`, `rls_isolation.test.js` | pass |
| Payment authorization | `payment_posting.test.js` | pass |

Not verified: the hosted Supabase platform (auth schema, extensions, dashboard-created objects). This needs staging.

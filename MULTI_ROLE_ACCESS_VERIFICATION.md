# Multi-Role Access Verification

> Covers all 9 target roles mapped across [src/lib/rbacService.js](src/lib/rbacService.js), [src/data/navigationConfig.js](src/data/navigationConfig.js), [src/utils/roleExperience.js](src/utils/roleExperience.js), and database RLS policies under `supabase/migrations/`.

## 1. Roles Audited
| Role | Navigation Access | Backend / RLS Enforcement Status |
|---|---|---|
| `super_admin` (Platform Admin) | All 8 areas + restricted `platform_administration` | RLS + Edge Function membership checks (`tests/db/security_matrix.test.js`, `tests/db/rls_isolation.test.js`) |
| `org_admin` (Organization Admin) | 8 customer business areas | Org membership policy (`migration 193`, `tests/db/org_membership_policy_193.test.js`) |
| `facility_admin` (Facility Admin) | Operational, Financial, RCM, Contracts, Reports, Data & Settings | Facility-scoped `facility_memberships.is_active = true` |
| `cfo` | Executive, Financial Intelligence, Billing, Contracts, Reports | Server-side `fn_authorize_report` (`migration 181`) + RLS |
| `scheduler` | Surgical Operations, limited Surgeons/Workforce | Restricted from financial/admin write routes |
| `biller` / `billing_rcm` | Billing & Collections, Contracts, RCM Reports | Restricted from platform admin & unrelated tenant data |
| `clinical_manager` | Surgical Operations, Surgeons & Workforce, Quality | Facility-scoped RLS |
| `surgeon` | Authorized individual portal & schedule views | Surgeon-scoped view (`migration 179`, `tests/db/surgeon_view_179.test.js`) |
| `viewer` / `read_only` | Read-only dashboards & approved non-PHI reports | Write actions blocked server-side |

## 2. Backend Authorization Fixes Verified in Phase 2
1. **`gemini-proxy`:** Removed silent default fallback to Naples UUID; missing `facilityId` now returns HTTP `400`, and non-members receive HTTP `403`.
2. **`send-assistant-email`:** Fixed broken column reference (`status = 'active'` → **`is_active = true`**) against `public.facility_memberships`.
3. **Production Fallback Login:** `ENV.enableDemoAuth` blocks hardcoded fallback login in production; recommended follow-up wraps blocks in `import.meta.env.DEV` so literals are tree-shaken out of `dist/`.

## 3. Honest Verification Gap
- **Automated DB/PGlite RLS tests:** Verified locally via `tests/db/*.test.js` (results in `COMPLETE_REGRESSION_TEST_REPORT.md`).
- **Live multi-account browser penetration tests against staging Supabase Auth:** **NOT yet executed** (requires authorized synthetic test accounts for each of the 9 roles across two separate staging facilities).

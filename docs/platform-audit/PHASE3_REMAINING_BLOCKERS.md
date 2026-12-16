# Phase 3 — Remaining Blockers & Production Readiness

**Audit Baseline:** Commit `90b7589`

---

## 1. Software & Architectural Blockers (Resolved / Resolvable in Stage C)
1. **36 Unmapped `App.jsx` Routes:** Map all remaining routes into the 15 consolidated workspaces or `TAB_ALIASES` so no route is orphaned.
2. **Cross-Tab Shared Filter Context:** Implement a shared `WorkspaceFilterContext` in Stage C so switching tabs or drilling down preserves facility, date range, surgeon, payer, and OR selections.
3. **38 Services with `SEED_*` Fallback Defaults:** Gate synthetic fallbacks strictly behind test/preview flags (`VITE_ALLOW_SYNTHETIC_PREVIEW === 'true'`) and render explicit empty states in production mode when live data is absent.

## 2. Infrastructure & External Data Blockers (Require Operator / Customer Action)
1. **Hosted Non-Production Staging Supabase:** `.env.development.local` points to offline `http://127.0.0.1:54321` (no Docker), and `.env` / `.env.local` / `.env.staging.local` point to production `isutllqthmakvwgduaos` (intentionally blocked in local dev/staging by `src/lib/env.js`). A dedicated non-production hosted Supabase project is required for live staging verification.
2. **External Feed Credentials & Customer Financial Inputs:**
   - Live EDI 835 electronic remittance & CARC/RARC denial feeds
   - Approved facility GL expenses, depreciation/amortization, bank balances, and payer contract fee schedules in `financial_inputs`
   - Implant vendor SKU pricing & actual OR turnover/surgery timestamps from SIS/HST.
3. **Production Security Release:** Separate security containment release remains pending operator authorization.

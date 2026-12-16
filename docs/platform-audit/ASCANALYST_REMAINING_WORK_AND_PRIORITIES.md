# ASCANALYST — Remaining Work & Prioritized Roadmap

## P0 — Security & Staging Gates (Operator Action Required)
1. Designate a non-production hosted Supabase project in `.env.staging.local` and apply `.supabase-test/supabase/migrations/` (`193` forward SQL files) + `seed.sql` (`2,600` synthetic cases).
2. Execute `verify-hosted-staging.mjs .env.staging.local` and live browser QA against `npx vite --mode staging`.
3. Execute [PRODUCTION_SECURITY_CONTAINMENT_RELEASE.md](file:///d:/asc-prototype%20(2)/asc-prototype/docs/reporting-phase6/PRODUCTION_SECURITY_CONTAINMENT_RELEASE.md) on production after backup/PITR verification.

## P1 — UX & Navigation Consolidation (Awaiting User Approval of Phase 1 Audit)
1. Restructure the **159** flat sidebar items into the **11** business-oriented collapsible groups (`ASCANALYST_SIDEBAR_RESTRUCTURING_PLAN.md`) with role-based visibility and backward-compatible `activeTab` aliases.
2. Fix `src/utils/sidebarMenuSearchUtils.js:8` group detection and add breadcrumb navigation.
3. Remove the 3 full duplicates (`ai_agent`, `dq_financial_completeness`, `reports` stub) and consolidate the 26 partial duplicates into tabbed sub-views.
4. Remove `MOCK_SUPPLY_BREAKDOWN` fallback (`App.jsx:1632`) and update `SEED_SCENARIOS` static seed percentages (`scenarioModelingService.js`) to `540`m.
5. Wire `ASCANALYST_METRIC_DEFINITION_REGISTRY.json` (`280` metrics) into `TermTooltip.jsx` for universal hover/keyboard/mobile definitions.

## P2 — External Data Feeds (Customer / Integration Dependent)
1. Approved Continuum inputs (`OPEX_MONTHLY`, `BUDGET_MONTHLY`, `CASH_BANK_BALANCE`, `DEBT_SCHEDULE`, `PROFORMA_ASSUMPTIONS`, `or_block_schedule`).
2. External EDI 835, payer fee schedules, vendor AP/UDI, QAPI incident logs, and cross-facility enterprise acceptance (`consolidated_reporting_enabled`).

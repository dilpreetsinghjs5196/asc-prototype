# Phase 4 Remaining Blockers

1. **Hosted Supabase Staging Migrations (`173`–`194`):** Ready in `supabase/migrations/`; awaiting explicit operator target confirmation & approval before running against hosted staging or production (`192`–`194` require `191` prerequisite and `public.facilities.timezone` audit).
2. **`origin/main` Scheduler Turnover Commits:** Two commits on `origin/main` (`38c7c76`, `66dbf1e` for `0m` turnover input) are not yet merged into `feat/phase4-enterprise-ux-redesign` / `audit/platform-ux-optimization`.
3. **Timestamp-Dependent Metrics (`FCOTS` & Swimlanes):** Live `First-Case On-Time Starts` and horizontal OR Gantt swimlanes require consistent `actual_start_time` / `scheduled_start_time` capture from SIS/HST feeds.
4. **Full Regression Suite Alignment:** Updated `tests/navigation-and-registry.test.js`, `tests/phase3-workspace-consolidation.test.js`, and `tests/sis-integration.test.js` (`25/25` passing); full `npm test` run should be re-verified after all doc/code updates if merging to `main`.

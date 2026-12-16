# Changed Files and Migrations

Branch `fix/reporting-remediation-phase1` (local, not committed, not pushed). Files marked † already had uncommitted developer changes at baseline; those changes were preserved.

## New
| File | Purpose |
|---|---|
| `supabase/migrations/176_reporting_security_tenant_hardening.sql` | RLS/definer/view/audit hardening (additive) |
| `supabase/migrations/176_reporting_security_tenant_hardening_down.sql` | Rollback |
| `src/utils/financialMetricEngine.js` | Canonical financial engine |
| `tests/financialMetricEngine.test.js` | 27 engine tests |
| `tests/timezoneReporting.test.js` | TZ/DST tests |
| `tests/db/pgHarness.mjs` | PGlite harness + Supabase role shim |
| `tests/db/prod_parity_bootstrap.sql` | TEST-ONLY legacy columns (VF-DB-01) |
| `tests/db/rls_isolation.test.js` | 17 multi-tenant tests |
| `tests/db/pagination_reconciliation.test.js` | 2,500-row paging/reconciliation |
| `docs/reporting-remediation/*` | 15 deliverables |

## Modified (diff stat)
```
 package-lock.json                                  |  44 ++--
 package.json                                       |   2 +
 src/App.jsx                                        |  32 +--
 src/components/BoardPackageReportView.jsx          |   2 +-
 src/components/BookingAccuracyView.jsx             |   8 +-
 src/components/CommandCenter.jsx                   |   6 +
 src/components/CptEconomicsReportView.jsx          |   2 +-
 src/components/DailyAdminBriefView.jsx             |   2 +-
 src/components/DenialArReportView.jsx              |   2 +-
 src/components/ImportValidationView.jsx            |  10 +-
 src/components/ManagementPnlView.jsx               |  11 +-
 src/components/MissingChargeDetectionView.jsx      |   2 +-
 src/components/MonthlyCfoReportView.jsx            |   2 +-
 src/components/OrBlockReportView.jsx               |   2 +-
 src/components/PayerScorecardReportView.jsx        |  24 +-
 src/components/PayerUnderpaymentPatternsView.jsx   |  19 +-
 src/components/ReconciliationEngineView.jsx        |  42 ++--
 src/components/RecoverableRevenueWorkqueueView.jsx |  16 +-
 src/components/RecoveryEvidenceTimelineView.jsx    |  21 +-
 src/components/RoiValueReportView.jsx              |   2 +-
 src/components/ScenarioModelingView.jsx            |  16 +-
 src/components/SurgeonScorecardReportView.jsx      |   6 +-
 src/components/UnderpaymentDetectionView.jsx       |   4 +-
 src/components/WeeklyRevenueLeakageReportView.jsx  |   2 +-
 src/lib/geminiLive.js                              |   4 +-
 src/lib/preferenceCardService.js                   |   4 +-
 src/lib/rbacService.js                             |  12 +-
 src/lib/supabase.js                                |  63 +++--
 src/services/liveCaseLogAnalyticsService.js        | 256 +++++++++++++++------
 src/services/roiValueReportService.js              |   5 +-
 src/services/sisChromeExtractorService.js          |  12 +-
 src/utils/executiveKpiBreakdowns.js                |   8 +-
 src/utils/sqlExporter.js                           |  37 ++-
 tests/live-case-log-analytics.test.js              |   5 +-
 tests/security-hipaa-audit.test.js                 |   2 +-
 35 files changed, 463 insertions(+), 224 deletions(-)
```

## Migrations
| Migration | Type | Deployed? | Reversible |
|---|---|---|---|
| 176_reporting_security_tenant_hardening | Additive (policies replaced with backup, grants revoked, function wrappers) | **No** | Yes (`_down`), except anon re-grant and security_invoker by design |

No historical migration was edited.

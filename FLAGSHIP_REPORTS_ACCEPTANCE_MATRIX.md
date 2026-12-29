# Flagship Reports Acceptance Matrix (15 Priority Reports)

> Verified against `src/reporting/registry/reportRegistry.js` (`188` total registered reports), `src/reporting/providers/*`, `src/reporting/export/*`, and `src/components/ReportCenterView.jsx` (**8 Flagship Quick-Launch Grid** + full searchable library).

## Status of the 15 Priority Management Reports
| # | Report Name | Engine / Registry | Export Formats | Missing-Data / Integrity Notes | Acceptance Status |
|---:|---|---|---|---|---|
| 1 | **Daily Administrator Brief** | `dailyAdminBriefService.js` / `PR-01` | Preview / PDF / XLSX / CSV / Print | Uses live case logs; excludes future unbilled noise | Locally Validated (`tests/reporting/`) |
| 2 | **Monthly Executive Overview** | `executiveAndCases.js` / `PR-02` | Preview / PDF / XLSX / CSV / Print | Reconciles MTD counts & revenue basis | Locally Validated |
| 3 | **Monthly Profit and Loss** | `managementPnlService.js` / `finance.js` | Preview / PDF / XLSX / CSV / Print | Requires configured monthly OpEx inputs (`financial_inputs`) | Conditional on OpEx inputs |
| 4 | **OR Utilization** | `performance.js` / `PR-17` | Preview / PDF / XLSX / CSV / Print | Distinguishes `395m` occupied-based vs `420m` surgical-only unused | Locally Validated |
| 5 | **Surgeon Block Utilization** | `performance.js` / `orBlockReportService.js` | Preview / PDF / XLSX / CSV / Print | Non-block surgeons show `N/A` (not `0%`) | Locally Validated |
| 6 | **Unused OR Capacity** | `recoverableCapacityService.js` | Preview / PDF / XLSX / CSV / Print | Separates recorded vs 25m estimated turnover | Locally Validated |
| 7 | **Surgeon Financial Scorecard** | `surgeonScorecardReportService.js` / `PR-13` | Preview / PDF / XLSX / CSV / Print | Zero-PHI mode strips patient columns | Locally Validated |
| 8 | **Procedure Profitability** | `cptEconomicsReportService.js` | Preview / PDF / XLSX / CSV / Print | Requires direct supply/implant costs per case | Conditional on cost completeness |
| 9 | **Insurance Performance** | `payerScorecardReportService.js` / `PR-14` | Preview / PDF / XLSX / CSV / Print | Uses contracted vs actual paid variance | Locally Validated |
| 10 | **Revenue Leakage** | `weeklyLeakageReportService.js` / `PR-10` | Preview / PDF / XLSX / CSV / Print | Excludes future scheduled cases from unbilled leakage | Locally Validated |
| 11 | **Denials and Accounts Receivable** | `denialArReportService.js` / `arAndClaims.js` | Preview / PDF / XLSX / CSV / Print | Requires live ERA 835 / claim status feeds | Partial (live feed required) |
| 12 | **Implant and Supply Cost Analysis** | `vendorCostComparisonService.js` | Preview / PDF / XLSX / CSV / Print | Requires vendor invoice / preference card data | Partial (invoice feed required) |
| 13 | **Cash Flow Forecast** | `cashForecastService.js` | Preview / PDF / XLSX / CSV / Print | Clearly labeled **`Forecast`**, not actual bank balance | Conditional on opening cash |
| 14 | **Five-Year Financial Model** | `proForma.js` / `PR-24` | Preview / PDF / XLSX / CSV / Print | Scenario assumptions explicit (`Forecast` basis) | Locally Validated |
| 15 | **Quarterly Board Report** | `boardPackageReportService.js` / `PR-22` | Preview / PDF / XLSX / CSV / Print | **Review `boardReportingService.js:109` static Naples narrative** | Locally Validated (narrative review pending) |

## Overall Registry Health
- **188** registered reports: `113 AVAILABLE`, `45 PARTIALLY_AVAILABLE`, `28 REQUIRES_ADDITIONAL_DATA`, `2 UNDER_DEVELOPMENT`.
- Server-side authorization enforced via `fn_authorize_report` (`migration 181`, tested in `tests/db/report_center_181.test.js`).
- **Pending Staging Check:** Verify real downloaded PDF/XLSX visual formatting and Print popup under `public/.htaccess` CSP on live Hostinger staging.

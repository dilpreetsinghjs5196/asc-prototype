# Financial & Operational Data Integrity Verification

## 1. Integration Simulation Audit (`src/services/*IntegrationService.js`)
Automated count of simulation/mock/placeholder markers across all 6 integration services:
| Service | Simulation Markers | Status Tokens | Production Honesty Status |
|---|---:|---:|---|
| `accountingIntegrationService.js` | `29` (remaining comments/docs/helpers) | `7` | **REMEDIATED (Phase 1)** — Removed hardcoded `CONNECTED`/`HEALTHY`, Naples fallback, fake `$42,800.00` journal posting, and self-reconciling deposit; returns honest HTTP `503` / `DISCONNECTED` / `AWAITING_BANK_FEED` |
| `clearinghouseIntegrationService.js` | `19` | `2` | **NEEDS REMEDIATION / CREDENTIALS** — Live 837/835 clearinghouse API credentials unavailable |
| `hstIntegrationService.js` | `2` | `2` | **UNVERIFIED** — No live HST sandbox/API credentials |
| `inventoryIntegrationService.js` | `1` | `2` | **UNVERIFIED** — No live vendor EDI/API credentials |
| `payrollIntegrationService.js` | `1` | `2` | **UNVERIFIED** — No live payroll feed |
| `sisIntegrationService.js` | `2` | `3` | **LIVE VIA CHROME EXTRACTOR** — Manual/extension ingestion works; direct SIS REST API remains unavailable |

## 2. Classification & Precision Safeguards
- **2-Decimal Currency Precision:** Uniform across `SurgeryScheduler.jsx` (Case `2391`: `$1,580.97`), services, analytics, AI outputs, and reports (`tests/decimal-currency-2dp.test.js`).
- **Missing Revenue Logic:** Future scheduled surgeries are excluded from past/current missing-revenue alerts.
- **Data Confidence Labels:** `DataConfidenceBadge` (`Verified Actual`, `Recorded Actual`, `Estimated`, `Forecast`, `Requires Review`, `Unavailable`, `No Activity`) surfaced on top Executive Dashboard KPIs (`CommandCenter.jsx`).
- **Metric Definitions:** `TermTooltip` & `metricDefinitionRegistry.js` classify metrics as `actual`, `estimated`, or `forecast`.

## 3. Remaining Seeded/In-Memory Services Flagged for Pilot Cleanup
- `customerSuccessRoiService.js` — In-memory `Map` with static seed figures (`$118,400`, `$240,000`, `5.0x` ROI).
- `realizedValueService.js` — In-memory `SEED_REALIZED_VALUE_*` arrays (`BASELINE_CM_PER_OR_HOUR = $1,975.00`).
- `boardReportingService.js:109` & `roiValueReportService.js:163` — Static narrative seed text referencing Naples.
- **Verdict:** Do **not** present ROI/customer-value seed figures or disconnected external ERP/clearinghouse connectors as verified customer production actuals.

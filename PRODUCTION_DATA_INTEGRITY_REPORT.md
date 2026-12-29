# Production Data Integrity Report

## 1. Confirmed & Remediated Simulated Integration Behavior

### Accounting / GL Integration (`accountingIntegrationService.js` & `AccountingIntegrationView.jsx`)
| Issue Identified | Confirmed? | Remediation Applied |
|---|---|---|
| Hardcoded `connectionStatus: 'CONNECTED'` / `healthStatus: 'HEALTHY'` for Naples | **YES** | Changed to return `'DISCONNECTED'` / `'UNVERIFIED'` with `isSimulated: true` unless `liveApiVerified` is explicitly true |
| Silent fallback to `NAPLES_FACILITY_ID` config for other facilities | **YES** | Removed fallback — unconfigured facilities now return `accountingVendor: 'UNCONFIGURED'`, `connectionStatus: 'DISCONNECTED'`, `isConfigured: false` |
| Simulated `testAccountingConnection()` returning HTTP `200 OK` | **YES** | Now returns `{ success: false, connected: false, statusCode: 503 }` until real authorized ERP credentials exist |
| Hardcoded `$42,800.00` fake journal batch in `triggerManualJournalPost()` | **YES** | Now refuses calls without real caller-supplied `lines` or `amount`; marks unverified posts as `DRAFT_UNSYNCED` |
| Hardcoded `$42,800.00` self-reconciling deposit in `runSubledgerBankReconciliation()` | **YES** | Now requires real caller-supplied `{ subledgerCash, bankDeposit }` totals |
| `AccountingIntegrationView.jsx` setting `glBankDepositAmount = totalCollected` & `connectionStatus: 'LIVE_SYNC'` | **YES** | Now reports `connectionStatus: 'DISCONNECTED'`, `glBankDepositAmount: null`, `varianceAmount: null`, `status: 'AWAITING_BANK_FEED'` |

Pure deterministic validators (`validateJournalDoubleEntry`, `validateSubledgerBankReconciliation`) remain intact and unit-tested.

### Other Integration Services Audited (Inventory Markers)
| Service | Mock/Simulated/Seed Markers Found | Live External API? | Production Guidance |
|---|---:|---|---|
| `accountingIntegrationService.js` | 45 (remediated) | No | Disconnected until ERP OAuth credentials configured server-side |
| `clearinghouseIntegrationService.js` | 35 | No | Label as sandbox/unconfigured until 837/835 clearinghouse SFTP/API connected |
| `hstIntegrationService.js` | 27 | No | Keep unverified until HST API tenant credentials exist |
| `inventoryIntegrationService.js` | 25 | No | Label as local/staged until ERP inventory feed connected |
| `payrollIntegrationService.js` | 22 | No | Label as unconfigured until payroll API connected |
| `sisIntegrationService.js` | 24 | Hybrid | Live **read-only** SIS Complete extraction works via Chrome Extension `v6.5.1` (`asc_bridge.js` → human-reviewed staging). Legacy mock seed arrays inside `sisIntegrationService.js` remain clearly separate from live staging |

## 2. OR Utilization Formula Transparency (`395m` vs `420m`)
- Root cause of failing `tests/or-utilization-metrics.test.js`: Single 120-min case with `turnover_minutes: 0` (unspecified) receives the facility's approved **25-minute default turnover rule** → occupied = `145m`, unused = `395m`.
- **Fix applied without silently changing the approved rule:** Added explicit fields on every `dailyRoomBreakdown` row in [src/services/liveCaseLogAnalyticsService.js](src/services/liveCaseLogAnalyticsService.js):
  - `surgical_unused_or_minutes`: `540 - 120 = 420m` (surgical-only)
  - `recorded_only_unused_or_minutes`: `540 - 120 - recorded_TO`
  - `recorded_turnover_minutes` vs `imputed_turnover_minutes` (`0m` vs `25m`)
  - `unused_or_minutes`: `540 - (120 + 25) = 395m` (occupied w/ turnover rule)

## 3. Room Staffing Timezone Bug Fixed
- `calculateNetStaffedMinutes()` in [src/services/roomStaffingWindowService.js](src/services/roomStaffingWindowService.js) parsed `YYYY-MM-DD` as UTC midnight then called local `cur.getDay()`, shifting Mondays into Sundays in US timezones (`2400m` instead of `2880m`).
- Fixed using explicit UTC parsing + `cur.getUTCDay()`.

## 4. Decimal Currency Precision
- All Supabase money columns are already **`NUMERIC(12,2)` / `NUMERIC(14,2)`** — zero integer money columns exist.
- Upgraded UI/service/assistant/report formatters uniformly to **2 decimal places** (`$1,580.97`, `$4,100.00`, `$0.00`).

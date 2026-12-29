# Report Center Validation Report

> Source: Live query of `src/reporting/registry/reportRegistry.js` + [src/components/ReportCenterView.jsx](src/components/ReportCenterView.jsx).

## Catalogue Inventory

| Dimension | Count |
|---|---:|
| **Total Registered Reports** | **188** |
| Implementation: `AVAILABLE` | **113** |
| Implementation: `PARTIALLY_AVAILABLE` | **45** |
| Implementation: `REQUIRES_ADDITIONAL_DATA` | **28** |
| Implementation: `UNDER_DEVELOPMENT` | **2** |
| Validation: `LOCALLY_VALIDATED` | **172** |
| Validation: `NOT_VALIDATED` | **16** |

### By Category
| Category | Reports |
|---|---:|
| Revenue Cycle | 26 |
| Financial Performance | 23 |
| Data Integrity | 22 |
| Surgical Cases | 21 |
| Operating Rooms | 18 |
| Insurance & Payers | 15 |
| Inventory & Implants | 14 |
| Surgeon Performance | 14 |
| Executive & Board | 12 |
| Forecasting | 11 |
| Clinical Quality | 10 |
| CPT Economics | 2 |

## 8 Flagship Management Reports (Quick-Launch Spotlight Added to `ReportCenterView.jsx`)

| Flagship Label | Registry ID | Registry Status | Intended Audience |
|---|---|---|---|
| Executive Monthly Report | `PR-02` | `PARTIALLY_AVAILABLE` | Board / Admin / CFO |
| OR Efficiency Report | `PR-17` | `AVAILABLE` | Admin / Clinical Manager |
| Surgeon Performance Report | `PR-13` | `AVAILABLE` | Exec / Surgeons |
| Financial Management Report | `PR-19` | `PARTIALLY_AVAILABLE` | CFO / Finance |
| Revenue Recovery Report | `PR-10` | `AVAILABLE` | CFO / Billing Manager |
| Insurance Performance Report | `PR-14` | `AVAILABLE` | CFO / Managed Care |
| Five-Year Financial Model | `PR-24` | `REQUIRES_ADDITIONAL_DATA` | Owner / Bank / CFO |
| Quarterly Board Package | `PR-22` | `PARTIALLY_AVAILABLE` | Owner / Board |

## Governance & Delivery Truth
- Server authorization enforced by `fn_authorize_report` (Migration 181).
- Exports (PDF, Excel `.xlsx`, CSV, Print) generate client-side in the browser with **2-decimal USD formatting** (`format.js`, `csvExporter.js`, `xlsxExporter.js`).
- Scheduled/emailed report delivery remains **explicitly disabled** until an approved delivery backend is deployed.
- Local validation (`172 LOCALLY_VALIDATED`) is **not** claimed as production-verified across external financial statements or bank covenants.

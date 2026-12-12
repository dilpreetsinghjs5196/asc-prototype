# Updated Report Completion Matrix (Phase 1)

Scoring rubric unchanged from `docs/reporting-audit/REPORT_COMPLETION_MATRIX.md` (10 layers x 10%). Percentages changed **only** for the 13 reports with code changes backed by local runtime [L] or real-Postgres integration [I] tests. No report reached COMPLETE VERIFIED: none has production validation [P]. Security migration 176 is not deployed, so layer 8 (facility access control) is **not** credited.

| Category | Reports | Avg before | Avg after |
|---|---:|---:|---:|
| A. Financial Reports | 30 | 41.0% | 42.3% |
| B. Revenue Cycle Management | 23 | 48.3% | 49.1% |
| C. Surgical Case Reports | 22 | 50.2% | 50.5% |
| D. OR & Facility Performance | 19 | 51.3% | 51.3% |
| E. Surgeon Performance | 15 | 39.3% | 39.3% |
| F. Insurance & Payer Analytics | 14 | 46.4% | 46.8% |
| G. Inventory & Implant Reports | 13 | 35.8% | 35.8% |
| H. Executive & Investor Reports | 20 | 26.2% | 26.8% |
| I. Clinical Quality & Compliance | 10 | 13.5% | 13.5% |
| J. SIS Extraction & Data Integrity | 22 | 38.2% | 38.2% |
| **All** | 188 | 40.6% | 41.0% |

## Reports changed

| ID | Report | Before | After | Evidence |
|---|---|---|---|---|
| A1 | Daily revenue report | INCORRECT 40% | PARTIALLY IMPLEMENTED 45% | Phase1: double write-off deduction removed (engine); cancelled excluded [L] |
| A3 | Monthly revenue report | INCORRECT 45% | PARTIALLY IMPLEMENTED 50% | Phase1: revenue precedence via canonical engine [L] |
| A5 | Annual financial report | PARTIALLY IMPLEMENTED 30% | PARTIALLY IMPLEMENTED 35% | Phase1: 1,000-row cap removed (paged getSurgeries) [I] |
| A14 | Accounts receivable aging | INCORRECT 55% | PARTIALLY IMPLEMENTED 60% | Phase1: 5 buckets 0-30..120+, calendar-day aging [L] |
| A22 | EBITDA report | INCORRECT 35% | PARTIALLY IMPLEMENTED 40% | Phase1: EBITDA UNAVAILABLE without OpEx; CM no longer labelled EBITDA [L] |
| A23 | Cash flow statement | INCORRECT 25% | PARTIALLY IMPLEMENTED 35% | Phase1: cash-basis inflows; ending cash null without opening cash (DATA BLOCKED: opening cash) [L] |
| A25 | Contribution margin per case | INCORRECT 50% | PARTIALLY IMPLEMENTED 55% | Phase1: correct label/precedence [L] |
| B12 | Days in accounts receivable | INCORRECT 30% | PARTIALLY IMPLEMENTED 45% | Phase1: DSO 90-day trailing replaces hardcoded 0 [L] |
| B23 | Aging buckets: 0–30 31–60 61–90 91–120 and 120+ days | INCORRECT 55% | PARTIALLY IMPLEMENTED 60% | Phase1: 91-120 / 120+ no longer collapsed [L] |
| C4 | Annual surgical case log | PARTIALLY IMPLEMENTED 40% | PARTIALLY IMPLEMENTED 45% | Phase1: 1,000-row cap removed [I] |
| F1 | Payer performance scorecard | PARTIALLY IMPLEMENTED 55% | PARTIALLY IMPLEMENTED 60% | Phase1: denial rate from data, not hardcoded 0 [L] |
| H1 | CEO executive dashboard | INCORRECT 55% | PARTIALLY IMPLEMENTED 60% | Phase1: cancelled excluded, CM relabelled [S/L] |
| H3 | Monthly management report | INCORRECT 40% | PARTIALLY IMPLEMENTED 45% | Phase1: OpEx per facility, DSO, cash bridge fixed [L] |

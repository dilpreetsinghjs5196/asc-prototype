# First Production Release Candidate — Continuum Surgery Center (Phase 5 Step 7)

**Status:** **RELEASE CANDIDATE PREPARED — NOT DEPLOYED** (`VITE_ENABLE_REPORT_CENTER=false` in production until staging & finance sign-off).

## 1. Priority Reports Included in Release Candidate
| Domain | Report ID | Name | Authority / Completeness Gate |
|---|---|---|---|
| Executive Dashboard | `PR-71` (`H1`), `PR-01` (`H2`) | CEO Executive Dashboard, Daily Admin Brief | Requires `fin_input_values` OpEx for EBITDA; otherwise `UNAVAILABLE` |
| Monthly Case Logs | `PR-03` (`C3`) | Detailed Monthly Surgical Case Log | `AVAILABLE` (`patientLevelDetail` gated by 178/181) |
| Actual vs Expected | `PR-05` (`A17`), `PR-31` (`F13`) | Expected vs Actual Reimbursement & Variance | 45-day maturity cutoff; 835 allowed marked `NOT_CAPTURED` |
| Surgeon Performance | `PR-12` (`E2`), `PR-13` (`E1`), `PR-28` (`E3`) | Productivity, Financial Scorecard, Monthly Production | Cent-exact `allocateCaseToSurgeons` |
| Payer Performance | `PR-14` (`F1`), `PR-29` (`F9`), `PR-30` (`F12`) | Payer Scorecard, Turnaround, Profitability | `AVAILABLE` (`remittance_date` actuals) |
| Accounts Receivable | `PR-06` (`A15`), `PR-07` (`B19`), `PR-08` (`A14`) | Insurance AR, Patient AR, AR Aging | Mutually exclusive buckets; `ESTIMATED` labeled when pending missing |
| Insurance Underpayments | `PR-11` (`A18`) | Insurance Underpayments | Differentiates underpayments from pending, denials & contractual adj |
| Case Profitability | `PR-60` (`C17`), `PR-15` (`A9`) | Case Profitability, CPT Economics | Primary CPT attribution prevents double counting |
| Implant Costs | `PR-16` (`A27`), `PR-32` (`G2`), `PR-33` (`G8`) | Implant Cost & Margin | Carve-out revenue marked `NOT_CAPTURED` |
| Monthly Profit & Loss | `PR-19` (`A21`), `PR-02` (`H3`) | Management P&L, Monthly CFO Report | Management basis only; D&A/interest/taxes `UNAVAILABLE` |
| Cash Flow & Runway | `PR-23` (`A23`), `PR-36` (`H19`) | 13-Week Cash Flow, Cash Runway | `PROJECTED`; `UNAVAILABLE` without 183 cash inputs |
| Five-Year Pro Forma | `PR-24` (`A30`) | Five-Year Financial Pro Forma | `PROJECTED`; requires approved 183 assumptions |
| Surgery Center Valuation | `PR-25` (`H15`) | Company Valuation Report | Includes **10% and 15% discount-rate comparison scenarios**; values surgery center business only |
| Operating Room Utilization | `PR-17` (`D1`), `PR-18` (`D4`), `PR-27` (`D5`) | OR Utilization, Block Utilization (Surgeon/Specialty) | Staffed windows (184) `ACTUAL`; missing -> `UNAVAILABLE` |

## 2. Explicit Safeguards
- Incomplete / `PARTIALLY_AVAILABLE` / `REQUIRES_ADDITIONAL_DATA` reports display a **Data completeness notice** banner and `UNAVAILABLE` badges on uncaptured fields so they cannot be mistaken for GAAP/actual results.
- Synthetic preview (`vite.preview.config.js`) is strictly excluded from `dist/` (`0` preview files verified).

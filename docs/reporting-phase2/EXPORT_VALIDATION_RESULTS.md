# Export Validation Results

Run locally on 2026-12-14, Node 24, synthetic data only (2,600-case seed).

## Automated suites
| Suite | Checks |
|---|---|
| `tests/reporting/exporters.test.js` | PDF page count, every page numbered and bannered, repeated headers, no blank pages, all rows rendered (2,600), A4/Letter, executive truncation; XLSX sheets, SUBTOTAL formulas with cached values, frozen panes, autofilter, number formats, formula-injection cells stored as text, no read path in exporter; CSV sanitisation, PHI minimisation, banner row |
| `tests/reporting/reconciliation.test.js` | All 25 reports: document totals = print HTML = PDF text = XLSX cached total = XLSX range sum = CSV sum, in integer cents |
| `tests/reporting/providers.test.js`, `forecast.test.js` | Provider logic, edge cases, pro forma and DCF math |
| `tests/reporting/reportService.test.js` | Fail-closed export flow, SHA-256 of bytes, PHI triple gate |
| `tests/db/report_center_181.test.js` | 10 PGlite tests for migration 181 |

## Sample evidence
`scripts/reporting/generate-samples.mjs` regenerates `samples/` (25 × PDF/XLSX/CSV + `MANIFEST.json` with SHA-256) and `FINANCIAL_RECONCILIATION_RESULTS.csv`: **114 summed columns checked across 25 reports, 0 failures.**

## Not validated
- Opening files in Microsoft Excel, Adobe Acrobat or a browser print dialog (no desktop apps/browser automation run).
- Staging Supabase (Docker/Supabase CLI unavailable).

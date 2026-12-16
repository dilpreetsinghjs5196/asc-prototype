# Excel (XLSX) Engine Specification

`src/reporting/export/xlsxExporter.js` — exceljs 4.4.0, **write-only**.

## Sheets
Executive Summary · Detailed Records (detail table) · one breakdown sheet per other table (`sheet` hint or title) · KPI Summary · Monthly Trends / Chart Data · Data Quality · Report Information (metadata, filters, methodology, provenance, assumptions, PHI inclusion).

## Formatting
Frozen header rows, autofilter on every data table, column widths from content (≤ 48), currency `"$"#,##0.00;[Red]-"$"#,##0.00`, percent, integer, minutes, conditional red fill for negative currency, print setup (Letter=1 / A4=9, fit to width, landscape when > 7 columns, header row repeated, footer "Page &P of &N"), synthetic banner in A1 of every sheet.

## Formula integrity
- The only formulas are `SUBTOTAL(9, range)` totals and subtotals. Each carries the document's canonical total as its cached result.
- Tests read the workbook back with SheetJS (a different library) and assert cached total == document total == independent sum of the range (subtotal rows excluded).
- `SUBTOTAL` ignores nested subtotals and text, so "Unavailable" cells never count as 0.

## Injection protection
Source text is always written as a string cell, never a formula; `=HYPERLINK(...)`, `+cmd|...`, `-2+3`, `@SUM(...)` are stored verbatim as text (asserted). CSV uses the `'` prefix from `sanitizeCsvCell`.

## Charts
exceljs cannot write native chart objects; chart datasets are written as ranges and the PDF carries the rendered charts (documented, not hidden).

## Supply-chain note
`npm audit` reports the `unzipper` dependency of exceljs (Zip Slip on extract). The engine never reads or extracts workbooks; a test fails if `xlsx.load/read` or `readFile` appears in the exporter.

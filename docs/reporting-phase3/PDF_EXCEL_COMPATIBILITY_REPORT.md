# PDF and Excel Compatibility Report (Phase 3)

Date: 2026-12-14. Files: `samples/` (synthetic). Tools actually used on this machine are listed; anything not listed was not tested.

## Tools used

| Tool | Version | Used for |
|---|---|---|
| Microsoft Excel (desktop, via COM automation) | 16 | Open all 25 workbooks read-only, recalculate, read formulas, errors, freeze panes, filters, page setup |
| pdf.js (`pdfjs-dist`) | 6.5.438 (upgraded from 5.7 in Phase 3F) | Render every PDF page, extract text |
| exceljs | 4.4.0 | Write workbooks; read-back of values in tests |
| SheetJS (`xlsx`) | 0.20.3 (CDN tarball) | Spreadsheet import parsing (financial inputs) |
| jsPDF / jspdf-autotable | 4.2.1 / 5.0.9 | PDF generation |

**Not tested:** Adobe Acrobat / Reader, macOS Preview, LibreOffice, Google Sheets, Excel for Mac or web, physical printing.

## Excel results (COM)

| Measure | Value |
|---|---|
| Workbooks opened | 25 / 25 |
| Sheets | 170 |
| SUBTOTAL formulas | 114; results equal the document totals (0 mismatches) |
| Formula errors (`#VALUE!`, `#REF!`, ...) | 0 |
| Sheets with frozen header panes | 97 |
| Sheets with AutoFilter | 45 |
| Sheets fit to one page wide | 143 |
| Landscape sheets | 34 |
| Number formats | currency `"$"#,##0.00;[Red]-"$"#,##0.00`, percent `0.0"%"`, integer `#,##0`, factor `0.0000` |

Injection safety: cells that start with `=`, `+`, `-`, `@` from data are stored as text (test `XLSX: ... injection stored as text`).

## PDF results

| Measure | Value |
|---|---|
| PDFs rendered | 25 / 25 |
| Pages | 58 |
| Table headers repeat on continuation pages | yes (test) |
| Page numbers, synthetic banner, confidentiality footer on every page | yes (test + visual) |
| Totals in extracted text equal document totals | 114 reconciled columns, 0 failures |

## Determinism

The same document always produces the same values in every format. PDF and CSV outputs are byte-stable for the same document. XLSX core properties use the report's generation time (Phase 3I), but zip entry timestamps inside the `.xlsx` are written by exceljs/archiver at save time, so two saves of the same report can differ in bytes while their cell values are identical (`tests/reporting/reportCenterWorkflow.test.js`).

## Dependency changes and retest

Phase 3F updated pdf.js (dev only), dompurify (via jsPDF), and pinned exceljs sub-dependencies (unzipper 0.12.5, uuid 11.1.1). After the change: all PDFs rendered, all workbooks opened in Excel with 0 errors, exceljs read-back succeeded, CSV audit passed, `npm test` passed.

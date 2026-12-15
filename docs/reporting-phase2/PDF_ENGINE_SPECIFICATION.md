# PDF Engine Specification

`src/reporting/export/pdfExporter.js` — jsPDF 4.2 + jspdf-autotable 5.0.9, runs in browser and Node.

| Requirement | Implementation | Verified by |
|---|---|---|
| Letter / A4, portrait / landscape | `paper`, `orientation` options | exporters.test.js (A4 portrait), samples (Letter landscape) |
| Searchable text | text drawn with standard fonts; WinAnsi-safe mapping (`pdfSafe`) | pdfjs extraction in tests |
| Repeated table headers | `showHead: 'everyPage'` | header present on ≥ pageCount−3 pages of a 2,600-row table |
| Page numbers, header, footer | drawn on every page after layout: "Page p of N", report/facility, confidentiality, versions | every page checked |
| Synthetic banner | top and bottom of every page when `synthetic` | every page checked |
| KPI cards, charts | cards with basis label; vector bar charts (negative values supported) | visual samples |
| Subtotals / totals | subtotal rows inline; grand total in table foot on last page; values from the document | reconciliation suite: every summed total appears in PDF text |
| No clipped numbers | numeric columns get a minimum width = widest formatted value; font shrinks (≥ 4.5 pt) for very wide tables | regression found and fixed on the 25-column case log |
| No missing records | detailed edition renders every row (`renderedRows == rows`) | 2,600-row test |
| No blank pages | every page has > 5 text items | tests |
| Executive edition | `variant: 'executive'` truncates only `detail` tables to 25 rows with a red note; totals still cover all rows | tests |
| DQ, missing data, assumptions, methodology, confidentiality, versions | dedicated sections | samples |
| Logo | optional `logo` data URL (none shipped) | — |

Limitations: standard PDF fonts only (no embedded Unicode font) — non-Latin characters render as `?`; charts are simple bar charts.

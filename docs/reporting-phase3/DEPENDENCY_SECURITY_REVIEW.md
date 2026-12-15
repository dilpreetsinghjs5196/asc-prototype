# Dependency Security Review (Phase 3)

Date: 2026-12-14. Source: `npm audit --json` against the npm advisory database (GitHub Security Advisories) at run time. Raw output: `evidence/npm-audit-before.json`, `npm-audit-after-fix.json`, `npm-audit-final.json`. No `--force`, no forced major upgrades of runtime libraries.

## Summary

| Stage | Critical | High | Moderate | Total |
|---|---|---|---|---|
| Before (ea7cbcb) | 1 | 11 | 10 | 22 |
| After `npm audit fix` (compatible ranges only) | 0 | 3 | 6 | 9 |
| After pdf.js dev upgrade + scoped exceljs overrides (final) | 0 | 0 | 5 | 5 |

## Findings and actions

| Package | Severity | Affected | Exposure in ASCANALYST | Action | Result |
|---|---|---|---|---|---|
| cross-spawn | critical | 7.0.0–7.1.0 (Windows command/argument injection) | build tooling only | `npm audit fix` | 7.1.2 |
| dompurify (via jsPDF) | high | ≤ 3.4.18 (DOM XSS variants) | jsPDF uses it only for `.html()`, which ASCANALYST never calls | `npm audit fix` | 3.5.1 |
| vite / launch-editor | high | vite 8.0.0–8.1.5 | dev server only | `npm audit fix` | vite 8.4.3 |
| postcss, source-map-js, browserslist, brace-expansion, minimatch, nanoid, zod | high/moderate | various DoS / path issues | build and lint tooling | `npm audit fix` | fixed versions |
| eslint | moderate | 10.0.0–10.14.0 (minimatch) | dev only | `npm audit fix` | 10.17.0 |
| pdfjs-dist | high | 5.6.83–6.2.107: arbitrary JS when opening a malicious PDF | **devDependency** used only by `scripts/reporting/render-pdf-pages.mjs` on our own generated PDFs; not shipped | upgraded 5.7 → 6.5.438 (major, dev only); compatibility assessed by re-rendering all 25 PDFs (58 pages) | fixed |
| unzipper (via exceljs) | high | ≤ 0.12.4 Zip Slip | exceljs uses it only to **read** workbooks; ASCANALYST only writes with exceljs and imports with SheetJS (test asserts the read path is unused) | scoped override `exceljs > unzipper 0.12.5` | fixed |
| uuid (via exceljs) | moderate | < 11.1.1 buffer bounds (v3/v5/v6 with `buf`) | exceljs calls `v4()` only | scoped override `exceljs > uuid ^11.1.1` | fixed |
| archiver 5 → archiver-utils → glob, zip-stream, rimraf (via exceljs) | moderate ×5 | glob ≤ 14.0.5: absolute `ignore` pattern bypass when path contains braces | exceljs writes in-memory entries; no glob patterns or user-controlled paths are used | **not changed**: fixing needs archiver 8 (major) under exceljs; exceljs 4.4.0 is the newest release | accepted, documented |

## Other spreadsheet / PDF libraries

| Library | Version | Notes |
|---|---|---|
| SheetJS `xlsx` | 0.20.3 from cdn.sheetjs.com | Not in the npm registry, so npm audit does not cover it. Historic advisories (prototype pollution, ReDoS) affect < 0.19.3 / < 0.20.2; 0.20.3 is not affected. Import reads values only (`cellFormula: false`). |
| jsPDF | 4.2.1 | no open advisory after the dompurify fix |
| jspdf-autotable | 5.0.9 | none reported |

## Retest after changes

| Area | Result |
|---|---|
| `npm test` | 3,199 / 3,199 at the dependency commit; later totals in the executive summary |
| `npm run build` | pass |
| PDF render (pdf.js 6.5) | 25 PDFs, 58 pages |
| Excel COM validation | 25 workbooks, 0 errors, 0 mismatches |
| exceljs read-back | ok |
| CSV audit | 25 / 25 |
| Spreadsheet import (SheetJS) tests | pass (`financialInputs.test.js`) |

Commit: `49abffb`. Recommendation: replace exceljs or move to an exceljs release that ships archiver ≥ 8 when one exists; re-run this review before each release.

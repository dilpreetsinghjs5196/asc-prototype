// Generates synthetic sample outputs for the 25 priority reports and the reconciliation evidence:
//   docs/reporting-phase2/samples/<report>.{pdf,xlsx,csv} + MANIFEST.json
//   docs/reporting-phase2/FINANCIAL_RECONCILIATION_RESULTS.csv
//   docs/reporting-phase2/UPDATED_188_REPORT_INVENTORY.csv
// SYNTHETIC DATA ONLY (scripts/test-backend synthetic seed). Usage: node scripts/reporting/generate-samples.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';
import { generateReport } from '../../src/reporting/generateReport.js';
import { getReportRegistry } from '../../src/reporting/registry/reportRegistry.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToCsv, csvTableFor } from '../../src/reporting/export/csvExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { formatValue } from '../../src/reporting/export/format.js';
import { buildCsv } from '../../src/utils/secureExport.js';
import { SYNTHETIC_BANNER } from '../../src/reporting/version.js';
import { parseCsv, pdfPages } from '../../tests/reporting/_helpers.mjs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases, syntheticBlocks, withUnderpaymentScenarios } from '../../tests/reporting/_fixtures.mjs';

const OUT = path.resolve(process.env.REPORT_SAMPLES_OUT || 'docs/reporting-phase2');
const SAMPLES = path.join(OUT, 'samples');
fs.mkdirSync(SAMPLES, { recursive: true });
const CASES = withUnderpaymentScenarios(reportCases());
const M = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const Q = { type: 'QUARTERLY', anchorDate: '2026-09-15' };
const Y = { type: 'YTD', anchorDate: AS_OF };
const A = { type: 'ANNUAL', anchorDate: AS_OF };
// Synthetic facility room schedule (fn_ops_schedule shape): every room with cases, 600 staffed minutes per day.
const ROOMS = [...new Set(CASES.map((c) => c.or_room ?? c.operating_room_id).filter((x) => x !== null && x !== undefined).map(String))];
const DAYS = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const roomAvailability = Object.fromEntries(ROOMS.map((r) => [r, Object.fromEntries(DAYS.map((d) => [d, 600]))]));
const FULL = { ...CONFIG, ...FORECAST_CONFIG, roomAvailability, blockSchedule: syntheticBlocks(CASES, '2026-11-01', '2026-11-30') };
const W = { type: 'WEEKLY', anchorDate: '2026-11-15' };
const RUNS = {
  'PR-01': { type: 'DAILY', anchorDate: '2026-11-16' }, 'PR-02': M, 'PR-03': M, 'PR-04': Q, 'PR-05': Y, 'PR-06': M, 'PR-07': M, 'PR-08': M, 'PR-09': Q,
  'PR-10': Q, 'PR-11': Y, 'PR-12': M, 'PR-13': M, 'PR-14': Y, 'PR-15': M, 'PR-16': Q, 'PR-17': M, 'PR-18': M, 'PR-19': M, 'PR-20': Q, 'PR-21': M,
  'PR-22': M, 'PR-23': M, 'PR-24': A, 'PR-25': A,
  'PR-26': Q, 'PR-27': M, 'PR-28': M, 'PR-29': Y, 'PR-30': M, 'PR-31': Y, 'PR-32': Q, 'PR-33': Q, 'PR-34': M, 'PR-35': M, 'PR-36': M,
  'PR-37': M, 'PR-38': M, 'PR-39': M, 'PR-40': M, 'PR-41': M, 'PR-42': Q, 'PR-43': M, 'PR-44': M, 'PR-45': M, 'PR-46': M, 'PR-47': M, 'PR-48': Q,
  'PR-49': A, 'PR-50': A, 'PR-51': Q, 'PR-52': Y, 'PR-53': M, 'PR-54': Y, 'PR-55': Y, 'PR-56': Y, 'PR-57': Y, 'PR-58': M, 'PR-59': M,
  'PR-60': M, 'PR-61': M, 'PR-62': M, 'PR-63': M, 'PR-64': M, 'PR-65': M, 'PR-66': M, 'PR-67': M, 'PR-68': Q, 'PR-69': Q, 'PR-70': Q,
  'PR-71': M, 'PR-72': M, 'PR-73': M,
  'PR-74': W, 'PR-75': Q, 'PR-76': A, 'PR-77': Y,
  ...Object.fromEntries(Array.from({ length: 89 }, (_, i) => [`PR-${i + 78}`, (i + 78 === 127 || i + 78 === 143 ? A : M)])),
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const cents = (v) => Math.round(Number(v) * 100);

const manifest = { banner: SYNTHETIC_BANNER, generatedFrom: 'scripts/test-backend/generate-synthetic-seed.mjs (2,600 synthetic cases) + tests/reporting/_fixtures.mjs',
  facility: FACILITY.name, asOf: AS_OF, generatedAt: '2026-12-14T12:00:00.000Z', reports: [] };
const recon = [['report_id', 'table', 'column', 'document_total', 'print_html', 'pdf_text', 'xlsx_cached_total', 'xlsx_range_sum', 'csv_sum', 'result']];

for (const [id, period] of Object.entries(RUNS)) {
  const doc = generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, period, config: FULL, synthetic: true, generatedAt: manifest.generatedAt });
  const base = `${id}_${doc.report.name.replace(/[^A-Za-z0-9]+/g, '_')}`;
  const pdf = documentToPdf(doc);
  const pdfBytes = Buffer.from(pdf.bytes);
  const xlsx = await documentToXlsx(doc);
  const xBytes = Buffer.from(xlsx.buffer);
  const csv = documentToCsv(doc);
  csv.csv = `\uFEFF${csv.csv}`; // same bytes the Report Center saves (BOM for Excel)
  fs.writeFileSync(path.join(SAMPLES, `${base}.pdf`), pdfBytes);
  fs.writeFileSync(path.join(SAMPLES, `${base}.xlsx`), xBytes);
  fs.writeFileSync(path.join(SAMPLES, `${base}.csv`), csv.csv);
  manifest.reports.push({
    reportId: id, name: doc.report.name, period: `${doc.period.start}..${doc.period.end}`, completeness: doc.completeness,
    files: [
      { file: `${base}.pdf`, sha256: sha(pdfBytes), bytes: pdfBytes.length, pages: pdf.pageCount },
      { file: `${base}.xlsx`, sha256: sha(xBytes), bytes: xBytes.length, sheets: xlsx.sheets },
      { file: `${base}.csv`, sha256: sha(csv.csv), bytes: Buffer.byteLength(csv.csv), rows: csv.rowCount, removedColumns: csv.removedColumns },
    ],
  });
  // Reconciliation evidence: every summed column, every format.
  const html = documentToHtml(doc);
  const wb = XLSX.read(xBytes, { type: 'buffer', cellFormula: true });
  const ct = csvTableFor(doc);
  const [csvHeader, ...csvBody] = parseCsv(csv.csv);
  const pdfText = (await pdfPages(pdfBytes)).flat().join('\n');
  for (const t of doc.sections.filter((s) => s.type === 'table' && s.rows.length)) {
    const L = xlsx.tableLayout[t.id];
    const ws = wb.Sheets[L.sheet];
    for (const c of t.columns.filter((x) => x.total === 'sum' && !x.phi)) {
      const idx = L.columns.indexOf(c.key);
      if (idx <= 0) continue;
      let colL = ''; let n = idx + 1; while (n > 0) { const m = (n - 1) % 26; colL = String.fromCharCode(65 + m) + colL; n = Math.floor((n - 1) / 26); }
      let rangeSum = 0;
      for (let r = L.firstData; r <= L.lastData; r += 1) { if (L.subtotalRows.includes(r)) continue; const cell = ws[`${colL}${r}`]; if (cell && cell.t === 'n' && !cell.f) rangeSum += cents(cell.v); }
      const cached = ws[`${colL}${L.totalRow}`]?.v;
      const shown = formatValue(t.totals[c.key], c.format);
      let csvSum = '';
      if (ct && ct.id === t.id) {
        const i = csvHeader.indexOf(c.key);
        csvSum = i < 0 ? '' : csvBody.reduce((a, r) => a + (r[i] && !Number.isNaN(Number(r[i])) ? cents(r[i]) : 0), 0) / 100;
      }
      const docT = t.totals[c.key] ?? 0;
      const ok = cents(cached) === cents(docT) && rangeSum === cents(docT) && html.includes(shown) && pdfText.includes(shown) && (csvSum === '' || cents(csvSum) === cents(docT));
      recon.push([id, t.id, c.key, docT, html.includes(shown) ? 'match' : 'MISSING', pdfText.includes(shown) ? 'match' : 'MISSING', cached, rangeSum / 100, csvSum, ok ? 'PASS' : 'FAIL']);
    }
  }
}
fs.writeFileSync(path.join(SAMPLES, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(path.join(OUT, 'FINANCIAL_RECONCILIATION_RESULTS.csv'), buildCsv(recon[0], recon.slice(1)));

const inv = getReportRegistry().map((r) => [r.reportId, r.inventoryId, r.name, r.category, r.accessLevel, r.implementationStatus, r.validationStatus,
  (r.exportFormats || []).join(' '), r.coveredByPriorityReport || '', r.auditStatus || '', (r.dataAvailability?.missing || []).join('; ')]);
fs.writeFileSync(path.join(OUT, 'UPDATED_188_REPORT_INVENTORY.csv'), buildCsv(['report_id', 'inventory_id', 'name', 'category', 'access_level', 'implementation_status',
  'validation_status', 'export_formats', 'covered_by_priority_report', 'original_audit_status', 'missing_data'], inv));
const fails = recon.slice(1).filter((r) => r[9] !== 'PASS');
console.log(`samples: ${manifest.reports.length} reports x 3 files; reconciliation rows ${recon.length - 1}, failures ${fails.length}`);
if (fails.length) { console.log(fails.slice(0, 10)); process.exitCode = 1; }

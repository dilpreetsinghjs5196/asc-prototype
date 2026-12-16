// Wave 3 (PR-74..PR-124) tests: registry, engine parity, missing-data guards, and exports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';
import { generateReport, PROVIDERS } from '../../src/reporting/generateReport.js';
import { getPriorityReports, getReportById } from '../../src/reporting/registry/reportRegistry.js';
import { resolvePeriod, inPeriod } from '../../src/reporting/dataset/period.js';
import { documentToCsv, csvTableFor } from '../../src/reporting/export/csvExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { formatValue } from '../../src/reporting/export/format.js';
import { parseCsv, toCents, readXlsx, sumRange, pdfPages, colLetter } from './_helpers.mjs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases } from './_fixtures.mjs';

const CASES = reportCases();
const M = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const Q = { type: 'QUARTERLY', anchorDate: '2026-09-15' };
const Y = { type: 'YTD', anchorDate: AS_OF };
const A = { type: 'ANNUAL', anchorDate: AS_OF };
const W = { type: 'WEEKLY', anchorDate: '2026-11-15' };
const FULL_CFG = { ...CONFIG, ...FORECAST_CONFIG };

const WAVE3_IDS = Array.from({ length: 51 }, (_, i) => `PR-${i + 74}`);
const PERIOD_OVERRIDE = { 'PR-74': W, 'PR-75': Q, 'PR-76': A, 'PR-77': Y };

const gen = (id, extra = {}) => generateReport(id, {
  cases: CASES, facility: FACILITY, asOf: AS_OF, period: PERIOD_OVERRIDE[id] || M,
  config: FULL_CFG, synthetic: true, generatedAt: '2026-12-15T12:00:00.000Z', ...extra,
});

function engineSum(periodSpec, key) {
  const period = resolvePeriod({ timezone: FACILITY.timezone, ...periodSpec });
  let c = 0;
  for (const s of CASES) {
    if (s.facility_id !== FACILITY.id || !s.date || !inPeriod(s.date.slice(0, 10), period)) continue;
    const f = computeCaseFinancials(s, { asOfDate: AS_OF });
    if (f.lifecycle.include && f[key].value !== null) c += Math.round(f[key].value * 100);
  }
  return c;
}

test('all 51 Wave-3 reports (PR-74..PR-124) have registered providers and metadata', () => {
  const prIds = new Set(getPriorityReports().map((r) => r.reportId));
  for (const id of WAVE3_IDS) {
    assert.ok(prIds.has(id), `${id} missing`);
    assert.ok(PROVIDERS[getReportById(id).datasetProvider], `${id} missing provider`);
  }
});

test('Wave-3 revenue and efficiency reports reconcile cent-exactly to engine totals', () => {
  assert.equal(toCents(gen('PR-78').sections.find((s) => s.id === 'byPayer').totals.recognized_revenue), engineSum(M, 'recognizedRevenue'));
  assert.equal(toCents(gen('PR-86').sections.find((s) => s.id === 'bySegment').totals.net_collections), engineSum(M, 'netCollections'));
  assert.equal(toCents(gen('PR-107').sections.find((s) => s.id === 'byRoom').totals.amount), engineSum(M, 'recognizedRevenue'));
  assert.equal(toCents(gen('PR-108').sections.find((s) => s.id === 'byRoom').totals.amount), engineSum(M, 'contributionMargin'));
});

test('every Wave-3 report exports cleanly to PDF, XLSX, CSV and PRINT with matching totals', async () => {
  for (const id of WAVE3_IDS) {
    const doc = gen(id);
    const html = documentToHtml(doc);
    assert.ok(html.includes(doc.report.reportId), `${id} PRINT missing reportId`);
    for (const k of doc.kpis) assert.ok(html.includes(formatValue(k.value, k.format)), `${id} PRINT missing KPI ${k.id}`);

    const pdfBytes = Buffer.from(documentToPdf(doc).bytes);
    assert.ok(pdfBytes.length > 500, `${id} PDF too small`);
    const pages = await pdfPages(pdfBytes);
    assert.ok(pages.join(' ').includes(doc.report.reportId), `${id} PDF missing reportId`);

    const { buffer, tableLayout } = await documentToXlsx(doc);
    const wb = readXlsx(buffer);
    assert.ok(wb.SheetNames.length >= 2, `${id} XLSX missing sheets`);
    for (const t of doc.sections.filter((s) => s.type === 'table' && s.rows.length > 0)) {
      const L = tableLayout[t.id];
      const ws = wb.Sheets[L.sheet];
      for (const c of t.columns.filter((x) => x.total === 'sum')) {
        const colIdx = L.columns.indexOf(c.key);
        if (colIdx <= 0) continue;
        const col = colLetter(colIdx + 1);
        const docTotal = t.totals[c.key] ?? 0;
        assert.equal(toCents(ws[`${col}${L.totalRow}`].v), toCents(docTotal), `${id} ${t.id}.${c.key} xlsx total`);
        assert.equal(toCents(sumRange(ws, col, L.firstData, L.lastData, { skipRows: L.subtotalRows })), toCents(docTotal), `${id} ${t.id}.${c.key} xlsx range`);
      }
    }

    const csv = documentToCsv(doc, { includePhi: true });
    const main = csvTableFor(doc);
    if (main && main.rows.length > 0) {
      const [header, ...rows] = parseCsv(csv.csv);
      assert.equal(rows.length, main.rows.length, `${id} CSV row count mismatch`);
      for (const c of main.columns.filter((col) => col.total === 'sum')) {
        const colIdx = header.indexOf(c.key);
        if (colIdx < 0) continue;
        const csvSum = rows.reduce((a, r) => a + (r[colIdx] === '' ? 0 : toCents(r[colIdx])), 0);
        assert.equal(csvSum, toCents(main.totals[c.key] ?? 0), `${id} CSV sum mismatch for ${c.key}`);
      }
    }
  }
});

// Wave 2 (PR-37..PR-73) tests: engine parity, missing-data UNAVAILABLE guards,
// role access control, and cross-format reconciliation (PRINT == PDF == XLSX == CSV).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';
import { generateReport, PROVIDERS } from '../../src/reporting/generateReport.js';
import { getPriorityReports, getReportById } from '../../src/reporting/registry/reportRegistry.js';
import { resolvePeriod, inPeriod } from '../../src/reporting/dataset/period.js';
import { canRoleAccess } from '../../src/reporting/reportAccess.js';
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
const FULL_CFG = { ...CONFIG, ...FORECAST_CONFIG };

const WAVE2_IDS = Array.from({ length: 37 }, (_, i) => `PR-${i + 37}`);
const PERIOD_OVERRIDE = {
  'PR-42': Q, 'PR-48': Q, 'PR-49': A, 'PR-50': A, 'PR-51': Q, 'PR-52': Y,
  'PR-54': Y, 'PR-55': Y, 'PR-56': Y, 'PR-57': Y, 'PR-68': Q, 'PR-69': Q, 'PR-70': Q,
};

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

test('all 37 Wave-2 reports (PR-37..PR-73) have registered providers and metadata', () => {
  const prIds = new Set(getPriorityReports().map((r) => r.reportId));
  for (const id of WAVE2_IDS) {
    assert.ok(prIds.has(id), `${id} missing from priority reports`);
    const def = getReportById(id);
    assert.ok(PROVIDERS[def.datasetProvider], `${id} missing provider ${def.datasetProvider}`);
  }
});

test('Wave-2 financial and surgeon reports reconcile cent-exactly to engine totals', () => {
  for (const [id, tableId, colKey, engKey] of [
    ['PR-37', 'byDay', 'recognized_revenue', 'recognizedRevenue'],
    ['PR-39', 'bySurgeon', 'recognized_revenue', 'recognizedRevenue'],
    ['PR-46', 'byCpt', 'contribution_margin', 'contributionMargin'],
    ['PR-60', 'cases', 'contribution_margin', 'contributionMargin'],
    ['PR-65', 'bySurgeon', 'recognizedRevenue', 'recognizedRevenue'],
    ['PR-66', 'bySurgeon', 'contributionMargin', 'contributionMargin'],
  ]) {
    const doc = gen(id);
    const t = doc.sections.find((s) => s.id === tableId);
    assert.equal(toCents(t.totals[colKey]), engineSum(M, engKey), `${id} ${colKey}`);
  }
});

test('Wave-2 reports enforce missing-data UNAVAILABLE guards without fabricating values', () => {
  const allowed = gen('PR-59');
  assert.equal(allowed.kpis.find((k) => k.id === 'avgAllowed835').basis, 'UNAVAILABLE');
  assert.equal(allowed.kpis.find((k) => k.id === 'avgAllowed835').value, null);

  const firstCase = gen('PR-62');
  assert.equal(firstCase.kpis.find((k) => k.id === 'onTimeRatePct').basis, 'UNAVAILABLE');

  const vendor = gen('PR-70');
  assert.equal(vendor.kpis.find((k) => k.id === 'vendorCount').basis, 'UNAVAILABLE');

  const noOpexEbitda = gen('PR-45', { config: {} });
  assert.equal(noOpexEbitda.kpis.find((k) => k.id === 'ebitda').basis, 'UNAVAILABLE');
});

test('Wave-2 reports enforce role access levels and patient-level flags', () => {
  const ceo = getReportById('PR-71');
  assert.equal(canRoleAccess('billing_clerk', ceo), false);
  assert.equal(canRoleAccess('cfo', ceo), true);
  const caseProfit = getReportById('PR-60');
  assert.equal(caseProfit.requiredPermissions.patientLevelDetail, true);
});

test('every Wave-2 report exports cleanly to PDF, XLSX, CSV and PRINT with matching totals', async () => {
  for (const id of WAVE2_IDS) {
    const doc = gen(id);
    const html = documentToHtml(doc);
    assert.ok(html.includes(doc.report.reportId), `${id} PRINT missing reportId`);
    for (const k of doc.kpis) assert.ok(html.includes(formatValue(k.value, k.format)), `${id} PRINT missing KPI ${k.id}`);

    const pdf = documentToPdf(doc);
    const pdfBytes = Buffer.from(pdf.bytes);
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

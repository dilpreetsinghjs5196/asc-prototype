// Wave 1 (PR-26..PR-36) tests: engine parity, missing-data guards, access control,
// and cross-format reconciliation (preview == PDF == XLSX == CSV == PRINT).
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
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases, syntheticBlocks } from './_fixtures.mjs';

const CASES = reportCases();
const M = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const Q = { type: 'QUARTERLY', anchorDate: '2026-09-15' };
const Y = { type: 'YTD', anchorDate: AS_OF };

const FULL_CFG = { ...CONFIG, ...FORECAST_CONFIG, blockSchedule: syntheticBlocks(CASES, '2026-11-01', '2026-11-30') };
const WAVE1_RUNS = {
  'PR-26': { period: Q },
  'PR-27': { period: M, config: FULL_CFG },
  'PR-28': { period: M },
  'PR-29': { period: Y },
  'PR-30': { period: M },
  'PR-31': { period: Y },
  'PR-32': { period: Q },
  'PR-33': { period: Q },
  'PR-34': { period: M, config: FULL_CFG },
  'PR-35': { period: M, config: FULL_CFG },
  'PR-36': { period: M, config: FULL_CFG },
};

const gen = (id, extra = {}) => generateReport(id, {
  cases: CASES, facility: FACILITY, asOf: AS_OF, synthetic: true,
  generatedAt: '2026-12-15T12:00:00.000Z', ...WAVE1_RUNS[id], ...extra,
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

test('all 11 Wave-1 reports (PR-26..PR-36) have registered providers and metadata', () => {
  const prIds = new Set(getPriorityReports().map((r) => r.reportId));
  for (const id of Object.keys(WAVE1_RUNS)) {
    assert.ok(prIds.has(id), `${id} missing from priority reports`);
    const def = getReportById(id);
    assert.ok(PROVIDERS[def.datasetProvider], `${id} missing provider ${def.datasetProvider}`);
  }
});

test('PR-30 payer profitability reconciles cent-exactly to engine totals', () => {
  const doc = gen('PR-30');
  const byPayer = doc.sections.find((s) => s.id === 'byPayer');
  assert.equal(toCents(byPayer.totals.recognized_revenue), engineSum(M, 'recognizedRevenue'));
  assert.equal(toCents(byPayer.totals.net_collections), engineSum(M, 'netCollections'));
  assert.equal(toCents(byPayer.totals.direct_cost), engineSum(M, 'directClinicalCost'));
  assert.equal(toCents(byPayer.totals.contribution_margin), engineSum(M, 'contributionMargin'));
});

test('PR-27 and PR-36 return UNAVAILABLE when required configuration is missing', () => {
  const noBlocks = gen('PR-27', { config: {} });
  assert.equal(noBlocks.completeness, 'UNAVAILABLE');
  assert.equal(noBlocks.kpis.find((k) => k.id === 'utilizationPct').basis, 'UNAVAILABLE');

  const noCash = gen('PR-36', { config: {} });
  assert.equal(noCash.completeness, 'UNAVAILABLE');
  assert.equal(noCash.kpis.find((k) => k.id === 'runwayMonths').basis, 'UNAVAILABLE');
});

test('PR-34 and PR-35 enforce access control by role access level', () => {
  const health = getReportById('PR-34');
  const risk = getReportById('PR-35');
  assert.equal(canRoleAccess('front_desk', health), false);
  assert.equal(canRoleAccess('billing_clerk', health), false);
  assert.equal(canRoleAccess('facility_admin', health), true);
  assert.equal(canRoleAccess('facility_admin', risk), true);
});

test('every Wave-1 report exports cleanly to PDF, XLSX, CSV and PRINT with matching totals', async () => {
  for (const id of Object.keys(WAVE1_RUNS)) {
    const doc = gen(id);
    const html = documentToHtml(doc);
    assert.ok(html.includes(doc.report.reportId), `${id} PRINT missing reportId`);
    for (const k of doc.kpis) assert.ok(html.includes(formatValue(k.value, k.format)), `${id} PRINT missing KPI ${k.id}`);

    const pdf = documentToPdf(doc);
    const pdfBytes = Buffer.from(pdf.bytes);
    assert.ok(pdfBytes.length > 500, `${id} PDF too small`);
    const pages = await pdfPages(pdfBytes);
    assert.ok(pages.join(' ').includes(doc.report.reportId), `${id} PDF text missing reportId`);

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

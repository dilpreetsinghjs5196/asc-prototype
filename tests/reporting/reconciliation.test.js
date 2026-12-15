// Reconciliation: canonical engine (independent recomputation) == report document ==
// preview/print HTML == PDF == XLSX == CSV, for every implemented priority report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';
import { generateReport, PROVIDERS } from '../../src/reporting/generateReport.js';
import { getPriorityReports } from '../../src/reporting/registry/reportRegistry.js';
import { resolvePeriod, inPeriod } from '../../src/reporting/dataset/period.js';
import { documentToCsv, csvTableFor } from '../../src/reporting/export/csvExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { formatValue } from '../../src/reporting/export/format.js';
import { parseCsv, toCents, readXlsx, sumRange, pdfPages, colLetter } from './_helpers.mjs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases, syntheticBlocks } from './_fixtures.mjs';

const CASES = reportCases();
const MONTH = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const RUNS = {
  'PR-01': { period: { type: 'DAILY', anchorDate: '2026-11-16' } },
  'PR-02': { period: MONTH, config: CONFIG },
  'PR-03': { period: MONTH },
  'PR-04': { period: { type: 'QUARTERLY', anchorDate: '2026-09-15' } },
  'PR-05': { period: { type: 'YTD', anchorDate: AS_OF } },
  'PR-06': { period: MONTH },
  'PR-07': { period: MONTH },
  'PR-08': { period: MONTH },
  'PR-09': { period: { type: 'QUARTERLY', anchorDate: '2026-09-15' } },
  'PR-10': { period: { type: 'QUARTERLY', anchorDate: '2026-09-15' } },
  'PR-11': { period: { type: 'YTD', anchorDate: AS_OF } },
  'PR-12': { period: MONTH },
  'PR-13': { period: MONTH },
  'PR-14': { period: { type: 'YTD', anchorDate: AS_OF } },
  'PR-15': { period: MONTH },
  'PR-16': { period: { type: 'QUARTERLY', anchorDate: '2026-09-15' } },
  'PR-17': { period: MONTH, config: FORECAST_CONFIG },
  'PR-18': { period: MONTH, config: { blockSchedule: syntheticBlocks(CASES, '2026-11-01', '2026-11-30') } },
  'PR-19': { period: MONTH, config: CONFIG },
  'PR-20': { period: { type: 'QUARTERLY', anchorDate: '2026-09-15' }, config: CONFIG },
  'PR-21': { period: MONTH, config: CONFIG },
  'PR-22': { period: MONTH, config: { ...CONFIG, ...FORECAST_CONFIG } },
  'PR-23': { period: MONTH, config: FORECAST_CONFIG },
  'PR-24': { period: { type: 'ANNUAL', anchorDate: AS_OF }, config: { ...CONFIG, ...FORECAST_CONFIG } },
  'PR-25': { period: { type: 'ANNUAL', anchorDate: AS_OF }, config: { ...CONFIG, ...FORECAST_CONFIG } },
};
const gen = (id, extra = {}) => generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, synthetic: true, generatedAt: '2026-12-14T12:00:00.000Z', ...RUNS[id], ...extra });

/** Independent recomputation straight from the engine, no report code involved. */
function engineSum(id, key) {
  const period = resolvePeriod({ timezone: FACILITY.timezone, ...RUNS[id].period });
  let c = 0;
  for (const s of CASES) {
    if (s.facility_id !== FACILITY.id || !s.date || !inPeriod(s.date.slice(0, 10), period)) continue;
    const f = computeCaseFinancials(s, { asOfDate: AS_OF });
    if (f.lifecycle.include && f[key].value !== null) c += Math.round(f[key].value * 100);
  }
  return c;
}

test('implemented providers cover all 25 priority reports', () => {
  const implemented = getPriorityReports().filter((r) => PROVIDERS[r.datasetProvider]).map((r) => r.reportId);
  for (const id of Object.keys(RUNS)) assert.ok(implemented.includes(id), id);
});

test('engine == document: KPIs equal independent engine sums', () => {
  const kv = (doc, k) => toCents(doc.kpis.find((x) => x.id === k).value);
  const cfo = gen('PR-02');
  for (const k of ['grossCharges', 'expectedReimbursement', 'insurancePayments', 'patientPayments', 'netCollections', 'insuranceOutstanding', 'patientOutstanding', 'directClinicalCost', 'contributionMargin']) {
    assert.equal(kv(cfo, k), engineSum('PR-02', k), `PR-02 ${k}`);
  }
  const log = gen('PR-03');
  assert.equal(kv(log, 'netCollections'), engineSum('PR-03', 'netCollections'));
  const t = log.sections.find((s) => s.id === 'caseLog');
  assert.equal(toCents(t.totals.gross_charges), engineSum('PR-03', 'grossCharges'));
  assert.equal(toCents(t.totals.contribution_margin), engineSum('PR-03', 'contributionMargin'));
  const period = resolvePeriod({ ...MONTH });
  assert.equal(t.rows.length, CASES.filter((s) => s.facility_id === FACILITY.id && s.date && inPeriod(s.date, period)).length, 'every in-period case listed');
});

test('PR-04 states partition performed cases; totals tie to engine', () => {
  const doc = gen('PR-04');
  const byState = doc.sections.find((s) => s.id === 'byState');
  const byPayer = doc.sections.find((s) => s.id === 'byPayer');
  assert.equal(byState.totals.cases, byPayer.totals.cases);
  assert.equal(toCents(byState.totals.net_collections), engineSum('PR-04', 'netCollections'));
  assert.equal(toCents(byState.totals.net_collections), toCents(byPayer.totals.net_collections));
  const ip = engineSum('PR-04', 'insuranceOutstanding') + engineSum('PR-04', 'patientOutstanding');
  assert.equal(toCents(byState.totals.remaining_balance), ip);
});

test('PR-05 variance = collected − expected on mature cases only', () => {
  const doc = gen('PR-05');
  const k = Object.fromEntries(doc.kpis.map((x) => [x.id, x.value]));
  assert.equal(toCents(k.variance), toCents(k.netCollections) - toCents(k.expectedReimbursement));
  const byMonth = doc.sections.find((s) => s.id === 'byMonth');
  assert.ok(byMonth.rows.every((r) => r.month <= '2026-10'), 'cases younger than 45 days excluded');
  assert.equal(toCents(byMonth.totals.variance), toCents(k.variance));
  assert.equal(doc.completeness, 'PARTIAL');
});

test('PR-02 is labeled where config is missing (EBITDA unavailable, not zero)', () => {
  const doc = gen('PR-02', { config: {} });
  const e = doc.kpis.find((x) => x.id === 'ebitda');
  assert.equal(e.value, null); assert.equal(e.basis, 'UNAVAILABLE');
  assert.ok(doc.dataQuality.some((d) => d.code.startsWith('CONFIG_')));
  const withCfg = gen('PR-02');
  assert.notEqual(withCfg.kpis.find((x) => x.id === 'ebitda').value, null);
});

test('filters narrow the dataset consistently (payer, surgeon, paymentStatus)', () => {
  const all = gen('PR-03');
  const med = gen('PR-03', { filters: { payer: 'Synthetic Medicare' } });
  assert.ok(med.sections[0].rows.length > 0 && med.sections[0].rows.length < all.sections[0].rows.length);
  assert.ok(med.sections[0].rows.every((r) => r.payer === 'Synthetic Medicare'));
  const unpaid = gen('PR-04', { filters: { paymentStatus: 'UNPAID' } });
  const st = unpaid.sections.find((s) => s.id === 'byState');
  assert.equal(st.totals.cases, st.rows.find((r) => r.state === 'Unpaid').cases);
  assert.deepEqual(unpaid.filters, { paymentStatus: 'UNPAID' });
});

test('facility isolation: other facility cases never appear', () => {
  const doc = gen('PR-03');
  const ids = new Set(CASES.filter((s) => s.facility_id !== FACILITY.id).map((s) => s.id));
  assert.ok(doc.sections[0].rows.every((r) => !ids.has(r.case_id)));
});

for (const id of Object.keys(RUNS)) {
  test(`${id}: document == print HTML == PDF == XLSX == CSV`, async () => {
    const doc = gen(id);
    const tables = doc.sections.filter((s) => s.type === 'table');
    const html = documentToHtml(doc, { includePhi: true });
    const { bytes } = documentToPdf(doc, { includePhi: true, orientation: 'landscape' });
    const pdfText = (await pdfPages(bytes)).flat().join('\n');
    const { buffer, tableLayout } = await documentToXlsx(doc, { includePhi: true });
    const wb = readXlsx(buffer);
    for (const t of tables) {
      const L = tableLayout[t.id];
      const ws = wb.Sheets[L.sheet];
      assert.equal(L.lastData - L.firstData + 1 - L.subtotalRows.length, t.rows.length, `${t.id} xlsx rows`);
      for (const c of t.columns.filter((x) => x.total === 'sum')) {
        if (!t.rows.length) continue;
        const docTotal = t.totals[c.key];
        const shown = formatValue(docTotal, c.format);
        assert.ok(html.includes(shown), `${t.id}.${c.key} total in HTML (${shown})`);
        assert.ok(pdfText.includes(shown), `${t.id}.${c.key} total in PDF (${shown})`);
        const col = colLetter(L.columns.indexOf(c.key) + 1);
        const cell = ws[`${col}${L.totalRow}`];
        if (L.columns.indexOf(c.key) === 0) continue;
        assert.equal(toCents(cell.v), toCents(docTotal ?? 0), `${t.id}.${c.key} xlsx cached total`);
        assert.equal(toCents(sumRange(ws, col, L.firstData, L.lastData, { skipRows: L.subtotalRows })), toCents(docTotal ?? 0), `${t.id}.${c.key} xlsx formula range`);
      }
    }
    for (const k of doc.kpis.filter((x) => x.format === 'currency')) {
      assert.ok(pdfText.includes(formatValue(k.value, 'currency')), `${id} KPI ${k.id} in PDF`);
    }
    const ct = csvTableFor(doc);
    const csv = documentToCsv(doc, { includePhi: true });
    const [header, ...rows] = parseCsv(csv.csv);
    assert.equal(rows.length, ct.rows.length, `${id} csv rows`);
    for (const c of ct.columns.filter((x) => x.total === 'sum' && x.format === 'currency')) {
      const i = header.indexOf(c.key);
      const s = rows.reduce((a, r) => a + (r[i] === '' ? 0 : toCents(r[i])), 0);
      assert.equal(s, toCents(ct.totals[c.key] ?? 0), `${id} csv ${c.key}`);
    }
    assert.ok(html.includes('SYNTHETIC DEMONSTRATION DATA'));
  });
}

test('empty dataset produces a valid document in every format (no crash, zero rows)', async () => {
  for (const id of Object.keys(RUNS)) {
    const doc = generateReport(id, { cases: [], facility: FACILITY, asOf: AS_OF, ...RUNS[id] });
    documentToHtml(doc); documentToCsv(doc);
    const { pageCount } = documentToPdf(doc);
    assert.ok(pageCount >= 1);
    await documentToXlsx(doc);
  }
});

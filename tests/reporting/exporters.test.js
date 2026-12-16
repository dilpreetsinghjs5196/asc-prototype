import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReportDocument, table, chart, kpi, dq, documentFingerprint, sumColumn } from '../../src/reporting/dataset/reportDocument.js';
import { resolvePeriod, previousPeriod } from '../../src/reporting/dataset/period.js';
import { documentToCsv } from '../../src/reporting/export/csvExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { formatValue } from '../../src/reporting/export/format.js';
import { SYNTHETIC_BANNER } from '../../src/reporting/version.js';
import { parseCsv, toCents, readXlsx, sumRange, pdfPages, colLetter } from './_helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LONG = 'Synthetic Surgeon With An Exceptionally Long Hyphenated Professional Name-Smith-Johnson-Williams-Brown, MD, PhD, FACS';
const INJECT = ['=HYPERLINK("http://evil.test","click")', '+cmd|" /C calc"!A0', '-2+3', '@SUM(A1:A2)'];

function stressDoc({ rows = 2600, synthetic = true } = {}) {
  const data = Array.from({ length: rows }, (_, i) => ({
    case_ref: `SYN-${String(i + 1).padStart(5, '0')}`,
    date_of_service: `2026-0${1 + (i % 9)}-1${i % 10}`,
    surgeon: i % 97 === 0 ? LONG : `Synthetic Surgeon ${1 + (i % 6)}`,
    payer: i < INJECT.length ? INJECT[i] : ['Synthetic Commercial', 'Synthetic Medicare'][i % 2],
    amount: i % 50 === 0 ? null : (i % 13 === 0 ? -(i % 7) - 0.37 : Math.round((100 + (i * 7.31) % 900) * 100) / 100),
    minutes: 30 + (i % 5) * 15,
    pct: (i % 100) + 0.5,
  }));
  const detail = table('detail', 'Case detail', [
    { key: 'case_ref', label: 'Case', format: 'text', phi: true },
    { key: 'date_of_service', label: 'Date of service', format: 'date', phi: true },
    { key: 'surgeon', label: 'Surgeon', format: 'text' },
    { key: 'payer', label: 'Payer', format: 'text' },
    { key: 'amount', label: 'Amount', format: 'currency', total: 'sum' },
    { key: 'minutes', label: 'Minutes', format: 'minutes', total: 'sum' },
    { key: 'pct', label: 'Pct', format: 'percent' },
  ], data);
  detail.detail = true;
  const grouped = [...data.slice(0, 40)].sort((a, b) => a.surgeon.localeCompare(b.surgeon));
  const bySurgeon = table('bySurgeon', 'By surgeon (subtotals)', [
    { key: 'surgeon', label: 'Surgeon', format: 'text' },
    { key: 'amount', label: 'Amount', format: 'currency', total: 'sum' },
  ], grouped.map((r) => ({ surgeon: r.surgeon, amount: r.amount })), { subtotalBy: 'surgeon' });
  bySurgeon.sheet = 'Surgeon Breakdown';
  const empty = table('empty', 'Empty table', [{ key: 'x', label: 'X', format: 'currency', total: 'sum' }], []);
  const period = resolvePeriod({ type: 'MONTHLY', anchorDate: '2026-11-15', timezone: 'America/New_York' });
  return createReportDocument({
    definition: { id: 'TEST-01', inventoryId: 'T1', name: 'Exporter Stress Test', category: 'surgical_cases', reportVersion: '1.0.0', methodology: 'Test document.', containsPatientLevelRows: true },
    facility: { id: 'fac', name: 'Synthetic ASC — North', timezone: 'America/New_York' },
    period, asOf: '2026-12-12', generatedAt: '2026-12-14T10:00:00.000Z', filters: { payer: 'All' },
    kpis: [kpi('total', 'Total amount', detail.totals.amount, 'currency', 'ACTUAL'), kpi('missing', 'Unavailable metric', null, 'currency', 'EXPECTED', 'Not captured')],
    sections: [chart('c1', 'Monthly amount', 'bar', ['Jan', 'Feb'], [{ name: 'Amount', values: [100, -20] }]), detail, bySurgeon, empty],
    dataQuality: [dq('WARNING', 'NULL_AMOUNT', 'Rows without amount', data.filter((r) => r.amount === null).length)],
    missingData: [{ metric: 'Unavailable metric', reason: 'Not captured by source system' }],
    synthetic, caseIds: data.map((r) => r.case_ref), executiveSummary: ['Synthetic stress document — 2,600 rows.'],
  });
}

const DOC = stressDoc();
const detailOf = (d) => d.sections.find((s) => s.id === 'detail');

test('document totals are exact cent sums and skip unavailable values', () => {
  const t = detailOf(DOC);
  const cents = t.rows.filter((r) => r.amount !== null).reduce((a, r) => a + toCents(r.amount), 0);
  assert.equal(toCents(t.totals.amount), cents);
  assert.equal(t.missingInTotals.amount, t.rows.filter((r) => r.amount === null).length);
  assert.equal(sumColumn([], 'amount', 'currency').value, null);
  assert.equal(DOC.kpis[1].basis, 'UNAVAILABLE');
  assert.equal(DOC.kpis[1].value, null);
  assert.ok(!JSON.stringify(DOC.provenance).includes('SYN-0'), 'provenance must not carry case identifiers');
});

test('period resolution: month, quarter, YTD, week, custom and previous period', () => {
  assert.deepEqual([DOC.period.start, DOC.period.end], ['2026-11-01', '2026-11-30']);
  const q = resolvePeriod({ type: 'QUARTERLY', anchorDate: '2026-02-28' });
  assert.deepEqual([q.start, q.end], ['2026-01-01', '2026-03-31']);
  const w = resolvePeriod({ type: 'WEEKLY', anchorDate: '2026-11-01' }); // Sunday (DST end) -> Mon 2026-10-26
  assert.deepEqual([w.start, w.end], ['2026-10-26', '2026-11-01']);
  assert.equal(resolvePeriod({ type: 'YTD', anchorDate: '2026-03-08' }).days, 67);
  assert.equal(previousPeriod(resolvePeriod({ type: 'MONTHLY', anchorDate: '2026-03-15' })).end, '2026-02-28');
  assert.throws(() => resolvePeriod({ type: 'CUSTOM', start: '2026-02-01', end: '2026-01-01' }));
});

test('CSV: complete dataset, stable keys, exact totals, injection neutralised, PHI minimised, synthetic marked', () => {
  const out = documentToCsv(DOC);
  const [header, ...rows] = parseCsv(out.csv);
  assert.deepEqual(header, ['data_classification', 'surgeon', 'payer', 'amount', 'minutes', 'pct']);
  assert.deepEqual(out.removedColumns, ['case_ref', 'date_of_service']);
  assert.equal(rows.length, 2600);
  assert.ok(rows.every((r) => r[0] === SYNTHETIC_BANNER));
  const sum = rows.reduce((a, r) => a + (r[3] === '' ? 0 : toCents(r[3])), 0);
  assert.equal(sum, toCents(detailOf(DOC).totals.amount));
  INJECT.forEach((s, i) => assert.equal(rows[i][2], `'${s}`, `injection row ${i}`));
  assert.ok(rows.some((r) => r[3].startsWith('-')), 'negative numbers stay numeric (not prefixed)');
  const withPhi = documentToCsv(DOC, { includePhi: true });
  assert.equal(parseCsv(withPhi.csv)[0][1], 'case_ref');
  const plain = documentToCsv(stressDoc({ rows: 3, synthetic: false }));
  assert.equal(parseCsv(plain.csv)[0][0], 'surgeon');
});

test('XLSX: sheets, every row, SUBTOTAL formulas equal canonical totals, injection stored as text', async () => {
  const { buffer, sheets, tableLayout } = await documentToXlsx(DOC);
  for (const s of ['Executive Summary', 'Detailed Records', 'KPI Summary', 'Surgeon Breakdown', 'Monthly Trends', 'Data Quality', 'Report Information']) {
    assert.ok(sheets.includes(s), `missing sheet ${s}`);
  }
  const wb = readXlsx(buffer);
  const L = tableLayout.detail;
  const ws = wb.Sheets[L.sheet];
  assert.equal(L.lastData - L.firstData + 1, 2600);
  const amountCol = colLetter(L.columns.indexOf('amount') + 1);
  const total = ws[`${amountCol}${L.totalRow}`];
  assert.equal(total.f, `SUBTOTAL(9,${amountCol}${L.firstData}:${amountCol}${L.lastData})`);
  assert.equal(toCents(total.v), toCents(detailOf(DOC).totals.amount));
  assert.equal(toCents(sumRange(ws, amountCol, L.firstData, L.lastData)), toCents(total.v));
  const payerCol = colLetter(L.columns.indexOf('payer') + 1);
  INJECT.forEach((s, i) => {
    const c = ws[`${payerCol}${L.firstData + i}`];
    assert.equal(c.t, 's'); assert.equal(c.v, s); assert.ok(!c.f, 'text must never be a formula');
  });
  const formulas = Object.values(wb.Sheets).flatMap((sh) => Object.keys(sh).filter((k) => !k.startsWith('!') && sh[k].f).map((k) => sh[k].f));
  assert.ok(formulas.length > 0 && formulas.every((f) => /^SUBTOTAL\(9,[A-Z]+\d+:[A-Z]+\d+\)$/.test(f)), 'only SUBTOTAL formulas');
  assert.ok(ws['!autofilter'], 'auto filter set');
  assert.equal(ws[`${amountCol}${L.firstData}`].v, 'Unavailable'); // row 0 amount is null
  const S = tableLayout.bySurgeon;
  const ss = wb.Sheets[S.sheet];
  const grand = ss[`B${S.totalRow}`];
  assert.equal(toCents(grand.v), toCents(DOC.sections.find((s) => s.id === 'bySurgeon').totals.amount));
  assert.equal(toCents(sumRange(ss, 'B', S.firstData, S.lastData, { skipRows: S.subtotalRows })), toCents(grand.v));
  assert.equal(S.subtotalRows.length, DOC.sections.find((s) => s.id === 'bySurgeon').subtotals.length);
  sheets.forEach((s) => assert.equal(wb.Sheets[s].A1.v, SYNTHETIC_BANNER, `banner on ${s}`));
});

test('XLSX writer never reads or loads workbooks (unzipper Zip Slip path unused)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/reporting/export/xlsxExporter.js'), 'utf8');
  assert.ok(!/\.xlsx\.(load|read)|readFile|\.csv\.read/.test(src.replace(/\/\/.*$/gm, '')));
});

test('PDF: multi-page, repeated headers, page numbers, every row searchable, totals, banner on every page', async () => {
  const { bytes, pageCount, renderedRows, omittedRows } = documentToPdf(DOC, { orientation: 'landscape' });
  const pages = await pdfPages(bytes);
  assert.equal(pages.length, pageCount);
  assert.ok(pageCount > 30, `expected a long document, got ${pageCount}`);
  pages.forEach((items, i) => {
    const textOnPage = items.join(' ');
    assert.ok(textOnPage.includes(`Page ${i + 1} of ${pageCount}`), `page number on ${i + 1}`);
    assert.ok(textOnPage.includes('SYNTHETIC DEMONSTRATION DATA'), `banner on ${i + 1}`);
    assert.ok(items.filter((s) => s.trim()).length > 5, `page ${i + 1} is not blank`);
  });
  const all = pages.flat().join('\n');
  assert.equal(renderedRows.detail, 2600); assert.equal(omittedRows.detail, 0);
  assert.ok(!all.includes('SYN-00001'), 'PHI columns minimised by default');
  const headerPages = pages.filter((items) => items.includes('Surgeon') && items.includes('Amount')).length;
  assert.ok(headerPages >= pageCount - 3, `header repeated (${headerPages}/${pageCount})`);
  assert.ok(all.includes(formatValue(detailOf(DOC).totals.amount, 'currency')), 'grand total printed');
  const amounts = detailOf(DOC).rows.filter((r) => r.amount !== null).length;
  const printedAmounts = pages.flat().filter((s) => /^-?\$[\d,]+\.\d{2}$/.test(s)).length;
  assert.ok(printedAmounts >= amounts, `${printedAmounts} amounts printed for ${amounts} rows`);
  assert.ok(all.includes('Unavailable'), 'unavailable values labelled');
  assert.ok(all.includes('=HYPERLINK'), 'injection text rendered as inert text');
});

test('PDF executive edition states omitted rows and keeps full totals; A4 portrait renders', async () => {
  const { bytes, renderedRows, omittedRows } = documentToPdf(DOC, { variant: 'executive', paper: 'a4' });
  assert.equal(renderedRows.detail, 25);
  assert.equal(omittedRows.detail, 2575);
  const all = (await pdfPages(bytes)).flat().join(' ');
  assert.ok(all.includes('first 25 of 2600 rows'));
  assert.ok(all.includes(formatValue(detailOf(DOC).totals.amount, 'currency')));
});

test('print HTML: escaped, every row present, totals from the document, thead repeats', () => {
  const html = documentToHtml(DOC, { includePhi: true });
  assert.ok(html.includes('<thead>') && html.includes('display: table-header-group'));
  assert.ok(!html.includes('<script'), 'no executable markup');
  assert.ok(html.includes('SYN-02600'));
  assert.ok((html.match(/<tr>/g) || []).length >= 2600);
  assert.ok(html.includes(formatValue(detailOf(DOC).totals.amount, 'currency')));
  assert.ok(!documentToHtml(DOC).includes('SYN-00001'), 'PHI columns hidden unless authorized');
});

test('fingerprint is identical for preview, PDF, XLSX and CSV inputs (single dataset)', () => {
  const fp = documentFingerprint(DOC);
  assert.equal(fp.rowCounts.detail, 2600);
  assert.equal(fp.totals['detail.amount'], detailOf(DOC).totals.amount);
  assert.equal(fp.kpis.total, detailOf(DOC).totals.amount);
});

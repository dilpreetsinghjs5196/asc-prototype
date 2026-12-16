import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFor, LAYOUTS } from '../../src/reporting/export/layouts.js';
import { definitionsFor } from '../../src/reporting/export/definitions.js';
import { humanizeCode, formatValue } from '../../src/reporting/export/format.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { generateReport } from '../../src/reporting/generateReport.js';
import { getPriorityReports } from '../../src/reporting/registry/reportRegistry.js';
import { pdfPages } from './_helpers.mjs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases } from './_fixtures.mjs';

const CASES = reportCases({ total: 600 });
const gen = (id) => generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, period: { type: 'MONTHLY', anchorDate: '2026-11-15' }, config: { ...CONFIG, ...FORECAST_CONFIG }, synthetic: true });

test('every priority report maps to one of the seven shared layouts', () => {
  const seen = new Set();
  for (const r of getPriorityReports()) {
    const l = layoutFor({ report: { name: r.name, category: r.category } });
    assert.ok(Object.values(LAYOUTS).includes(l), r.reportId);
    seen.add(l.id);
  }
  assert.equal(layoutFor({ report: { name: 'Detailed Monthly Surgical Case Log', category: 'surgical_cases' } }).orientation, 'landscape');
  assert.equal(layoutFor({ report: { name: 'Company Valuation Report', category: 'forecasting' } }).id, 'VALUATION');
  assert.ok(seen.size >= 6);
});

test('system codes are shown in words; ordinary text and numbers untouched', () => {
  assert.equal(humanizeCode('PARTIALLY_PAID'), 'Partially paid');
  assert.equal(humanizeCode('DENIED'), 'Denied');
  assert.equal(humanizeCode('Synthetic Medicare'), 'Synthetic Medicare');
  assert.equal(humanizeCode('CPT'), 'CPT');
  assert.equal(formatValue('PAID', 'text'), 'Paid');
  assert.equal(formatValue(-57561.48, 'currency'), '-$57,561.48');
});

test('definitions are selected from the terms a report uses', () => {
  const terms = definitionsFor(gen('PR-02')).map((d) => d.term);
  assert.ok(terms.includes('Gross charges') && terms.includes('EBITDA (management basis)') && terms.includes('Basis labels'));
});

test('case log PDF: landscape by default, branded, no word split across lines, definitions present', async () => {
  const doc = gen('PR-03');
  const pdf = documentToPdf(doc);
  const pages = await pdfPages(Buffer.from(pdf.bytes));
  const text = pages.flat().join('\n');
  assert.ok(text.includes('ASCANALYST'));
  assert.ok(text.includes('Financial definitions'));
  const tables = text.slice(0, text.indexOf('Calculation methodology'));
  for (const frag of ['Gastroenterolog\n', 'Commerci\n', 'PARTIALLY_PAI']) assert.ok(!tables.includes(frag), frag);
  const html = documentToHtml(doc);
  assert.match(html, /letter landscape/);
});

test('narrative money uses the same format as tables', () => {
  const doc = gen('PR-02');
  assert.ok(!doc.executiveSummary.join(' ').includes('$-'), doc.executiveSummary.join(' '));
});

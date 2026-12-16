import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/reporting/generateReport.js';
import { documentToCsv } from '../../src/reporting/export/csvExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { FACILITY, AS_OF, FORECAST_CONFIG, reportCases } from './_fixtures.mjs';

const cases = reportCases();
const WAVE4_IDS = Array.from({ length: 11 }, (_, i) => `PR-${131 + i}`);

test('Wave 4 reports (PR-131..PR-141) generate valid documents and export across PDF, XLSX, CSV, Print', async () => {
  for (const id of WAVE4_IDS) {
    const doc = generateReport(id, {
      cases,
      facility: FACILITY,
      period: { type: 'MONTHLY', year: 2026, month: 11 },
      asOf: AS_OF,
      config: FORECAST_CONFIG,
      synthetic: true,
    });
    assert.equal(doc.report.reportId, id);
    assert.ok(Array.isArray(doc.kpis) && doc.kpis.length >= 2, `${id} should have KPIs`);
    assert.ok(Array.isArray(doc.sections) && doc.sections.length >= 1, `${id} should have sections`);

    const csvRes = documentToCsv(doc, { includePhi: true });
    assert.ok(String(csvRes.csv || csvRes.text || csvRes).length > 20, `${id} CSV non-empty`);
    const { buffer } = await documentToXlsx(doc);
    assert.ok(buffer.byteLength > 500, `${id} XLSX non-empty`);
    const { bytes } = documentToPdf(doc);
    assert.ok(bytes.byteLength > 500, `${id} PDF non-empty`);
    const html = documentToHtml(doc);
    assert.ok(html.includes(doc.report.reportId), `${id} Print HTML includes reportId`);
  }
});

test('PR-133 Surgical Schedule Delays marks UNAVAILABLE when actual_start_time is absent', () => {
  const noActual = cases.map((c) => ({ ...c, actual_start_time: null }));
  const doc = generateReport('PR-133', {
    cases: noActual,
    facility: FACILITY,
    period: { type: 'MONTHLY', year: 2026, month: 11 },
    asOf: AS_OF,
    synthetic: true,
  });
  const avgKpi = doc.kpis.find((k) => k.id === 'avgDelayMin');
  assert.equal(avgKpi.basis, 'UNAVAILABLE');
  assert.equal(avgKpi.value, null);
  assert.ok(doc.missingData.some((m) => m.metric === 'actual_start_time'));
});

test('PR-140 Duplicate Records detects exact duplicate case signatures', () => {
  const first = cases[0];
  const withDup = [...cases, { ...first, id: 'DUP-TEST-1' }];
  const doc = generateReport('PR-140', {
    cases: withDup,
    facility: FACILITY,
    period: { type: 'MONTHLY', year: 2026, month: 11 },
    asOf: AS_OF,
    synthetic: true,
  });
  const dupKpi = doc.kpis.find((k) => k.id === 'duplicateCandidates');
  assert.ok(dupKpi.value >= 1);
});

test('PR-134 Staffing Utilization maps available_minutes and occupied_minutes from PR-17', () => {
  const pr17 = generateReport('PR-17', {
    cases,
    facility: FACILITY,
    period: { type: 'MONTHLY', year: 2026, month: 11 },
    asOf: AS_OF,
    config: FORECAST_CONFIG,
    synthetic: true,
  });
  const pr134 = generateReport('PR-134', {
    cases,
    facility: FACILITY,
    period: { type: 'MONTHLY', year: 2026, month: 11 },
    asOf: AS_OF,
    config: FORECAST_CONFIG,
    synthetic: true,
  });
  const staffedHours = pr134.kpis.find((k) => k.id === 'staffedHours').value;
  const staffedUtilPct = pr134.kpis.find((k) => k.id === 'staffedUtilPct').value;
  const pr17AvailMin = pr17.kpis.find((k) => k.id === 'availableMinutes').value;
  const pr17UtilPct = pr17.kpis.find((k) => k.id === 'utilizationPct').value;
  assert.ok(staffedHours > 0);
  assert.equal(staffedHours, Math.round((pr17AvailMin / 60) * 100) / 100);
  assert.equal(staffedUtilPct, pr17UtilPct);
});

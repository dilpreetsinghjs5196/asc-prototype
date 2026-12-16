import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateReport } from '../../src/reporting/generateReport.js';
import { toReportConfig } from '../../src/reporting/inputs/toReportConfig.js';
import { computeEffectiveReportStatus } from '../../src/reporting/center/dataReadiness.js';
import { getPriorityReports, getReportById } from '../../src/reporting/registry/reportRegistry.js';
import { documentToCsv } from '../../src/reporting/export/csvExporter.js';
import { documentToXlsx } from '../../src/reporting/export/xlsxExporter.js';
import { documentToPdf } from '../../src/reporting/export/pdfExporter.js';
import { documentToHtml } from '../../src/reporting/export/printRenderer.js';
import { AS_OF, CONFIG, FACILITY, reportCases } from './_fixtures.mjs';

const NOV = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const gen = (id, cases, config = {}, asOf = AS_OF) => generateReport(id, { cases, facility: FACILITY, period: NOV, asOf, config, synthetic: true });
const k = (doc, id) => doc.kpis.find((x) => x.id === id);
const rows = (doc, id) => doc.sections.find((s) => s.id === id).rows;

const mk = (id, over) => ({
  id, facility_id: FACILITY.id, date: '2026-11-10', status: 'Completed', doctor_name: 'Dr. Test', payer: 'Payer A',
  billed_amount: 5000, expected_reimbursement: 1000, insurance_paid: 0, patient_paid: 0, ...over,
});

test('every Wave 6 report exports in all four formats', async () => {
  const cases = reportCases({ total: 300 });
  for (let n = 167; n <= 172; n += 1) {
    const doc = gen(`PR-${n}`, cases, CONFIG);
    assert.ok(String(documentToCsv(doc).csv ?? documentToCsv(doc)).length > 20, doc.report.reportId);
    assert.ok((await documentToXlsx(doc)).buffer.byteLength > 500);
    assert.ok(documentToPdf(doc).bytes.byteLength > 500);
    assert.ok(documentToHtml(doc).includes(`PR-${n}`));
  }
});

test('PR-167 counts only claims waiting on the payer and ages them from the date of service', () => {
  const doc = gen('PR-167', [
    mk(1, { claim_status: 'SUBMITTED', insurance_paid: 400 }),
    mk(2, { claim_status: 'BILLED', payer: 'Payer B' }),
    mk(3, { claim_status: 'PAID', insurance_paid: 1000 }),
    mk(4, { claim_status: 'DENIED' }),
    mk(5, { claim_status: 'SUBMITTED', status: 'Cancelled' }),
  ], {}, '2026-12-20');
  assert.equal(k(doc, 'pendingClaims').value, 2);
  assert.equal(k(doc, 'openAmount').value, 1600);
  assert.equal(k(doc, 'averageAge').value, 40);
  assert.deepEqual(rows(doc, 'byAge').map((r) => r.claims), [0, 2, 0, 0]);
});

test('PR-168 groups denials by reason code and reports uncoded claims', () => {
  const doc = gen('PR-168', [
    mk(1, { claim_status: 'DENIED', carc_codes: 'CO-197, CO-16' }),
    mk(2, { claim_status: 'REJECTED', carc_codes: ['CO-16'] }),
    mk(3, { claim_status: 'DENIED', carc_codes: null }),
    mk(4, { claim_status: 'PAID', carc_codes: 'CO-45', insurance_paid: 1000 }),
  ]);
  assert.equal(k(doc, 'deniedClaims').value, 3);
  assert.equal(k(doc, 'claimsWithReason').value, 2);
  const reasons = rows(doc, 'byReason');
  assert.deepEqual(reasons.map((r) => [r.code, r.claims]), [['CO-16', 2], ['CO-197', 1]]);
  assert.equal(reasons[1].reason, 'Authorization missing');
  assert.match(doc.missingData[0].reason, /1 of 3/);
});

test('PR-169 measures realization on settled claims only', () => {
  const doc = gen('PR-169', [
    mk(1, { claim_status: 'PAID', insurance_paid: 800, remittance_date: '2026-11-30' }),
    mk(2, { claim_status: 'DENIED' }),
    mk(3, { claim_status: 'SUBMITTED' }),
  ]);
  const [r] = rows(doc, 'byPayer');
  assert.deepEqual([r.cases, r.settled, r.expected, r.collected, r.variance, r.realization_pct, r.avg_days_to_pay], [3, 2, 2000, 800, -1200, 40, 20]);
  const open = gen('PR-169', [mk(3, { claim_status: 'SUBMITTED' })]);
  assert.equal(k(open, 'realizationPct').value, null);
});

test('PR-170 reports block use per surgeon and is unavailable without a schedule', () => {
  const cases = [mk(1, { or_room: '1', actual_duration_minutes: 120 })];
  const blockSchedule = [{ date: '2026-11-10', room: '1', surgeon: 'Dr. Test', minutes: 240 }];
  assert.equal(k(gen('PR-170', cases, { blockSchedule }), 'utilizationPct').value, 50);
  assert.equal(k(gen('PR-170', cases), 'utilizationPct').value, null);
});

test('PR-171 divides EBITDA by payments due in the period and never guesses', () => {
  const cases = [mk(1, { claim_status: 'PAID', insurance_paid: 1000, supplies_cost: 100, implants_cost: 0, actual_labor_cost: 0, actual_room_cost: 0 })];
  const withDebt = (payments) => gen('PR-171', cases, { opexByMonth: { '2026-11': 300 }, debt: { principal: 9000, payments } });
  const doc = withDebt([{ date: '2026-11-15', principal: 200, interest: 100 }, { date: '2026-12-15', amount: 300 }]);
  const ebitda = k(doc, 'ebitda').value;
  assert.ok(ebitda > 0);
  assert.equal(k(doc, 'debtService').value, 300);
  assert.equal(k(doc, 'dscr').value, Math.round((ebitda / 300) * 100) / 100);
  for (const bad of [[], [{ date: '2026-12-15', amount: 300 }], [{ date: '2026-11-15', amount: 300 }, { date: 'soon', amount: 1 }]]) {
    const d = withDebt(bad);
    assert.equal(k(d, 'dscr').value, null);
    assert.ok(d.missingData.length > 0);
  }
  assert.equal(k(gen('PR-171', cases, { debt: { payments: [{ date: '2026-11-15', amount: 300 }] } }), 'dscr').value, null);
});

test('PR-172 lists months without an input instead of treating them as zero', () => {
  const run = (config) => generateReport('PR-172', { cases: [], facility: FACILITY, period: { type: 'QUARTERLY', anchorDate: '2026-11-15' }, asOf: AS_OF, config });
  const doc = run({ capexByMonth: { '2026-10': 1000.1, '2026-11': 0, '2026-09': 999 } });
  assert.equal(k(doc, 'capexSpent').value, 1000.1);
  assert.equal(k(doc, 'monthsMissing').value, 1);
  assert.match(doc.missingData[0].reason, /2026-12/);
  assert.equal(k(run({}), 'capexSpent').value, null);
});

test('approved debt and CapEx inputs reach the reports and unlock their status', () => {
  const row = (over) => ({ status: 'APPROVED', effective_date: '2026-01-01', version: 1, label: '', ...over });
  const { config } = toReportConfig([
    row({ input_key: 'DEBT_SCHEDULE', label: 'Bank A', value_json: { principal: 1000, payments: [{ date: '2026-11-01', amount: 10 }] } }),
    row({ input_key: 'DEBT_SCHEDULE', label: 'Bank B', value_json: { principal: 500, payments: [{ date: '2026-11-02', amount: 20 }] } }),
    row({ input_key: 'CAPEX_ACTUAL', value_numeric: 700, period_start: '2026-11-01', period_end: '2026-11-30' }),
    row({ input_key: 'CAPEX_ACTUAL', value_numeric: 999, period_start: '2026-10-01', period_end: '2026-10-31', status: 'DRAFT' }),
  ], { asOf: AS_OF });
  assert.equal(config.debt.principal, 1500);
  assert.equal(config.debt.payments.length, 2);
  assert.deepEqual(config.capexByMonth, { '2026-11': 700 });
  assert.equal(computeEffectiveReportStatus(getReportById('PR-172'), { finConfig: {} }), 'REQUIRES_ADDITIONAL_DATA');
  assert.equal(computeEffectiveReportStatus(getReportById('PR-172'), { finConfig: config }), 'AVAILABLE');
});

test('every report is registered in the database access list at the level the app uses', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const granted = new Map();
  fs.readdirSync(dir).filter((f) => !f.includes('_down') && /^1(8|9)\d_/.test(f)).sort().forEach((f) => {
    for (const m of fs.readFileSync(new URL(f, dir), 'utf8').matchAll(/\('(PR-\d+)',\s*'(OPERATIONAL|FINANCIAL|EXECUTIVE)'/g)) granted.set(m[1], m[2]);
  });
  for (const r of getPriorityReports()) assert.equal(granted.get(r.reportId), r.accessLevel, r.reportId);
});

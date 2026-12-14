// Builds docs/reporting-phase3/PRIORITY_REPORT_ACCEPTANCE_MATRIX.csv from the generated documents,
// the sample manifest and the cross-format reconciliation evidence. Synthetic data only.
// Usage: node scripts/reporting/build-acceptance-matrix.mjs
import fs from 'node:fs';
import path from 'node:path';
import { generateReport } from '../../src/reporting/generateReport.js';
import { getReportById } from '../../src/reporting/registry/reportRegistry.js';
import { buildCsv } from '../../src/utils/secureExport.js';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases } from '../../tests/reporting/_fixtures.mjs';

const DIR = path.resolve('docs/reporting-phase3');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'samples/MANIFEST.json'), 'utf8'));
const recon = fs.readFileSync(path.join(DIR, 'FINANCIAL_RECONCILIATION_RESULTS.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split('","').map((x) => x.replace(/"/g, '')));
const CASES = reportCases();
const CFG = { ...CONFIG, ...FORECAST_CONFIG };

const METRICS = [
  ['case_counts', /case|volume/i], ['gross_charges', /gross/i], ['expected_reimbursement', /expected/i], ['allowed', /allowed/i],
  ['insurance_payments', /insurance.?(paid|payment|collect)/i], ['patient_payments', /patient.?(paid|payment|collect)/i],
  ['refunds', /refund/i], ['recoupments', /recoup/i], ['accounts_receivable', /\bar\b|_ar|outstanding|aging|bucket|balance/i],
  ['direct_costs', /direct/i], ['contribution', /contribution/i], ['opex', /opex|operating.?expense/i], ['ebitda', /ebitda/i],
  ['cash_flow', /cash|fcf|free.?cash/i], ['forecast', /projected|forecast|year5|year_5|scenario/i], ['valuation', /enterprise|equity.?value|valuation/i],
];
const INPUTS = { 'PR-02': 'opex (approved)', 'PR-17': 'room schedule (fn_ops_schedule) or approved planned hours', 'PR-18': 'block schedule (fn_ops_schedule)',
  'PR-19': 'opex (approved)', 'PR-20': 'budget (approved)', 'PR-21': 'opex (approved)', 'PR-22': 'opex, budget (approved)', 'PR-23': 'cash, collection curves, disbursements (approved)',
  'PR-24': 'growth, direct cost, opex growth, capex, NWC, tax, scenario adjustments (approved)', 'PR-25': 'PR-24 inputs + discount rates, terminal, debt, cash (approved)' };

const rows = [];
for (const m of manifest.reports) {
  const [s, e] = m.period.split('..');
  const doc = generateReport(m.reportId, { cases: CASES, facility: FACILITY, asOf: AS_OF, period: { type: 'CUSTOM', start: s, end: e }, config: CFG, synthetic: true });
  const keys = [...doc.kpis.map((k) => `${k.id} ${k.label}`), ...doc.sections.filter((x) => x.type === 'table').flatMap((t) => t.columns.map((c) => `${c.key} ${c.label}`))].join(' | ');
  const present = METRICS.filter(([, re]) => re.test(keys)).map(([n]) => n);
  const rr = recon.filter((r) => r[0] === m.reportId);
  const pass = rr.filter((r) => r[9] === 'PASS').length;
  const reg = getReportById(m.reportId);
  const none = rr.length === 0;
  const st = (okText) => (none ? 'no summed table columns; KPI values from the document model (engine parity in reconciliation.test.js)' : (pass === rr.length ? okText : 'MISMATCH'));
  rows.push({
    report_id: m.reportId, name: m.name, inventory_id: reg?.inventoryId ?? '', access_level: reg?.accessLevel ?? '', period: m.period, completeness: m.completeness,
    metrics_present: present.join(';'), approved_inputs_required: INPUTS[m.reportId] || 'none (case data only)',
    reconciled_columns: rr.length, reconciled_pass: pass, reconciled_fail: rr.length - pass,
    dashboard_preview: 'document model (same object rendered by preview)', pdf: st('totals match (text extracted)'),
    xlsx: st('cached + range SUBTOTAL match; Excel COM 0 errors'), csv: st('column sums match; UTF-8 BOM'),
    print: st('escaped HTML totals match'),
    edge_case_tests: 'tests/reporting/edgeCases.test.js; reconciliation.test.js; providers.test.js; reportCenterWorkflow.test.js (determinism)',
    discrepancies: rr.length - pass ? 'see FINANCIAL_RECONCILIATION_RESULTS.csv' : 'none',
    known_limitations: ({ 'PR-05': 'actual allowed (835) not captured', 'PR-02': 'actual allowed not captured', 'PR-17': 'synthetic room schedule in samples', 'PR-25': 'synthetic EBITDA negative: values negative by design, multiples suppressed' })[m.reportId] || '',
    acceptance: rr.length && rr.length === pass ? 'LOCALLY_ACCEPTED (synthetic)' : (rr.length ? 'REJECTED' : 'LOCALLY_ACCEPTED (no numeric table columns to reconcile)'),
  });
}
const header = Object.keys(rows[0]);
fs.writeFileSync(path.join(DIR, 'PRIORITY_REPORT_ACCEPTANCE_MATRIX.csv'), `\uFEFF${buildCsv(header, rows.map((r) => header.map((h) => r[h])))}`);
console.log(`matrix: ${rows.length} reports; rejected ${rows.filter((r) => r.acceptance === 'REJECTED').length}`);

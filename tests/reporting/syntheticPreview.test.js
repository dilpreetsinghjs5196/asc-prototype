// The isolated synthetic preview backend (src/preview) behaves like the real server rules it stands in for,
// and the report engine produces the forecast/valuation screens from its approved inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as B from '../../src/preview/syntheticBackend.js';
import { setFinancialInputClient, loadReportConfig } from '../../src/reporting/inputs/financialInputService.js';
import { setOperationalClient, loadOperationalConfig } from '../../src/reporting/inputs/operationalService.js';
import { generateReport } from '../../src/reporting/generateReport.js';

const [A, Bfac] = B.FACILITIES.map((f) => f.id);
const rpc = (n, a) => B.supabase.rpc(n, a);
setFinancialInputClient(B.supabase);
setOperationalClient(B.supabase);

test('preview: facility isolation and role levels', async () => {
  B.setPreviewUser('syn-adminB');
  assert.equal(B.casesFor(A).length, 0, 'non-member sees no cases');
  assert.equal((await rpc('fn_authorize_report', { p_facility_id: A, p_report_id: 'PR-01' })).data.allowed, false);
  assert.ok(B.casesFor(Bfac).length > 0);
  B.setPreviewUser('syn-viewer');
  assert.equal((await rpc('fn_authorize_report', { p_facility_id: A, p_report_id: 'PR-19' })).data.reason, 'ROLE_NOT_PERMITTED');
  const fin = (await rpc('fn_fin_inputs_list', { p_facility_id: A })).data;
  assert.ok(fin.every((r) => r.input_key.startsWith('OPS_')), 'viewer reads operational inputs only');
});

test('preview: approval workflow, author cannot approve, supersession', async () => {
  B.setPreviewUser('syn-finance');
  const s = (await rpc('fn_fin_input_save', { p_facility_id: A, p_input: { input_key: 'TAX_RATE_PCT', value_numeric: 21, classification: 'ASSUMPTION', source: 'MANUAL_ENTRY', effective_date: '2026-12-01' } })).data;
  assert.equal(s.ok, true);
  assert.equal((await rpc('fn_fin_input_submit', { p_input_id: s.id })).data.ok, true);
  assert.equal((await rpc('fn_fin_input_review', { p_input_id: s.id, p_decision: 'APPROVE' })).data.reason, 'FINANCE_APPROVER_ROLE_REQUIRED');
  B.setPreviewUser('syn-scheduler');
  assert.equal((await rpc('fn_fin_input_save', { p_facility_id: A, p_input: { input_key: 'OPEX_RENT', value_numeric: 1 } })).data.reason, 'FINANCE_EDITOR_ROLE_REQUIRED');
  B.setPreviewUser('syn-cfo');
  assert.equal((await rpc('fn_fin_input_review', { p_input_id: s.id, p_decision: 'APPROVE' })).data.ok, true);
  const list = (await rpc('fn_fin_inputs_list', { p_facility_id: A })).data.filter((r) => r.input_key === 'TAX_RATE_PCT');
  assert.equal(list.filter((r) => r.status === 'APPROVED').length, 2, 'separate lineage: both approved (no silent overwrite)');
  B.setPreviewUser('syn-director');
  const pend = (await rpc('fn_fin_inputs_list', { p_facility_id: A })).data.find((r) => r.input_key === 'OPS_PLANNED_ROOM_HOURS_PER_DAY' && r.status === 'PENDING_APPROVAL');
  assert.equal((await rpc('fn_fin_input_review', { p_input_id: pend.id, p_decision: 'APPROVE' })).data.ok, true, 'clinical director approves operational input');
});

test('preview: approved inputs drive cash flow, five-year forecast, scenarios and valuation', async () => {
  B.setPreviewUser('syn-cfo');
  const period = { type: 'MONTHLY', start: '2026-11-01', end: '2026-11-30' };
  const fin = await loadReportConfig(A, { asOf: '2026-11-30' });
  const ops = await loadOperationalConfig(A, period);
  assert.ok(fin.ok && ops.ok);
  const config = { ...ops.config, ...fin.config };
  for (const id of ['PR-17', 'PR-23', 'PR-24', 'PR-25']) {
    const d = generateReport(id, { cases: B.casesFor(A), facility: B.FACILITIES[0], asOf: '2026-11-30', period, config, synthetic: true });
    assert.ok(d.sections.some((s) => s.type === 'table' && s.rows.length > 0), `${id} has data`);
  }
  const pr24 = generateReport('PR-24', { cases: B.casesFor(A), facility: B.FACILITIES[0], asOf: '2026-11-30', period, config, synthetic: true });
  assert.ok(JSON.stringify(pr24).includes('CONSERVATIVE') && JSON.stringify(pr24).includes('OPTIMISTIC'));
});

test('preview: exports are audited and listed in history', async () => {
  B.setPreviewUser('syn-cfo');
  const rec = (await rpc('fn_record_report_run', { p_facility_id: A, p_report_id: 'PR-02', p_export_format: 'PDF', p_succeeded: true })).data;
  assert.equal(rec.recorded, true);
  assert.ok((await rpc('fn_list_report_runs', { p_facility_id: A, p_limit: 5 })).data.some((r) => r.execution_id === rec.execution_id));
  assert.equal((await rpc('fn_list_report_runs', { p_facility_id: Bfac })).error?.message, 'permission denied (synthetic preview)');
});

test('preview: PR-11 shows the short-paid claims to the cent; documents carry the synthetic label', () => {
  B.setPreviewUser('syn-cfo');
  const cases = B.casesFor(A);
  const d = generateReport('PR-11', { cases, facility: B.FACILITIES[0], asOf: '2026-12-15', period: { type: 'MONTHLY', anchorDate: '2026-10-15' }, synthetic: true });
  const short = cases.filter((c) => B.SHORT_PAID.has(c.id) && c.date.startsWith('2026-10'));
  assert.ok(short.length > 0, 'fixture has short-paid claims in October');
  assert.equal(d.kpis.find((k) => k.id === 'underpaidClaims').value, short.length);
  const cents = short.reduce((a, c) => a + Math.round(B.SHORT_PAID.get(c.id) * 100), 0);
  assert.equal(Math.round(d.kpis.find((k) => k.id === 'underpaymentAmount').value * 100), cents);
  assert.equal(d.synthetic, true);
  const view = fs.readFileSync(new URL('../../src/preview/PreviewApp.jsx', import.meta.url), 'utf8');
  assert.match(view, /enabled synthetic \/>/);
});

test('preview answers every server check the report code makes; CSV authorization refuses non-members', async () => {
  const files = ['reporting/reportService.js', 'reporting/inputs/financialInputService.js', 'reporting/inputs/operationalService.js', 'utils/secureExport.js'];
  const names = new Set(files.flatMap((f) => [...fs.readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8').matchAll(/rpc\('(fn_\w+)'/g)].map((m) => m[1])));
  assert.ok(names.size >= 12, [...names].join());
  B.setPreviewUser('syn-cfo');
  for (const n of names) {
    const r = await rpc(n, { p_facility_id: A, p_start: '2026-11-01', p_end: '2026-11-02', p_input: {} });
    assert.doesNotMatch(r.error?.message || '', /Not available in synthetic preview/, n);
  }
  assert.equal((await rpc('fn_authorize_export', { p_facility_id: A, p_contains_phi: true })).data.phi_allowed, false);
  assert.equal((await rpc('fn_authorize_export', { p_facility_id: Bfac })).data.allowed, false);
});

test('preview is isolated from production builds and real backends', () => {
  const src = fs.readFileSync(new URL('../../src/preview/syntheticBackend.js', import.meta.url), 'utf8');
  assert.match(src, /import\.meta\.env\?\.PROD\) throw/);
  assert.doesNotMatch(src, /fetch\(|createClient|VITE_SUPABASE/);
  const cfg = fs.readFileSync(new URL('../../vite.preview.config.js', import.meta.url), 'utf8');
  assert.match(cfg, /command !== 'serve'\) throw/);
  assert.match(cfg, /envPrefix: 'PREVIEW_ONLY_'/);
  const mainCfg = fs.readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');
  assert.doesNotMatch(mainCfg, /preview/);
  const app = fs.readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /src\/preview|\.\/preview\//, 'real app never imports the preview');
});

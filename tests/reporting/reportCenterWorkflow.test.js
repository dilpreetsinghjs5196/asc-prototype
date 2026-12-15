// Phase 3 §5: Report Center workflows, end to end WITHOUT a browser (component/integration level).
// Server decisions are injected fakes here; the real SQL decisions are covered by tests/db (181, 183, 184).
// Browser E2E is NOT covered by this file (no browser backend available locally).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterReports } from '../../src/reporting/center/reportCatalog.js';
import { getReportRegistry } from '../../src/reporting/registry/reportRegistry.js';
import { canRoleAccess } from '../../src/reporting/reportAccess.js';
import { generateReport } from '../../src/reporting/generateReport.js';
import { exportReport } from '../../src/reporting/reportService.js';
import { setFinancialInputClient, loadReportConfig, saveInput, submitInput, reviewInput, inputHistory } from '../../src/reporting/inputs/financialInputService.js';
import ExcelJS from 'exceljs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases } from './_fixtures.mjs';

const REG = getReportRegistry();
const CASES = reportCases({ total: 600 });
const M = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const GEN_AT = '2026-12-14T12:00:00.000Z';
const gen = (id, x = {}) => generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, period: M, synthetic: true, generatedAt: GEN_AT, ...x });

async function cellValues(bytes) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes));
  const out = [];
  wb.eachSheet((ws) => ws.eachRow((r, i) => out.push([ws.name, i, JSON.stringify(r.values)])));
  return out;
}

function deps(log = { runs: [], downloads: [], audits: [] }, { allowed = true, failAudit = false } = {}) {
  return {
    log,
    d: {
      authorizeReport: async () => (allowed ? { allowed: true, phi_allowed: false, role: 'cfo' } : { allowed: false, reason: 'ROLE_NOT_PERMITTED' }),
      authorizeExport: async () => ({ allowed: true, phi_allowed: false, role: 'cfo' }),
      audit: async (e) => { log.audits.push(e); return failAudit ? null : { ok: true }; },
      recordRun: async (r) => { log.runs.push(r); return { recorded: true, execution_id: `run-${log.runs.length}` }; },
      phiExportsEnabled: async () => false,
      download: (name, bytes) => log.downloads.push({ name, bytes }),
    },
  };
}

test('search, category filter, priority/all and favorites-first ordering', () => {
  assert.equal(filterReports(REG).length, 130);
  assert.equal(filterReports(REG, { showAll: true }).length, 188);
  const s = filterReports(REG, { search: 'valuation' });
  assert.ok(s.length >= 1 && s.every((r) => /valuation/i.test(`${r.name} ${r.reportId} ${r.inventoryId}`)));
  const cat = REG.find((r) => r.reportId === 'PR-19').category;
  assert.ok(filterReports(REG, { category: cat }).every((r) => r.category === cat));
  const fav = filterReports(REG, { favorites: ['PR-25', 'PR-07'] });
  assert.deepEqual(fav.slice(0, 2).map((r) => r.reportId), ['PR-07', 'PR-25']);
  assert.deepEqual(filterReports(REG, { search: 'zz-no-such-report' }), []);
});

test('favorites never grant access: a viewer still cannot open a financial report', () => {
  const pr25 = filterReports(REG, { favorites: ['PR-25'] })[0];
  assert.equal(pr25.reportId, 'PR-25');
  assert.equal(canRoleAccess('viewer', pr25), false);
});

test('facility, date and report filters change the dataset deterministically', () => {
  const nov = gen('PR-03');
  const oct = gen('PR-03', { period: { type: 'MONTHLY', anchorDate: '2026-10-15' } });
  assert.deepEqual([nov.period.start, nov.period.end], ['2026-11-01', '2026-11-30']);
  assert.notEqual(nov.sections.find((s) => s.type === 'table').rows.length, 0);
  assert.notDeepEqual(nov.kpis, oct.kpis);
  const surgeon = nov.sections.find((s) => s.type === 'table').rows[0].surgeon;
  const one = gen('PR-03', { filters: { surgeon } });
  assert.ok(one.sections.find((s) => s.type === 'table').rows.length < nov.sections.find((s) => s.type === 'table').rows.length);
  // The fixture holds synthetic cases for two facilities: each facility sees exactly its own.
  const B = 'f0000000-0000-4000-8000-0000000000b1';
  const inNov = (fid) => CASES.filter((c) => c.facility_id === fid && c.date >= '2026-11-01' && c.date <= '2026-11-30').length;
  const rows = (fid) => gen('PR-03', { facility: { ...FACILITY, id: fid } }).sections.find((s) => s.type === 'table').rows.length;
  assert.ok(rows(B) > 0 && rows(B) <= inNov(B));
  assert.ok(rows(FACILITY.id) <= inNov(FACILITY.id));
  assert.equal(rows('f0000000-0000-4000-8000-0000000000ff'), 0, 'unknown facility sees nothing');
});

test('preview then PDF, Excel, CSV and print: each audited, recorded with its hash, downloaded', async () => {
  const doc = gen('PR-19', { config: CONFIG });
  const { log, d } = deps();
  for (const f of ['PDF', 'XLSX', 'CSV']) {
    const r = await exportReport({ doc, format: f, facilityId: FACILITY.id, deps: d });
    assert.equal(r.ok, true, `${f}: ${r.reason}`);
    assert.match(r.sha256, /^[0-9a-f]{64}$/);
  }
  const p = await exportReport({ doc, format: 'PRINT', facilityId: FACILITY.id, deps: d });
  assert.equal(p.ok, true);
  assert.match(p.html, /Management P&amp;L|Management P&L/);
  assert.deepEqual(log.runs.map((r) => r.format), ['PDF', 'XLSX', 'CSV']);
  assert.equal(log.downloads.length, 3);
  assert.ok(log.audits.length >= 4);
});

test('unauthorized and failed audit: nothing downloaded or recorded as success', async () => {
  const doc = gen('PR-25', { config: { ...CONFIG, ...FORECAST_CONFIG }, period: { type: 'ANNUAL', anchorDate: AS_OF } });
  const a = deps(undefined, { allowed: false });
  assert.deepEqual(await exportReport({ doc, format: 'PDF', facilityId: FACILITY.id, deps: a.d }), { ok: false, reason: 'ROLE_NOT_PERMITTED' });
  assert.equal(a.log.downloads.length + a.log.runs.length, 0);
  const b = deps(undefined, { failAudit: true });
  assert.equal((await exportReport({ doc, format: 'XLSX', facilityId: FACILITY.id, deps: b.d })).reason, 'AUDIT_FAILED');
  assert.equal(b.log.downloads.length, 0);
});

test('missing source data: report is UNAVAILABLE/empty, never zero-filled', () => {
  const d = generateReport('PR-19', { cases: [], facility: FACILITY, asOf: AS_OF, period: M, config: {} });
  const ebitda = d.kpis.find((k) => /ebitda/i.test(k.id));
  assert.equal(ebitda.value, null);
  assert.ok(d.missingData.length > 0);
});

test('two users, same dataset and inputs: identical values and identical file bytes', async () => {
  const cfg = { ...CONFIG, ...FORECAST_CONFIG };
  for (const id of ['PR-02', 'PR-08', 'PR-19', 'PR-24', 'PR-25']) {
    const period = ['PR-24', 'PR-25'].includes(id) ? { type: 'ANNUAL', anchorDate: AS_OF } : M;
    const u1 = gen(id, { config: cfg, period });
    const u2 = gen(id, { config: JSON.parse(JSON.stringify(cfg)), period, cases: JSON.parse(JSON.stringify(CASES)) });
    assert.deepEqual(u1, u2, id);
    const x1 = deps(); const x2 = deps();
    await exportReport({ doc: u1, format: 'XLSX', facilityId: FACILITY.id, deps: x1.d });
    await exportReport({ doc: u2, format: 'XLSX', facilityId: FACILITY.id, deps: x2.d });
    // Excel: identical cell values. (Zip entry timestamps inside .xlsx are wall-clock, so bytes may differ.)
    assert.deepEqual(await cellValues(x1.log.downloads[0].bytes), await cellValues(x2.log.downloads[0].bytes), `${id} xlsx values`);
    const c = await exportReport({ doc: u1, format: 'CSV', facilityId: FACILITY.id, deps: x1.d });
    const e = await exportReport({ doc: u2, format: 'CSV', facilityId: FACILITY.id, deps: x2.d });
    assert.equal(c.sha256, e.sha256, `${id} csv bytes`);
  }
});

test('financial inputs: save, submit, review and historical version retrieval call the audited server functions', async () => {
  const calls = [];
  setFinancialInputClient({ rpc: async (fn, args) => {
    calls.push([fn, args]);
    if (fn === 'fn_fin_inputs_effective') return { data: [], error: null };
    if (fn === 'fn_fin_input_history') return { data: [{ action: 'APPROVE' }], error: null };
    return { data: { ok: true, id: 'i1', status: 'X' }, error: null };
  } });
  await saveInput(FACILITY.id, { input_key: 'OPEX_RENT', value_numeric: 1 });
  await submitInput('i1');
  await reviewInput('i1', 'REJECT', 'wrong month');
  await inputHistory(FACILITY.id, 'lin-1');
  await loadReportConfig(FACILITY.id, { asOf: '2026-06-30', asOfTimestamp: '2026-07-01T00:00:00Z' });
  setFinancialInputClient(null);
  assert.deepEqual(calls.map((c) => c[0]), ['fn_fin_input_save', 'fn_fin_input_submit', 'fn_fin_input_review', 'fn_fin_input_history', 'fn_fin_inputs_effective']);
  assert.equal(calls[2][1].p_reason, 'wrong month');
  assert.equal(calls[4][1].p_as_of, '2026-07-01T00:00:00Z', 'past report reproduced with inputs approved as of that instant');
});

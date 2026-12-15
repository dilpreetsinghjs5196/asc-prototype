// Report-specific invariants for PR-06..PR-25 (cross-format parity is in reconciliation.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/reporting/generateReport.js';
import { computeCaseFinancials } from '../../src/utils/financialMetricEngine.js';
import { resolvePeriod, inPeriod } from '../../src/reporting/dataset/period.js';
import { toCents } from './_helpers.mjs';
import { FACILITY, AS_OF, CONFIG, FORECAST_CONFIG, reportCases } from './_fixtures.mjs';

const CASES = reportCases();
const MONTH = { type: 'MONTHLY', anchorDate: '2026-11-15' };
const gen = (id, x = {}) => generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, period: MONTH, ...x });
const k = (doc, id) => doc.kpis.find((x) => x.id === id).value;
const sec = (doc, id) => doc.sections.find((s) => s.id === id);

function engineTotal(key, period = MONTH) {
  const p = resolvePeriod(period);
  return CASES.filter((s) => s.facility_id === FACILITY.id && inPeriod(s.date, p)).reduce((a, s) => {
    const f = computeCaseFinancials(s, { asOfDate: AS_OF });
    return f.lifecycle.include && f[key].value !== null ? a + toCents(f[key].value) : a;
  }, 0);
}

test('PR-08: buckets partition AR; insurance + patient = total', () => {
  const d = gen('PR-08');
  const b = sec(d, 'buckets');
  assert.equal(toCents(b.totals.total), toCents(k(d, 'totalAr')));
  assert.equal(toCents(k(d, 'insuranceAr')) + toCents(k(d, 'patientAr')), toCents(k(d, 'totalAr')));
  assert.equal(toCents(sec(d, 'byPayer').totals.total), toCents(k(d, 'totalAr')));
  assert.equal(toCents(sec(gen('PR-06'), 'byBucket').totals.amount), toCents(k(d, 'insuranceAr')));
  assert.equal(toCents(sec(gen('PR-07'), 'byBucket').totals.amount), toCents(k(d, 'patientAr')));
});

test('PR-10: each case is counted in exactly one leakage class', () => {
  const d = gen('PR-10', { period: { type: 'YTD', anchorDate: AS_OF } });
  assert.equal(sec(d, 'byClass').totals.cases, k(d, 'leakageCases'));
});

test('PR-12 / PR-13: surgeon credits and allocations reconcile to facility totals', () => {
  const p = gen('PR-12');
  const performed = gen('PR-03').kpis.find((x) => x.id === 'performedCases').value;
  assert.equal(Math.round(sec(p, 'bySurgeon').totals.case_credits), performed);
  const s = gen('PR-13');
  const t = sec(s, 'bySurgeon').totals;
  assert.equal(toCents(t.recognizedRevenue), engineTotal('recognizedRevenue'));
  assert.equal(toCents(t.contributionMargin), engineTotal('contributionMargin'));
  assert.equal(toCents(t.netCollections), engineTotal('netCollections'));
});

test('PR-13: multi-surgeon case splits cent-exactly', () => {
  const one = { ...CASES.find((c) => c.facility_id === FACILITY.id && c.date >= '2026-11-01' && c.date <= '2026-11-30' && !c.cancelled_at && c.status === 'Completed') };
  one.case_surgeons = [{ surgeon_name: 'Synthetic Primary', attribution_percentage: 2 }, { surgeon_name: 'Synthetic Assistant', attribution_percentage: 1 }];
  const d = generateReport('PR-13', { cases: [one], facility: FACILITY, asOf: AS_OF, period: MONTH });
  const rows = sec(d, 'bySurgeon').rows;
  assert.equal(rows.length, 2);
  assert.equal(toCents(rows[0].recognizedRevenue) + toCents(rows[1].recognizedRevenue), toCents(computeCaseFinancials(one, { asOfDate: AS_OF }).recognizedRevenue.value));
});

test('PR-14 / PR-15: payer and CPT tables tie to engine totals (no double counting)', () => {
  assert.equal(toCents(sec(gen('PR-14', { period: MONTH }), 'byPayer').totals.collected), engineTotal('netCollections'));
  const c = sec(gen('PR-15'), 'byCpt');
  assert.equal(toCents(c.totals.recognized_revenue), engineTotal('recognizedRevenue'));
  assert.ok(c.totals.line_volume >= c.totals.cases);
});

// Phase 3 (operational settings): the former 10-hour default denominator is removed by requirement.
test('PR-17: no room schedule and no planned hours -> utilization UNAVAILABLE, never defaulted', () => {
  const d = gen('PR-17', { config: {} });
  const k = Object.fromEntries(d.kpis.map((x) => [x.id, x]));
  assert.equal(k.utilizationPct.value, null);
  assert.equal(k.utilizationPct.basis, 'UNAVAILABLE');
  assert.equal(k.availableMinutes.value, null);
  assert.ok(d.missingData.some((m) => /Available OR minutes/.test(m.metric)));
  assert.ok(!d.assumptions?.some((a) => /DEFAULT/.test(a.source)));
});

test('PR-17: approved planned room hours are an ASSUMPTION; facility schedule is ACTUAL', () => {
  const a = gen('PR-17', { config: { opsAssumptions: { plannedRoomHoursPerDay: 9 } } });
  assert.equal(a.completeness, 'ASSUMPTION_BASED');
  assert.equal(a.kpis.find((x) => x.id === 'utilizationPct').basis, 'ASSUMPTION');
  const base = gen('PR-17', { config: {} });
  const rooms = base.sections.find((s) => s.id === 'byRoom').rows.map((r) => r.room.replace('OR ', ''));
  const days = [];
  for (let d = base.period.start; d <= base.period.end; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) days.push(d);
  const full = Object.fromEntries(rooms.map((r) => [r, Object.fromEntries(days.map((d) => [d, 600]))]));
  const s = gen('PR-17', { config: { roomAvailability: full } });
  assert.equal(s.completeness, 'COMPLETE');
  const avail = s.kpis.find((x) => x.id === 'availableMinutes');
  assert.deepEqual([avail.basis, avail.value], ['ACTUAL', rooms.length * days.length * 600]);
  // A room whose case days have no staffing window makes the total unavailable (no partial denominator).
  const gap = JSON.parse(JSON.stringify(full));
  Object.keys(gap[rooms[0]]).forEach((d) => { gap[rooms[0]][d] = null; });
  const g = gen('PR-17', { config: { roomAvailability: gap } });
  assert.equal(g.kpis.find((x) => x.id === 'utilizationPct').value, null);
  assert.ok(g.missingData.some((m) => m.metric.includes(`OR ${rooms[0]}`)));
});

test('config-dependent reports are UNAVAILABLE, never zero, without inputs', () => {
  for (const id of ['PR-18', 'PR-20', 'PR-23', 'PR-25']) {
    const d = gen(id, { config: {} });
    assert.equal(d.completeness, 'UNAVAILABLE', id);
    assert.ok(d.missingData.length > 0, id);
    assert.ok(d.kpis.filter((x) => x.format === 'currency').every((x) => x.value === null || x.basis !== 'PROJECTED'), id);
  }
  const pf = gen('PR-24', { config: {} });
  assert.equal(pf.kpis.find((x) => x.id === 'year5Revenue').value, null);
  assert.equal(gen('PR-21', { config: {} }).kpis.find((x) => x.id === 'breakEvenCases').value, null);
});

test('PR-19: P&L lines equal engine; GAAP lines unavailable', () => {
  const d = gen('PR-19', { config: CONFIG });
  const pnl = sec(d, 'pnl').rows;
  assert.equal(toCents(pnl.find((r) => r.line === 'Recognized revenue').current), engineTotal('recognizedRevenue'));
  assert.equal(pnl.find((r) => r.line === 'Net income').basis, 'UNAVAILABLE');
});

test('PR-22: board package figures come from the component reports', () => {
  const cfg = { ...CONFIG, ...FORECAST_CONFIG };
  const b = gen('PR-22', { config: cfg });
  assert.equal(k(b, 'netCollections'), k(gen('PR-02', { config: cfg }), 'netCollections'));
  assert.equal(k(b, 'totalAr'), k(gen('PR-08', { config: cfg }), 'totalAr'));
  assert.equal(k(b, 'ebitda'), k(gen('PR-19', { config: cfg }), 'ebitda'));
});

test('PR-23 / PR-24 / PR-25: projections are labeled PROJECTED and trace assumptions', () => {
  const cfg = { ...CONFIG, ...FORECAST_CONFIG };
  const cf = gen('PR-23', { config: cfg });
  assert.equal(cf.completeness, 'ASSUMPTION_BASED');
  assert.ok(cf.kpis.every((x) => x.basis === 'PROJECTED'));
  const pf = gen('PR-24', { config: cfg, period: { type: 'ANNUAL', anchorDate: AS_OF } });
  assert.ok(sec(pf, 'annual').rows.slice(1).every((r) => r.basis === 'PROJECTED'));
  assert.ok(sec(pf, 'assumptions').rows.every((r) => r.source !== '—' || r.value === 'NOT PROVIDED'));
  const v = gen('PR-25', { config: cfg, period: { type: 'ANNUAL', anchorDate: AS_OF } });
  assert.deepEqual(sec(v, 'dcf').rows.map((r) => r.discount_rate_pct), [10, 15]);
  const ev = k(v, 'enterpriseValue_10');
  assert.equal(toCents(k(v, 'equityValue_10')), toCents(ev) - toCents(1800000) + toCents(750000));
});

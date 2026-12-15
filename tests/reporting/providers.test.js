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

// 9-hour (540 min) active-OR-day rule: active OR-days default to 540 min when roomAvailability is absent/null.
test('PR-17: no room schedule and no planned hours -> 9-hour (540 min) active-OR-day rule', () => {
  const d = gen('PR-17', { config: {} });
  const kpis = Object.fromEntries(d.kpis.map((x) => [x.id, x]));
  const rows = sec(d, 'byRoom').rows;
  const totalOperatingDays = rows.reduce((a, r) => a + r.operating_days, 0);
  assert.equal(d.completeness, 'ASSUMPTION_BASED');
  assert.equal(kpis.utilizationPct.basis, 'ASSUMPTION');
  assert.equal(kpis.availableMinutes.value, totalOperatingDays * 540);
  assert.ok(kpis.utilizationPct.value > 0);
  assert.ok(d.assumptions?.some((a) => a.source === 'STANDARD_9HR_RULE'));
});

test('PR-17: approved planned room hours are an ASSUMPTION; facility schedule is ACTUAL on active OR-days only', () => {
  const a = gen('PR-17', { config: { opsAssumptions: { plannedRoomHoursPerDay: 9 } } });
  assert.equal(a.completeness, 'ASSUMPTION_BASED');
  assert.equal(a.kpis.find((x) => x.id === 'utilizationPct').basis, 'ASSUMPTION');
  const base = gen('PR-17', { config: {} });
  const baseRows = sec(base, 'byRoom').rows;
  const rooms = baseRows.map((r) => r.room.replace('OR ', ''));
  const totalActiveDays = baseRows.reduce((acc, r) => acc + r.operating_days, 0);
  const days = [];
  for (let d = base.period.start; d <= base.period.end; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) days.push(d);
  const full = Object.fromEntries(rooms.map((r) => [r, Object.fromEntries(days.map((d) => [d, 600]))]));
  const s = gen('PR-17', { config: { roomAvailability: full } });
  assert.equal(s.completeness, 'COMPLETE');
  const avail = s.kpis.find((x) => x.id === 'availableMinutes');
  assert.deepEqual([avail.basis, avail.value], ['ACTUAL', totalActiveDays * 600]);
  // A room whose active case days have null (NO_STAFFING_WINDOW) falls back to 540 min per active OR-day.
  const gap = JSON.parse(JSON.stringify(full));
  Object.keys(gap[rooms[0]]).forEach((d) => { gap[rooms[0]][d] = null; });
  const g = gen('PR-17', { config: { roomAvailability: gap } });
  assert.equal(g.completeness, 'ASSUMPTION_BASED');
  assert.equal(g.kpis.find((x) => x.id === 'utilizationPct').basis, 'ASSUMPTION');
  const room0Days = baseRows[0].operating_days;
  assert.equal(g.kpis.find((x) => x.id === 'availableMinutes').value, (totalActiveDays - room0Days) * 600 + room0Days * 540);
});

test('PR-17 & PR-64: 2-hr active OR-day -> 540 min capacity, 22.2% util, 420 unused; unused days excluded; block-only day included', () => {
  const basePerformed = CASES.find((c) => c.facility_id === FACILITY.id && c.date >= '2026-11-01' && c.date <= '2026-11-30' && computeCaseFinancials(c, { asOfDate: AS_OF }).lifecycle.include);
  const oneCase = [{
    ...basePerformed,
    id: 'SYN-2HR-1',
    facility_id: FACILITY.id,
    date: '2026-11-02',
    or_room: '1',
    operating_room: '1',
    actual_duration_minutes: 120,
    duration_minutes: 120,
    scheduled_duration_minutes: 120,
    turnover_time: 0,
    turnover_minutes: 0,
  }];
  // 1) 2-hr (120 min) case + 2-hr block on 2026-11-02, plus an unused staffing window on 2026-11-03 (no block, no surgery)
  const doc17 = generateReport('PR-17', {
    cases: oneCase,
    facility: FACILITY,
    asOf: AS_OF,
    period: MONTH,
    config: {
      blockSchedule: [{ date: '2026-11-02', room: '1', surgeon: 'Dr. Synthetic', minutes: 120, closed: false }],
      roomAvailability: { 1: { '2026-11-03': 600 }, 2: { '2026-11-02': 600, '2026-11-03': 600 } },
    },
  });
  const rows17 = sec(doc17, 'byRoom').rows;
  assert.equal(rows17.length, 1);
  assert.equal(rows17[0].operating_days, 1);
  assert.equal(rows17[0].occupied_minutes, 120);
  assert.equal(rows17[0].available_minutes, 540);
  assert.equal(rows17[0].unused_minutes, 420);
  assert.equal(rows17[0].utilization_pct, 22.2);

  const doc64 = generateReport('PR-64', {
    cases: oneCase,
    facility: FACILITY,
    asOf: AS_OF,
    period: MONTH,
    config: {
      blockSchedule: [{ date: '2026-11-02', room: '1', surgeon: 'Dr. Synthetic', minutes: 120, closed: false }],
      roomAvailability: { 1: { '2026-11-03': 600 }, 2: { '2026-11-02': 600 } },
    },
  });
  const rows64 = sec(doc64, 'byRoom').rows;
  assert.equal(rows64.length, 1);
  assert.equal(rows64[0].unused_minutes, 420);
  assert.equal(k(doc64, 'unusedMinutes'), 420);

  // 2) Day with blocktime but 0 surgeries -> included as active OR-day with 0% util and 540 unused min
  const blockOnlyDoc = generateReport('PR-17', {
    cases: [],
    facility: FACILITY,
    asOf: AS_OF,
    period: MONTH,
    config: {
      blockSchedule: [{ date: '2026-11-04', room: '1', surgeon: 'Dr. Synthetic', minutes: 120, closed: false }],
    },
  });
  const blockOnlyRows = sec(blockOnlyDoc, 'byRoom').rows;
  assert.equal(blockOnlyRows.length, 1);
  assert.equal(blockOnlyRows[0].operating_days, 1);
  assert.equal(blockOnlyRows[0].available_minutes, 540);
  assert.equal(blockOnlyRows[0].unused_minutes, 540);
  assert.equal(blockOnlyRows[0].utilization_pct, 0);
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

// PR-04 Paid vs. Unpaid Cases, PR-05 Expected vs. Actual Reimbursement.
import { kpi, table, chart } from '../dataset/reportDocument.js';
import { addDays, monthKey } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, missingFor, PAYMENT_STATES, PAYMENT_STATE_LABEL, pct, val } from './context.js';
import { LABELS } from './executiveAndCases.js';

const cents = (x) => Math.round(Number(x) * 100);
const sub = (a, b) => (a === null || b === null ? null : (cents(a) - cents(b)) / 100);
const balance = (rows) => {
  const i = sumMetric(rows, 'insuranceOutstanding');
  const p = sumMetric(rows, 'patientOutstanding');
  if (i.value === null && p.value === null) return null;
  return (cents(i.value ?? 0) + cents(p.value ?? 0)) / 100;
};

// ---------------------------------------------------------------------------- PR-04
export function paidVsUnpaid(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include);
  const stateRow = (state, rows) => ({
    state: PAYMENT_STATE_LABEL[state],
    cases: rows.length,
    expected_reimbursement: sumMetric(rows, 'expectedReimbursement').value,
    net_collections: sumMetric(rows, 'netCollections').value,
    remaining_balance: balance(rows),
  });
  const byState = PAYMENT_STATES.filter((s) => s !== 'NOT_APPLICABLE').map((s) => stateRow(s, P.filter((r) => r.state === s)));
  const byPayer = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rows]) => ({
    payer,
    cases: rows.length,
    fully_paid: rows.filter((r) => r.state === 'FULLY_PAID').length,
    partially_paid: rows.filter((r) => r.state === 'PARTIALLY_PAID').length,
    unpaid: rows.filter((r) => r.state === 'UNPAID').length,
    unavailable: rows.filter((r) => r.state === 'PAYMENT_INFO_UNAVAILABLE').length,
    net_collections: sumMetric(rows, 'netCollections').value,
    remaining_balance: balance(rows),
  }));
  const count = (s) => P.filter((r) => r.state === s).length;
  const money = (k) => ({ key: k, format: 'currency', total: 'sum' });
  return {
    kpis: [
      kpi('fullyPaid', 'Fully paid cases', count('FULLY_PAID'), 'integer', 'ACTUAL'),
      kpi('partiallyPaid', 'Partially paid cases', count('PARTIALLY_PAID'), 'integer', 'ACTUAL'),
      kpi('unpaid', 'Unpaid cases', count('UNPAID'), 'integer', 'ACTUAL'),
      kpi('unavailable', 'Payment information unavailable', count('PAYMENT_INFO_UNAVAILABLE'), 'integer', 'ACTUAL'),
      kpi('noCharge', 'No-charge (pro bono) cases', count('NO_CHARGE'), 'integer', 'ACTUAL'),
      kpi('remainingBalance', 'Remaining balance (insurance + patient)', balance(P), 'currency', 'ESTIMATED', 'Includes ESTIMATED balances where none was recorded'),
    ],
    sections: [
      chart('byStateChart', 'Cases by payment state', 'bar', byState.map((r) => r.state), [{ name: 'Cases', values: byState.map((r) => r.cases) }], { format: 'integer' }),
      table('byState', 'Cases by payment state', [
        { key: 'state', label: 'Payment state', format: 'text' },
        { key: 'cases', label: 'Cases', format: 'integer', total: 'sum' },
        { ...money('expected_reimbursement'), label: 'Expected reimbursement' },
        { ...money('net_collections'), label: 'Net collections' },
        { ...money('remaining_balance'), label: 'Remaining balance' },
      ], byState, { note: 'Fully paid requires collections ≥ expected reimbursement and no remaining balance. A payer payment alone never marks a case paid.' }),
      Object.assign(table('byPayer', 'Payment state by payer', [
        { key: 'payer', label: 'Payer', format: 'text' },
        { key: 'cases', label: 'Cases', format: 'integer', total: 'sum' },
        { key: 'fully_paid', label: 'Fully paid', format: 'integer', total: 'sum' },
        { key: 'partially_paid', label: 'Partially paid', format: 'integer', total: 'sum' },
        { key: 'unpaid', label: 'Unpaid', format: 'integer', total: 'sum' },
        { key: 'unavailable', label: 'Unavailable', format: 'integer', total: 'sum' },
        { ...money('net_collections'), label: 'Net collections' },
        { ...money('remaining_balance'), label: 'Remaining balance' },
      ], byPayer), { sheet: 'Payer Breakdown' }),
    ],
    executiveSummary: [`${P.length} performed cases in ${ctx.period.label}: ${count('FULLY_PAID')} fully paid, ${count('PARTIALLY_PAID')} partially paid, ${count('UNPAID')} unpaid, ${count('PAYMENT_INFO_UNAVAILABLE')} without payment information.`],
    missingData: missingFor(P, ['expectedReimbursement'], LABELS),
  };
}

// ---------------------------------------------------------------------------- PR-05
export const MATURITY_DAYS = 45;

export function expectedVsActual(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include && !r.f.flags.probono);
  const cutoff = addDays(ctx.asOf, -MATURITY_DAYS);
  const both = (r) => val(r.f.expectedReimbursement) !== null && val(r.f.netCollections) !== null;
  const mature = P.filter((r) => r.dos <= cutoff && both(r));
  const immature = P.filter((r) => r.dos > cutoff);
  const noExpected = P.filter((r) => val(r.f.expectedReimbursement) === null);
  const line = (key, rows) => {
    const e = sumMetric(rows, 'expectedReimbursement').value;
    const n = sumMetric(rows, 'netCollections').value;
    return { key, cases: rows.length, expected: e, collected: n, variance: sub(n, e), realization_pct: pct(n, e) };
  };
  const byPayer = groupBy(mature, (r) => F.payerName(r.s)).map(([k, rows]) => ({ payer: k, ...line(k, rows) }));
  const byMonth = groupBy(mature, (r) => monthKey(r.dos)).map(([k, rows]) => ({ month: k, ...line(k, rows) }));
  const tot = line('all', mature);
  const cols = (first) => [
    first,
    { key: 'cases', label: 'Cases', format: 'integer', total: 'sum' },
    { key: 'expected', label: 'Expected', format: 'currency', total: 'sum' },
    { key: 'collected', label: 'Net collected', format: 'currency', total: 'sum' },
    { key: 'variance', label: 'Variance', format: 'currency', total: 'sum' },
    { key: 'realization_pct', label: 'Realization %', format: 'percent' },
  ];
  const strip = (rows) => rows.map(({ key: _key, ...rest }) => rest);
  return {
    kpis: [
      kpi('expectedReimbursement', 'Expected reimbursement (mature cases)', tot.expected, 'currency', 'EXPECTED'),
      kpi('netCollections', 'Net collections (mature cases)', tot.collected, 'currency', 'ACTUAL'),
      kpi('variance', 'Variance (collected − expected)', tot.variance, 'currency', 'ACTUAL'),
      kpi('realizationPct', 'Realization %', tot.realization_pct, 'percent', 'ACTUAL'),
      kpi('matureCases', 'Mature cases compared', mature.length, 'integer', 'ACTUAL'),
      kpi('immatureCases', `Cases younger than ${MATURITY_DAYS} days (excluded)`, immature.length, 'integer', 'ACTUAL'),
    ],
    sections: [
      chart('byMonthChart', 'Expected vs collected by month (mature cases)', 'bar', byMonth.map((r) => r.month), [
        { name: 'Expected', values: byMonth.map((r) => r.expected) }, { name: 'Collected', values: byMonth.map((r) => r.collected) }]),
      Object.assign(table('byPayer', 'Expected vs actual by payer', cols({ key: 'payer', label: 'Payer', format: 'text' }), strip(byPayer)), { sheet: 'Payer Breakdown' }),
      Object.assign(table('byMonth', 'Expected vs actual by month', cols({ key: 'month', label: 'Month', format: 'text' }), strip(byMonth)), { sheet: 'Monthly Trends' }),
    ],
    executiveSummary: [
      `On ${mature.length} mature cases, collections were ${tot.realization_pct === null ? 'unavailable' : `${tot.realization_pct}%`} of expected reimbursement.`,
      `${immature.length} cases younger than ${MATURITY_DAYS} days and ${noExpected.length} cases without expected reimbursement are excluded from the variance.`,
    ],
    missingData: [
      ...missingFor(P, ['expectedReimbursement'], LABELS),
      { metric: 'Payer allowed amount', reason: 'Not captured (835). Expected reimbursement is the contract estimate, not the adjudicated allowed amount.' },
    ],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-31 (F13)
export function reimbursementVariance(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include && !r.f.flags.probono);
  const cutoff = addDays(ctx.asOf, -MATURITY_DAYS);
  const both = (r) => val(r.f.expectedReimbursement) !== null && val(r.f.netCollections) !== null;
  const mature = P.filter((r) => r.dos <= cutoff && both(r));
  const immature = P.filter((r) => r.dos > cutoff);
  const summarize = (rows) => {
    const exp = sumMetric(rows, 'expectedReimbursement').value;
    const col = sumMetric(rows, 'netCollections').value;
    const variance = sub(col, exp);
    const fav = rows.filter((r) => (sub(val(r.f.netCollections), val(r.f.expectedReimbursement)) ?? 0) >= 0).length;
    const unfav = rows.length - fav;
    return {
      cases: rows.length,
      favorable_cases: fav,
      unfavorable_cases: unfav,
      expected: exp,
      collected: col,
      variance,
      variance_pct: exp ? Math.round((variance / exp) * 1000) / 10 : null,
      realization_pct: pct(col, exp),
    };
  };
  const byPayer = groupBy(mature, (r) => F.payerName(r.s)).map(([payer, rows]) => ({ payer, ...summarize(rows) }))
    .sort((a, b) => (a.variance ?? 0) - (b.variance ?? 0));
  const byCpt = groupBy(mature, (r) => F.cptCodes(r.s)[0] ?? 'No CPT recorded').map(([cpt, rows]) => ({ cpt, ...summarize(rows) }))
    .sort((a, b) => (a.variance ?? 0) - (b.variance ?? 0));
  const tot = summarize(mature);
  const cols = (first) => [
    first,
    { key: 'cases', label: 'Cases', format: 'integer', total: 'sum' },
    { key: 'favorable_cases', label: 'Favorable', format: 'integer', total: 'sum' },
    { key: 'unfavorable_cases', label: 'Unfavorable', format: 'integer', total: 'sum' },
    { key: 'expected', label: 'Expected', format: 'currency', total: 'sum' },
    { key: 'collected', label: 'Collected', format: 'currency', total: 'sum' },
    { key: 'variance', label: 'Variance', format: 'currency', total: 'sum' },
    { key: 'variance_pct', label: 'Variance %', format: 'percent' },
    { key: 'realization_pct', label: 'Realization %', format: 'percent' },
  ];
  return {
    kpis: [
      kpi('expectedReimbursement', 'Expected reimbursement (mature)', tot.expected, 'currency', 'EXPECTED'),
      kpi('netCollections', 'Net collections (mature)', tot.collected, 'currency', 'ACTUAL'),
      kpi('variance', 'Reimbursement variance', tot.variance, 'currency', 'EXPECTED'),
      kpi('variancePct', 'Variance %', tot.variance_pct, 'percent', 'EXPECTED'),
      kpi('unfavorableCases', 'Unfavorable variance cases', tot.unfavorable_cases, 'integer', 'ACTUAL'),
    ],
    sections: [
      chart('byPayerChart', 'Reimbursement variance by payer (mature cases)', 'bar', byPayer.map((r) => r.payer), [{ name: 'Variance', values: byPayer.map((r) => r.variance) }]),
      Object.assign(table('byPayer', 'Variance by payer (mature cases)', cols({ key: 'payer', label: 'Payer', format: 'text' }), byPayer,
        { note: `Includes cases >= ${MATURITY_DAYS} days old with expected reimbursement and collections. Variance = collected - expected.` }), { sheet: 'Payer Variance' }),
      Object.assign(table('byCpt', 'Variance by primary CPT (mature cases)', cols({ key: 'cpt', label: 'Primary CPT', format: 'text' }), byCpt), { sheet: 'CPT Variance', detail: true }),
    ],
    executiveSummary: [
      `Reimbursement variance across ${mature.length} mature cases: ${tot.variance === null ? 'unavailable' : `${tot.variance >= 0 ? '+' : ''}$${tot.variance.toFixed(2)}`} (${tot.variance_pct ?? 'unavailable'}%); ${immature.length} immature cases excluded.`,
    ],
    missingData: [
      ...missingFor(P, ['expectedReimbursement'], LABELS),
      { metric: 'Payer allowed amount (835)', reason: 'Not captured; variance is measured against expected reimbursement rather than contractual allowed amounts.' },
    ],
    completeness: 'PARTIAL',
  };
}

// PR-01 Daily Administrator Brief, PR-02 Monthly CFO Report, PR-03 Detailed Monthly Case Log.
// All money comes from financialMetricEngine outputs held in the report context.
import { computeFacilityPnl } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart, dq } from '../dataset/reportDocument.js';
import { previousPeriod, inPeriod, addDays } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, basisOf, groupBy, missingFor, PAYMENT_STATE_LABEL, val } from './context.js';
import { money, opexForPeriod, budgetByMonthForPeriod, trailingMonths, monthlySeries, configIssue, yesNo, sumBy, usdText } from './common.js';

const isCancelled = (r) => r.f.lifecycle.reason === 'CANCELLED';
const isCompleted = (r) => /^(completed|billed|closed)$/i.test(F.caseStatus(r.s) || '');
const isDenied = (r) => r.f.flags.denied;
const fmt$ = usdText;

export const LABELS = {
  grossCharges: 'Gross charges', expectedReimbursement: 'Expected reimbursement', insurancePayments: 'Insurance collections', patientPayments: 'Patient collections',
  refunds: 'Refunds', recoupments: 'Recoupments', netCollections: 'Net collections', insuranceOutstanding: 'Outstanding insurance', patientOutstanding: 'Outstanding patient',
  directClinicalCost: 'Direct clinical costs', contributionMargin: 'Contribution margin', recognizedRevenue: 'Recognized revenue',
};

// ---------------------------------------------------------------------------- PR-01
export function dailyAdminBrief(ctx) {
  const day = ctx.inScope;
  const active = day.filter((r) => !isCancelled(r) && r.f.lifecycle.reason !== 'DELETED');
  const completed = day.filter(isCompleted);
  const cancelled = day.filter(isCancelled);
  const remaining = Math.max(0, active.length - completed.length);
  const expected = sumMetric(active, 'expectedReimbursement');
  const collections = sumMetric(ctx.performed, 'netCollections');

  const rooms = groupBy(day, (r) => (F.operatingRoom(r.s) ? `OR ${F.operatingRoom(r.s)}` : null)).map(([room, rows]) => {
    const live = rows.filter((r) => !isCancelled(r));
    return {
      room,
      scheduled: rows.length,
      completed: rows.filter(isCompleted).length,
      cancelled: rows.filter(isCancelled).length,
      scheduled_minutes: sumBy(live, (r) => F.scheduledMinutes(r.s)),
      expected_reimbursement: sumMetric(live, 'expectedReimbursement').value,
    };
  });

  const recent = ctx.all.filter((r) => r.dos && r.dos <= ctx.asOf && r.dos >= addDays(ctx.asOf, -30) && r.f.lifecycle.include);
  const actions = [
    ['Performed cases with no gross charge recorded (last 30 days)', recent.filter((r) => r.f.grossCharges.value === null).length, 'Enter charges so claims can be billed'],
    ['Performed cases with no expected reimbursement (last 30 days)', recent.filter((r) => r.f.expectedReimbursement.value === null).length, 'Price the case against the payer contract'],
    ['Denied or rejected claims open (all dates)', ctx.all.filter((r) => r.f.lifecycle.include && isDenied(r)).length, 'Work denials / resubmit'],
    ["Today's cases without an operating room", active.filter((r) => !F.operatingRoom(r.s)).length, 'Assign a room'],
  ].map(([item, count, action]) => ({ item, count, action }));
  const openIssues = actions.reduce((a, x) => a + x.count, 0);

  const stamps = ctx.all.map((r) => r.s.updated_at || r.s.created_at).filter(Boolean).map(String).sort();
  const freshness = stamps.length ? stamps[stamps.length - 1] : null;

  return {
    kpis: [
      kpi('scheduledCases', 'Cases on the schedule', active.length, 'integer', 'ACTUAL'),
      kpi('completedCases', 'Completed cases', completed.length, 'integer', 'ACTUAL'),
      kpi('cancelledCases', 'Cancellations', cancelled.length, 'integer', 'ACTUAL'),
      kpi('remainingCases', 'Remaining cases', remaining, 'integer', 'ACTUAL'),
      kpi('expectedReimbursement', 'Expected reimbursement (scheduled cases)', expected.value, 'currency', 'EXPECTED', expected.unavailable ? `${expected.unavailable} cases without expected reimbursement` : null),
      kpi('recordedCollections', "Cash recorded on the day's cases", collections.value, 'currency', basisOf(ctx.performed, 'netCollections')),
      kpi('openIssues', 'Open administrative issues', openIssues, 'integer', 'ACTUAL'),
      kpi('dataFreshness', 'Latest case record update', freshness ?? 'Not recorded', 'text', freshness ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [
      chart('roomWorkloadChart', 'Operating room workload (scheduled minutes)', 'bar', rooms.map((r) => r.room), [{ name: 'Scheduled minutes', values: rooms.map((r) => r.scheduled_minutes) }], { format: 'minutes' }),
      Object.assign(table('roomWorkload', 'Operating room workload', [
        { key: 'room', label: 'Room', format: 'text' },
        { key: 'scheduled', label: 'Cases', format: 'integer', total: 'sum' },
        { key: 'completed', label: 'Completed', format: 'integer', total: 'sum' },
        { key: 'cancelled', label: 'Cancelled', format: 'integer', total: 'sum' },
        { key: 'scheduled_minutes', label: 'Scheduled minutes', format: 'minutes', total: 'sum' },
        { key: 'expected_reimbursement', label: 'Expected reimbursement', format: 'currency', total: 'sum' },
      ], rooms), { sheet: 'Operational Breakdown' }),
      table('actionItems', 'Administrative action items', [
        { key: 'item', label: 'Item', format: 'text' },
        { key: 'count', label: 'Count', format: 'integer', total: 'sum' },
        { key: 'action', label: 'Action', format: 'text' },
      ], actions),
    ],
    executiveSummary: [
      `${active.length} cases on the schedule, ${completed.length} completed, ${cancelled.length} cancelled, ${remaining} remaining.`,
      `Expected reimbursement for the day's cases is an EXPECTED value, not cash. Cash recorded so far: ${fmt$(collections.value)}.`,
    ],
    missingData: missingFor(active, ['expectedReimbursement'], LABELS),
    dataQuality: freshness ? [] : [dq('INFO', 'NO_TIMESTAMPS', 'Case records carry no updated_at/created_at; data freshness cannot be shown')],
  };
}

// ---------------------------------------------------------------------------- PR-02
const CFO_KPIS = ['grossCharges', 'expectedReimbursement', 'insurancePayments', 'patientPayments', 'refunds', 'recoupments', 'netCollections',
  'insuranceOutstanding', 'patientOutstanding', 'directClinicalCost', 'contributionMargin'];

export function monthlyCfo(ctx) {
  const P = ctx.performed;
  const sums = Object.fromEntries([...CFO_KPIS, 'recognizedRevenue'].map((k) => [k, sumMetric(P, k)]));
  const opex = opexForPeriod(ctx.config, ctx.period);
  const pnl = computeFacilityPnl({ recognizedRevenue: sums.recognizedRevenue.value, directClinicalCost: sums.directClinicalCost.value, facilityOperatingCosts: opex });

  const prev = previousPeriod(ctx.period);
  const prevRows = ctx.all.filter((r) => r.dos && inPeriod(r.dos, prev) && r.f.lifecycle.include);
  const prevNet = sumMetric(prevRows, 'netCollections').value;

  const months = trailingMonths(ctx.period.end, 6);
  const trend = monthlySeries(ctx, months, ['grossCharges', 'expectedReimbursement', 'netCollections', 'directClinicalCost', 'contributionMargin']);

  const byMonth = Boolean(ctx.config?.budgetByMonth);
  const budget = ctx.config?.monthlyBudget || (byMonth ? {} : null);
  const monthsInPeriod = ctx.period.days / 30.4375;
  const budgetRows = budget ? [
    ['Recognized revenue', budget.recognizedRevenue, sums.recognizedRevenue.value, 'higher', 'recognizedRevenue'],
    ['Direct clinical cost', budget.directClinicalCost, sums.directClinicalCost.value, 'lower', 'directClinicalCost'],
    ['Operating expenses', budget.operatingExpenses, opex, 'lower', 'operatingExpenses'],
  ].map(([line, b, actual, better, key]) => {
    const budgetForPeriod = byMonth ? budgetByMonthForPeriod(ctx.config, key, ctx.period)
      : (b === null || b === undefined ? null : Math.round(Number(b) * monthsInPeriod * 100) / 100);
    const variance = budgetForPeriod === null || actual === null ? null : Math.round((actual - budgetForPeriod) * 100) / 100;
    return {
      line, budget: budgetForPeriod, actual, variance,
      variance_pct: variance === null || !budgetForPeriod ? null : Math.round((variance / budgetForPeriod) * 1000) / 10,
      assessment: variance === null ? 'Unavailable' : ((better === 'higher') === (variance >= 0) ? 'Favorable' : 'Unfavorable'),
    };
  }) : [];

  const deniedRows = ctx.all.filter((r) => r.f.lifecycle.include && isDenied(r));
  const ar90 = ctx.all.filter((r) => r.f.lifecycle.include && r.dos && r.dos <= addDays(ctx.asOf, -91));
  const risks = [
    { risk: 'Denied or rejected claims: insurance balance at risk (all open dates)', cases: deniedRows.length, amount: sumMetric(deniedRows, 'insuranceOutstanding').value },
    { risk: 'Insurance AR older than 90 days', cases: ar90.filter((r) => (val(r.f.insuranceOutstanding) ?? 0) > 0).length, amount: sumMetric(ar90, 'insuranceOutstanding').value },
    { risk: 'Performed cases with payment information unavailable (this period)', cases: P.filter((r) => r.state === 'PAYMENT_INFO_UNAVAILABLE').length, amount: null },
    { risk: 'Performed cases without gross charges (this period)', cases: P.filter((r) => r.f.grossCharges.value === null).length, amount: null },
  ];

  const issues = [];
  if (opex === null) issues.push(configIssue('Facility operating expenses', 'EBITDA is unavailable'));
  if (!budget) issues.push(configIssue('Budget', 'budget variance is unavailable'));
  const missing = missingFor(P, ['grossCharges', 'expectedReimbursement', 'directClinicalCost'], LABELS);
  missing.push({ metric: 'Actual allowed amounts', reason: 'Payer allowed amounts (835 remittance) are not captured; expected reimbursement is shown and labeled EXPECTED.' });

  return {
    comparison: { period: prev, netCollections: prevNet },
    kpis: [
      ...CFO_KPIS.map((k) => kpi(k, LABELS[k], sums[k].value, 'currency', basisOf(P, k), sums[k].unavailable ? `${sums[k].unavailable} cases unavailable` : null)),
      kpi('actualAllowed', 'Actual allowed amounts', null, 'currency', 'UNAVAILABLE', 'Not captured (835 allowed amount)'),
      kpi('operatingExpenses', 'Operating expenses (configured)', opex, 'currency', opex === null ? 'UNAVAILABLE' : 'ACTUAL'),
      kpi('ebitda', 'EBITDA (management basis)', pnl.ebitda.value, 'currency', pnl.ebitda.value === null ? 'UNAVAILABLE' : 'EXPECTED',
        opex === null ? 'Facility operating expenses not configured' : 'Recognized revenue − direct cost − configured OpEx'),
      kpi('netCollectionsPrior', `Net collections, ${prev.label}`, prevNet, 'currency', 'ACTUAL'),
    ],
    sections: [
      chart('monthlyNetCollections', 'Monthly net collections vs expected reimbursement', 'bar', trend.map((t) => t.month), [
        { name: 'Expected reimbursement', values: trend.map((t) => t.expectedReimbursement) },
        { name: 'Net collections', values: trend.map((t) => t.netCollections) },
      ]),
      Object.assign(table('monthlyComparison', 'Monthly comparison (trailing 6 months)', [
        { key: 'month', label: 'Month', format: 'text' },
        { key: 'cases', label: 'Cases', format: 'integer', total: 'sum' },
        { key: 'grossCharges', label: 'Gross charges', format: 'currency', total: 'sum' },
        { key: 'expectedReimbursement', label: 'Expected reimbursement', format: 'currency', total: 'sum' },
        { key: 'netCollections', label: 'Net collections', format: 'currency', total: 'sum' },
        { key: 'directClinicalCost', label: 'Direct cost', format: 'currency', total: 'sum' },
        { key: 'contributionMargin', label: 'Contribution margin', format: 'currency', total: 'sum' },
      ], trend, { note: 'Recent months have immature collections: cash lags service by 30-90 days.' }), { sheet: 'Monthly Trends' }),
      Object.assign(table('budgetVariance', 'Budget vs actual (period)', [
        { key: 'line', label: 'Line', format: 'text' },
        { key: 'budget', label: 'Budget', format: 'currency' },
        { key: 'actual', label: 'Actual', format: 'currency' },
        { key: 'variance', label: 'Variance', format: 'currency' },
        { key: 'variance_pct', label: 'Variance %', format: 'percent' },
        { key: 'assessment', label: 'Assessment', format: 'text' },
      ], budgetRows, { note: budget ? 'Monthly budget prorated to the period by calendar days.' : 'Budget not configured: no variance can be shown.' }), { sheet: 'Financial Breakdown' }),
      table('financialRisks', 'Financial risks', [
        { key: 'risk', label: 'Risk', format: 'text' },
        { key: 'cases', label: 'Cases', format: 'integer' },
        { key: 'amount', label: 'Amount', format: 'currency' },
      ], risks),
    ],
    executiveSummary: [
      `Net collections ${fmt$(sums.netCollections.value)} on ${P.length} performed cases (${ctx.period.label}); ${prev.label}: ${fmt$(prevNet)}.`,
      'Expected reimbursement is an EXPECTED value; actual payer allowed amounts are not captured.',
      opex === null ? 'EBITDA is unavailable until facility operating expenses are configured.' : `EBITDA (management basis) ${fmt$(pnl.ebitda.value)}.`,
    ],
    missingData: missing,
    dataQuality: issues,
    completeness: 'PARTIAL', // actual allowed amounts are never captured; see missingData
  };
}

// ---------------------------------------------------------------------------- PR-03
export function monthlyCaseLog(ctx) {
  const isPresent = (v) => v !== null && v !== undefined && String(v).trim() !== '' && v !== F.UNKNOWN;
  const completeness = (r) => {
    const checks = [r.f.grossCharges.value !== null, r.f.expectedReimbursement.value !== null, isPresent(F.payerName(r.s)), F.cptCodes(r.s).length > 0,
      F.operatingRoom(r.s) !== null, r.f.directClinicalCost.value !== null, r.f.netCollections.value !== null, isPresent(F.surgeonName(r.s))];
    return Math.round((checks.filter(Boolean).length / checks.length) * 1000) / 10;
  };
  const sorted = [...ctx.inScope].sort((a, b) => (a.dos === b.dos ? String(F.caseId(a.s)).localeCompare(String(F.caseId(b.s))) : a.dos.localeCompare(b.dos)));
  const rows = sorted.map((r) => {
    const performed = r.f.lifecycle.include;
    const m = (k) => (performed ? money(r.f[k]) : null);
    return {
      case_id: String(F.caseId(r.s) ?? ''),
      date_of_service: r.dos,
      surgeon: F.attributedSurgeons(r.s).map((x) => x.name).join('; ') || F.UNKNOWN,
      specialty: F.specialty(r.s) ?? F.UNKNOWN,
      procedure: F.procedureName(r.s) ?? F.UNKNOWN,
      cpt_codes: F.cptCodes(r.s).join(', ') || F.UNKNOWN,
      payer: F.payerName(r.s) ?? F.UNKNOWN,
      operating_room: F.operatingRoom(r.s) ?? F.UNKNOWN,
      case_status: performed ? (F.caseStatus(r.s) ?? 'Performed') : `Not performed (${r.f.lifecycle.reason})`,
      scheduled_minutes: F.scheduledMinutes(r.s),
      actual_minutes: performed ? F.actualMinutes(r.s) : null,
      gross_charges: m('grossCharges'),
      expected_reimbursement: m('expectedReimbursement'),
      insurance_paid: m('insurancePayments'),
      patient_paid: m('patientPayments'),
      paid_by_payer: performed ? yesNo((money(r.f.insurancePayments) ?? 0) > 0) : 'N/A',
      payment_state: PAYMENT_STATE_LABEL[r.state],
      insurance_outstanding: m('insuranceOutstanding'),
      patient_outstanding: m('patientOutstanding'),
      implant_cost: performed ? F.implantCost(r.s) : null,
      supply_cost: performed ? F.supplyCost(r.s) : null,
      direct_clinical_cost: m('directClinicalCost'),
      contribution_margin: m('contributionMargin'),
      claim_status: F.claimStatus(r.s) ?? F.UNKNOWN,
      data_completeness_pct: completeness(r),
    };
  });
  const cur = (key, label) => ({ key, label, format: 'currency', total: 'sum' });
  const log = table('caseLog', 'Surgical case log', [
    { key: 'case_id', label: 'Case ID', format: 'text', phi: true },
    { key: 'date_of_service', label: 'Date of service', format: 'date', phi: true },
    { key: 'surgeon', label: 'Surgeon', format: 'text' },
    { key: 'specialty', label: 'Specialty', format: 'text' },
    { key: 'procedure', label: 'Procedure', format: 'text' },
    { key: 'cpt_codes', label: 'CPT codes', format: 'text' },
    { key: 'payer', label: 'Payer', format: 'text' },
    { key: 'operating_room', label: 'OR', format: 'text' },
    { key: 'case_status', label: 'Case status', format: 'text' },
    { key: 'scheduled_minutes', label: 'Sched. min', format: 'minutes', total: 'sum' },
    { key: 'actual_minutes', label: 'Actual min', format: 'minutes', total: 'sum' },
    cur('gross_charges', 'Gross charges'), cur('expected_reimbursement', 'Expected reimb.'), cur('insurance_paid', 'Insurance paid'), cur('patient_paid', 'Patient paid'),
    { key: 'paid_by_payer', label: 'Paid by payer', format: 'text' },
    { key: 'payment_state', label: 'Payment state', format: 'text' },
    cur('insurance_outstanding', 'Ins. outstanding'), cur('patient_outstanding', 'Pat. outstanding'), cur('implant_cost', 'Implant cost'), cur('supply_cost', 'Supply cost'),
    cur('direct_clinical_cost', 'Direct cost'), cur('contribution_margin', 'Contribution margin'),
    { key: 'claim_status', label: 'Claim status', format: 'text' },
    { key: 'data_completeness_pct', label: 'Data complete', format: 'percent' },
  ], rows, { note: '"Paid by payer" means insurance cash was recorded; it does not mean the claim is settled. Cancelled and future cases are listed with financial columns unavailable.' });
  log.detail = true;
  const P = ctx.performed;
  const s = (k) => sumMetric(P, k).value;
  const states = groupBy(P, (r) => PAYMENT_STATE_LABEL[r.state]).map(([state, rr]) => `${state}: ${rr.length}`).join('; ');
  const incomplete = rows.filter((r) => r.data_completeness_pct < 100).length;
  return {
    kpis: [
      kpi('caseCount', 'Cases listed', rows.length, 'integer', 'ACTUAL'),
      kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('grossCharges', 'Gross charges', s('grossCharges'), 'currency', basisOf(P, 'grossCharges')),
      kpi('expectedReimbursement', 'Expected reimbursement', s('expectedReimbursement'), 'currency', 'EXPECTED'),
      kpi('netCollections', 'Net collections', s('netCollections'), 'currency', basisOf(P, 'netCollections')),
      kpi('contributionMargin', 'Contribution margin', s('contributionMargin'), 'currency', basisOf(P, 'contributionMargin')),
    ],
    sections: [log],
    executiveSummary: [`${rows.length} cases in ${ctx.period.label} (${P.length} performed). Payment states: ${states || 'none'}.`],
    missingData: missingFor(P, ['grossCharges', 'expectedReimbursement', 'directClinicalCost'], LABELS),
    dataQuality: incomplete ? [dq('WARNING', 'INCOMPLETE_CASES', 'Cases with at least one required field missing (see Data complete column)', incomplete)] : [],
  };
}

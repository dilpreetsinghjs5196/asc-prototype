// Wave 2 RCM, Case Log, OR, Surgeon & Implant Providers (PR-51..PR-70).
// Reuses canonical financialMetricEngine, buildContext, caseFields, and existing providers.
import { allocateCaseToSurgeons, arAgingBucket, daysSalesOutstanding } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart, dq } from '../dataset/reportDocument.js';
import { addDays } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, pct, val, basisOf, missingFor } from './context.js';
import { cols, centsOf, sumBy, r2, usdText, subMoney } from './common.js';
import { MATURITY_DAYS } from './revenueCycle.js';
import { orUtilization } from './performance.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);

// ---------------------------------------------------------------------------- PR-51 (B7)
export function rejectedClaims(ctx) {
  const P = performed(ctx);
  const rej = P.filter((r) => (F.claimStatus(r.s) || '').includes('REJECTED'));
  const atRisk = (rows) => rows.reduce((a, r) => a + centsOf(Math.max(0, subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections)) ?? 0)), 0) / 100;
  const byPayer = groupBy(rej, (r) => F.payerName(r.s)).map(([payer, rr]) => ({
    payer, rejected_claims: rr.length, expected: sumMetric(rr, 'expectedReimbursement').value ?? 0, at_risk: atRisk(rr),
  })).sort((a, b) => b.at_risk - a.at_risk);
  const t = table('byPayer', 'Rejected claims by payer', cols('payer|Payer', 'rejected_claims|Rejected claims|integer|sum', 'expected|Expected|currency|sum', 'at_risk|At risk|currency|sum'), byPayer);
  return {
    kpis: [
      kpi('rejectedClaims', 'Rejected claims', rej.length, 'integer', 'ACTUAL'),
      kpi('amountAtRisk', 'Amount at risk', atRisk(rej), 'currency', 'EXPECTED'),
    ],
    sections: [chart('byPayerChart', 'Rejected claims at risk by payer', 'bar', byPayer.map((x) => x.payer), [{ name: 'At risk', values: byPayer.map((x) => x.at_risk) }]), t],
    executiveSummary: [`${rej.length} front-end rejected claims in ${ctx.period.label} (${usdText(atRisk(rej))} at risk).`],
    missingData: [{ metric: 'Rejection edit codes', reason: 'Clearinghouse 277CA rejection codes are not captured.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-52 (B10)
export function denialRateByPayer(ctx) {
  const P = performed(ctx).filter((r) => F.claimStatus(r.s));
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const denied = rr.filter((r) => r.f.flags.denied).length;
    return { payer, claims_with_status: rr.length, denied_claims: denied, denial_rate_pct: pct(denied, rr.length), expected_at_risk: sumMetric(rr.filter((r) => r.f.flags.denied), 'expectedReimbursement').value ?? 0 };
  }).sort((a, b) => (b.denial_rate_pct ?? 0) - (a.denial_rate_pct ?? 0));
  const totDenied = P.filter((r) => r.f.flags.denied).length;
  const t = table('byPayer', 'Denial rate by payer', cols('payer|Payer', 'claims_with_status|Claims|integer|sum', 'denied_claims|Denied / rejected|integer|sum', 'denial_rate_pct|Denial rate %|percent', 'expected_at_risk|Expected at risk|currency|sum'), rows);
  return {
    kpis: [
      kpi('claimsReviewed', 'Claims with status', P.length, 'integer', 'ACTUAL'),
      kpi('deniedClaims', 'Denied / rejected', totDenied, 'integer', 'ACTUAL'),
      kpi('denialRatePct', 'Overall denial rate %', pct(totDenied, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('byPayerChart', 'Denial rate % by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Denial rate %', values: rows.map((x) => x.denial_rate_pct) }], { format: 'percent' }), t],
    executiveSummary: [`Overall denial rate ${pct(totDenied, P.length) ?? 'unavailable'}% (${totDenied} of ${P.length} claims).`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-53 (B12)
export function daysInAr(ctx) {
  const pop = ctx.all.filter((r) => r.f.lifecycle.include && r.dos && r.dos <= ctx.asOf);
  const ins = sumMetric(pop, 'insuranceOutstanding').value ?? 0;
  const pat = sumMetric(pop, 'patientOutstanding').value ?? 0;
  const totalAr = (centsOf(ins) + centsOf(pat)) / 100;
  const trailing = ctx.all.filter((r) => r.f.lifecycle.include && r.dos > addDays(ctx.asOf, -90) && r.dos <= ctx.asOf);
  const rev90 = sumMetric(trailing, 'recognizedRevenue').value;
  const dso = daysSalesOutstanding({ arBalance: totalAr, netRevenueInPeriod: rev90, daysInPeriod: 90 });
  const rows = [
    { metric: 'Total AR (Insurance + Patient)', value: usdText(totalAr), basis: 'ESTIMATED' },
    { metric: 'Trailing 90-day recognized revenue', value: usdText(rev90), basis: 'EXPECTED' },
    { metric: 'Average daily recognized revenue (90d)', value: rev90 !== null ? usdText(r2(rev90 / 90)) : 'Unavailable', basis: 'EXPECTED' },
    { metric: 'Days in Accounts Receivable (DSO)', value: dso !== null ? `${dso} days` : 'Unavailable', basis: dso !== null ? 'ESTIMATED' : 'UNAVAILABLE' },
  ];
  return {
    kpis: [
      kpi('totalAr', 'Total AR', totalAr, 'currency', 'ESTIMATED'),
      kpi('dso', 'Days in AR (DSO)', dso, 'days', dso === null ? 'UNAVAILABLE' : 'ESTIMATED'),
    ],
    sections: [table('dsoDetail', 'Days in AR calculation', cols('metric|Metric', 'value|Value', 'basis|Basis'), rows)],
    executiveSummary: [`Days in AR as of ${ctx.asOf}: ${dso ?? 'unavailable'} days on ${usdText(totalAr)} total AR.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-54 (B14)
export function cleanClaimRate(ctx) {
  const P = performed(ctx).filter((r) => F.claimStatus(r.s));
  const clean = P.filter((r) => !r.f.flags.denied);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const cl = rr.filter((r) => !r.f.flags.denied).length;
    return { payer, total_claims: rr.length, clean_claims: cl, rejected_or_denied: rr.length - cl, clean_claim_rate_pct: pct(cl, rr.length) };
  }).sort((a, b) => (a.clean_claim_rate_pct ?? 100) - (b.clean_claim_rate_pct ?? 100));
  const t = table('byPayer', 'Clean claim rate by payer', cols('payer|Payer', 'total_claims|Claims|integer|sum', 'clean_claims|Clean claims|integer|sum', 'rejected_or_denied|Denied / rejected|integer|sum', 'clean_claim_rate_pct|Clean claim rate %|percent'), rows);
  return {
    kpis: [
      kpi('totalClaims', 'Claims with status', P.length, 'integer', 'ACTUAL'),
      kpi('cleanClaims', 'Clean claims', clean.length, 'integer', 'ACTUAL'),
      kpi('cleanClaimRatePct', 'Clean claim rate %', pct(clean.length, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('byPayerChart', 'Clean claim rate % by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Clean %', values: rows.map((x) => x.clean_claim_rate_pct) }], { format: 'percent' }), t],
    executiveSummary: [`First-pass clean claim rate is ${pct(clean.length, P.length) ?? 'unavailable'}% (${clean.length} of ${P.length} claims).`],
    missingData: [{ metric: 'Clearinghouse scrubber edits', reason: 'Pre-submission clearinghouse scrub logs not captured; measured from adjudicated claim_status.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-55 (B15)
export function netCollectionRate(ctx) {
  const P = performed(ctx).filter((r) => !r.f.flags.probono && val(r.f.expectedReimbursement) !== null);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const col = sumMetric(rr, 'netCollections').value;
    return { payer, cases: rr.length, expected: exp, collected: col, net_collection_rate_pct: pct(col, exp) };
  }).sort((a, b) => (b.net_collection_rate_pct ?? 0) - (a.net_collection_rate_pct ?? 0));
  const expTot = sumMetric(P, 'expectedReimbursement').value;
  const colTot = sumMetric(P, 'netCollections').value;
  const t = table('byPayer', 'Net collection rate by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'expected|Expected reimbursement|currency|sum', 'collected|Net collections|currency|sum', 'net_collection_rate_pct|Net collection rate %|percent'), rows);
  return {
    kpis: [
      kpi('expectedReimbursement', 'Expected reimbursement', expTot, 'currency', 'EXPECTED'),
      kpi('netCollections', 'Net collections', colTot, 'currency', 'ACTUAL'),
      kpi('netCollectionRatePct', 'Net collection rate %', pct(colTot, expTot), 'percent', expTot ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('byPayerChart', 'Net collection rate % by payer', 'bar', rows.map((x) => x.payer), [{ name: 'NCR %', values: rows.map((x) => x.net_collection_rate_pct) }], { format: 'percent' }), t],
    executiveSummary: [`Net collection rate is ${pct(colTot, expTot) ?? 'unavailable'}% (${usdText(colTot)} collected of ${usdText(expTot)} expected).`],
    missingData: missingFor(performed(ctx), ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-56 (B17)
export function insurancePaymentReconciliation(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => ({
    payer, cases: rr.length,
    expected: sumMetric(rr, 'expectedReimbursement').value,
    insurance_paid: sumMetric(rr, 'insurancePayments').value,
    insurance_pending: sumMetric(rr, 'insuranceOutstanding').value,
    patient_paid: sumMetric(rr, 'patientPayments').value,
    patient_pending: sumMetric(rr, 'patientOutstanding').value,
    unreconciled_gap: subMoney(
      sumMetric(rr, 'expectedReimbursement').value,
      (
        centsOf(sumMetric(rr, 'insurancePayments').value ?? 0)
        + centsOf(sumMetric(rr, 'insuranceOutstanding').value ?? 0)
        + centsOf(sumMetric(rr, 'patientPayments').value ?? 0)
        + centsOf(sumMetric(rr, 'patientOutstanding').value ?? 0)
      ) / 100
    ),
  }));
  const t = table('byPayer', 'Insurance payment reconciliation by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'expected|Expected|currency|sum', 'insurance_paid|Insurance paid|currency|sum', 'insurance_pending|Insurance pending|currency|sum', 'unreconciled_gap|Gap|currency|sum'), rows);
  return {
    kpis: [
      kpi('expectedReimbursement', 'Expected reimbursement', t.totals.expected, 'currency', basisOf(P, 'expectedReimbursement')),
      kpi('insurancePaid', 'Insurance paid', t.totals.insurance_paid, 'currency', 'ACTUAL'),
      kpi('insurancePending', 'Insurance pending', t.totals.insurance_pending, 'currency', basisOf(P, 'insuranceOutstanding')),
    ],
    sections: [t],
    executiveSummary: [`Insurance paid ${usdText(t.totals.insurance_paid)} with ${usdText(t.totals.insurance_pending)} outstanding across ${P.length} cases.`],
    missingData: [{ metric: 'ERA 835 remittance lines', reason: '835 allowed amounts are not captured; reconciled against expected reimbursement.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-57 (B21)
export function expectedVsActualByCpt(ctx) {
  const P = performed(ctx).filter((r) => !r.f.flags.probono && r.dos <= addDays(ctx.asOf, -MATURITY_DAYS) && val(r.f.expectedReimbursement) !== null && val(r.f.netCollections) !== null);
  const rows = groupBy(P, (r) => F.cptCodes(r.s)[0] ?? 'No CPT recorded').map(([cpt, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const col = sumMetric(rr, 'netCollections').value;
    return { cpt, cases: rr.length, expected: exp, collected: col, variance: subMoney(col, exp), realization_pct: pct(col, exp) };
  }).sort((a, b) => (a.variance ?? 0) - (b.variance ?? 0));
  const t = table('byCpt', `Expected vs actual reimbursement by primary CPT (>= ${MATURITY_DAYS}d mature)`, cols('cpt|Primary CPT', 'cases|Cases|integer|sum', 'expected|Expected|currency|sum', 'collected|Net collected|currency|sum', 'variance|Variance|currency|sum', 'realization_pct|Realization %|percent'), rows);
  return {
    kpis: [
      kpi('matureCases', 'Mature cases', P.length, 'integer', 'ACTUAL'),
      kpi('expectedReimbursement', 'Expected (mature)', t.totals.expected, 'currency', 'EXPECTED'),
      kpi('netCollections', 'Collected (mature)', t.totals.collected, 'currency', 'ACTUAL'),
      kpi('variance', 'Variance', t.totals.variance, 'currency', 'EXPECTED'),
    ],
    sections: [chart('byCptChart', 'Reimbursement variance by CPT', 'bar', rows.slice(0, 12).map((x) => x.cpt), [{ name: 'Variance', values: rows.slice(0, 12).map((x) => x.variance) }]), t],
    executiveSummary: [`${P.length} mature cases across ${rows.length} primary CPT codes; overall realization ${pct(t.totals.collected, t.totals.expected) ?? 'unavailable'}%.`],
    missingData: [{ metric: 'Payer allowed amount (835)', reason: 'Not captured; compared against contract expected reimbursement.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-58 (B23)
export function agingBucketsDetail(ctx) {
  const pop = ctx.all.filter((r) => r.f.lifecycle.include && r.dos && r.dos <= ctx.asOf && ((val(r.f.insuranceOutstanding) ?? 0) > 0 || (val(r.f.patientOutstanding) ?? 0) > 0));
  const buckets = ['0-30', '31-60', '61-90', '91-120', '120+'].map((b) => {
    const rr = pop.filter((r) => arAgingBucket(r.dos, ctx.asOf) === b);
    const ins = sumMetric(rr, 'insuranceOutstanding').value ?? 0;
    const pat = sumMetric(rr, 'patientOutstanding').value ?? 0;
    return { bucket: `${b === '120+' ? '121+' : b} days`, cases: rr.length, insurance: ins, patient: pat, total: (centsOf(ins) + centsOf(pat)) / 100 };
  });
  const t = table('buckets', 'Detailed AR aging buckets', cols('bucket|Aging bucket', 'cases|Cases|integer|sum', 'insurance|Insurance AR|currency|sum', 'patient|Patient AR|currency|sum', 'total|Total AR|currency|sum'), buckets);
  return {
    kpis: [
      kpi('openCases', 'Open AR cases', pop.length, 'integer', 'ACTUAL'),
      kpi('totalAr', 'Total AR', t.totals.total, 'currency', 'ESTIMATED'),
      kpi('insuranceAr', 'Insurance AR', t.totals.insurance, 'currency', basisOf(pop, 'insuranceOutstanding')),
      kpi('patientAr', 'Patient AR', t.totals.patient, 'currency', basisOf(pop, 'patientOutstanding')),
    ],
    sections: [chart('bucketsChart', 'AR aging buckets', 'bar', buckets.map((x) => x.bucket), [{ name: 'Insurance', values: buckets.map((x) => x.insurance) }, { name: 'Patient', values: buckets.map((x) => x.patient) }]), t],
    executiveSummary: [`${pop.length} open AR cases totaling ${usdText(t.totals.total)} as of ${ctx.asOf}.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-59 (F6)
export function averageAllowedAmount(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    return { payer, cases: rr.length, avg_expected_reimbursement: rr.length && exp !== null ? r2(exp / rr.length) : null, avg_allowed_835: null };
  });
  return {
    kpis: [
      kpi('avgAllowed835', 'Average 835 allowed amount', null, 'currency', 'UNAVAILABLE', '835 remittance allowed amounts are not captured'),
      kpi('avgExpected', 'Average expected reimbursement (proxy)', P.length && sumMetric(P, 'expectedReimbursement').value !== null ? r2(sumMetric(P, 'expectedReimbursement').value / P.length) : null, 'currency', 'EXPECTED'),
    ],
    sections: [table('byPayer', 'Allowed amount availability by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'avg_expected_reimbursement|Avg expected|currency', 'avg_allowed_835|Avg 835 allowed|currency'), rows)],
    executiveSummary: ['Actual 835 adjudicated allowed amounts are not captured; expected reimbursement is shown strictly as EXPECTED.'],
    missingData: [{ metric: 'Payer allowed amount (835)', reason: 'EDI 835 CLP04/allowed amount is not yet ingested; actual allowed amounts remain UNAVAILABLE.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-60 (C17)
export function caseProfitability(ctx) {
  const P = performed(ctx);
  const rows = P.map((r) => ({
    case_id: F.caseId(r.s), date: r.dos, surgeon: F.surgeonName(r.s), primary_cpt: F.cptCodes(r.s)[0] ?? F.UNKNOWN, payer: F.payerName(r.s),
    recognized_revenue: val(r.f.recognizedRevenue), direct_cost: val(r.f.directClinicalCost), contribution_margin: val(r.f.contributionMargin),
    margin_pct: pct(val(r.f.contributionMargin), val(r.f.recognizedRevenue)),
  })).sort((a, b) => (b.contribution_margin ?? 0) - (a.contribution_margin ?? 0));
  const t = table('cases', 'Case-level profitability', cols('case_id|Case ID', 'date|DOS', 'surgeon|Surgeon', 'primary_cpt|Primary CPT', 'payer|Payer',
    'recognized_revenue|Recognized revenue|currency|sum', 'direct_cost|Direct cost|currency|sum', 'contribution_margin|Contribution margin|currency|sum', 'margin_pct|Margin %|percent'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('cases', 'Performed cases', rows.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('directCost', 'Direct clinical cost', t.totals.direct_cost, 'currency', basisOf(P, 'directClinicalCost')),
      kpi('contributionMargin', 'Contribution margin', t.totals.contribution_margin, 'currency', basisOf(P, 'contributionMargin')),
    ],
    sections: [t],
    executiveSummary: [`${rows.length} performed cases generated ${usdText(t.totals.contribution_margin)} contribution margin.`],
    missingData: missingFor(P, ['directClinicalCost', 'recognizedRevenue']),
  };
}

// ---------------------------------------------------------------------------- PR-61 (C20)
export function casesMissingProcedureCodes(ctx) {
  const P = performed(ctx);
  const missing = P.filter((r) => F.cptCodes(r.s).length === 0);
  const bySurgeon = groupBy(missing, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => ({
    surgeon, missing_cpt_cases: rr.length, billed_amount: sumMetric(rr, 'grossCharges').value ?? 0, expected: sumMetric(rr, 'expectedReimbursement').value ?? 0,
  })).sort((a, b) => b.missing_cpt_cases - a.missing_cpt_cases);
  const t = table('bySurgeon', 'Cases missing CPT codes by surgeon', cols('surgeon|Surgeon', 'missing_cpt_cases|Missing CPT cases|integer|sum', 'billed_amount|Gross charges|currency|sum', 'expected|Expected|currency|sum'), bySurgeon);
  return {
    kpis: [
      kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('missingCptCases', 'Cases missing CPT codes', missing.length, 'integer', 'ACTUAL'),
      kpi('missingPct', 'Missing CPT %', pct(missing.length, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [t],
    executiveSummary: [`${missing.length} of ${P.length} performed cases (${pct(missing.length, P.length) ?? 0}%) have no CPT codes recorded.`],
    missingData: [],
    dataQuality: missing.length ? [dq('WARNING', 'MISSING_CPT', 'Performed cases without CPT codes', missing.length)] : [],
  };
}

// ---------------------------------------------------------------------------- PR-62 (D9)
export function firstCaseOnTimeStart(ctx) {
  const P = performed(ctx);
  const toMins = (t) => {
    if (!t) return null;
    const s = String(t).trim();
    const ampm = s.match(/\b(am|pm)\b/i);
    const m = s.match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (!Number.isFinite(h) || !Number.isFinite(min) || h > 23 || min > 59) return null;
    if (ampm) {
      const mer = ampm[1].toLowerCase();
      if (mer === 'pm' && h < 12) h += 12;
      if (mer === 'am' && h === 12) h = 0;
    }
    return h * 60 + min;
  };
  const schedStr = (s) => s?.scheduled_start_time || s?.start_time || null;
  const actualStr = (s) => s?.actual_start_time || s?.patient_in_room_time || s?.wheels_in_time || null;
  const withSchedStart = P.filter((r) => toMins(schedStr(r.s)) !== null);
  const trueFirstCases = [];
  groupBy(withSchedStart, (r) => `${r.dos}|${F.operatingRoom(r.s) ?? 'UNK'}`).forEach(([, rr]) => {
    const sorted = [...rr].sort((a, b) => (toMins(schedStr(a.s)) ?? 9999) - (toMins(schedStr(b.s)) ?? 9999));
    if (sorted[0]) trueFirstCases.push(sorted[0]);
  });
  const firstCases = trueFirstCases.filter((r) => toMins(actualStr(r.s)) !== null);
  const onTime = firstCases.filter((r) => {
    const sch = toMins(schedStr(r.s));
    const act = toMins(actualStr(r.s));
    return sch !== null && act !== null && (act - sch) <= 5;
  }).length;
  return {
    kpis: [
      kpi('firstCasesEvaluated', 'First cases with actual start time', firstCases.length, 'integer', 'ACTUAL'),
      kpi('onTimeStarts', 'On-time starts (<= 5 min grace)', firstCases.length ? onTime : null, 'integer', firstCases.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('onTimeRatePct', 'First-case on-time start %', firstCases.length ? pct(onTime, firstCases.length) : null, 'percent', firstCases.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [table('summary', 'First-case on-time start summary', cols('metric|Metric', 'value|Value', 'basis|Basis'), [
      { metric: 'Performed cases in period', value: String(P.length), basis: 'ACTUAL' },
      { metric: 'First cases with scheduled & actual start time', value: String(firstCases.length), basis: 'ACTUAL' },
      { metric: 'On-time rate (<= 5 min grace)', value: firstCases.length ? `${pct(onTime, firstCases.length)}%` : 'Unavailable', basis: firstCases.length ? 'ACTUAL' : 'UNAVAILABLE' },
    ])],
    executiveSummary: [firstCases.length ? `${onTime} of ${firstCases.length} first cases started within 5 minutes of scheduled start.` : 'First-case on-time start rate is unavailable because actual_start_time is not recorded on cases in this period.'],
    missingData: firstCases.length === 0 ? [{ metric: 'actual_start_time', reason: 'Actual wheels-in / start timestamps are not populated on surgeries; on-time start rate cannot be estimated.' }] : [],
    completeness: firstCases.length === 0 ? 'UNAVAILABLE' : 'COMPLETE',
  };
}

// ---------------------------------------------------------------------------- PR-63 (D11)
export function scheduledVsActualDuration(ctx) {
  const P = performed(ctx);
  const both = P.filter((r) => F.scheduledMinutes(r.s) !== null && F.actualMinutes(r.s) !== null);
  const bySurgeon = groupBy(both, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const sch = sumBy(rr, (r) => F.scheduledMinutes(r.s)) ?? 0;
    const act = sumBy(rr, (r) => F.actualMinutes(r.s)) ?? 0;
    return { surgeon, cases: rr.length, scheduled_minutes: sch, actual_minutes: act, variance_minutes: act - sch, variance_pct: pct(act - sch, sch) };
  }).sort((a, b) => Math.abs(b.variance_minutes) - Math.abs(a.variance_minutes));
  const t = table('bySurgeon', 'Scheduled vs actual duration by surgeon', cols('surgeon|Surgeon', 'cases|Cases|integer|sum', 'scheduled_minutes|Scheduled|minutes|sum', 'actual_minutes|Actual|minutes|sum', 'variance_minutes|Variance|minutes|sum', 'variance_pct|Variance %|percent'), bySurgeon);
  return {
    kpis: [
      kpi('casesCompared', 'Cases with both durations', both.length, 'integer', 'ACTUAL'),
      kpi('scheduledMinutes', 'Scheduled minutes', t.totals.scheduled_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('actualMinutes', 'Actual minutes', t.totals.actual_minutes ?? 0, 'minutes', 'ACTUAL'),
      kpi('varianceMinutes', 'Duration variance', t.totals.variance_minutes ?? 0, 'minutes', 'ACTUAL'),
    ],
    sections: [chart('bySurgeonChart', 'Scheduled vs actual minutes by surgeon', 'bar', bySurgeon.slice(0, 12).map((x) => x.surgeon), [
      { name: 'Scheduled', values: bySurgeon.slice(0, 12).map((x) => x.scheduled_minutes) },
      { name: 'Actual', values: bySurgeon.slice(0, 12).map((x) => x.actual_minutes) },
    ], { format: 'minutes' }), t],
    executiveSummary: [`${both.length} of ${P.length} cases have both scheduled and actual duration (${t.totals.variance_minutes ?? 0} min variance).`],
    missingData: both.length < P.length ? [{ metric: 'Actual duration', reason: `${P.length - both.length} cases lack actual_duration_minutes.` }] : [],
  };
}

// ---------------------------------------------------------------------------- PR-64 (D18)
export function unusedSurgicalCapacity(ctx) {
  const or = orUtilization(ctx);
  const byRoom = (or.sections.find((s) => s.id === 'byRoom')?.rows || []).map((r) => ({
    room: r.room, cases: r.cases, available_minutes: r.available_minutes, occupied_minutes: r.occupied_minutes,
    unused_minutes: r.available_minutes !== null ? Math.max(0, r.available_minutes - r.occupied_minutes) : null,
    utilization_pct: r.utilization_pct,
  }));
  const t = table('byRoom', 'Unused surgical capacity by room', cols('room|Room', 'cases|Cases|integer|sum', 'available_minutes|Available|minutes|sum', 'occupied_minutes|Occupied|minutes|sum', 'unused_minutes|Unused capacity|minutes|sum', 'utilization_pct|Utilization %|percent'), byRoom);
  return {
    kpis: [
      ...or.kpis,
      kpi('unusedMinutes', 'Unused surgical capacity', t.totals.unused_minutes ?? null, 'minutes', t.totals.unused_minutes === null ? 'UNAVAILABLE' : (or.kpis.find((k) => k.id === 'availableMinutes')?.basis || 'ACTUAL')),
    ],
    sections: [chart('byRoomChart', 'Occupied vs unused minutes by room', 'bar', byRoom.map((x) => x.room), [{ name: 'Occupied', values: byRoom.map((x) => x.occupied_minutes) }, { name: 'Unused', values: byRoom.map((x) => x.unused_minutes) }], { format: 'minutes' }), t],
    assumptions: or.assumptions || [],
    executiveSummary: or.executiveSummary,
    missingData: or.missingData || [],
    completeness: or.completeness,
  };
}

// ---------------------------------------------------------------------------- PR-65 (E4) & PR-66 (E5) & PR-67 (E6)
function surgeonAllocatedTable(ctx, title, metricKeys) {
  const P = performed(ctx);
  const acc = new Map();
  P.forEach((r) => {
    const list = F.attributedSurgeons(r.s);
    metricKeys.forEach((k) => {
      const v = val(r.f[k]);
      if (v === null) return;
      allocateCaseToSurgeons(v, list).forEach((part, i) => {
        const name = list[i].name;
        const a = acc.get(name) || { surgeon: name, cases: new Set(), ...Object.fromEntries(metricKeys.map((x) => [x, 0])) };
        a[k] += centsOf(part.amount);
        a.cases.add(r);
        acc.set(name, a);
      });
    });
  });
  return { P, rows: [...acc.values()].map((a) => ({ surgeon: a.surgeon, cases: a.cases.size, ...Object.fromEntries(metricKeys.map((k) => [k, a[k] / 100])) })) };
}

export function surgeonRevenue(ctx) {
  const { P, rows } = surgeonAllocatedTable(ctx, 'Surgeon revenue', ['grossCharges', 'expectedReimbursement', 'recognizedRevenue', 'netCollections']);
  rows.sort((a, b) => b.recognizedRevenue - a.recognizedRevenue);
  const t = table('bySurgeon', 'Surgeon revenue', cols('surgeon|Surgeon', 'cases|Cases|integer', 'grossCharges|Gross charges|currency|sum', 'expectedReimbursement|Expected|currency|sum', 'recognizedRevenue|Recognized revenue|currency|sum', 'netCollections|Net collections|currency|sum'), rows);
  return {
    kpis: [
      kpi('surgeons', 'Surgeons', rows.length, 'integer', 'ACTUAL'),
      kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognizedRevenue, 'currency', basisOf(P, 'recognizedRevenue')),
      kpi('netCollections', 'Net collections', t.totals.netCollections, 'currency', basisOf(P, 'netCollections')),
    ],
    sections: [chart('bySurgeonChart', 'Recognized revenue by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Recognized revenue', values: rows.map((x) => x.recognizedRevenue) }]), t],
    executiveSummary: [`${rows.length} surgeons generated ${usdText(t.totals.recognizedRevenue)} recognized revenue.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

export function surgeonProfitability(ctx) {
  const { P, rows } = surgeonAllocatedTable(ctx, 'Surgeon profitability', ['recognizedRevenue', 'directClinicalCost', 'contributionMargin']);
  rows.forEach((r) => { r.margin_pct = pct(r.contributionMargin, r.recognizedRevenue); r.margin_per_case = r.cases ? r2(r.contributionMargin / r.cases) : null; });
  rows.sort((a, b) => b.contributionMargin - a.contributionMargin);
  const t = table('bySurgeon', 'Surgeon profitability', cols('surgeon|Surgeon', 'cases|Cases|integer', 'recognizedRevenue|Recognized revenue|currency|sum', 'directClinicalCost|Direct cost|currency|sum', 'contributionMargin|Contribution margin|currency|sum', 'margin_per_case|Margin / case|currency', 'margin_pct|Margin %|percent'), rows);
  return {
    kpis: [
      kpi('surgeons', 'Surgeons', rows.length, 'integer', 'ACTUAL'),
      kpi('contributionMargin', 'Contribution margin', t.totals.contributionMargin, 'currency', basisOf(P, 'contributionMargin')),
      kpi('marginPct', 'Overall margin %', pct(t.totals.contributionMargin, t.totals.recognizedRevenue), 'percent', 'EXPECTED'),
    ],
    sections: [chart('bySurgeonChart', 'Contribution margin by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Contribution margin', values: rows.map((x) => x.contributionMargin) }]), t],
    executiveSummary: [`Total surgeon contribution margin ${usdText(t.totals.contributionMargin)} (${pct(t.totals.contributionMargin, t.totals.recognizedRevenue) ?? 'unavailable'}%).`],
    missingData: missingFor(P, ['directClinicalCost']),
  };
}

export function avgReimbursementPerCase(ctx) {
  const { P, rows } = surgeonAllocatedTable(ctx, 'Average reimbursement per case', ['expectedReimbursement', 'netCollections']);
  rows.forEach((r) => { r.avg_expected = r.cases ? r2(r.expectedReimbursement / r.cases) : null; r.avg_collected = r.cases ? r2(r.netCollections / r.cases) : null; });
  rows.sort((a, b) => (b.avg_expected ?? 0) - (a.avg_expected ?? 0));
  const t = table('bySurgeon', 'Average reimbursement per case by surgeon', cols('surgeon|Surgeon', 'cases|Cases|integer', 'expectedReimbursement|Expected|currency|sum', 'avg_expected|Avg expected / case|currency', 'netCollections|Collected|currency|sum', 'avg_collected|Avg collected / case|currency'), rows);
  return {
    kpis: [
      kpi('avgExpected', 'Facility avg expected / case', P.length ? r2((t.totals.expectedReimbursement ?? 0) / P.length) : null, 'currency', P.length ? 'EXPECTED' : 'UNAVAILABLE'),
      kpi('avgCollected', 'Facility avg collected / case', P.length ? r2((t.totals.netCollections ?? 0) / P.length) : null, 'currency', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('bySurgeonChart', 'Avg expected reimbursement per case', 'bar', rows.map((x) => x.surgeon), [{ name: 'Avg expected', values: rows.map((x) => x.avg_expected) }]), t],
    executiveSummary: [`Facility average expected reimbursement per case: ${P.length ? usdText(r2((t.totals.expectedReimbursement ?? 0) / P.length)) : 'unavailable'}.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// ---------------------------------------------------------------------------- PR-68 (G3) & PR-69 (G4) & PR-70 (G11)
export function implantCostBySurgeon(ctx) {
  const P = performed(ctx).filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const rows = groupBy(P, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const cost = sumBy(rr, (r) => F.implantCost(r.s)) ?? 0;
    return { surgeon, implant_cases: rr.length, implant_cost: cost, avg_per_case: r2(cost / rr.length) };
  }).sort((a, b) => b.implant_cost - a.implant_cost);
  const t = table('bySurgeon', 'Implant cost by surgeon', cols('surgeon|Surgeon', 'implant_cases|Implant cases|integer|sum', 'implant_cost|Implant cost|currency|sum', 'avg_per_case|Avg / case|currency'), rows);
  return {
    kpis: [kpi('implantCases', 'Implant cases', P.length, 'integer', 'ACTUAL'), kpi('implantCost', 'Total implant cost', t.totals.implant_cost ?? 0, 'currency', 'ACTUAL')],
    sections: [chart('bySurgeonChart', 'Implant cost by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Implant cost', values: rows.map((x) => x.implant_cost) }]), t],
    executiveSummary: [`${P.length} implant cases across ${rows.length} surgeons totaling ${usdText(t.totals.implant_cost ?? 0)}.`],
    missingData: [],
  };
}

export function implantCostByProcedure(ctx) {
  const P = performed(ctx).filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const rows = groupBy(P, (r) => F.cptCodes(r.s)[0] ?? F.procedureName(r.s) ?? 'No CPT recorded').map(([procedure, rr]) => {
    const cost = sumBy(rr, (r) => F.implantCost(r.s)) ?? 0;
    return { procedure, implant_cases: rr.length, implant_cost: cost, avg_per_case: r2(cost / rr.length) };
  }).sort((a, b) => b.implant_cost - a.implant_cost);
  const t = table('byProcedure', 'Implant cost by procedure / CPT', cols('procedure|Procedure / CPT', 'implant_cases|Implant cases|integer|sum', 'implant_cost|Implant cost|currency|sum', 'avg_per_case|Avg / case|currency'), rows);
  return {
    kpis: [kpi('procedures', 'Procedures with implants', rows.length, 'integer', 'ACTUAL'), kpi('implantCost', 'Total implant cost', t.totals.implant_cost ?? 0, 'currency', 'ACTUAL')],
    sections: [chart('byProcChart', 'Implant cost by procedure', 'bar', rows.slice(0, 12).map((x) => x.procedure), [{ name: 'Implant cost', values: rows.slice(0, 12).map((x) => x.implant_cost) }]), t],
    executiveSummary: [`${rows.length} procedures recorded ${usdText(t.totals.implant_cost ?? 0)} in implant spend.`],
    missingData: [],
  };
}

export function vendorPriceComparison(ctx) {
  const P = performed(ctx).filter((r) => (F.implantCost(r.s) ?? 0) > 0);
  const totalImplant = sumBy(P, (r) => F.implantCost(r.s)) ?? 0;
  return {
    kpis: [
      kpi('vendorCount', 'Vendors compared', null, 'integer', 'UNAVAILABLE', 'Case-level vendor SKU pricing is not captured on surgeries'),
      kpi('implantSpend', 'Total case implant spend', totalImplant, 'currency', 'ACTUAL'),
    ],
    sections: [table('summary', 'Vendor price comparison availability', cols('item|Item', 'value|Value', 'basis|Basis'), [
      { item: 'Implant-bearing cases in period', value: String(P.length), basis: 'ACTUAL' },
      { item: 'Total case implant cost', value: usdText(totalImplant), basis: 'ACTUAL' },
      { item: 'Vendor-level contract price comparison', value: 'Unavailable', basis: 'UNAVAILABLE' },
    ])],
    executiveSummary: ['Vendor-by-vendor price comparison is unavailable because item-level vendor SKUs and contract prices are not linked to performed cases.'],
    missingData: [{ metric: 'Vendor SKU & contract pricing', reason: 'Facility vendor contracts and case implant SKU lines are not yet linked to surgeries.' }],
    completeness: 'PARTIAL',
  };
}

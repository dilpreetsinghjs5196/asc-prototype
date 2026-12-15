// PR-06 Outstanding Insurance, PR-07 Outstanding Patient, PR-08 AR Aging, PR-09 Denied Claims,
// PR-10 Revenue Leakage, PR-11 Insurance Underpayments.
import { AR_BUCKETS, arAgingBucket, daysSalesOutstanding } from '../../utils/financialMetricEngine.js';
import { kpi, table, chart, dq } from '../dataset/reportDocument.js';
import { addDays } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, missingFor, pct, val, basisOf } from './context.js';
import { cols, centsOf, subMoney, r2, usdText } from './common.js';

/** Open AR population: performed cases with a date of service on or before the as-of date. */
const arPopulation = (ctx) => ctx.all.filter((r) => r.f.lifecycle.include && r.dos && r.dos <= ctx.asOf);
const owes = (key) => (r) => (val(r.f[key]) ?? 0) > 0;
const bucketOf = (ctx) => (r) => arAgingBucket(r.dos, ctx.asOf);
const estimatedAmount = (rows, key) => rows.filter((r) => r.f[key].basis === 'ESTIMATED').reduce((a, r) => a + centsOf(val(r.f[key])), 0) / 100;

function bucketRows(ctx, rows, keys) {
  return AR_BUCKETS.map((b) => {
    const inB = rows.filter((r) => bucketOf(ctx)(r) === b);
    const out = { bucket: `${b} days`, cases: inB.length };
    keys.forEach((k) => { out[k] = sumMetric(inB, k).value ?? 0; });
    return out;
  });
}

function outstanding(ctx, key, label, groupLabel, groupFn) {
  const rows = arPopulation(ctx).filter(owes(key));
  const total = sumMetric(rows, key).value ?? 0;
  const est = estimatedAmount(rows, key);
  const buckets = bucketRows(ctx, rows, [key]).map((b) => ({ bucket: b.bucket, cases: b.cases, amount: b[key] }));
  const byGroup = groupBy(rows, groupFn).map(([g, rr]) => {
    const amt = sumMetric(rr, key).value ?? 0;
    const o = { group: g, cases: rr.length, amount: amt };
    AR_BUCKETS.forEach((b) => { o[`b_${b}`] = sumMetric(rr.filter((r) => bucketOf(ctx)(r) === b), key).value ?? 0; });
    return o;
  }).sort((a, b) => b.amount - a.amount);
  return {
    rows, total, est, buckets,
    sections: [
      chart('byBucketChart', `${label} by aging bucket`, 'bar', buckets.map((b) => b.bucket), [{ name: label, values: buckets.map((b) => b.amount) }]),
      table('byBucket', `${label} by aging bucket`, cols('bucket|Aging bucket', 'cases|Cases|integer|sum', 'amount|Amount|currency|sum'), buckets,
        { note: `Days from date of service to ${ctx.asOf}. Buckets are mutually exclusive.` }),
      Object.assign(table('byGroup', `${label} by ${groupLabel.toLowerCase()}`, cols(`group|${groupLabel}`, 'cases|Cases|integer|sum', 'amount|Total|currency|sum',
        ...AR_BUCKETS.map((b) => `b_${b}|${b}|currency|sum`)), byGroup), { sheet: `${groupLabel} Breakdown`, detail: true }),
    ],
  };
}

// ---------------------------------------------------------------------------- PR-06
export function outstandingInsurance(ctx) {
  const o = outstanding(ctx, 'insuranceOutstanding', 'Outstanding insurance', 'Payer', (r) => F.payerName(r.s));
  const over90 = o.buckets.filter((b) => b.bucket.startsWith('91') || b.bucket.startsWith('120')).reduce((a, b) => a + centsOf(b.amount), 0) / 100;
  return {
    kpis: [
      kpi('insuranceOutstanding', 'Outstanding insurance', o.total, 'currency', basisOf(o.rows, 'insuranceOutstanding')),
      kpi('caseCount', 'Cases with an insurance balance', o.rows.length, 'integer', 'ACTUAL'),
      kpi('estimatedShare', 'Share of balance that is ESTIMATED', pct(o.est, o.total), 'percent', 'ESTIMATED', 'No insurance_pending recorded: engine estimates expected − collected'),
      kpi('over90', 'Older than 90 days', r2(over90), 'currency', basisOf(o.rows, 'insuranceOutstanding')),
    ],
    sections: o.sections,
    executiveSummary: [`${o.rows.length} cases carry an insurance balance as of ${ctx.asOf}; ${pct(o.est, o.total) ?? 0}% of the amount is estimated rather than recorded.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-07
export function outstandingPatient(ctx) {
  const o = outstanding(ctx, 'patientOutstanding', 'Outstanding patient balance', 'Payer class', (r) => F.payerClass(r.s));
  return {
    kpis: [
      kpi('patientOutstanding', 'Outstanding patient balances', o.total, 'currency', basisOf(o.rows, 'patientOutstanding')),
      kpi('caseCount', 'Cases with a patient balance', o.rows.length, 'integer', 'ACTUAL'),
      kpi('patientPrepayments', 'Patient prepayments received (open-balance cases)', sumMetric(o.rows, 'patientPrepayments').value, 'currency', 'ACTUAL', 'Already included in patient payments; not double counted'),
    ],
    sections: o.sections,
    executiveSummary: [`${o.rows.length} cases carry a patient balance totalling ${usdText(o.total)} as of ${ctx.asOf}.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-08
export function arAging(ctx) {
  const pop = arPopulation(ctx).filter((r) => owes('insuranceOutstanding')(r) || owes('patientOutstanding')(r));
  const b = bucketRows(ctx, pop, ['insuranceOutstanding', 'patientOutstanding']).map((x) => ({
    bucket: x.bucket, cases: x.cases, insurance: x.insuranceOutstanding, patient: x.patientOutstanding,
    total: (centsOf(x.insuranceOutstanding) + centsOf(x.patientOutstanding)) / 100,
  }));
  const ins = sumMetric(pop, 'insuranceOutstanding').value ?? 0;
  const pat = sumMetric(pop, 'patientOutstanding').value ?? 0;
  const total = (centsOf(ins) + centsOf(pat)) / 100;
  const trailing = ctx.all.filter((r) => r.f.lifecycle.include && r.dos > addDays(ctx.asOf, -90) && r.dos <= ctx.asOf);
  const rev90 = sumMetric(trailing, 'recognizedRevenue').value;
  const dso = daysSalesOutstanding({ arBalance: total, netRevenueInPeriod: rev90, daysInPeriod: 90 });
  const over90 = b.filter((x) => /^(91|120)/.test(x.bucket)).reduce((a, x) => a + centsOf(x.total), 0) / 100;
  const byPayer = groupBy(pop, (r) => F.payerName(r.s)).map(([p, rr]) => {
    const i = sumMetric(rr, 'insuranceOutstanding').value ?? 0;
    const pa = sumMetric(rr, 'patientOutstanding').value ?? 0;
    return { payer: p, cases: rr.length, insurance: i, patient: pa, total: (centsOf(i) + centsOf(pa)) / 100 };
  });
  return {
    kpis: [
      kpi('totalAr', 'Total AR', total, 'currency', 'ESTIMATED', 'Recorded balances where present, otherwise engine estimates'),
      kpi('insuranceAr', 'Insurance AR', ins, 'currency', basisOf(pop, 'insuranceOutstanding')),
      kpi('patientAr', 'Patient AR', pat, 'currency', basisOf(pop, 'patientOutstanding')),
      kpi('dso', 'Days sales outstanding', dso, 'days', dso === null ? 'UNAVAILABLE' : 'ESTIMATED', 'AR / (recognized revenue, trailing 90 days / 90)'),
      kpi('over90Pct', 'AR older than 90 days', pct(over90, total), 'percent', 'ESTIMATED'),
    ],
    sections: [
      chart('bucketsChart', 'AR by aging bucket', 'bar', b.map((x) => x.bucket), [{ name: 'Insurance', values: b.map((x) => x.insurance) }, { name: 'Patient', values: b.map((x) => x.patient) }]),
      table('buckets', 'AR aging buckets', cols('bucket|Bucket', 'cases|Cases|integer|sum', 'insurance|Insurance|currency|sum', 'patient|Patient|currency|sum', 'total|Total|currency|sum'), b),
      Object.assign(table('byPayer', 'AR by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'insurance|Insurance|currency|sum', 'patient|Patient|currency|sum', 'total|Total|currency|sum'), byPayer), { sheet: 'Payer Breakdown', detail: true }),
    ],
    executiveSummary: [`Total AR ${usdText(total)}; DSO ${dso ?? 'unavailable'} days; ${pct(over90, total) ?? 0}% older than 90 days.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-09
const CLAIM_CLASSES = ['DENIED', 'REJECTED', 'APPEALED', 'RESUBMITTED'];
export function deniedClaims(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include);
  const cls = (r) => CLAIM_CLASSES.find((c) => (F.claimStatus(r.s) || '').includes(c)) || null;
  const flagged = P.filter(cls);
  const atRisk = (rows) => rows.reduce((a, r) => a + centsOf(Math.max(0, subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections)) ?? 0)), 0) / 100;
  const byStatus = CLAIM_CLASSES.map((c) => { const rr = flagged.filter((r) => cls(r) === c); return { status: c, claims: rr.length, expected: sumMetric(rr, 'expectedReimbursement').value ?? 0, at_risk: atRisk(rr) }; });
  const byPayer = groupBy(flagged, (r) => F.payerName(r.s)).map(([p, rr]) => ({
    payer: p, claims: rr.length, denial_rate_pct: pct(rr.length, P.filter((r) => F.payerName(r.s) === p).length), at_risk: atRisk(rr),
  }));
  const count = (c) => byStatus.find((x) => x.status === c).claims;
  return {
    kpis: [
      ...CLAIM_CLASSES.map((c) => kpi(c.toLowerCase(), `${c[0]}${c.slice(1).toLowerCase()} claims`, count(c), 'integer', 'ACTUAL')),
      kpi('amountAtRisk', 'Amount at risk (expected − collected)', atRisk(flagged), 'currency', 'EXPECTED'),
      kpi('reasonCodes', 'Denial reason analysis', null, 'text', 'UNAVAILABLE', '835 CARC/RARC codes not captured'),
    ],
    sections: [
      chart('byPayerChart', 'Amount at risk by payer', 'bar', byPayer.map((x) => x.payer), [{ name: 'At risk', values: byPayer.map((x) => x.at_risk) }]),
      table('byStatus', 'Claims by status class', cols('status|Status', 'claims|Claims|integer|sum', 'expected|Expected reimbursement|currency|sum', 'at_risk|At risk|currency|sum'), byStatus),
      Object.assign(table('byPayer', 'Denied / rejected claims by payer', cols('payer|Payer', 'claims|Claims|integer|sum', 'denial_rate_pct|Rate of payer cases|percent', 'at_risk|At risk|currency|sum'), byPayer), { sheet: 'Payer Breakdown' }),
    ],
    executiveSummary: [`${flagged.length} of ${P.length} performed cases in ${ctx.period.label} have a denied, rejected, appealed or resubmitted claim.`],
    missingData: [{ metric: 'Denial reason codes', reason: 'Claim adjudication reason codes (835 CARC/RARC) are not captured; root-cause analysis is unavailable.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-10
const LEAK = [
  ['MISSING_CHARGES', 'Missing gross charges', (r) => r.f.grossCharges.value === null, () => null],
  ['MISSING_EXPECTED', 'Missing expected reimbursement', (r) => r.f.expectedReimbursement.value === null, () => null],
  ['DENIED', 'Denied / rejected, unrecovered', (r) => r.f.flags.denied, (r) => Math.max(0, subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections)) ?? 0)],
  ['NON_CONTRACTUAL_WRITE_OFF', 'Non-contractual write-off', (r) => r.f.flags.writeOffClassification === 'CONTRACTUAL_PLUS_OTHER', (r) => val(r.f.badDebt)],
  ['SHORT_PAID', 'Paid claims collected below expected', (r) => (F.claimStatus(r.s) || '') === 'PAID' && (subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections)) ?? 0) > 1, (r) => subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections))],
];
export function revenueLeakage(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include && !r.f.flags.probono);
  const assigned = new Map();
  P.forEach((r) => { const c = LEAK.find(([, , test]) => test(r)); if (c) assigned.set(r, c); });
  const byClass = LEAK.map(([code, label, , amt]) => {
    const rr = P.filter((r) => assigned.get(r)?.[0] === code);
    const amounts = rr.map(amt).filter((x) => x !== null);
    return { leakage_class: label, cases: rr.length, amount: amounts.length ? amounts.reduce((a, x) => a + centsOf(x), 0) / 100 : null };
  });
  const total = byClass.reduce((a, x) => a + centsOf(x.amount ?? 0), 0) / 100;
  return {
    kpis: [
      kpi('leakageAmount', 'Quantified leakage', total, 'currency', 'EXPECTED', 'Missing-data classes are counted but not valued'),
      kpi('leakageCases', 'Cases with leakage', assigned.size, 'integer', 'ACTUAL'),
    ],
    sections: [
      chart('byClassChart', 'Leakage by class', 'bar', byClass.map((x) => x.leakage_class), [{ name: 'Amount', values: byClass.map((x) => x.amount) }]),
      table('byClass', 'Leakage by class (each case counted once)', cols('leakage_class|Class', 'cases|Cases|integer|sum', 'amount|Amount|currency|sum'), byClass),
    ],
    executiveSummary: [`${assigned.size} of ${P.length} performed cases show leakage; ${usdText(total)} is quantifiable.`],
    missingData: [],
  };
}

// ---------------------------------------------------------------------------- PR-11
export function underpayments(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include && (F.claimStatus(r.s) || '') === 'PAID' && val(r.f.expectedReimbursement) !== null);
  const gap = (r) => subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections) ?? 0);
  const under = P.filter((r) => gap(r) > 1);
  const byPayer = groupBy(under, (r) => F.payerName(r.s)).map(([p, rr]) => ({
    payer: p, claims: rr.length, expected: sumMetric(rr, 'expectedReimbursement').value, collected: sumMetric(rr, 'netCollections').value ?? 0,
    underpayment: rr.reduce((a, r) => a + centsOf(gap(r)), 0) / 100,
  })).sort((a, b) => b.underpayment - a.underpayment);
  const amount = under.reduce((a, r) => a + centsOf(gap(r)), 0) / 100;
  return {
    kpis: [
      kpi('paidClaims', 'Paid claims reviewed', P.length, 'integer', 'ACTUAL'),
      kpi('underpaidClaims', 'Underpaid claims', under.length, 'integer', 'ACTUAL'),
      kpi('underpaymentAmount', 'Underpayment amount', amount, 'currency', 'EXPECTED', 'Against expected reimbursement, not the 835 allowed amount'),
    ],
    sections: [
      chart('byPayerChart', 'Underpayment by payer', 'bar', byPayer.map((x) => x.payer), [{ name: 'Underpayment', values: byPayer.map((x) => x.underpayment) }]),
      Object.assign(table('byPayer', 'Underpayments by payer', cols('payer|Payer', 'claims|Claims|integer|sum', 'expected|Expected|currency|sum', 'collected|Collected|currency|sum', 'underpayment|Underpayment|currency|sum'), byPayer), { sheet: 'Payer Breakdown' }),
    ],
    executiveSummary: [`${under.length} of ${P.length} paid claims were collected more than $1.00 below expected reimbursement (${usdText(amount)}).`],
    missingData: [{ metric: 'Payer allowed amount', reason: 'Not captured (835). Underpayment is measured against the contract estimate.' }, ...missingFor(P, ['netCollections'])],
    dataQuality: P.length ? [] : [dq('INFO', 'NO_PAID_CLAIMS', 'No paid claims with expected reimbursement in the period')],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-26 (B22)
const APPEAL_STAGES = ['APPEALED', 'RESUBMITTED', 'DENIED', 'REJECTED'];
export function appealsTracking(ctx) {
  const P = ctx.inScope.filter((r) => r.f.lifecycle.include);
  const stageOf = (r) => APPEAL_STAGES.find((c) => (F.claimStatus(r.s) || '').includes(c)) || null;
  const tracked = P.filter(stageOf);
  const atRisk = (rows) => rows.reduce((a, r) => a + centsOf(Math.max(0, subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections)) ?? 0)), 0) / 100;
  const byStage = APPEAL_STAGES.map((stage) => {
    const rr = tracked.filter((r) => stageOf(r) === stage);
    return {
      stage,
      claims: rr.length,
      expected: sumMetric(rr, 'expectedReimbursement').value ?? 0,
      collected: sumMetric(rr, 'netCollections').value ?? 0,
      at_risk: atRisk(rr),
    };
  });
  const byPayer = groupBy(tracked, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const app = rr.filter((r) => stageOf(r) === 'APPEALED');
    const res = rr.filter((r) => stageOf(r) === 'RESUBMITTED');
    const rec = sumMetric([...app, ...res], 'netCollections').value ?? 0;
    return {
      payer,
      total_flagged: rr.length,
      appealed: app.length,
      resubmitted: res.length,
      awaiting_action: rr.length - app.length - res.length,
      recovered: rec,
      at_risk: atRisk(rr),
    };
  }).sort((a, b) => b.at_risk - a.at_risk);
  const count = (s) => byStage.find((x) => x.stage === s).claims;
  const recovered = (sumMetric(tracked.filter((r) => ['APPEALED', 'RESUBMITTED'].includes(stageOf(r))), 'netCollections').value ?? 0);
  return {
    kpis: [
      kpi('appealedClaims', 'Appealed claims', count('APPEALED'), 'integer', 'ACTUAL'),
      kpi('resubmittedClaims', 'Resubmitted claims', count('RESUBMITTED'), 'integer', 'ACTUAL'),
      kpi('awaitingAppeal', 'Denied / rejected awaiting action', count('DENIED') + count('REJECTED'), 'integer', 'ACTUAL'),
      kpi('recoveredAmount', 'Collected on appealed / resubmitted', recovered, 'currency', 'ACTUAL'),
      kpi('amountAtRisk', 'Remaining amount at risk', atRisk(tracked), 'currency', 'EXPECTED'),
    ],
    sections: [
      chart('byStageChart', 'Appeals and resubmission pipeline', 'bar', byStage.map((x) => x.stage), [
        { name: 'Collected', values: byStage.map((x) => x.collected) },
        { name: 'At risk', values: byStage.map((x) => x.at_risk) },
      ]),
      table('byStage', 'Claims by appeal / resubmission stage', cols('stage|Stage', 'claims|Claims|integer|sum', 'expected|Expected|currency|sum', 'collected|Collected|currency|sum', 'at_risk|At risk|currency|sum'), byStage),
      Object.assign(table('byPayer', 'Appeals & resubmissions by payer', cols('payer|Payer', 'total_flagged|Flagged|integer|sum', 'appealed|Appealed|integer|sum', 'resubmitted|Resubmitted|integer|sum', 'awaiting_action|Awaiting action|integer|sum', 'recovered|Collected|currency|sum', 'at_risk|At risk|currency|sum'), byPayer), { sheet: 'Payer Breakdown', detail: true }),
    ],
    executiveSummary: [`${count('APPEALED') + count('RESUBMITTED')} claims in appeal/resubmission and ${count('DENIED') + count('REJECTED')} denied/rejected awaiting action in ${ctx.period.label}; ${usdText(atRisk(tracked))} at risk.`],
    missingData: [
      { metric: 'Appeal level (L1/L2/L3) & CARC/RARC codes', reason: 'Dedicated appeal exhibits and 835 reason codes are not yet persisted in Supabase; tracking reflects claim_status on surgeries.' },
    ],
    completeness: 'PARTIAL',
  };
}

// Wave 6 providers (PR-167..PR-172): reports built from data already captured on cases or entered
// as approved financial inputs. Nothing is estimated: a missing input leaves the metric UNAVAILABLE.
import { chart, kpi, table } from '../dataset/reportDocument.js';
import { daysBetween, monthKey } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { groupBy, pct, sumMetric, val } from './context.js';
import { centsOf, cols, isDenied, r2, subMoney, usdText } from './common.js';
import { managementPnl } from './finance.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);
const basisOf = (x, basis) => (x === null || x === undefined ? 'UNAVAILABLE' : basis);

/** Expected minus collected, never negative, summed over cases where both are recorded. */
const openAmount = (rows) => rows.reduce((a, r) => a + centsOf(Math.max(0, subMoney(val(r.f.expectedReimbursement), val(r.f.netCollections)) ?? 0)), 0) / 100;

// ---------------------------------------------------------------------------- PR-167
const PENDING_STATUSES = ['BILLED', 'SUBMITTED', 'IN_ADJUDICATION'];
const AGE_BUCKETS = [['0-30 days', 0, 30], ['31-60 days', 31, 60], ['61-90 days', 61, 90], ['Over 90 days', 91, Infinity]];

export function pendingClaims(ctx) {
  const rows = performed(ctx)
    .filter((r) => PENDING_STATUSES.includes(F.claimStatus(r.s)))
    .map((r) => ({ r, age: Math.max(0, daysBetween(r.dos, ctx.asOf)) }));
  const open = (list) => openAmount(list.map((x) => x.r));
  const avgAge = (list) => (list.length ? Math.round(list.reduce((a, x) => a + x.age, 0) / list.length) : null);
  const byPayer = groupBy(rows, (x) => F.payerName(x.r.s)).map(([payer, list]) => ({
    payer, claims: list.length, expected: sumMetric(list.map((x) => x.r), 'expectedReimbursement').value, open_amount: open(list), avg_age: avgAge(list), over_90: list.filter((x) => x.age > 90).length,
  })).sort((a, b) => b.open_amount - a.open_amount);
  const byAge = AGE_BUCKETS.map(([bucket, lo, hi]) => { const list = rows.filter((x) => x.age >= lo && x.age <= hi); return { bucket, claims: list.length, open_amount: open(list) }; });
  const byStatus = PENDING_STATUSES.map((status) => { const list = rows.filter((x) => F.claimStatus(x.r.s) === status); return { status, claims: list.length, open_amount: open(list) }; });
  const total = open(rows);
  return {
    kpis: [
      kpi('pendingClaims', 'Pending claims', rows.length, 'integer', 'ACTUAL'),
      kpi('openAmount', 'Open amount (expected − collected)', total, 'currency', 'EXPECTED'),
      kpi('averageAge', 'Average age from date of service', avgAge(rows), 'days', basisOf(avgAge(rows), 'ACTUAL')),
      kpi('over90', 'Pending over 90 days', rows.filter((x) => x.age > 90).length, 'integer', 'ACTUAL'),
    ],
    sections: [
      chart('byAgeChart', 'Open amount by claim age', 'bar', byAge.map((x) => x.bucket), [{ name: 'Open amount', values: byAge.map((x) => x.open_amount) }]),
      table('byAge', 'Pending claims by age', cols('bucket|Age', 'claims|Claims|integer|sum', 'open_amount|Open amount|currency|sum'), byAge),
      table('byStatus', 'Pending claims by status', cols('status|Claim status', 'claims|Claims|integer|sum', 'open_amount|Open amount|currency|sum'), byStatus),
      table('byPayer', 'Pending claims by payer', cols('payer|Payer', 'claims|Claims|integer|sum', 'expected|Expected reimbursement|currency|sum', 'open_amount|Open amount|currency|sum', 'avg_age|Average age|days', 'over_90|Over 90 days|integer|sum'), byPayer),
    ],
    executiveSummary: [`${rows.length} pending claim(s) with ${usdText(total)} open as of ${ctx.asOf}.`],
    missingData: [{ metric: 'Clearinghouse status (277CA)', reason: 'Status is the claim status recorded on the case; age is counted from the date of service because submission dates are not captured.' }],
  };
}

// ---------------------------------------------------------------------------- PR-168
const CARC_LABELS = {
  1: 'Deductible', 2: 'Coinsurance', 3: 'Copayment', 4: 'Modifier inconsistent or missing', 11: 'Diagnosis inconsistent with procedure',
  16: 'Claim lacks information or has errors', 18: 'Duplicate claim', 22: 'Covered by another payer', 27: 'Coverage ended before service',
  29: 'Timely filing limit passed', 45: 'Charge exceeds contracted amount', 50: 'Not medically necessary', 96: 'Non-covered charge',
  97: 'Included in another service', 109: 'Wrong payer', 197: 'Authorization missing',
};

function carcCodes(s) {
  const raw = Array.isArray(s?.carc_codes) ? s.carc_codes : String(s?.carc_codes ?? '').split(/[,;|\s]+/);
  return [...new Set(raw.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
}

export function claimDenialReasons(ctx) {
  const P = performed(ctx);
  const denied = P.filter(isDenied);
  const coded = denied.filter((r) => carcCodes(r.s).length > 0);
  const tagged = coded.flatMap((r) => carcCodes(r.s).map((code) => ({ code, r })));
  const byReason = groupBy(tagged, (x) => x.code).map(([code, list]) => ({
    code, reason: CARC_LABELS[String(code).replace(/^[A-Z]{2}-?/, '')] || 'See CARC code list', claims: list.length,
    share_pct: pct(list.length, denied.length), at_risk: openAmount(list.map((x) => x.r)),
  })).sort((a, b) => b.claims - a.claims || b.at_risk - a.at_risk);
  const byPayer = groupBy(denied, (r) => F.payerName(r.s)).map(([payer, list]) => {
    const counts = groupBy(list.flatMap((r) => carcCodes(r.s)), (c) => c).sort((a, b) => b[1].length - a[1].length);
    return { payer, claims: list.length, without_code: list.filter((r) => !carcCodes(r.s).length).length, top_code: counts[0]?.[0] ?? null, at_risk: openAmount(list) };
  }).sort((a, b) => b.claims - a.claims);
  const uncoded = denied.length - coded.length;
  return {
    kpis: [
      kpi('deniedClaims', 'Denied or rejected claims', denied.length, 'integer', 'ACTUAL'),
      kpi('claimsWithReason', 'Claims with a reason code', coded.length, 'integer', 'ACTUAL'),
      kpi('reasonCoveragePct', 'Reason code coverage', pct(coded.length, denied.length), 'percent', denied.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('amountAtRisk', 'Amount at risk (expected − collected)', openAmount(denied), 'currency', 'EXPECTED'),
    ],
    sections: [
      chart('byReasonChart', 'Denied claims by reason code', 'bar', byReason.slice(0, 10).map((x) => x.code), [{ name: 'Claims', values: byReason.slice(0, 10).map((x) => x.claims) }], { format: 'integer' }),
      table('byReason', 'Denial reasons', cols('code|Code', 'reason|Reason', 'claims|Claims|integer', 'share_pct|Share of denied claims|percent', 'at_risk|At risk|currency'), byReason,
        { note: 'A claim with several codes is listed under each one, so rows are not added up.' }),
      table('byPayer', 'Denied claims by payer', cols('payer|Payer', 'claims|Claims|integer|sum', 'without_code|Without a code|integer|sum', 'top_code|Most common code', 'at_risk|At risk|currency|sum'), byPayer),
    ],
    executiveSummary: [denied.length ? `${denied.length} denied or rejected claim(s); ${coded.length} have a reason code.${byReason[0] ? ` Most common: ${byReason[0].code} (${byReason[0].reason}).` : ''}` : 'No denied or rejected claims in the period.'],
    missingData: uncoded ? [{ metric: 'Denial reason codes', reason: `${uncoded} of ${denied.length} denied claims have no CARC code recorded.` }] : [],
    completeness: uncoded ? 'PARTIAL' : undefined,
  };
}

// ---------------------------------------------------------------------------- PR-169
const SETTLED_STATUSES = ['PAID', 'CLOSED', 'DENIED', 'REJECTED'];

export function payerContractPerformance(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    // Open claims are left out of the realization figures; they have not had a chance to pay in full.
    const settled = rr.filter((r) => SETTLED_STATUSES.includes(F.claimStatus(r.s)) && val(r.f.expectedReimbursement) !== null && val(r.f.netCollections) !== null);
    const expected = sumMetric(settled, 'expectedReimbursement').value;
    const collected = sumMetric(settled, 'netCollections').value;
    const paidDays = rr.filter((r) => F.remittanceDate(r.s)).map((r) => daysBetween(r.dos, F.remittanceDate(r.s))).filter((d) => d >= 0);
    return {
      payer, cases: rr.length, settled: settled.length, expected, collected, variance: subMoney(collected, expected), realization_pct: pct(collected, expected),
      denial_rate_pct: pct(rr.filter(isDenied).length, rr.length), avg_days_to_pay: paidDays.length ? Math.round(paidDays.reduce((a, b) => a + b, 0) / paidDays.length) : null,
    };
  }).sort((a, b) => (a.variance ?? 0) - (b.variance ?? 0));
  const t = table('byPayer', 'Contract performance by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'settled|Settled claims|integer|sum', 'expected|Expected|currency|sum', 'collected|Collected|currency|sum',
    'variance|Variance|currency|sum', 'realization_pct|Realization|percent', 'denial_rate_pct|Denial rate|percent', 'avg_days_to_pay|Days to pay|days'), rows,
  { note: 'Expected, collected and variance cover settled claims only (paid, closed, denied or rejected).' });
  const totals = t.totals || {};
  const hasSettled = rows.some((x) => x.expected !== null);
  const pick = (x) => (hasSettled ? x ?? null : null);
  return {
    kpis: [
      kpi('payers', 'Payers', rows.length, 'integer', 'ACTUAL'),
      kpi('expected', 'Expected on settled claims', pick(totals.expected), 'currency', hasSettled ? 'EXPECTED' : 'UNAVAILABLE'),
      kpi('collected', 'Collected on settled claims', pick(totals.collected), 'currency', hasSettled ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('realizationPct', 'Realization', hasSettled ? pct(totals.collected, totals.expected) : null, 'percent', hasSettled ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [chart('byPayerChart', 'Realization by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Realization %', values: rows.map((x) => x.realization_pct) }], { format: 'percent' }), t],
    executiveSummary: [hasSettled ? `Collected ${usdText(totals.collected)} of ${usdText(totals.expected)} expected on settled claims across ${rows.length} payer(s).` : 'No settled claims in the period.'],
    missingData: [{ metric: 'Contract rate schedules', reason: 'Expected amounts come from the case record, not a line-by-line comparison with contract rates.' }],
    completeness: 'PARTIAL',
  };
}

// ---------------------------------------------------------------------------- PR-171
const amount = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

/** {date, principal, interest} or {date, amount}; null when the row cannot be read. */
function readPayment(p) {
  const date = String(p?.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  const principal = amount(p.principal);
  const interest = amount(p.interest);
  const total = amount(p.amount) ?? (principal !== null && interest !== null ? principal + interest : null);
  return total === null ? null : { date: date.slice(0, 10), principal, interest, total: r2(total) };
}

export function debtServiceCoverage(ctx) {
  const raw = Array.isArray(ctx.config?.debt?.payments) ? ctx.config.debt.payments : [];
  const read = raw.map(readPayment);
  const unreadable = read.filter((p) => p === null).length;
  const due = read.filter((p) => p && p.date >= ctx.period.start && p.date <= ctx.period.end).sort((a, b) => a.date.localeCompare(b.date));
  // An unreadable payment could fall in this period, so no total is shown until it is corrected.
  const service = !unreadable && due.length ? due.reduce((a, p) => a + centsOf(p.total), 0) / 100 : null;
  const ebitda = managementPnl(ctx).kpis.find((k) => k.id === 'ebitda')?.value ?? null;
  const dscr = service && ebitda !== null ? r2(ebitda / service) : null;
  const missing = [];
  if (!raw.length) missing.push({ metric: 'Debt schedule', reason: 'Enter and approve a debt schedule with dated payments in Financial Inputs.' });
  else if (unreadable) missing.push({ metric: 'Debt payments', reason: `${unreadable} payment(s) need a YYYY-MM-DD date and either an amount or both principal and interest.` });
  else if (!due.length) missing.push({ metric: 'Debt payments', reason: `No payments are scheduled in ${ctx.period.label}.` });
  if (ebitda === null) missing.push({ metric: 'EBITDA', reason: 'Operating expenses or case financials are missing for the period.' });
  return {
    kpis: [
      kpi('ebitda', 'EBITDA (management basis)', ebitda, 'currency', basisOf(ebitda, 'EXPECTED')),
      kpi('debtService', 'Scheduled debt service', service, 'currency', basisOf(service, 'EXPECTED')),
      kpi('dscr', 'Debt service coverage ratio', dscr, 'factor', basisOf(dscr, 'EXPECTED')),
      kpi('cashAfterDebtService', 'EBITDA after debt service', subMoney(ebitda, service), 'currency', basisOf(subMoney(ebitda, service), 'EXPECTED')),
    ],
    sections: [table('payments', 'Scheduled debt payments in the period', cols('date|Due date', 'principal|Principal|currency', 'interest|Interest|currency', 'total|Total|currency|sum'), due,
      { note: 'Coverage ratio = EBITDA ÷ scheduled principal and interest. Loan agreements may define it differently.' })],
    executiveSummary: [dscr === null ? 'Debt service coverage cannot be calculated; see missing data.' : `EBITDA covers scheduled debt service ${dscr.toFixed(2)} times in ${ctx.period.label}.`],
    missingData: missing,
    completeness: dscr === null ? 'UNAVAILABLE' : undefined,
  };
}

// ---------------------------------------------------------------------------- PR-172
export function capitalExpenditure(ctx) {
  const byMonth = ctx.config?.capexByMonth || {};
  const months = [];
  for (let [y, m] = ctx.period.start.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= monthKey(ctx.period.end); m === 12 ? (y += 1, m = 1) : (m += 1)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  const rows = months.map((month) => ({ month, spent: amount(byMonth[month]), status: amount(byMonth[month]) === null ? 'Not entered' : 'Approved' }));
  const entered = rows.filter((x) => x.spent !== null);
  const total = entered.length ? entered.reduce((a, x) => a + centsOf(x.spent), 0) / 100 : null;
  const planned = (Array.isArray(ctx.config?.proForma?.capex) ? ctx.config.proForma.capex : []).map((v, i) => ({ year: `Forecast year ${i + 1}`, planned: amount(v) }));
  const gaps = rows.length - entered.length;
  return {
    kpis: [
      kpi('capexSpent', 'Capital expenditure entered', total, 'currency', basisOf(total, 'ACTUAL')),
      kpi('monthsEntered', 'Months entered', entered.length, 'integer', 'ACTUAL'),
      kpi('monthsMissing', 'Months not entered', gaps, 'integer', 'ACTUAL'),
    ],
    sections: [
      chart('byMonthChart', 'Capital expenditure by month', 'bar', rows.map((x) => x.month), [{ name: 'Spent', values: rows.map((x) => x.spent) }]),
      table('byMonth', 'Capital expenditure by month', cols('month|Month', 'spent|Spent|currency|sum', 'status|Input status'), rows, { note: 'Amounts are whole calendar months.' }),
      table('planned', 'Planned capital expenditure', cols('year|Forecast year', 'planned|Planned|currency|sum'), planned),
    ],
    executiveSummary: [total === null ? `No approved capital expenditure for ${ctx.period.label}.` : `${usdText(total)} entered for ${entered.length} of ${rows.length} month(s) in ${ctx.period.label}.`],
    missingData: gaps ? [{ metric: 'Capital expenditure', reason: `Not entered for: ${rows.filter((x) => x.spent === null).map((x) => x.month).join(', ')}.` }] : [],
    completeness: total === null ? 'UNAVAILABLE' : (gaps ? 'PARTIAL' : undefined),
  };
}

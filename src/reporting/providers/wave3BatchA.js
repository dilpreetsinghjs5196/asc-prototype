// Wave 3 Batch A (PR-74..PR-97): Financial, Revenue Cycle, Payer & Case Volume reports.
// Reuses canonical financialMetricEngine, buildContext, monthlyCfo, dailyRevenue, payerTurnaround, grossChargesVsNetCollections.
import { kpi, table, chart } from '../dataset/reportDocument.js';
import { monthKey } from '../dataset/period.js';
import * as F from '../dataset/caseFields.js';
import { sumMetric, groupBy, pct, val, basisOf, missingFor } from './context.js';
import { cols, centsOf, r2, usdText, subMoney, trailingMonths } from './common.js';
import { monthlyCfo } from './executiveAndCases.js';
import { payerTurnaround } from './performance.js';
import { dailyRevenue, grossChargesVsNetCollections } from './wave2Finance.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);
const caseMinutes = (r) => F.actualMinutes(r.s) ?? F.scheduledMinutes(r.s);

export const weeklyRevenue = (ctx) => dailyRevenue(ctx); // PR-74 (A2)
export const quarterlyFinancial = (ctx) => monthlyCfo(ctx); // PR-75 (A4)
export const annualFinancial = (ctx) => monthlyCfo(ctx); // PR-76 (A5)
export const ytdFinancial = (ctx) => monthlyCfo(ctx); // PR-77 (A6)

// PR-78 (A10)
export function revenueByPayer(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const col = sumMetric(rr, 'netCollections').value;
    return {
      payer, cases: rr.length, gross_charges: sumMetric(rr, 'grossCharges').value,
      expected_reimbursement: exp, recognized_revenue: sumMetric(rr, 'recognizedRevenue').value,
      net_collections: col, realization_pct: pct(col, exp),
    };
  }).sort((a, b) => (b.recognized_revenue ?? 0) - (a.recognized_revenue ?? 0));
  const t = table('byPayer', 'Revenue by insurance payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum',
    'expected_reimbursement|Expected|currency|sum', 'recognized_revenue|Recognized revenue|currency|sum', 'net_collections|Net collections|currency|sum', 'realization_pct|Realization %|percent'), rows);
  return {
    kpis: [kpi('payers', 'Payers', rows.length, 'integer', 'ACTUAL'), kpi('recognizedRevenue', 'Recognized revenue', t.totals.recognized_revenue, 'currency', basisOf(P, 'recognizedRevenue')), kpi('netCollections', 'Net collections', t.totals.net_collections, 'currency', basisOf(P, 'netCollections'))],
    sections: [chart('byPayerChart', 'Recognized revenue by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Recognized revenue', values: rows.map((x) => x.recognized_revenue) }]), t],
    executiveSummary: [`${rows.length} payers generated ${usdText(t.totals.recognized_revenue)} recognized revenue across ${P.length} cases.`],
    missingData: missingFor(P, ['expectedReimbursement']),
  };
}

// PR-79 (A19)
export function overpaymentReport(ctx) {
  const P = performed(ctx).filter((r) => (F.claimStatus(r.s) || '') === 'PAID' && val(r.f.expectedReimbursement) !== null);
  const diff = (r) => subMoney(val(r.f.netCollections) ?? 0, val(r.f.expectedReimbursement));
  const over = P.filter((r) => diff(r) > 1);
  const byPayer = groupBy(over, (r) => F.payerName(r.s)).map(([payer, rr]) => ({
    payer, claims: rr.length, expected: sumMetric(rr, 'expectedReimbursement').value,
    collected: sumMetric(rr, 'netCollections').value ?? 0,
    overpayment: rr.reduce((a, r) => a + centsOf(diff(r)), 0) / 100,
  })).sort((a, b) => b.overpayment - a.overpayment);
  const amt = over.reduce((a, r) => a + centsOf(diff(r)), 0) / 100;
  return {
    kpis: [kpi('paidClaims', 'Paid claims reviewed', P.length, 'integer', 'ACTUAL'), kpi('overpaidClaims', 'Overpaid claims (> $1.00)', over.length, 'integer', 'ACTUAL'), kpi('overpaymentAmount', 'Overpayment amount', amt, 'currency', 'EXPECTED')],
    sections: [table('byPayer', 'Overpayments by payer', cols('payer|Payer', 'claims|Claims|integer|sum', 'expected|Expected|currency|sum', 'collected|Collected|currency|sum', 'overpayment|Overpayment|currency|sum'), byPayer)],
    executiveSummary: [`${over.length} of ${P.length} paid claims collected > $1.00 above expected reimbursement (${usdText(amt)}).`],
    missingData: [],
  };
}

export const daysToPayment = (ctx) => payerTurnaround(ctx); // PR-80 (B13)
export const grossCollectionRate = (ctx) => grossChargesVsNetCollections(ctx); // PR-81 (B16)

// PR-82 (B1) & PR-83 (B2)
function claimStatusBreakdown(ctx, title) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.claimStatus(r.s) ?? 'UNSPECIFIED').map(([claim_status, rr]) => ({
    claim_status, cases: rr.length, share_pct: pct(rr.length, P.length),
    gross_charges: sumMetric(rr, 'grossCharges').value ?? 0, expected: sumMetric(rr, 'expectedReimbursement').value ?? 0,
    net_collections: sumMetric(rr, 'netCollections').value ?? 0,
  })).sort((a, b) => b.cases - a.cases);
  const submitted = P.filter((r) => ['BILLED', 'SUBMITTED', 'IN_ADJUDICATION', 'PARTIALLY_PAID', 'PAID', 'DENIED', 'APPEALED', 'RESUBMITTED'].includes(F.claimStatus(r.s) || '')).length;
  const t = table('byStatus', title, cols('claim_status|Claim status', 'cases|Cases|integer|sum', 'share_pct|Share %|percent', 'gross_charges|Gross charges|currency|sum', 'expected|Expected|currency|sum', 'net_collections|Net collections|currency|sum'), rows);
  return {
    kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('submittedClaims', 'Submitted / adjudicated', submitted, 'integer', 'ACTUAL'), kpi('submissionRatePct', 'Submission rate %', pct(submitted, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [chart('byStatusChart', title, 'bar', rows.map((x) => x.claim_status), [{ name: 'Cases', values: rows.map((x) => x.cases) }], { format: 'integer' }), t],
    executiveSummary: [`${submitted} of ${P.length} performed cases (${pct(submitted, P.length) ?? 0}%) have a submitted or adjudicated claim status.`],
    missingData: [],
  };
}
export const claimSubmissionReport = (ctx) => claimStatusBreakdown(ctx, 'Claim submission summary');
export const claimStatusReport = (ctx) => claimStatusBreakdown(ctx, 'Claim status distribution');

// PR-84 (B3)
export function unsubmittedClaims(ctx) {
  const UNSUBMITTED = new Set(['', 'SCHEDULED', 'READY_TO_BILL', 'ON_HOLD', 'UNSUBMITTED', 'DRAFT']);
  const P = performed(ctx);
  const rows = P.filter((r) => UNSUBMITTED.has(F.claimStatus(r.s) || ''));
  const byPayer = groupBy(rows, (r) => F.payerName(r.s)).map(([payer, rr]) => ({
    payer, unsubmitted_cases: rr.length, gross_charges: sumMetric(rr, 'grossCharges').value ?? 0, expected: sumMetric(rr, 'expectedReimbursement').value ?? 0,
  })).sort((a, b) => b.unsubmitted_cases - a.unsubmitted_cases);
  const t = table('byPayer', 'Unsubmitted performed cases by payer', cols('payer|Payer', 'unsubmitted_cases|Unsubmitted|integer|sum', 'gross_charges|Gross charges|currency|sum', 'expected|Expected|currency|sum'), byPayer);
  return {
    kpis: [kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('unsubmittedCases', 'Unsubmitted cases', rows.length, 'integer', 'ACTUAL'), kpi('expectedAtRisk', 'Expected unbilled value', t.totals.expected ?? 0, 'currency', 'EXPECTED')],
    sections: [t],
    executiveSummary: [`${rows.length} of ${P.length} performed cases in ${ctx.period.label} are unsubmitted (${usdText(t.totals.expected ?? 0)} expected).`],
    missingData: [],
  };
}

// PR-85 (B11)
export function denialRateBySurgeon(ctx) {
  const P = performed(ctx).filter((r) => F.claimStatus(r.s));
  const rows = groupBy(P, (r) => F.surgeonName(r.s)).map(([surgeon, rr]) => {
    const den = rr.filter((r) => r.f.flags.denied).length;
    return { surgeon, claims: rr.length, denied: den, denial_rate_pct: pct(den, rr.length), expected_at_risk: sumMetric(rr.filter((r) => r.f.flags.denied), 'expectedReimbursement').value ?? 0 };
  }).sort((a, b) => (b.denial_rate_pct ?? 0) - (a.denial_rate_pct ?? 0));
  const totDen = P.filter((r) => r.f.flags.denied).length;
  const t = table('bySurgeon', 'Denial rate by surgeon', cols('surgeon|Surgeon', 'claims|Claims|integer|sum', 'denied|Denied / rejected|integer|sum', 'denial_rate_pct|Denial rate %|percent', 'expected_at_risk|Expected at risk|currency|sum'), rows);
  return {
    kpis: [kpi('claims', 'Claims with status', P.length, 'integer', 'ACTUAL'), kpi('denied', 'Denied / rejected', totDen, 'integer', 'ACTUAL'), kpi('denialRatePct', 'Denial rate %', pct(totDen, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [chart('bySurgeonChart', 'Denial rate % by surgeon', 'bar', rows.map((x) => x.surgeon), [{ name: 'Denial rate %', values: rows.map((x) => x.denial_rate_pct) }], { format: 'percent' }), t],
    executiveSummary: [`Overall denial rate ${pct(totDen, P.length) ?? 0}% across ${rows.length} surgeons.`],
    missingData: [],
  };
}

// PR-86 (F3)
export function medicareVsCommercial(ctx) {
  const P = performed(ctx);
  const bucket = (r) => {
    const s = `${F.payerClass(r.s) || ''} ${F.payerName(r.s) || ''}`.toLowerCase();
    if (s.includes('medicare')) return 'Medicare / MA';
    if (s.includes('medicaid')) return 'Medicaid';
    if (s.includes('self') || s.includes('cash')) return 'Self-Pay';
    return 'Commercial / Other';
  };
  const rows = groupBy(P, bucket).map(([segment, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const col = sumMetric(rr, 'netCollections').value;
    return { segment, cases: rr.length, share_pct: pct(rr.length, P.length), gross_charges: sumMetric(rr, 'grossCharges').value, expected: exp, net_collections: col, realization_pct: pct(col, exp), contribution_margin: sumMetric(rr, 'contributionMargin').value };
  }).sort((a, b) => b.cases - a.cases);
  const t = table('bySegment', 'Medicare vs commercial payer comparison', cols('segment|Payer segment', 'cases|Cases|integer|sum', 'share_pct|Case share %|percent', 'gross_charges|Gross charges|currency|sum', 'expected|Expected|currency|sum', 'net_collections|Net collections|currency|sum', 'realization_pct|Realization %|percent', 'contribution_margin|Contribution margin|currency|sum'), rows);
  return {
    kpis: [kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL'), kpi('segments', 'Payer segments', rows.length, 'integer', 'ACTUAL'), kpi('netCollections', 'Net collections', t.totals.net_collections, 'currency', 'ACTUAL')],
    sections: [chart('bySegmentChart', 'Net collections by payer segment', 'bar', rows.map((x) => x.segment), [{ name: 'Net collections', values: rows.map((x) => x.net_collections) }]), t],
    executiveSummary: [`Compared ${rows.length} payer segments across ${P.length} performed cases.`],
    missingData: [],
  };
}

// PR-87 (F8)
export function contractualAdjustmentAnalysis(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const gross = sumMetric(rr, 'grossCharges').value;
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const adj = sumMetric(rr, 'contractualAdjustment').value;
    return { payer, cases: rr.length, gross_charges: gross, expected_reimbursement: exp, contractual_adj: adj, adj_pct_of_gross: pct(adj, gross) };
  }).sort((a, b) => (b.contractual_adj ?? 0) - (a.contractual_adj ?? 0));
  const t = table('byPayer', 'Contractual adjustment analysis by payer', cols('payer|Payer', 'cases|Cases|integer|sum', 'gross_charges|Gross charges|currency|sum', 'expected_reimbursement|Expected|currency|sum', 'contractual_adj|Contractual adj|currency|sum', 'adj_pct_of_gross|Write-off % of gross|percent'), rows);
  return {
    kpis: [kpi('grossCharges', 'Gross charges', t.totals.gross_charges, 'currency', basisOf(P, 'grossCharges')), kpi('contractualAdj', 'Contractual adjustments', t.totals.contractual_adj, 'currency', basisOf(P, 'contractualAdjustment')), kpi('adjPct', 'Contractual write-off %', pct(t.totals.contractual_adj, t.totals.gross_charges), 'percent', 'EXPECTED')],
    sections: [chart('byPayerChart', 'Contractual adjustments by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Contractual adj', values: rows.map((x) => x.contractual_adj) }]), t],
    executiveSummary: [`Contractual adjustments totaled ${usdText(t.totals.contractual_adj)} (${pct(t.totals.contractual_adj, t.totals.gross_charges) ?? 0}% of gross charges).`],
    missingData: missingFor(P, ['grossCharges', 'expectedReimbursement']),
  };
}

// PR-88 (F10)
export function payerDenialTrends(ctx) {
  const months = trailingMonths(ctx.period.end, 12);
  const rows = months.map((mk) => {
    const rr = ctx.all.filter((r) => r.f.lifecycle.include && r.dos && monthKey(r.dos) === mk && F.claimStatus(r.s));
    const den = rr.filter((r) => r.f.flags.denied).length;
    return { month: mk, claims: rr.length, denied_claims: den, denial_rate_pct: pct(den, rr.length), expected_at_risk: sumMetric(rr.filter((r) => r.f.flags.denied), 'expectedReimbursement').value ?? 0 };
  });
  const t = table('byMonth', 'Monthly denial trend (trailing 12 months)', cols('month|Month', 'claims|Claims|integer|sum', 'denied_claims|Denied|integer|sum', 'denial_rate_pct|Denial rate %|percent', 'expected_at_risk|Expected at risk|currency|sum'), rows);
  return {
    kpis: [kpi('claims', 'Claims (12m)', t.totals.claims, 'integer', 'ACTUAL'), kpi('denied', 'Denied (12m)', t.totals.denied_claims, 'integer', 'ACTUAL'), kpi('denialRatePct', '12m denial rate %', pct(t.totals.denied_claims, t.totals.claims), 'percent', 'ACTUAL')],
    sections: [chart('byMonthChart', 'Monthly denial rate %', 'bar', rows.map((x) => x.month), [{ name: 'Denial rate %', values: rows.map((x) => x.denial_rate_pct) }], { format: 'percent' }), t],
    executiveSummary: [`Trailing 12-month denial trend: ${t.totals.denied_claims} denied/rejected out of ${t.totals.claims} claims.`],
    missingData: [],
  };
}

// PR-89 (F14)
export function payerContractComparison(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.payerName(r.s)).map(([payer, rr]) => {
    const exp = sumMetric(rr, 'expectedReimbursement').value;
    const col = sumMetric(rr, 'netCollections').value;
    return { payer, cases: rr.length, avg_expected: rr.length && exp !== null ? r2(exp / rr.length) : null, avg_collected: rr.length && col !== null ? r2(col / rr.length) : null, realization_pct: pct(col, exp) };
  }).sort((a, b) => (b.avg_expected ?? 0) - (a.avg_expected ?? 0));
  const t = table('byPayer', 'Payer contract comparison (expected vs collected per case)', cols('payer|Payer', 'cases|Cases|integer|sum', 'avg_expected|Avg expected / case|currency', 'avg_collected|Avg collected / case|currency', 'realization_pct|Realization %|percent'), rows);
  return {
    kpis: [kpi('payers', 'Payers compared', rows.length, 'integer', 'ACTUAL'), kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL')],
    sections: [chart('byPayerChart', 'Avg expected reimbursement per case by payer', 'bar', rows.map((x) => x.payer), [{ name: 'Avg expected', values: rows.map((x) => x.avg_expected) }]), t],
    executiveSummary: [`Compared contract yield across ${rows.length} payers (${P.length} cases).`],
    missingData: [{ metric: 'Fee-schedule contract rate tables', reason: 'Compared from case-level expected_reimbursement rather than external fee-schedule tables.' }],
    completeness: 'PARTIAL',
  };
}

// PR-90 (C5), PR-91 (C7), PR-92 (C9)
export function completedCases(ctx) {
  const P = performed(ctx);
  const rows = P.map((r) => ({ case_id: F.caseId(r.s), date: r.dos, surgeon: F.surgeonName(r.s), specialty: F.specialty(r.s) ?? F.UNKNOWN, payer: F.payerName(r.s), or_room: F.operatingRoom(r.s) ?? F.UNKNOWN, duration_min: caseMinutes(r) }));
  const t = table('cases', 'Completed / performed cases', cols('case_id|Case ID', 'date|DOS', 'surgeon|Surgeon', 'specialty|Specialty', 'payer|Payer', 'or_room|OR Room', 'duration_min|Duration|minutes|sum'), rows);
  t.detail = true;
  return { kpis: [kpi('completedCases', 'Completed / performed cases', rows.length, 'integer', 'ACTUAL')], sections: [t], executiveSummary: [`${rows.length} performed cases in ${ctx.period.label}.`], missingData: [] };
}

export function cancelledCases(ctx) {
  const C = ctx.inScope.filter((r) => r.f.lifecycle.reason === 'CANCELLED');
  const denom = ctx.inScope.filter((r) => r.f.lifecycle.include || r.f.lifecycle.reason === 'CANCELLED').length;
  const byReason = groupBy(C, (r) => r.s?.cancellation_reason || r.s?.cancel_reason || r.f.lifecycle.reason || 'Unspecified').map(([reason, rr]) => ({ reason, cases: rr.length, share_pct: pct(rr.length, C.length) })).sort((a, b) => b.cases - a.cases);
  const t = table('byReason', 'Cancelled cases by reason', cols('reason|Reason', 'cases|Cases|integer|sum', 'share_pct|Share %|percent'), byReason);
  return { kpis: [kpi('cancelledCases', 'Cancelled cases', C.length, 'integer', 'ACTUAL'), kpi('cancellationRatePct', 'Cancellation rate %', pct(C.length, denom), 'percent', denom ? 'ACTUAL' : 'UNAVAILABLE')], sections: [t], executiveSummary: [`${C.length} of ${denom} completed/cancelled cases were cancelled.`], missingData: [] };
}
export const caseCancellationReasons = (ctx) => cancelledCases(ctx);

// PR-93 (C11), PR-94 (C12), PR-95 (C13), PR-96 (C14)
function caseCountReport(ctx, groupFn, idKey, label, title) {
  const P = performed(ctx);
  const rows = groupBy(P, groupFn).map(([g, rr]) => ({ [idKey]: g, cases: rr.length, share_pct: pct(rr.length, P.length), or_minutes: rr.reduce((a, r) => a + (caseMinutes(r) ?? 0), 0), recognized_revenue: sumMetric(rr, 'recognizedRevenue').value })).sort((a, b) => b.cases - a.cases);
  const t = table('breakdown', title, cols(`${idKey}|${label}`, 'cases|Cases|integer|sum', 'share_pct|Share %|percent', 'or_minutes|OR minutes|minutes|sum', 'recognized_revenue|Recognized revenue|currency|sum'), rows);
  return {
    kpis: [kpi('groups', `${label}s`, rows.length, 'integer', 'ACTUAL'), kpi('cases', 'Performed cases', P.length, 'integer', 'ACTUAL')],
    sections: [chart('breakdownChart', title, 'bar', rows.slice(0, 12).map((x) => x[idKey]), [{ name: 'Cases', values: rows.slice(0, 12).map((x) => x.cases) }], { format: 'integer' }), t],
    executiveSummary: [`${P.length} performed cases grouped across ${rows.length} ${label.toLowerCase()}(s).`],
    missingData: [],
  };
}
export const casesBySpecialty = (ctx) => caseCountReport(ctx, (r) => F.specialty(r.s) ?? F.UNKNOWN, 'specialty', 'Specialty', 'Cases by specialty');
export const casesByCpt = (ctx) => caseCountReport(ctx, (r) => F.cptCodes(r.s)[0] ?? 'No CPT recorded', 'cpt', 'Primary CPT', 'Cases by primary CPT code');
export const casesByPayer = (ctx) => caseCountReport(ctx, (r) => F.payerName(r.s), 'payer', 'Payer', 'Cases by insurance payer');
export const casesByOperatingRoom = (ctx) => caseCountReport(ctx, (r) => (F.operatingRoom(r.s) ? `OR ${F.operatingRoom(r.s)}` : F.UNKNOWN), 'room', 'Operating Room', 'Cases by operating room');

// PR-97 (C15)
export function caseDurationReport(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => F.specialty(r.s) ?? F.UNKNOWN).map(([specialty, rr]) => {
    const mins = rr.map(caseMinutes).filter((x) => x !== null);
    return { specialty, cases: rr.length, cases_with_duration: mins.length, total_minutes: mins.reduce((a, b) => a + b, 0), avg_minutes: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null, min_minutes: mins.length ? Math.min(...mins) : null, max_minutes: mins.length ? Math.max(...mins) : null };
  }).sort((a, b) => b.total_minutes - a.total_minutes);
  const allMins = P.map(caseMinutes).filter((x) => x !== null);
  const t = table('bySpecialty', 'Case duration by specialty', cols('specialty|Specialty', 'cases|Cases|integer|sum', 'cases_with_duration|With duration|integer|sum', 'total_minutes|Total minutes|minutes|sum', 'avg_minutes|Avg minutes|minutes', 'min_minutes|Min|minutes', 'max_minutes|Max|minutes'), rows);
  return {
    kpis: [kpi('casesWithDuration', 'Cases with duration', allMins.length, 'integer', 'ACTUAL'), kpi('avgDuration', 'Overall avg duration', allMins.length ? Math.round(allMins.reduce((a, b) => a + b, 0) / allMins.length) : null, 'minutes', allMins.length ? 'ACTUAL' : 'UNAVAILABLE')],
    sections: [t],
    executiveSummary: [`Average case duration across ${allMins.length} cases: ${allMins.length ? Math.round(allMins.reduce((a, b) => a + b, 0) / allMins.length) : 'unavailable'} minutes.`],
    missingData: [],
  };
}

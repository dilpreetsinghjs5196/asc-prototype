// Report context: filters cases, runs each case through the canonical financialMetricEngine ONCE,
// and exposes the results to every report provider. Providers never compute money themselves;
// they select, group and sum engine outputs (cent-exact).
import { computeCaseFinancials } from '../../utils/financialMetricEngine.js';
import * as F from '../dataset/caseFields.js';
import { inPeriod } from '../dataset/period.js';
import { dq } from '../dataset/reportDocument.js';

export const PAYMENT_STATES = ['FULLY_PAID', 'PARTIALLY_PAID', 'UNPAID', 'PAYMENT_INFO_UNAVAILABLE', 'NO_CHARGE', 'NOT_APPLICABLE'];
export const PAYMENT_STATE_LABEL = {
  FULLY_PAID: 'Fully paid', PARTIALLY_PAID: 'Partially paid', UNPAID: 'Unpaid',
  PAYMENT_INFO_UNAVAILABLE: 'Payment information unavailable', NO_CHARGE: 'No charge (pro bono)', NOT_APPLICABLE: 'Not applicable (not performed)',
};

const v = (m) => (m && m.value !== null && m.value !== undefined ? m.value : null);
const cents = (x) => Math.round(Number(x) * 100);

/**
 * Payment state from engine outputs only. FULLY_PAID requires collections to reach expected
 * reimbursement AND no recorded/estimated balance; a payer payment alone never implies settlement.
 */
export function paymentState(f) {
  if (!f.lifecycle.include) return 'NOT_APPLICABLE';
  if (f.flags.probono) return 'NO_CHARGE';
  const exp = v(f.expectedReimbursement);
  if (exp === null || f.netCollections.basis === 'UNAVAILABLE') return 'PAYMENT_INFO_UNAVAILABLE';
  const net = v(f.netCollections) ?? 0;
  if (cents(net) <= 0) return 'UNPAID';
  const owed = (v(f.insuranceOutstanding) ?? 0) + (v(f.patientOutstanding) ?? 0);
  if (cents(net) >= cents(exp) && cents(owed) <= 0) return 'FULLY_PAID';
  return 'PARTIALLY_PAID';
}

const FILTERS = {
  surgeon: (s, val) => F.attributedSurgeons(s).some((x) => x.name === val),
  specialty: (s, val) => F.specialty(s) === val,
  payer: (s, val) => F.payerName(s) === val,
  cptCode: (s, val) => F.cptCodes(s).includes(val),
  operatingRoom: (s, val) => F.operatingRoom(s) === String(val),
  caseStatus: (s, val) => (F.caseStatus(s) || '').toLowerCase() === String(val).toLowerCase(),
  claimStatus: (s, val) => F.claimStatus(s) === String(val).toUpperCase(),
};

/**
 * @param {object} p
 *   cases: surgery rows (already RLS-scoped); facilityId: restrict to one facility;
 *   period: from resolvePeriod; asOf: YYYY-MM-DD; filters: { surgeon, payer, ... };
 *   transactionsByCase: Map(caseId -> ledger transactions) | null
 */
export function buildContext({ cases = [], facilityId = null, period, asOf, filters = {}, transactionsByCase = null, config = {} }) {
  const issues = [];
  const scoped = cases.filter((s) => !facilityId || F.facilityId(s) === facilityId);
  const activeFilters = Object.entries(filters).filter(([k, val]) => FILTERS[k] && val !== null && val !== undefined && val !== '' && val !== 'ALL');
  const filtered = scoped.filter((s) => activeFilters.every(([k, val]) => FILTERS[k](s, val)));
  const evaluate = (s) => {
    const tx = transactionsByCase ? transactionsByCase.get(F.caseId(s)) : null;
    const f = computeCaseFinancials(s, { transactions: Array.isArray(tx) ? tx : null, asOfDate: asOf });
    return { s, f, state: paymentState(f), dos: F.dateOfService(s) };
  };
  let rows = filtered.map(evaluate);
  const paymentFilter = filters.paymentStatus && filters.paymentStatus !== 'ALL' ? filters.paymentStatus : null;
  if (paymentFilter) rows = rows.filter((r) => r.state === paymentFilter);
  const noDate = rows.filter((r) => !r.dos).length;
  if (noDate) issues.push(dq('WARNING', 'NO_DATE_OF_SERVICE', 'Cases without a date of service are excluded from period reports', noDate));
  const inScope = rows.filter((r) => r.dos && (!period || inPeriod(r.dos, period)));
  const performed = inScope.filter((r) => r.f.lifecycle.include);
  const excluded = {};
  inScope.filter((r) => !r.f.lifecycle.include).forEach((r) => { excluded[r.f.lifecycle.reason] = (excluded[r.f.lifecycle.reason] || 0) + 1; });
  return {
    all: rows, // filtered, any date (AR aging, trailing windows)
    inScope, // filtered, in period, any lifecycle
    performed, // filtered, in period, performed (ACTUAL reporting set)
    period,
    asOf,
    filters: Object.fromEntries([...activeFilters, ...(paymentFilter ? [['paymentStatus', paymentFilter]] : [])]),
    config,
    issues,
    coverage: {
      casesInFacility: scoped.length,
      casesAfterFilters: rows.length,
      casesInPeriod: inScope.length,
      casesPerformed: performed.length,
      excludedFromActuals: excluded,
      transactionsSupplied: Boolean(transactionsByCase),
    },
  };
}

/** Exact cent sum of an engine metric across context rows; reports availability. */
export function sumMetric(rows, key) {
  let total = 0;
  let included = 0;
  let unavailable = 0;
  rows.forEach((r) => {
    const x = v(r.f[key]);
    if (x === null) unavailable += 1; else { total += cents(x); included += 1; }
  });
  return { value: included ? total / 100 : null, included, unavailable, availability: !included ? 'UNAVAILABLE' : (unavailable ? 'PARTIAL' : 'COMPLETE') };
}

export function basisOf(rows, key) {
  const bases = new Set(rows.map((r) => r.f[key]?.basis).filter((b) => b && b !== 'UNAVAILABLE'));
  if (!bases.size) return 'UNAVAILABLE';
  if (bases.size === 1) return [...bases][0];
  return bases.has('ESTIMATED') ? 'ESTIMATED' : [...bases][0];
}

/** Group context rows by a key function; returns [[key, rows]] sorted by key. */
export function groupBy(rows, keyFn) {
  const m = new Map();
  rows.forEach((r) => { const k = keyFn(r) ?? F.UNKNOWN; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
  return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

export const pct = (num, den) => (num === null || den === null || !Number.isFinite(num) || !Number.isFinite(den) || den === 0 ? null : Math.round((num / den) * 1000) / 10);
export const val = v;

/** Missing-data entries derived from metric availability. */
export function missingFor(rows, keys, labels = {}) {
  return keys.map((k) => ({ k, s: sumMetric(rows, k) })).filter(({ s }) => s.unavailable > 0).map(({ k, s }) => ({
    metric: labels[k] || k,
    reason: `${s.unavailable} of ${s.unavailable + s.included} cases have no recorded value; totals cover the ${s.included} cases with values.`,
  }));
}

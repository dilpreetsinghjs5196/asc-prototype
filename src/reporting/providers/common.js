// Shared helpers for report providers.
import { dq } from '../dataset/reportDocument.js';
import { addDays, monthKey } from '../dataset/period.js';
import { sumMetric, val } from './context.js';
import { formatValue } from '../export/format.js';

/** Money in narrative text: same format as tables ($1,234.56, -$1,234.56); null reads 'unavailable'. */
export const usdText = (x) => (x === null || x === undefined ? 'unavailable' : formatValue(x, 'currency'));

export const money = (m) => val(m);
const cents = (x) => Math.round(Number(x) * 100);

/** Exact sum of a plain numeric field over rows (cents). */
export function sumBy(rows, fn) {
  let total = 0;
  let any = false;
  rows.forEach((r) => { const x = fn(r); if (x !== null && x !== undefined && Number.isFinite(Number(x))) { total += cents(x); any = true; } });
  return any ? total / 100 : null;
}

/** Facility operating expenses for a period, prorated by calendar days from a monthly figure. */
export function opexForPeriod(config, period) {
  const monthly = config?.monthlyOperatingExpenses;
  if (monthly === null || monthly === undefined || !Number.isFinite(Number(monthly))) return null;
  let total = 0;
  let d = period.start;
  while (d <= period.end) {
    const [y, m] = d.split('-').map(Number);
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    total += Number(monthly) / dim;
    d = addDays(d, 1);
  }
  return Math.round(total * 100) / 100;
}

/** Last n calendar months ending with the period's end month: ['YYYY-MM', ...]. */
export function trailingMonths(endIso, n) {
  const [y, m] = endIso.split('-').map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const t = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export function monthlySeries(ctx, months, metrics) {
  return months.map((mk) => {
    const rows = ctx.all.filter((r) => r.dos && monthKey(r.dos) === mk && r.f.lifecycle.include);
    const out = { month: mk, cases: rows.length };
    metrics.forEach((k) => { out[k] = sumMetric(rows, k).value; });
    return out;
  });
}

export const isDenied = (r) => /DENIED|REJECTED/.test(String(r.s?.claim_status || '').toUpperCase());

export function configIssue(name, impact) {
  return dq('WARNING', `CONFIG_${name.toUpperCase().replace(/[^A-Z]+/g, '_')}`, `${name} is not configured: ${impact}`);
}

export const yesNo = (b) => (b ? 'Yes' : 'No');

/** Column spec shorthand: 'key|Label|format' or 'key|Label|format|sum'. */
export const cols = (...specs) => specs.map((s) => {
  const [key, label, format = 'text', total] = s.split('|');
  return { key, label, format, ...(total === 'sum' ? { total: 'sum' } : {}) };
});

export const centsOf = (x) => Math.round(Number(x) * 100);
export const subMoney = (a, b) => (a === null || a === undefined || b === null || b === undefined ? null : (centsOf(a) - centsOf(b)) / 100);
export const r2 = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 100) / 100);

// Five-year pro forma framework. Pure functions; no defaults are invented. Every projected value
// is PROJECTED and traced to an assumption with a source (IMPORTED | MANUAL | HISTORICAL).
// A missing assumption makes the lines that depend on it null (UNAVAILABLE).
const r2 = (x) => Math.round(x * 100) / 100;
const isNum = (x) => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x));
const series = (v, n = 5) => {
  if (Array.isArray(v)) return v.length >= n && v.slice(0, n).every(isNum) ? v.slice(0, n).map(Number) : null;
  return isNum(v) ? Array(n).fill(Number(v)) : null;
};

export const PRO_FORMA_INPUTS = [
  { key: 'revenueGrowthPct', label: 'Revenue growth % (per year)', required: 'revenue' },
  { key: 'directCostPctOfRevenue', label: 'Direct clinical cost % of revenue', required: null, fallback: 'HISTORICAL ratio from the base year' },
  { key: 'opexGrowthPct', label: 'Operating expense growth % (per year)', required: 'EBITDA' },
  { key: 'capex', label: 'Capital expenditure ($ per year)', required: 'free cash flow' },
  { key: 'workingCapitalPctOfRevenue', label: 'Net working capital % of revenue', required: 'free cash flow' },
  { key: 'taxRatePct', label: 'Cash tax rate % of EBITDA', required: 'free cash flow' },
];

/**
 * @param {{revenue:number|null, directCost:number|null, opex:number|null, startYear:number}} base trailing-12-month actuals
 * @param {object} a assumptions (see PRO_FORMA_INPUTS) + source
 */
export function computeProForma(base, a = {}) {
  const missing = [];
  const g = series(a.revenueGrowthPct);
  const og = series(a.opexGrowthPct);
  const capex = series(a.capex);
  const wc = isNum(a.workingCapitalPctOfRevenue) ? Number(a.workingCapitalPctOfRevenue) : null;
  const tax = isNum(a.taxRatePct) ? Number(a.taxRatePct) : null;
  const histRatio = isNum(base.revenue) && isNum(base.directCost) && base.revenue > 0 ? base.directCost / base.revenue : null;
  // Scalar, or a per-year series (approved FORECAST_DIRECT_COST_PCT inputs); else the historical ratio.
  const dcrS = Array.isArray(a.directCostPctOfRevenue) ? series(a.directCostPctOfRevenue) : null;
  const dcr = isNum(a.directCostPctOfRevenue) ? Number(a.directCostPctOfRevenue) / 100 : histRatio;
  if (!isNum(base.revenue)) missing.push('Base-year recognized revenue (no performed cases in the trailing 12 months)');
  if (!isNum(base.opex)) missing.push('Facility operating expenses (base year)');
  PRO_FORMA_INPUTS.filter((i) => i.required).forEach((i) => {
    const ok = i.key === 'capex' ? capex : (i.key === 'revenueGrowthPct' ? g : (i.key === 'opexGrowthPct' ? og : isNum(a[i.key])));
    if (!ok) missing.push(`${i.label} (required for ${i.required})`);
  });

  const years = [];
  let rev = isNum(base.revenue) ? Number(base.revenue) : null;
  let opex = isNum(base.opex) ? Number(base.opex) : null;
  years.push({
    year: `${base.startYear - 1} (base, actual)`, basis: 'ACTUAL', revenue: rev, directCost: isNum(base.directCost) ? r2(base.directCost) : null,
    contribution: isNum(base.directCost) && rev !== null ? r2(rev - base.directCost) : null, opex, ebitda: rev !== null && opex !== null && isNum(base.directCost) ? r2(rev - base.directCost - opex) : null,
    taxes: null, capex: null, deltaWc: null, fcf: null,
  });
  let prevWc = rev !== null && wc !== null ? rev * (wc / 100) : null;
  for (let i = 0; i < 5; i += 1) {
    rev = rev !== null && g ? rev * (1 + g[i] / 100) : null;
    opex = opex !== null && og ? opex * (1 + og[i] / 100) : null;
    const dcrI = dcrS ? dcrS[i] / 100 : dcr;
    const dc = rev !== null && dcrI !== null ? rev * dcrI : null;
    const contribution = rev !== null && dc !== null ? rev - dc : null;
    const ebitda = contribution !== null && opex !== null ? contribution - opex : null;
    const taxes = ebitda !== null && tax !== null ? Math.max(0, ebitda) * (tax / 100) : null;
    const curWc = rev !== null && wc !== null ? rev * (wc / 100) : null;
    const deltaWc = curWc !== null && prevWc !== null ? curWc - prevWc : null;
    prevWc = curWc;
    const cx = capex ? capex[i] : null;
    const fcf = ebitda !== null && taxes !== null && cx !== null && deltaWc !== null ? ebitda - taxes - cx - deltaWc : null;
    const rr = (x) => (x === null ? null : r2(x));
    years.push({ year: String(base.startYear + i), basis: 'PROJECTED', revenue: rr(rev), directCost: rr(dc), contribution: rr(contribution), opex: rr(opex), ebitda: rr(ebitda), taxes: rr(taxes), capex: rr(cx), deltaWc: rr(deltaWc), fcf: rr(fcf) });
  }
  const source = a.source || 'MANUAL';
  const assumptionRows = PRO_FORMA_INPUTS.map((i) => {
    let value = a[i.key];
    let src = source;
    if (i.key === 'directCostPctOfRevenue' && !Array.isArray(value) && !isNum(value) && histRatio !== null) { value = r2(histRatio * 100); src = 'HISTORICAL'; }
    const provided = Array.isArray(value) ? value.join(' / ') : (isNum(value) ? String(value) : null);
    return { assumption: i.label, value: provided ?? 'NOT PROVIDED', source: provided === null ? '—' : src, needed_for: i.required ?? 'direct cost (falls back to historical ratio)' };
  });
  const complete = years.slice(1).every((y) => y.fcf !== null);
  return { years, missing, assumptionRows, completeness: complete ? 'ASSUMPTION_BASED' : (years.slice(1).some((y) => y.revenue !== null) ? 'PARTIAL' : 'UNAVAILABLE') };
}

/** Scenario labels. BASE uses the approved assumptions as entered. */
export const SCENARIOS = ['CONSERVATIVE', 'BASE', 'OPTIMISTIC'];

/**
 * Assumptions for one scenario: BASE unchanged; CONSERVATIVE / OPTIMISTIC add their approved
 * revenue-growth adjustment (percentage points, each its own versioned input) to every year.
 * Returns null when that scenario's adjustment was not provided (scenario not shown, never guessed).
 */
export function scenarioAssumptions(a, scenario, adjustmentsPct = {}) {
  if (scenario === 'BASE') return a;
  const adj = adjustmentsPct?.[scenario];
  if (!isNum(adj)) return null;
  const g = series(a?.revenueGrowthPct);
  if (!g) return { ...a };
  return { ...a, revenueGrowthPct: g.map((x) => r2(x + Number(adj))) };
}

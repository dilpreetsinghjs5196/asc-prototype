// Pure geometry for the cost-volume-profit (break-even) chart. Input is the canonical
// computeBreakEvenModel() output; nothing here invents values. When break-even is unavailable,
// `available` is false and the view shows an explicit "insufficient data" state instead of a chart.

export const CHART = Object.freeze({ width: 700, height: 320, left: 80, right: 660, top: 30, bottom: 280 });

const niceCeil = (v) => {
  if (!(v > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * exp;
};

export function compactCurrency(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return 'N/A';
  const n = Number(v);
  const a = Math.abs(n);
  if (a >= 1e6) return `$${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `$${Math.round(n / 1e3)}k`;
  return `$${Math.round(n)}`;
}

/**
 * @param {ReturnType<import('./financialMetricEngine.js').computeBreakEvenModel>} model
 */
export function buildBreakEvenChart(model, chart = CHART) {
  if (!model || model.breakEvenCases === null || model.breakEvenCases === undefined) {
    return { available: false, reason: model?.unavailableReason || 'NO_MODEL' };
  }
  const { revenuePerCase: rev, variableCostPerCase: vc, fixedOpex: fixed, breakEvenCases: be, actualCases } = model;
  const maxCases = Math.max(1, Math.ceil(Math.max(be, actualCases) * 1.25));
  const maxDollars = niceCeil(Math.max(rev * maxCases, fixed + vc * maxCases));

  const x = (cases) => chart.left + (cases / maxCases) * (chart.right - chart.left);
  const y = (dollars) => chart.bottom - (dollars / maxDollars) * (chart.bottom - chart.top);
  const round = (n) => Math.round(n * 10) / 10;
  const pt = (cases, dollars) => ({ x: round(x(cases)), y: round(y(dollars)) });

  const breakEvenPoint = pt(be, rev * be);
  const actualRevenuePoint = pt(actualCases, rev * actualCases);
  const actualCostPoint = pt(actualCases, fixed + vc * actualCases);

  return {
    available: true,
    maxCases,
    maxDollars,
    revenueLine: [pt(0, 0), pt(maxCases, rev * maxCases)],
    totalCostLine: [pt(0, fixed), pt(maxCases, fixed + vc * maxCases)],
    fixedLine: [pt(0, fixed), pt(maxCases, fixed)],
    breakEvenPoint,
    actualRevenuePoint,
    actualCostPoint,
    lossZone: [pt(0, fixed), breakEvenPoint, pt(0, 0)],
    profitZone: actualCases > be ? [breakEvenPoint, actualRevenuePoint, actualCostPoint] : null,
    marginOfSafety: { x1: breakEvenPoint.x, x2: actualRevenuePoint.x, cases: model.marginOfSafetyCases, pct: model.marginOfSafetyPct },
    yTicks: [0, 0.25, 0.5, 0.75, 1].map((f) => ({ y: round(y(maxDollars * f)), label: compactCurrency(maxDollars * f) })),
    xTicks: [0, 0.25, 0.5, 0.75, 1].map((f) => ({ x: round(x(maxCases * f)), label: String(Math.round(maxCases * f)) })),
  };
}

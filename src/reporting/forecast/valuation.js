// Discounted cash flow valuation. Pure. End-of-year discounting.
// EV = Σ FCF_t/(1+r)^t + TV/(1+r)^N ; TV (Gordon) = FCF_N·(1+g)/(r−g) ; TV (exit) = EBITDA_N·multiple.
// Equity value = EV − debt + cash. Every input is required; any missing input → null (UNAVAILABLE).
const r2 = (x) => Math.round(x * 100) / 100;
const isNum = (x) => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x));

export function terminalValue({ method, growthPct, multiple }, { lastFcf, lastEbitda, ratePct }) {
  const r = ratePct / 100;
  if (method === 'GORDON') {
    if (!isNum(growthPct) || !isNum(lastFcf)) return null;
    const g = Number(growthPct) / 100;
    if (r <= g) return null; // undefined: discount rate must exceed perpetual growth
    return (lastFcf * (1 + g)) / (r - g);
  }
  if (method === 'EXIT_MULTIPLE') return isNum(multiple) && isNum(lastEbitda) ? lastEbitda * Number(multiple) : null;
  return null;
}

export function computeValuation({ years, discountRatesPct = [10, 15], terminal, debt, cash }) {
  const proj = (years || []).filter((y) => y.basis === 'PROJECTED');
  const missing = [];
  if (proj.length !== 5 || proj.some((y) => y.fcf === null)) missing.push('Projected free cash flow for all five years (complete the pro forma assumptions)');
  if (!terminal || !['GORDON', 'EXIT_MULTIPLE'].includes(terminal.method)) missing.push('Terminal value method (GORDON or EXIT_MULTIPLE) and its input');
  if (!isNum(debt)) missing.push('Debt outstanding at the valuation date');
  if (!isNum(cash)) missing.push('Cash at the valuation date');
  const scenarios = discountRatesPct.map((rate) => {
    if (missing.length) return { ratePct: rate, pvFcf: null, terminalValue: null, pvTerminal: null, enterpriseValue: null, equityValue: null, impliedEvToEbitda: null };
    const d = (t) => (1 + rate / 100) ** t;
    const pvFcf = proj.reduce((a, y, i) => a + y.fcf / d(i + 1), 0);
    const last = proj[proj.length - 1];
    const tv = terminalValue(terminal, { lastFcf: last.fcf, lastEbitda: last.ebitda, ratePct: rate });
    const pvTv = tv === null ? null : tv / d(proj.length);
    const ev = pvTv === null ? null : pvFcf + pvTv;
    const baseEbitda = years[0]?.ebitda;
    return {
      ratePct: rate, pvFcf: r2(pvFcf), terminalValue: tv === null ? null : r2(tv), pvTerminal: pvTv === null ? null : r2(pvTv),
      enterpriseValue: ev === null ? null : r2(ev), equityValue: ev === null ? null : r2(ev - Number(debt) + Number(cash)),
      impliedEvToEbitda: ev !== null && isNum(baseEbitda) && baseEbitda > 0 ? r2(ev / baseEbitda) : null,
    };
  });
  return { scenarios, missing, discounting: 'END_OF_YEAR' };
}

/** EV sensitivity grid: discount rates × terminal growth (Gordon) or multiple (exit). */
export function sensitivityGrid({ years, terminal, ratesPct, steps }) {
  return ratesPct.map((rate) => {
    const row = { ratePct: rate };
    steps.forEach((s) => {
      const t = terminal.method === 'GORDON' ? { ...terminal, growthPct: s } : { ...terminal, multiple: s };
      row[`s_${s}`] = computeValuation({ years, discountRatesPct: [rate], terminal: t, debt: 0, cash: 0 }).scenarios[0].enterpriseValue;
    });
    return row;
  });
}

/**
 * Year-end value roll-forward at one discount rate (same end-of-year convention as computeValuation):
 * value_t = Σ_{k>t} FCF_k/(1+r)^(k−t) + TV/(1+r)^(N−t). Year 0 equals the DCF enterprise value.
 * Equity is shown only at the valuation date (year 0): debt and cash balances for later year-ends
 * are not inputs, so later equity values are UNAVAILABLE rather than assumed.
 */
export function annualValueSchedule({ years, ratePct, terminal, debt, cash }) {
  const proj = (years || []).filter((y) => y.basis === 'PROJECTED');
  if (proj.length !== 5 || proj.some((y) => y.fcf === null)) return [];
  const r = ratePct / 100;
  const last = proj[proj.length - 1];
  const tv = terminalValue(terminal || {}, { lastFcf: last.fcf, lastEbitda: last.ebitda, ratePct });
  if (tv === null) return [];
  const out = [];
  for (let t = 0; t <= proj.length; t += 1) {
    let v = tv / (1 + r) ** (proj.length - t);
    for (let k = t + 1; k <= proj.length; k += 1) v += proj[k - 1].fcf / (1 + r) ** (k - t);
    const y = t === 0 ? (years[0]?.year || 'Valuation date') : proj[t - 1].year;
    out.push({
      year: t === 0 ? `${String(y).split(' ')[0]} (valuation date)` : y, fcf: t === 0 ? null : proj[t - 1].fcf,
      discount_factor: t === 0 ? 1 : Math.round((1 / (1 + r) ** t) * 10000) / 10000, pv_fcf: t === 0 ? null : r2(proj[t - 1].fcf / (1 + r) ** t),
      enterprise_value: r2(v), equity_value: t === 0 && isNum(debt) && isNum(cash) ? r2(v - Number(debt) + Number(cash)) : null,
    });
  }
  return out;
}

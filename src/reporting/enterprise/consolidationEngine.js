// Enterprise Multi-Facility Consolidation & Elimination Engine (H10, H11)
// Disabled by default unless featureEnabled === true. Enforces organization isolation,
// consistent reporting periods, explicit FX conversion, and cent-exact intercompany eliminations.

const cents = (v) => Math.round(Number(v || 0) * 100);
const fromCents = (c) => Math.round(c) / 100;

/**
 * Consolidates multiple facility financial summaries for a single organization.
 */
export function consolidateOrganizationFacilities({
  organization,
  facilities = [],
  facilityResults = [],
  period,
  currencyRates = { USD: 1 },
  eliminations = [],
  featureEnabled = false,
} = {}) {
  if (!featureEnabled) {
    throw new Error('ENTERPRISE_REPORTING_DISABLED: Consolidated reporting is disabled by default until staging and business acceptance.');
  }
  if (!organization?.id) throw new Error('organization.id is required.');
  if (!period?.start || !period?.end) throw new Error('Consistent period { start, end } is required.');

  const facMap = new Map(facilities.map((f) => [f.id, f]));
  let grossRevCents = 0;
  let grossCostCents = 0;
  const byFacility = [];

  for (const res of facilityResults) {
    const fac = facMap.get(res.facilityId);
    if (!fac || fac.organization_id !== organization.id) {
      throw new Error(`CROSS_ORGANIZATION_VIOLATION: Facility ${res.facilityId} does not belong to organization ${organization.id}.`);
    }
    if (res.periodStart !== period.start || res.periodEnd !== period.end) {
      throw new Error(`PERIOD_MISMATCH: Facility ${res.facilityId} period (${res.periodStart}..${res.periodEnd}) does not match ${period.start}..${period.end}.`);
    }
    const ccy = res.currency || 'USD';
    const rate = currencyRates[ccy];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
      throw new Error(`MISSING_FX_RATE: No valid currency conversion rate provided for ${ccy}.`);
    }
    const revCents = Math.round(cents(res.recognizedRevenue) * rate);
    const costCents = Math.round(cents(res.operatingExpenses) * rate);
    grossRevCents += revCents;
    grossCostCents += costCents;
    byFacility.push({
      facilityId: fac.id,
      facilityName: fac.name,
      currency: ccy,
      fxRate: rate,
      recognizedRevenueUsd: fromCents(revCents),
      operatingExpensesUsd: fromCents(costCents),
      ebitdaUsd: fromCents(revCents - costCents),
    });
  }

  let elimRevCents = 0;
  let elimCostCents = 0;
  for (const el of eliminations) {
    if (el.organization_id !== organization.id) {
      throw new Error('CROSS_ORGANIZATION_VIOLATION: Elimination belongs to another organization.');
    }
    if (el.status !== 'APPROVED') continue;
    const rate = currencyRates[el.currency_code || 'USD'];
    if (typeof rate !== 'number' || rate <= 0) throw new Error(`MISSING_FX_RATE: ${el.currency_code}`);
    const amt = Math.round(Number(el.amount_cents || 0) * rate);
    if (el.account_category === 'REVENUE') elimRevCents += amt;
    else elimCostCents += amt;
  }

  const netRevCents = grossRevCents - elimRevCents;
  const netCostCents = grossCostCents - elimCostCents;

  return {
    organizationId: organization.id,
    organizationName: organization.name,
    period,
    byFacility,
    grossTotalsUsd: {
      recognizedRevenue: fromCents(grossRevCents),
      operatingExpenses: fromCents(grossCostCents),
      ebitda: fromCents(grossRevCents - grossCostCents),
    },
    eliminationsUsd: {
      revenueEliminated: fromCents(elimRevCents),
      expenseEliminated: fromCents(elimCostCents),
    },
    consolidatedTotalsUsd: {
      recognizedRevenue: fromCents(netRevCents),
      operatingExpenses: fromCents(netCostCents),
      ebitda: fromCents(netRevCents - netCostCents),
    },
  };
}

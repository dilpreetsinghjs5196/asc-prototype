import test from 'node:test';
import assert from 'node:assert/strict';
import { consolidateOrganizationFacilities } from '../../src/reporting/enterprise/consolidationEngine.js';

const ORG = { id: 'org-1', name: 'Continuum Health' };
const FACS = [
  { id: 'fac-1', organization_id: 'org-1', name: 'Naples ASC' },
  { id: 'fac-2', organization_id: 'org-1', name: 'Sarasota ASC' },
  { id: 'fac-other', organization_id: 'org-2', name: 'External ASC' },
];
const PERIOD = { start: '2026-11-01', end: '2026-11-30' };

test('consolidationEngine stays disabled by default until explicitly enabled', () => {
  assert.throws(() => consolidateOrganizationFacilities({
    organization: ORG,
    facilities: FACS,
    facilityResults: [],
    period: PERIOD,
  }), /ENTERPRISE_REPORTING_DISABLED/);
});

test('consolidationEngine enforces cross-org isolation, period consistency, FX rates, and approved eliminations', () => {
  assert.throws(() => consolidateOrganizationFacilities({
    organization: ORG,
    facilities: FACS,
    facilityResults: [{ facilityId: 'fac-other', periodStart: PERIOD.start, periodEnd: PERIOD.end, recognizedRevenue: 100, operatingExpenses: 50 }],
    period: PERIOD,
    featureEnabled: true,
  }), /CROSS_ORGANIZATION_VIOLATION/);

  assert.throws(() => consolidateOrganizationFacilities({
    organization: ORG,
    facilities: FACS,
    facilityResults: [{ facilityId: 'fac-1', periodStart: '2026-10-01', periodEnd: '2026-10-31', recognizedRevenue: 100, operatingExpenses: 50 }],
    period: PERIOD,
    featureEnabled: true,
  }), /PERIOD_MISMATCH/);

  const out = consolidateOrganizationFacilities({
    organization: ORG,
    facilities: FACS,
    facilityResults: [
      { facilityId: 'fac-1', periodStart: PERIOD.start, periodEnd: PERIOD.end, recognizedRevenue: 300000, operatingExpenses: 180000, currency: 'USD' },
      { facilityId: 'fac-2', periodStart: PERIOD.start, periodEnd: PERIOD.end, recognizedRevenue: 200000, operatingExpenses: 120000, currency: 'USD' },
    ],
    eliminations: [
      { organization_id: 'org-1', account_category: 'REVENUE', amount_cents: 2500000, currency_code: 'USD', status: 'APPROVED' },
      { organization_id: 'org-1', account_category: 'EXPENSE', amount_cents: 2500000, currency_code: 'USD', status: 'APPROVED' },
      { organization_id: 'org-1', account_category: 'REVENUE', amount_cents: 9999999, currency_code: 'USD', status: 'DRAFT' }, // ignored
    ],
    period: PERIOD,
    featureEnabled: true,
  });

  assert.equal(out.grossTotalsUsd.recognizedRevenue, 500000);
  assert.equal(out.eliminationsUsd.revenueEliminated, 25000);
  assert.equal(out.consolidatedTotalsUsd.recognizedRevenue, 475000);
  assert.equal(out.consolidatedTotalsUsd.operatingExpenses, 275000);
  assert.equal(out.consolidatedTotalsUsd.ebitda, 200000);
});

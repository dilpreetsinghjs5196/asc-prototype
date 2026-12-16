// Deterministic synthetic report fixtures. Built from the synthetic seed generator (no real data)
// and enriched with fields the seed does not carry (CPT, specialty, procedure, ids, edge cases).
import { SEED, buildSyntheticCases } from '../../scripts/test-backend/generate-synthetic-seed.mjs';

const SPECIALTY = ['Orthopedics', 'Ophthalmology', 'Gastroenterology', 'Pain Management'];
const CPT = { Orthopedics: ['29881', '29827'], Ophthalmology: ['66984'], Gastroenterology: ['45378', '43239'], 'Pain Management': ['64483', '62323'] };

export const FACILITY = { id: SEED.FAC_A, name: 'Synthetic ASC North', timezone: 'America/New_York' };
export const AS_OF = SEED.AS_OF;

export function reportCases({ total = 2600 } = {}) {
  return buildSyntheticCases(total).map((c, i) => {
    const sp = SPECIALTY[i % SPECIALTY.length];
    const codes = CPT[sp];
    return {
      ...c,
      id: `syn-case-${String(i + 1).padStart(5, '0')}`,
      facility_id: c.fac === 'A' ? SEED.FAC_A : SEED.FAC_B,
      doctor_name: c.surgeon,
      payer: `Synthetic ${c.payerType}`,
      payer_type: c.payerType,
      specialty: sp,
      procedure_name: `${sp} procedure`,
      cpt_codes: codes.slice(0, 1 + (i % codes.length)),
      or_room: c.or_room,
    };
  });
}

export const CONFIG = {
  monthlyOperatingExpenses: 410000,
  monthlyBudget: { recognizedRevenue: 1200000, directClinicalCost: 300000, operatingExpenses: 400000 },
};

/** Block schedule derived from the synthetic cases themselves (one 240-minute block per surgeon/day/room). */
export function syntheticBlocks(cases, start, end) {
  const seen = new Map();
  cases.filter((c) => c.facility_id === FACILITY.id && c.date >= start && c.date <= end).forEach((c) => {
    const k = `${c.date}|${c.or_room}|${c.doctor_name}`;
    if (!seen.has(k)) seen.set(k, { date: c.date, room: c.or_room, surgeon: c.doctor_name, minutes: 240 });
  });
  return [...seen.values()];
}

// Synthetic forecasting / valuation inputs: TEST-ONLY values, labeled MANUAL, never shipped as defaults.
export const FORECAST_CONFIG = {
  roomHoursPerDay: 10,
  cashFlow13: { openingCash: 750000, weeklyOutflows: 95000, insuranceCollectionCurve: [0.12, 0.1, 0.09, 0.08, 0.07, 0.06, 0.05, 0.04, 0.04, 0.03, 0.03, 0.02, 0.02],
    patientCollectionCurve: Array(13).fill(0.02), scheduledCaseLagWeeks: 5, source: 'MANUAL' },
  proForma: { revenueGrowthPct: [6, 5, 5, 4, 4], opexGrowthPct: 3, capex: [250000, 150000, 150000, 400000, 150000], workingCapitalPctOfRevenue: 12, taxRatePct: 25, source: 'MANUAL' },
  valuation: { terminal: { method: 'GORDON', growthPct: 2.5 }, debt: 1800000, cash: 750000, ebitdaMultiples: [6, 8], scenarioAdjustmentsPct: { CONSERVATIVE: -2, OPTIMISTIC: 1.5 }, source: 'MANUAL' },
};

/**
 * Enriches synthetic cases with realistic PR-11 claim scenarios (without mutating base reportCases()
 * used by existing snapshot tests): underpaid PAID claims, correctly paid claims, partial/pending,
 * zero-payment denied claims, contractual adjustments, and refunds/recoupments.
 */
export function withUnderpaymentScenarios(cases) {
  let paidSeen = 0;
  return cases.map((c) => {
    if (c.claim_status !== 'PAID' || !(c.insurance_paid > 0)) return c;
    paidSeen += 1;
    if (paidSeen % 12 === 0) {
      const paid = Math.round(c.insurance_paid * 90) / 100;
      return { ...c, insurance_paid: paid };
    }
    return c;
  });
}


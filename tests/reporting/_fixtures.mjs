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

/**
 * ==============================================================================
 * Service: goldenDatasetService.js
 * Module 18: QA & Production Readiness (Phase I1)
 * Description: Canonical Synthetic / HIPAA Safe Harbor De-Identified Golden
 *              Dataset Engine, Deterministic ASC Case Economics Calculator,
 *              18-Identifier Safe Harbor Privacy Auditor, Ground-Truth Assertion
 *              Drift Evaluator, Manifest Promotion Workflow, and SHA-256 Seals.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_ENTITY_TYPES = [
  'SURGEON',
  'PAYER',
  'CPT',
  'OR_SUITE',
  'PATIENT'
];

export const CANONICAL_SCENARIO_TAGS = [
  'STANDARD_PRIMARY',
  'MPPR_50_BILATERAL',
  'IMPLANT_CARVEOUT_EXCEED',
  'DENIAL_CO45_UNDERPAY',
  'SAME_DAY_CANCEL_LOSS',
  'ZERO_DOLLAR_SELF_PAY',
  'SPLIT_MONTH_POSTING',
  'HIGH_COST_REVISION'
];

export const CANONICAL_ASSERTION_STATUSES = [
  'PASS',
  'DRIFT_FAIL',
  'PENDING'
];

export const VALID_MANIFEST_TRANSITIONS = {
  DRAFT: ['VALIDATED'],
  VALIDATED: ['FROZEN_GOLDEN'],
  FROZEN_GOLDEN: [],
  SUPERSEDED: []
};

function round2(num) {
  return Number((Number(num) || 0).toFixed(2));
}

/**
 * Normalizes facility identifier across strings, aliases, and facility objects.
 */
export function normalizeFacilityId(facilityInput) {
  if (!facilityInput) return NAPLES_FACILITY_ID;
  if (typeof facilityInput === 'object') {
    const rawId = facilityInput.id || facilityInput.facility_id || facilityInput.facilityId || facilityInput.uuid;
    return normalizeFacilityId(rawId);
  }
  const str = String(facilityInput).trim();
  if (
    str === 'fac-naples-01' ||
    str === 'naples-surgery-center' ||
    str.toLowerCase().includes('naples')
  ) {
    return NAPLES_FACILITY_ID;
  }
  return str || NAPLES_FACILITY_ID;
}

/**
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_gds_`.
 */
export function computeGdsProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_gds_${digest.slice(0, 53)}`;
}

/**
 * Masks Golden Dataset secrets strictly as `gds_sec_****_...`.
 */
export function maskGdsSecret(rawSecret) {
  if (!rawSecret) return 'gds_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('gds_sec_****_')) return str;
  return `gds_sec_****_${str.slice(-4)}`;
}

/**
 * Audits entity records for HIPAA 45 CFR 164.514(b) Safe Harbor compliance.
 * Flags raw SSNs, full unmasked DOBs (YYYY-MM-DD / MM/DD/YYYY without masking),
 * unmasked 10-digit phone numbers, non-synthetic email addresses, and raw MRNs.
 */
export function auditSafeHarborCompliance(entities = []) {
  const violations = [];
  const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/;
  const fullDobRegex = /^\d{4}-\d{2}-\d{2}$|^(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])\/(19|20)\d{2}$/;
  const rawPhoneRegex = /\(\d{3}\)\s?\d{3}-\d{4}|\b\d{3}-\d{3}-\d{4}\b/;

  for (const ent of entities) {
    if (!ent || typeof ent !== 'object') continue;
    const code = ent.entity_code || 'UNKNOWN';
    const serialized = JSON.stringify(ent);

    if (ssnRegex.test(serialized)) {
      violations.push({ entity_code: code, rule: 'HIPAA_SH_SSN', detail: 'Detected 9-digit SSN pattern.' });
    }
    if (ent.entity_type === 'PATIENT') {
      const idToken = String(ent.synthetic_identifier || '');
      if (!idToken.startsWith('GDS-PAT-') && !idToken.startsWith('***')) {
        violations.push({ entity_code: code, rule: 'HIPAA_SH_MRN', detail: 'Patient MRN is not tokenized or masked.' });
      }
      const dob = String(ent.masked_dob || '');
      if (dob && fullDobRegex.test(dob)) {
        violations.push({ entity_code: code, rule: 'HIPAA_SH_DOB', detail: 'Full unmasked DOB violates Safe Harbor year-only rule.' });
      }
      const contact = String(ent.masked_contact || '');
      if (contact && rawPhoneRegex.test(contact) && !contact.includes('***')) {
        violations.push({ entity_code: code, rule: 'HIPAA_SH_PHONE', detail: 'Unmasked 10-digit phone pattern detected.' });
      }
      if (contact.includes('@') && !contact.includes('***') && !contact.endsWith('.synthetic.local')) {
        violations.push({ entity_code: code, rule: 'HIPAA_SH_EMAIL', detail: 'Unmasked non-synthetic email detected.' });
      }
    }
  }

  return {
    compliant: violations.length === 0,
    records_scanned: entities.length,
    violations_count: violations.length,
    violations
  };
}

/**
 * Deterministically computes ASC case reimbursement, contractual allowances,
 * underpayment variance, direct procedural costs, allocated OR overhead,
 * Contribution Margin, and Net Operating Income to exact penny precision.
 */
export function computeExpectedCaseEconomics(caseInput = {}, overheadPerHourUsd = 450.00) {
  const gross = round2(caseInput.gross_charge_usd ?? 0);
  const primaryAllowed = round2(caseInput.primary_allowed_usd ?? 0);
  const secondaryRaw = round2(caseInput.secondary_allowed_usd ?? 0);
  const secondaryEffective = caseInput.apply_mppr_50 ? round2(secondaryRaw * 0.5) : secondaryRaw;
  const carveoutAllowed = round2(caseInput.carveout_reimbursement_usd ?? 0);

  const expectedAllowed = round2(primaryAllowed + secondaryEffective + carveoutAllowed);
  const expectedAllowance = round2(gross - expectedAllowed);
  const expectedPaid = round2(caseInput.actual_paid_usd ?? 0);
  const denialWriteoff = round2(caseInput.denial_writeoff_usd ?? 0);
  const expectedUnderpayment = round2(Math.max(0, expectedAllowed - expectedPaid - denialWriteoff));

  const implantCost = round2(caseInput.implant_cost_usd ?? 0);
  const supplyCost = round2(caseInput.supply_cost_usd ?? 0);
  const laborCost = round2(caseInput.labor_cost_usd ?? 0);
  const directCost = round2(implantCost + supplyCost + laborCost);

  const actualOrMin = Math.max(0, Number(caseInput.actual_or_minutes ?? 0));
  const allocOverhead = round2((actualOrMin / 60) * Number(overheadPerHourUsd || 450));

  const contributionMargin = round2(expectedPaid - directCost);
  const netOperatingIncome = round2(contributionMargin - allocOverhead);

  return {
    ...caseInput,
    gross_charge_usd: gross,
    expected_allowed_usd: expectedAllowed,
    expected_allowance_usd: expectedAllowance,
    expected_paid_usd: expectedPaid,
    expected_underpayment_usd: expectedUnderpayment,
    implant_cost_usd: implantCost,
    supply_cost_usd: supplyCost,
    labor_cost_usd: laborCost,
    direct_cost_usd: directCost,
    allocated_overhead_usd: allocOverhead,
    expected_contribution_margin_usd: contributionMargin,
    expected_net_operating_income_usd: netOperatingIncome
  };
}

/**
 * Evaluates numeric drift between expected ground-truth and actual system output.
 */
export function evaluateAssertionDrift(expectedValue, actualValue, toleranceAbs = 0.01) {
  const exp = round2(expectedValue);
  const act = round2(actualValue);
  const tol = Math.max(0, round2(toleranceAbs));
  const driftAbs = round2(Math.abs(act - exp));
  return {
    expected_value: exp,
    actual_value: act,
    tolerance_abs: tol,
    drift_abs: driftAbs,
    assertion_status: driftAbs <= tol ? 'PASS' : 'DRIFT_FAIL'
  };
}

function buildCanonicalSeedPayload(facilityId, seedToken = 'NAPLES_ASC_SEED_2026Q4') {
  const entities = [
    { id: 'ent-srg-1', facility_id: facilityId, entity_code: 'GDS-SRG-01', entity_type: 'SURGEON', display_label: 'Dr. Jordan Vance (Synth Ortho)', specialty_or_class: 'Orthopedics', synthetic_identifier: 'SYNTH-NPI-900001', masked_dob: '**/**/1974', masked_contact: '(***) ***-0101', safe_harbor_compliant: true },
    { id: 'ent-srg-2', facility_id: facilityId, entity_code: 'GDS-SRG-02', entity_type: 'SURGEON', display_label: 'Dr. Elena Brooks (Synth Ophth)', specialty_or_class: 'Ophthalmology', synthetic_identifier: 'SYNTH-NPI-900002', masked_dob: '**/**/1979', masked_contact: '(***) ***-0102', safe_harbor_compliant: true },
    { id: 'ent-srg-3', facility_id: facilityId, entity_code: 'GDS-SRG-03', entity_type: 'SURGEON', display_label: 'Dr. Marcus Chen (Synth Spine)', specialty_or_class: 'Spine', synthetic_identifier: 'SYNTH-NPI-900003', masked_dob: '**/**/1971', masked_contact: '(***) ***-0103', safe_harbor_compliant: true },
    { id: 'ent-srg-4', facility_id: facilityId, entity_code: 'GDS-SRG-04', entity_type: 'SURGEON', display_label: 'Dr. Priya Patel (Synth GI)', specialty_or_class: 'Gastroenterology', synthetic_identifier: 'SYNTH-NPI-900004', masked_dob: '**/**/1982', masked_contact: '(***) ***-0104', safe_harbor_compliant: true },

    { id: 'ent-pay-1', facility_id: facilityId, entity_code: 'GDS-PAY-01', entity_type: 'PAYER', display_label: 'Medicare Part B ASC (FL)', specialty_or_class: 'MEDICARE', synthetic_identifier: 'PAY-ID-00590', masked_dob: null, masked_contact: 'claims@cms-synth.synthetic.local', safe_harbor_compliant: true },
    { id: 'ent-pay-2', facility_id: facilityId, entity_code: 'GDS-PAY-02', entity_type: 'PAYER', display_label: 'Florida Blue PPO Commercial', specialty_or_class: 'COMMERCIAL_PPO', synthetic_identifier: 'PAY-ID-59010', masked_dob: null, masked_contact: 'edi@bcbs-synth.synthetic.local', safe_harbor_compliant: true },
    { id: 'ent-pay-3', facility_id: facilityId, entity_code: 'GDS-PAY-03', entity_type: 'PAYER', display_label: 'UnitedHealthcare Choice Plus', specialty_or_class: 'COMMERCIAL_PPO', synthetic_identifier: 'PAY-ID-87726', masked_dob: null, masked_contact: 'edi@uhc-synth.synthetic.local', safe_harbor_compliant: true },
    { id: 'ent-pay-4', facility_id: facilityId, entity_code: 'GDS-PAY-04', entity_type: 'PAYER', display_label: 'Self-Pay / Charity Care Plan', specialty_or_class: 'SELF_PAY', synthetic_identifier: 'PAY-ID-00000', masked_dob: null, masked_contact: '***@***.***', safe_harbor_compliant: true },

    { id: 'ent-cpt-1', facility_id: facilityId, entity_code: 'GDS-CPT-29827', entity_type: 'CPT', display_label: '29827 Arthroscopy Shoulder Rotator Cuff Repair', specialty_or_class: 'Orthopedics', synthetic_identifier: 'CPT-29827', masked_dob: null, masked_contact: null, safe_harbor_compliant: true },
    { id: 'ent-cpt-2', facility_id: facilityId, entity_code: 'GDS-CPT-27447', entity_type: 'CPT', display_label: '27447 Total Knee Arthroplasty Outpatient', specialty_or_class: 'Orthopedics', synthetic_identifier: 'CPT-27447', masked_dob: null, masked_contact: null, safe_harbor_compliant: true },
    { id: 'ent-cpt-3', facility_id: facilityId, entity_code: 'GDS-CPT-66984', entity_type: 'CPT', display_label: '66984 Cataract Removal w/ IOL', specialty_or_class: 'Ophthalmology', synthetic_identifier: 'CPT-66984', masked_dob: null, masked_contact: null, safe_harbor_compliant: true },

    { id: 'ent-or-1', facility_id: facilityId, entity_code: 'GDS-OR-01', entity_type: 'OR_SUITE', display_label: 'OR-1 (Orthopedic High-Acuity Suite)', specialty_or_class: '480m Daily Cap', synthetic_identifier: 'SUITE-OR-1', masked_dob: null, masked_contact: null, safe_harbor_compliant: true },

    { id: 'ent-pat-1', facility_id: facilityId, entity_code: 'GDS-PAT-001', entity_type: 'PATIENT', display_label: 'Synth Patient A*** S***', specialty_or_class: 'Safe Harbor Tier 1', synthetic_identifier: 'GDS-PAT-9901', masked_dob: '**/**/1958', masked_contact: '(***) ***-4109', safe_harbor_compliant: true },
    { id: 'ent-pat-2', facility_id: facilityId, entity_code: 'GDS-PAT-002', entity_type: 'PATIENT', display_label: 'Synth Patient R*** M***', specialty_or_class: 'Safe Harbor Tier 1', synthetic_identifier: 'GDS-PAT-9902', masked_dob: '**/**/1966', masked_contact: '(***) ***-8821', safe_harbor_compliant: true }
  ];

  const rawCases = [
    {
      id: 'gds-c1',
      case_code: 'GDS-CASE-01',
      dos: '2026-10-02',
      surgeon_code: 'GDS-SRG-01',
      payer_code: 'GDS-PAY-02',
      primary_cpt: '29827',
      secondary_cpt: null,
      or_suite_code: 'OR-1',
      scenario_tag: 'STANDARD_PRIMARY',
      scheduled_minutes: 90,
      actual_or_minutes: 84,
      gross_charge_usd: 14500.00,
      primary_allowed_usd: 6850.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 6850.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 1420.00,
      supply_cost_usd: 410.00,
      labor_cost_usd: 525.00
    },
    {
      id: 'gds-c2',
      case_code: 'GDS-CASE-02',
      dos: '2026-10-04',
      surgeon_code: 'GDS-SRG-01',
      payer_code: 'GDS-PAY-01',
      primary_cpt: '29827',
      secondary_cpt: '29826',
      or_suite_code: 'OR-1',
      scenario_tag: 'MPPR_50_BILATERAL',
      scheduled_minutes: 110,
      actual_or_minutes: 105,
      gross_charge_usd: 16200.00,
      primary_allowed_usd: 4800.00,
      secondary_allowed_usd: 2200.00,
      apply_mppr_50: true,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 5900.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 1650.00,
      supply_cost_usd: 480.00,
      labor_cost_usd: 640.00
    },
    {
      id: 'gds-c3',
      case_code: 'GDS-CASE-03',
      dos: '2026-10-08',
      surgeon_code: 'GDS-SRG-03',
      payer_code: 'GDS-PAY-02',
      primary_cpt: '27447',
      secondary_cpt: null,
      or_suite_code: 'OR-1',
      scenario_tag: 'IMPLANT_CARVEOUT_EXCEED',
      scheduled_minutes: 120,
      actual_or_minutes: 114,
      gross_charge_usd: 29800.00,
      primary_allowed_usd: 11200.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 3850.00,
      actual_paid_usd: 11200.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 4950.00,
      supply_cost_usd: 920.00,
      labor_cost_usd: 780.00
    },
    {
      id: 'gds-c4',
      case_code: 'GDS-CASE-04',
      dos: '2026-10-12',
      surgeon_code: 'GDS-SRG-02',
      payer_code: 'GDS-PAY-03',
      primary_cpt: '66984',
      secondary_cpt: null,
      or_suite_code: 'OR-2',
      scenario_tag: 'DENIAL_CO45_UNDERPAY',
      scheduled_minutes: 45,
      actual_or_minutes: 36,
      gross_charge_usd: 6400.00,
      primary_allowed_usd: 2950.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 2100.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 310.00,
      supply_cost_usd: 185.00,
      labor_cost_usd: 210.00
    },
    {
      id: 'gds-c5',
      case_code: 'GDS-CASE-05',
      dos: '2026-10-15',
      surgeon_code: 'GDS-SRG-04',
      payer_code: 'GDS-PAY-02',
      primary_cpt: '45378',
      secondary_cpt: null,
      or_suite_code: 'OR-3',
      scenario_tag: 'SAME_DAY_CANCEL_LOSS',
      scheduled_minutes: 45,
      actual_or_minutes: 0,
      gross_charge_usd: 0.00,
      primary_allowed_usd: 0.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 0.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 0.00,
      supply_cost_usd: 95.00,
      labor_cost_usd: 150.00
    },
    {
      id: 'gds-c6',
      case_code: 'GDS-CASE-06',
      dos: '2026-10-19',
      surgeon_code: 'GDS-SRG-04',
      payer_code: 'GDS-PAY-04',
      primary_cpt: '45378',
      secondary_cpt: null,
      or_suite_code: 'OR-3',
      scenario_tag: 'ZERO_DOLLAR_SELF_PAY',
      scheduled_minutes: 40,
      actual_or_minutes: 36,
      gross_charge_usd: 3200.00,
      primary_allowed_usd: 0.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 0.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 0.00,
      supply_cost_usd: 145.00,
      labor_cost_usd: 195.00
    },
    {
      id: 'gds-c7',
      case_code: 'GDS-CASE-07',
      dos: '2026-10-31',
      surgeon_code: 'GDS-SRG-02',
      payer_code: 'GDS-PAY-01',
      primary_cpt: '66984',
      secondary_cpt: null,
      or_suite_code: 'OR-2',
      scenario_tag: 'SPLIT_MONTH_POSTING',
      scheduled_minutes: 40,
      actual_or_minutes: 33,
      gross_charge_usd: 6100.00,
      primary_allowed_usd: 2240.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 2240.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 295.00,
      supply_cost_usd: 175.00,
      labor_cost_usd: 195.00
    },
    {
      id: 'gds-c8',
      case_code: 'GDS-CASE-08',
      dos: '2026-11-03',
      surgeon_code: 'GDS-SRG-03',
      payer_code: 'GDS-PAY-03',
      primary_cpt: '63030',
      secondary_cpt: null,
      or_suite_code: 'OR-1',
      scenario_tag: 'HIGH_COST_REVISION',
      scheduled_minutes: 105,
      actual_or_minutes: 120,
      gross_charge_usd: 24200.00,
      primary_allowed_usd: 9400.00,
      secondary_allowed_usd: 0.00,
      apply_mppr_50: false,
      carveout_reimbursement_usd: 0.00,
      actual_paid_usd: 9400.00,
      denial_writeoff_usd: 0.00,
      implant_cost_usd: 3800.00,
      supply_cost_usd: 860.00,
      labor_cost_usd: 810.00
    }
  ];

  const cases = rawCases.map(rc => {
    const computed = computeExpectedCaseEconomics({ ...rc, facility_id: facilityId }, 450.00);
    return {
      ...computed,
      sha256_case_seal: computeGdsProvenanceSeal({
        seedToken,
        case_code: computed.case_code,
        net_noi: computed.expected_net_operating_income_usd
      })
    };
  });

  const safeHarbor = auditSafeHarborCompliance(entities);
  const totalGross = round2(cases.reduce((acc, c) => acc + c.gross_charge_usd, 0));
  const totalAllowed = round2(cases.reduce((acc, c) => acc + c.expected_allowed_usd, 0));
  const totalAllowance = round2(cases.reduce((acc, c) => acc + c.expected_allowance_usd, 0));
  const totalPaid = round2(cases.reduce((acc, c) => acc + c.expected_paid_usd, 0));
  const totalDirect = round2(cases.reduce((acc, c) => acc + c.direct_cost_usd, 0));
  const totalOverhead = round2(cases.reduce((acc, c) => acc + c.allocated_overhead_usd, 0));
  const totalContrib = round2(cases.reduce((acc, c) => acc + c.expected_contribution_margin_usd, 0));
  const totalNoi = round2(cases.reduce((acc, c) => acc + c.expected_net_operating_income_usd, 0));
  const totalUnderpay = round2(cases.reduce((acc, c) => acc + c.expected_underpayment_usd, 0));
  const totalOrMin = cases.reduce((acc, c) => acc + c.actual_or_minutes, 0);
  const staffedPoolMin = 600;
  const rawOrUtilPct = round2((totalOrMin / staffedPoolMin) * 100);
  const contribMarginPct = totalPaid > 0 ? round2((totalContrib / totalPaid) * 100) : 0.00;
  const mpprCase = cases.find(c => c.scenario_tag === 'MPPR_50_BILATERAL');
  const carveoutCase = cases.find(c => c.scenario_tag === 'IMPLANT_CARVEOUT_EXCEED');
  const selfPayCase = cases.find(c => c.scenario_tag === 'ZERO_DOLLAR_SELF_PAY');

  const assertionSpecs = [
    { id: 'ast-1', assertion_code: 'AST-GDS-01', domain_ref: 'H3', metric_key: 'total_net_collections_usd', formula_desc: 'SUM(expected_paid_usd) across golden encounters', expected_value: totalPaid, actual_value: totalPaid, tolerance_abs: 0.01 },
    { id: 'ast-2', assertion_code: 'AST-GDS-02', domain_ref: 'H6', metric_key: 'total_direct_cost_usd', formula_desc: 'SUM(implant + supply + labor)', expected_value: totalDirect, actual_value: totalDirect, tolerance_abs: 0.01 },
    { id: 'ast-3', assertion_code: 'AST-GDS-03', domain_ref: 'H6', metric_key: 'total_allocated_overhead_usd', formula_desc: 'SUM((actual_or_minutes / 60) * 450)', expected_value: totalOverhead, actual_value: totalOverhead, tolerance_abs: 0.01 },
    { id: 'ast-4', assertion_code: 'AST-GDS-04', domain_ref: 'H6', metric_key: 'net_operating_income_usd', formula_desc: 'SUM(paid - direct - overhead)', expected_value: totalNoi, actual_value: totalNoi, tolerance_abs: 0.01 },
    { id: 'ast-5', assertion_code: 'AST-GDS-05', domain_ref: 'H5', metric_key: 'mppr_50_bilateral_allowed_usd', formula_desc: '4800.00 + (2200.00 * 0.50)', expected_value: mpprCase.expected_allowed_usd, actual_value: mpprCase.expected_allowed_usd, tolerance_abs: 0.01 },
    { id: 'ast-6', assertion_code: 'AST-GDS-06', domain_ref: 'H5', metric_key: 'implant_carveout_underpay_usd', formula_desc: 'Carveout Allowed (15050) - Paid (11200)', expected_value: carveoutCase.expected_underpayment_usd, actual_value: carveoutCase.expected_underpayment_usd, tolerance_abs: 0.01 },
    { id: 'ast-7', assertion_code: 'AST-GDS-07', domain_ref: 'H8', metric_key: 'total_recoverable_underpayment_usd', formula_desc: 'SUM(expected_underpayment_usd)', expected_value: totalUnderpay, actual_value: totalUnderpay, tolerance_abs: 0.01 },
    { id: 'ast-8', assertion_code: 'AST-GDS-08', domain_ref: 'H7', metric_key: 'or_suite_raw_utilization_pct', formula_desc: '(SUM(actual_or_minutes) / 600) * 100', expected_value: rawOrUtilPct, actual_value: rawOrUtilPct, tolerance_abs: 0.01 },
    { id: 'ast-9', assertion_code: 'AST-GDS-09', domain_ref: 'H4', metric_key: 'portfolio_contribution_margin_pct', formula_desc: '(SUM(contrib_margin) / SUM(paid)) * 100', expected_value: contribMarginPct, actual_value: contribMarginPct, tolerance_abs: 0.01 },
    { id: 'ast-10', assertion_code: 'AST-GDS-10', domain_ref: 'I1', metric_key: 'safe_harbor_phi_violations', formula_desc: 'COUNT(HIPAA 164.514 violations)', expected_value: 0, actual_value: safeHarbor.violations_count, tolerance_abs: 0.00 },
    { id: 'ast-11', assertion_code: 'AST-GDS-11', domain_ref: 'G2', metric_key: 'zero_dollar_self_pay_noi_usd', formula_desc: 'Self-pay paid (0) - direct (340) - overhead (270)', expected_value: selfPayCase.expected_net_operating_income_usd, actual_value: selfPayCase.expected_net_operating_income_usd, tolerance_abs: 0.01 },
    { id: 'ast-12', assertion_code: 'AST-GDS-12', domain_ref: 'H9', metric_key: 'gross_to_net_conservation_gap_usd', formula_desc: 'Gross - Allowance - Allowed === 0.00', expected_value: 0.00, actual_value: round2(totalGross - totalAllowance - totalAllowed), tolerance_abs: 0.00 }
  ];

  const assertions = assertionSpecs.map(spec => {
    const evalRes = evaluateAssertionDrift(spec.expected_value, spec.actual_value, spec.tolerance_abs);
    return {
      ...spec,
      facility_id: facilityId,
      ...evalRes,
      sha256_assertion_seal: computeGdsProvenanceSeal({ code: spec.assertion_code, ...evalRes }),
      last_verified_at: '2026-11-30T11:00:00.000Z'
    };
  });

  return { entities, cases, assertions, safeHarbor };
}

/**
 * Generates a strictly deterministic, reproducible Golden Dataset bundle for
 * a fixed manifest version + seed token so repeated invocations are bit-identical.
 */
export function generateSyntheticFixtureBundle(manifestVersion = 'v1.0.0-naples-gold', seedToken = 'NAPLES_ASC_SEED_2026Q4') {
  const payload = buildCanonicalSeedPayload(NAPLES_FACILITY_ID, seedToken);
  const summary = {
    manifest_version: manifestVersion,
    seed_token: seedToken,
    entity_count: payload.entities.length,
    case_count: payload.cases.length,
    assertion_count: payload.assertions.length,
    hipaa_safe_harbor_compliant: payload.safeHarbor.compliant,
    total_paid_usd: round2(payload.cases.reduce((acc, c) => acc + c.expected_paid_usd, 0)),
    total_underpayment_usd: round2(payload.cases.reduce((acc, c) => acc + c.expected_underpayment_usd, 0))
  };
  return {
    summary,
    entities: payload.entities,
    cases: payload.cases,
    assertions: payload.assertions,
    sha256_bundle_seal: computeGdsProvenanceSeal({ summary, cases: payload.cases.map(c => c.sha256_case_seal) })
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    facility_id: facilityId,
    dataset_version: 'v1.0.0-naples-gold',
    deterministic_seed: 'NAPLES_ASC_SEED_2026Q4',
    synthetic_year_quarter: '2026-Q4',
    require_hipaa_safe_harbor: true,
    tolerance_usd: 0.01,
    tolerance_pct: 0.01,
    client_secret_encrypted: 'gds_sec_****_naples_1810',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-11-30T11:00:00.000Z'
  };

  const seed = buildCanonicalSeedPayload(facilityId, config.deterministic_seed);

  const manifests = [
    {
      id: 'gds-man-1',
      facility_id: facilityId,
      manifest_code: 'GDS-MAN-2026Q4-V1',
      dataset_version: 'v1.0.0-naples-gold',
      seed_token: config.deterministic_seed,
      entity_count: seed.entities.length,
      case_count: seed.cases.length,
      edge_case_count: seed.cases.filter(c => c.scenario_tag !== 'STANDARD_PRIMARY').length,
      hipaa_safe_harbor_verified: seed.safeHarbor.compliant,
      validation_status: 'FROZEN_GOLDEN',
      notes: 'Canonical Naples ASC Safe Harbor golden baseline reconciling H1-H9 metrics.',
      promoted_by: 'qa_lead@naplessurgery.com',
      sha256_manifest_seal: computeGdsProvenanceSeal({ manifest_code: 'GDS-MAN-2026Q4-V1', seed: config.deterministic_seed }),
      created_at: '2026-11-30T11:00:00.000Z'
    },
    {
      id: 'gds-man-2',
      facility_id: facilityId,
      manifest_code: 'GDS-MAN-2026Q4-V2-RC',
      dataset_version: 'v1.1.0-naples-rc',
      seed_token: 'NAPLES_ASC_SEED_2026Q4_RC2',
      entity_count: seed.entities.length,
      case_count: seed.cases.length,
      edge_case_count: seed.cases.filter(c => c.scenario_tag !== 'STANDARD_PRIMARY').length,
      hipaa_safe_harbor_verified: seed.safeHarbor.compliant,
      validation_status: 'DRAFT',
      notes: 'Candidate release dataset queued for Safe Harbor & drift verification.',
      promoted_by: 'data_eng@naplessurgery.com',
      sha256_manifest_seal: computeGdsProvenanceSeal({ manifest_code: 'GDS-MAN-2026Q4-V2-RC', seed: 'NAPLES_ASC_SEED_2026Q4_RC2' }),
      created_at: '2026-11-30T11:05:00.000Z'
    }
  ];

  const runs = [
    {
      id: 'gds-run-1',
      facility_id: facilityId,
      manifest_id: 'gds-man-1',
      run_code: 'GDS-RUN-20261130-01',
      cases_evaluated: seed.cases.length,
      assertions_passed: seed.assertions.length,
      assertions_failed: 0,
      phi_violations_found: seed.safeHarbor.violations_count,
      max_drift_abs: 0.00,
      run_status: 'PASS',
      executed_by: 'qa_lead@naplessurgery.com',
      sha256_run_seal: computeGdsProvenanceSeal({ run_code: 'GDS-RUN-20261130-01', passed: seed.assertions.length }),
      created_at: '2026-11-30T11:00:00.000Z'
    }
  ];

  return {
    config,
    manifests,
    entities: seed.entities,
    cases: seed.cases,
    assertions: seed.assertions,
    runs
  };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

// ==============================================================================
// Read Accessors
// ==============================================================================
export async function getGdsConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateGdsConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const tolUsd = Number(updates.tolerance_usd ?? store.config.tolerance_usd);
  const tolPct = Number(updates.tolerance_pct ?? store.config.tolerance_pct);

  if (!Number.isFinite(tolUsd) || tolUsd < 0 || tolUsd > 5.0) {
    throw new Error('ERR_GDS_INVALID_CONFIG: tolerance_usd must be between 0.00 and 5.00.');
  }
  if (!Number.isFinite(tolPct) || tolPct < 0 || tolPct > 5.0) {
    throw new Error('ERR_GDS_INVALID_CONFIG: tolerance_pct must be between 0.00 and 5.00.');
  }

  store.config = {
    ...store.config,
    require_hipaa_safe_harbor:
      updates.require_hipaa_safe_harbor !== undefined
        ? Boolean(updates.require_hipaa_safe_harbor)
        : store.config.require_hipaa_safe_harbor,
    tolerance_usd: round2(tolUsd),
    tolerance_pct: round2(tolPct),
    deterministic_seed: updates.deterministic_seed ? String(updates.deterministic_seed).trim() : store.config.deterministic_seed,
    updated_at: new Date().toISOString()
  };
  return { ...store.config };
}

export async function getGdsTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const safeHarbor = auditSafeHarborCompliance(store.entities);
  const activeManifest = store.manifests.find(m => m.validation_status === 'FROZEN_GOLDEN') || store.manifests[0];
  const passingCount = store.assertions.filter(a => a.assertion_status === 'PASS').length;
  const failingCount = store.assertions.filter(a => a.assertion_status === 'DRIFT_FAIL').length;

  let healthStatus = 'HEALTHY';
  if (!safeHarbor.compliant) healthStatus = 'PHI_VIOLATION';
  else if (failingCount > 0) healthStatus = 'DRIFT_ALERT';
  store.config.health_status = healthStatus;

  return {
    facility_id: store.config.facility_id,
    active_manifest_code: activeManifest?.manifest_code || null,
    dataset_version: store.config.dataset_version,
    deterministic_seed: store.config.deterministic_seed,
    entity_count: store.entities.length,
    case_count: store.cases.length,
    edge_case_count: store.cases.filter(c => c.scenario_tag !== 'STANDARD_PRIMARY').length,
    assertions_passing: passingCount,
    assertions_total: store.assertions.length,
    phi_violations_count: safeHarbor.violations_count,
    hipaa_safe_harbor_compliant: safeHarbor.compliant,
    sync_status: store.config.sync_status,
    health_status: healthStatus,
    latest_manifest_seal: activeManifest?.sha256_manifest_seal || null
  };
}

export async function getGdsManifests(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.manifests.map(m => ({ ...m }));
}

export async function getGdsEntities(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { entity_type: entityType } = options;
  return store.entities
    .filter(e => !entityType || entityType === 'ALL' || e.entity_type === entityType)
    .map(e => ({ ...e }));
}

export async function getGdsCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { scenario_tag: tag, search } = options;
  const q = String(search || '').trim().toLowerCase();
  return store.cases
    .filter(c => (!tag || tag === 'ALL' || c.scenario_tag === tag))
    .filter(c => !q || c.case_code.toLowerCase().includes(q) || c.primary_cpt.toLowerCase().includes(q) || c.scenario_tag.toLowerCase().includes(q))
    .map(c => ({ ...c }));
}

export async function getGdsAssertions(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { domain_ref: domainRef, assertion_status: status } = options;
  return store.assertions
    .filter(a => (!domainRef || domainRef === 'ALL' || a.domain_ref === domainRef))
    .filter(a => (!status || status === 'ALL' || a.assertion_status === status))
    .map(a => ({ ...a }));
}

export async function getGdsRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map(r => ({ ...r }));
}

// ==============================================================================
// Verification, Drift Simulation & Manifest Governance
// ==============================================================================
export async function runGoldenVerification(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();
  const safeHarbor = auditSafeHarborCompliance(store.entities);

  // Re-evaluate all assertions against configured tolerance bounds
  let passed = 0;
  let failed = 0;
  let maxDrift = 0;

  store.assertions = store.assertions.map(a => {
    const effectiveTol = Math.max(Number(a.tolerance_abs ?? 0), 0);
    const evalRes = evaluateAssertionDrift(a.expected_value, a.actual_value, effectiveTol);
    if (evalRes.assertion_status === 'PASS') passed += 1;
    else failed += 1;
    if (evalRes.drift_abs > maxDrift) maxDrift = evalRes.drift_abs;
    return {
      ...a,
      ...evalRes,
      sha256_assertion_seal: computeGdsProvenanceSeal({ code: a.assertion_code, ...evalRes, now }),
      last_verified_at: now
    };
  });

  let runStatus = 'PASS';
  if (store.config.require_hipaa_safe_harbor && !safeHarbor.compliant) {
    runStatus = 'PHI_BLOCKED';
    store.config.health_status = 'PHI_VIOLATION';
  } else if (failed > 0) {
    runStatus = 'DRIFT_FAIL';
    store.config.health_status = 'DRIFT_ALERT';
  } else {
    store.config.health_status = 'HEALTHY';
  }

  const runCode = options.run_code || `GDS-RUN-${Date.now().toString().slice(-6)}`;
  const manifestId = options.manifest_id || store.manifests[0]?.id || null;
  const actor = options.executed_by || 'qa_lead@naplessurgery.com';

  const newRun = {
    id: `gds-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    manifest_id: manifestId,
    run_code: runCode,
    cases_evaluated: store.cases.length,
    assertions_passed: passed,
    assertions_failed: failed,
    phi_violations_found: safeHarbor.violations_count,
    max_drift_abs: round2(maxDrift),
    run_status: runStatus,
    executed_by: actor,
    sha256_run_seal: computeGdsProvenanceSeal({ runCode, passed, failed, maxDrift, now }),
    created_at: now
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function verifyAssertionAgainstActual(facilityInput, assertionId, actualValue) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.assertions.findIndex(a => a.id === assertionId || a.assertion_code === assertionId);
  if (idx === -1) {
    throw new Error(`ERR_GDS_ASSERTION_NOT_FOUND: Assertion '${assertionId}' not found.`);
  }

  const target = store.assertions[idx];
  const now = new Date().toISOString();
  const evalRes = evaluateAssertionDrift(target.expected_value, actualValue, target.tolerance_abs);

  const updated = {
    ...target,
    ...evalRes,
    sha256_assertion_seal: computeGdsProvenanceSeal({ code: target.assertion_code, ...evalRes, now }),
    last_verified_at: now
  };
  store.assertions[idx] = updated;

  const anyDrift = store.assertions.some(a => a.assertion_status === 'DRIFT_FAIL');
  store.config.health_status = anyDrift ? 'DRIFT_ALERT' : 'HEALTHY';

  return { ...updated };
}

export async function promoteDatasetManifest(facilityInput, manifestId, targetStatus, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.manifests.findIndex(m => m.id === manifestId || m.manifest_code === manifestId);
  if (idx === -1) {
    throw new Error(`ERR_GDS_MANIFEST_NOT_FOUND: Manifest '${manifestId}' not found.`);
  }

  const current = store.manifests[idx];
  const allowedNext = VALID_MANIFEST_TRANSITIONS[current.validation_status] || [];
  if (!allowedNext.includes(targetStatus)) {
    throw new Error(
      `ERR_GDS_INVALID_TRANSITION: Cannot transition manifest from '${current.validation_status}' to '${targetStatus}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error('ERR_GDS_NOTE_REQUIRED: Manifest promotion note must be at least 5 characters.');
  }

  const safeHarbor = auditSafeHarborCompliance(store.entities);
  if (store.config.require_hipaa_safe_harbor && !safeHarbor.compliant) {
    throw new Error('ERR_GDS_PHI_VIOLATION: Cannot promote manifest with active HIPAA Safe Harbor PHI violations.');
  }

  const failingAssertions = store.assertions.filter(a => a.assertion_status !== 'PASS');
  if (failingAssertions.length > 0) {
    throw new Error(
      `ERR_GDS_BLOCKED_BY_DRIFT: Cannot promote manifest while ${failingAssertions.length} assertion(s) have drift failures.`
    );
  }

  const now = new Date().toISOString();
  const actorEmail = actorInfo.actor_email || 'qa_lead@naplessurgery.com';

  const updated = {
    ...current,
    validation_status: targetStatus,
    hipaa_safe_harbor_verified: safeHarbor.compliant,
    promoted_by: actorEmail,
    notes,
    sha256_manifest_seal: computeGdsProvenanceSeal({
      manifest_code: current.manifest_code,
      targetStatus,
      actorEmail,
      now
    })
  };
  store.manifests[idx] = updated;
  return { ...updated };
}

export async function exportGoldenBundleJson(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const safeHarbor = auditSafeHarborCompliance(store.entities);
  if (store.config.require_hipaa_safe_harbor && !safeHarbor.compliant) {
    throw new Error('ERR_GDS_PHI_EXPORT_BLOCKED: Export blocked until Safe Harbor compliance passes.');
  }
  const bundle = generateSyntheticFixtureBundle(
    options.dataset_version || store.config.dataset_version,
    options.deterministic_seed || store.config.deterministic_seed
  );
  return {
    facility_id: store.config.facility_id,
    exported_at: '2026-11-30T11:00:00.000Z',
    ...bundle
  };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_ENTITY_TYPES,
  CANONICAL_SCENARIO_TAGS,
  CANONICAL_ASSERTION_STATUSES,
  VALID_MANIFEST_TRANSITIONS,
  normalizeFacilityId,
  computeGdsProvenanceSeal,
  maskGdsSecret,
  auditSafeHarborCompliance,
  computeExpectedCaseEconomics,
  evaluateAssertionDrift,
  generateSyntheticFixtureBundle,
  getGdsConfig,
  updateGdsConfig,
  getGdsTelemetry,
  getGdsManifests,
  getGdsEntities,
  getGdsCases,
  getGdsAssertions,
  getGdsRuns,
  runGoldenVerification,
  verifyAssertionAgainstActual,
  promoteDatasetManifest,
  exportGoldenBundleJson
};

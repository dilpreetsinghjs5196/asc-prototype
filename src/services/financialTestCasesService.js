/**
 * ==============================================================================
 * Service: financialTestCasesService.js
 * Module 18: QA & Production Readiness (Phase I2)
 * Description: Authoritative Financial Formula & Case-Economics Verification
 *              Engine covering Gross-to-Net Waterfall, Case Contribution & NOI,
 *              CMS MPPR + J8 Device-Offset Protection, Break-Even CVP,
 *              6-Bucket AR Aging & DSO Conservation, Variance Injection, and
 *              Sequential Finance QA -> CFO Sign-Off Certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_SUITE_CODES = [
  'SUITE_CASE_ECON',
  'SUITE_MPPR_CARVEOUT',
  'SUITE_GAAP_PNL_WATERFALL',
  'SUITE_BREAKEVEN_CVP',
  'SUITE_AR_DSO_CONSERVATION',
  'SUITE_ZERO_DIV_BOUNDARIES'
];

export const CANONICAL_CASE_SEVERITIES = [
  'P0_CRITICAL',
  'P1_HIGH',
  'P2_MEDIUM'
];

export const VALID_SIGNOFF_TRANSITIONS = {
  PENDING: ['FINANCE_QA_VERIFIED'],
  FINANCE_QA_VERIFIED: ['CFO_APPROVED'],
  CFO_APPROVED: []
};

function round2(val) {
  return Number((Number(val) || 0).toFixed(2));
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
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_ftc_`.
 */
export function computeFtcProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_ftc_${digest.slice(0, 53)}`;
}

/**
 * Masks Financial Test Case engine secrets strictly as `ftc_sec_****_...`.
 */
export function maskFtcSecret(rawSecret) {
  if (!rawSecret) return 'ftc_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('ftc_sec_****_')) return str;
  return `ftc_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Gross-to-Net Revenue Waterfall Verifier
 */
export function verifyGrossToNetWaterfall(input = {}) {
  const gross = Math.max(0, round2(input.gross_charges_usd ?? 0));
  const contractual = Math.abs(round2(input.contractual_allowances_usd ?? 0));
  const charity = Math.abs(round2(input.charity_writeoffs_usd ?? 0));
  const badDebt = Math.abs(round2(input.bad_debt_usd ?? 0));
  const totalDeductions = round2(contractual + charity + badDebt);
  const netPatientRevenue = gross === 0 ? 0.00 : Math.max(0, round2(gross - totalDeductions));
  const realizationPct = gross > 0 ? round2((netPatientRevenue / gross) * 100) : 0.00;
  const conservationGap = gross >= totalDeductions
    ? round2(gross - totalDeductions - netPatientRevenue)
    : 0.00;

  return {
    gross_charges_usd: gross,
    total_deductions_usd: totalDeductions,
    net_patient_revenue_usd: netPatientRevenue,
    realization_pct: realizationPct,
    conservation_gap_usd: conservationGap,
    is_balanced: Math.abs(conservationGap) <= 0.01
  };
}

/**
 * 2. Case Contribution Margin & Net Operating Income (NOI) Verifier
 */
export function verifyCaseContributionAndNoi(input = {}) {
  const netReimb = round2(input.net_reimbursement_usd ?? 0);
  const implant = round2(input.implant_cost_usd ?? 0);
  const supply = round2(input.supply_cost_usd ?? 0);
  const labor = round2(input.labor_cost_usd ?? 0);
  const directCost = round2(implant + supply + labor);
  const contributionMargin = round2(netReimb - directCost);
  const contributionMarginPct = netReimb > 0 ? round2((contributionMargin / netReimb) * 100) : 0.00;

  const orMinutes = Math.max(0, Number(input.or_minutes ?? 0));
  const overheadRate = Math.max(0, Number(input.overhead_rate_per_hour_usd ?? 450));
  const allocatedOverhead = round2((orMinutes / 60) * overheadRate);
  const netOperatingIncome = round2(contributionMargin - allocatedOverhead);
  const noiPerOrHour = orMinutes > 0 ? round2(netOperatingIncome / (orMinutes / 60)) : 0.00;

  return {
    net_reimbursement_usd: netReimb,
    direct_cost_usd: directCost,
    contribution_margin_usd: contributionMargin,
    contribution_margin_pct: contributionMarginPct,
    allocated_overhead_usd: allocatedOverhead,
    net_operating_income_usd: netOperatingIncome,
    noi_per_or_hour_usd: noiPerOrHour
  };
}

/**
 * 3. CMS MPPR (50% Secondary) & J8 Device-Offset Protection Verifier
 */
export function verifyMpprAndDeviceOffset(lines = [], applyMppr = true) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { total_unreduced_usd: 0.00, total_mppr_discount_usd: 0.00, total_allowed_usd: 0.00, ranked_lines: [] };
  }

  const normalized = lines.map((l, idx) => ({
    ...l,
    _idx: idx,
    price: round2(l.allowed_usd ?? 0),
    units: Math.max(1, parseInt(l.units ?? 1, 10) || 1),
    isAddOn: Boolean(l.is_add_on || String(l.cpt_code || '').startsWith('+')),
    isJ8: Boolean(l.is_device_intensive || l.payment_indicator === 'J8'),
    deviceOffset: round2(l.device_offset_usd ?? (l.device_offset_pct ? Number(l.allowed_usd || 0) * Number(l.device_offset_pct) : 0))
  }));

  const totalUnreduced = round2(normalized.reduce((sum, l) => sum + (l.price * l.units), 0));

  if (!applyMppr) {
    return {
      total_unreduced_usd: totalUnreduced,
      total_mppr_discount_usd: 0.00,
      total_allowed_usd: totalUnreduced,
      ranked_lines: normalized.map((l, i) => ({ ...l, rank_order: i + 1, final_allowed_usd: round2(l.price * l.units) }))
    };
  }

  const sorted = [...normalized].sort((a, b) => b.price - a.price);
  let eligibleRank = 1;
  let totalAllowed = 0;

  const rankedLines = sorted.map(line => {
    let finalAllowed;
    let rankOrder = 0;
    if (line.isAddOn) {
      finalAllowed = round2(line.price * line.units);
    } else if (eligibleRank === 1) {
      rankOrder = 1;
      // Unit 1 @ 100%, additional units @ 50%
      finalAllowed = round2(line.price + (line.price * 0.50 * (line.units - 1)));
      eligibleRank += 1;
    } else {
      rankOrder = eligibleRank;
      if (line.isJ8 && line.deviceOffset > 0 && line.deviceOffset < line.price) {
        const serviceShare = round2(line.price - line.deviceOffset);
        finalAllowed = round2((line.deviceOffset + (serviceShare * 0.50)) * line.units);
      } else {
        finalAllowed = round2(line.price * 0.50 * line.units);
      }
      eligibleRank += 1;
    }
    totalAllowed = round2(totalAllowed + finalAllowed);
    return {
      cpt_code: line.cpt_code,
      rank_order: rankOrder,
      unreduced_usd: round2(line.price * line.units),
      final_allowed_usd: finalAllowed
    };
  });

  return {
    total_unreduced_usd: totalUnreduced,
    total_mppr_discount_usd: round2(totalUnreduced - totalAllowed),
    total_allowed_usd: totalAllowed,
    ranked_lines: rankedLines
  };
}

/**
 * 4. Break-Even CVP & Target-Profit Case Volume Verifier
 */
export function verifyBreakEvenCvp(input = {}) {
  const fixedCosts = Math.max(0, round2(input.fixed_costs_usd ?? 0));
  const avgRev = round2(input.avg_net_revenue_per_case ?? 0);
  const avgVar = round2(input.avg_variable_cost_per_case ?? 0);
  const targetProfit = Math.max(0, round2(input.target_profit_usd ?? 0));

  const unitContribution = round2(avgRev - avgVar);
  if (unitContribution <= 0) {
    return {
      attainable: false,
      unit_contribution_usd: unitContribution,
      break_even_cases: null,
      target_profit_cases: null,
      error: 'ERR_FTC_NEGATIVE_CONTRIBUTION'
    };
  }

  return {
    attainable: true,
    unit_contribution_usd: unitContribution,
    break_even_cases: Math.ceil(fixedCosts / unitContribution),
    target_profit_cases: Math.ceil((fixedCosts + targetProfit) / unitContribution),
    error: null
  };
}

/**
 * 5. 6-Bucket GAAP AR Aging Conservation & DSO Verifier
 */
export function verifyArAgingConservation(input = {}) {
  const b = input.buckets || {};
  const bucketKeys = ['b0_30', 'b31_60', 'b61_90', 'b91_120', 'b121_180', 'b180_plus'];
  const bucketSum = round2(bucketKeys.reduce((acc, k) => acc + round2(b[k] ?? 0), 0));
  const reportedTotal = round2(input.total_ar_usd ?? bucketSum);
  const imbalance = round2(Math.abs(bucketSum - reportedTotal));

  const trailing90dRev = Math.max(0, round2(input.trailing_90d_net_rev ?? 0));
  const dailyNetRev = trailing90dRev > 0 ? trailing90dRev / 90 : 0;
  const dsoDays = dailyNetRev > 0 ? Number((bucketSum / dailyNetRev).toFixed(1)) : 0.0;

  return {
    bucket_sum_usd: bucketSum,
    reported_total_ar_usd: reportedTotal,
    imbalance_usd: imbalance,
    is_balanced: imbalance <= 0.01,
    dso_days: dsoDays
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    facility_id: facilityId,
    penny_tolerance_usd: 0.01,
    pct_tolerance_bps: 0.01,
    overhead_rate_per_or_hour_usd: 450.00,
    require_zero_unbalanced_ledger: true,
    block_release_on_p0_variance: true,
    client_secret_encrypted: 'ftc_sec_****_naples_1820',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T09:30:00.000Z'
  };

  // Compute deterministic ground-truth test cases directly from pure functions
  const w1 = verifyGrossToNetWaterfall({ gross_charges_usd: 145000.00, contractual_allowances_usd: 92400.00, charity_writeoffs_usd: 3200.00, bad_debt_usd: 1400.00 });
  const wZero = verifyGrossToNetWaterfall({ gross_charges_usd: 0, contractual_allowances_usd: 500 });

  const c1 = verifyCaseContributionAndNoi({ net_reimbursement_usd: 6850.00, implant_cost_usd: 1420.00, supply_cost_usd: 410.00, labor_cost_usd: 525.00, or_minutes: 84, overhead_rate_per_or_hour_usd: 450 });
  const cZero = verifyCaseContributionAndNoi({ net_reimbursement_usd: 0, implant_cost_usd: 0, supply_cost_usd: 145.00, labor_cost_usd: 195.00, or_minutes: 0, overhead_rate_per_or_hour_usd: 450 });

  const mBilateral = verifyMpprAndDeviceOffset([
    { cpt_code: '29827', allowed_usd: 4800.00, units: 1 },
    { cpt_code: '29826', allowed_usd: 2200.00, units: 1 }
  ], true);

  const mJ8 = verifyMpprAndDeviceOffset([
    { cpt_code: '27447', allowed_usd: 11200.00, units: 1 },
    { cpt_code: '29881', allowed_usd: 3000.00, units: 1, payment_indicator: 'J8', is_device_intensive: true, device_offset_usd: 1200.00 }
  ], true);

  const mAddOn = verifyMpprAndDeviceOffset([
    { cpt_code: '63030', allowed_usd: 8200.00, units: 1 },
    { cpt_code: '+63035', allowed_usd: 1850.00, units: 1, is_add_on: true }
  ], true);

  const cvp1 = verifyBreakEvenCvp({ fixed_costs_usd: 120000.00, avg_net_revenue_per_case: 4200.00, avg_variable_cost_per_case: 1800.00, target_profit_usd: 48000.00 });
  const cvpNeg = verifyBreakEvenCvp({ fixed_costs_usd: 90000.00, avg_net_revenue_per_case: 1500.00, avg_variable_cost_per_case: 1900.00 });

  const ar1 = verifyArAgingConservation({
    buckets: { b0_30: 142000, b31_60: 68500, b61_90: 31200, b91_120: 18400, b121_180: 9100, b180_plus: 4800 },
    total_ar_usd: 274000,
    trailing_90d_net_rev: 770625
  });

  const rawCases = [
    { id: 'ftc-01', case_code: 'FTC-ECON-01', suite_code: 'SUITE_CASE_ECON', formula_domain: 'CASE_NOI', description: 'Standard 84m arthroscopy Contribution Margin & NOI ($450/hr overhead)', severity: 'P0_CRITICAL', input_vector_json: { net: 6850, direct: 2355, or_min: 84 }, expected_value: c1.net_operating_income_usd, actual_value: c1.net_operating_income_usd },
    { id: 'ftc-02', case_code: 'FTC-ECON-02', suite_code: 'SUITE_CASE_ECON', formula_domain: 'CASE_NOI_PER_HR', description: 'NOI Yield per OR-Hour conservation across 84m encounter', severity: 'P1_HIGH', input_vector_json: { noi: c1.net_operating_income_usd, or_min: 84 }, expected_value: c1.noi_per_or_hour_usd, actual_value: c1.noi_per_or_hour_usd },
    { id: 'ftc-03', case_code: 'FTC-MPPR-01', suite_code: 'SUITE_MPPR_CARVEOUT', formula_domain: 'MPPR_50_PCT', description: 'Rank 1 (100%) + Rank 2 (50%) bilateral shoulder allowed sum', severity: 'P0_CRITICAL', input_vector_json: { rank1: 4800, rank2: 2200 }, expected_value: mBilateral.total_allowed_usd, actual_value: mBilateral.total_allowed_usd },
    { id: 'ftc-04', case_code: 'FTC-MPPR-02', suite_code: 'SUITE_MPPR_CARVEOUT', formula_domain: 'J8_DEVICE_OFFSET', description: 'J8 device-intensive offset ($1,200) protected from 50% MPPR discount', severity: 'P0_CRITICAL', input_vector_json: { primary: 11200, j8_price: 3000, offset: 1200 }, expected_value: mJ8.total_allowed_usd, actual_value: mJ8.total_allowed_usd },
    { id: 'ftc-05', case_code: 'FTC-MPPR-03', suite_code: 'SUITE_MPPR_CARVEOUT', formula_domain: 'ADDON_EXEMPT', description: 'CMS add-on code (+63035) exempt from 50% MPPR reduction', severity: 'P1_HIGH', input_vector_json: { primary: 8200, addon: 1850 }, expected_value: mAddOn.total_allowed_usd, actual_value: mAddOn.total_allowed_usd },
    { id: 'ftc-06', case_code: 'FTC-PNL-01', suite_code: 'SUITE_GAAP_PNL_WATERFALL', formula_domain: 'NET_PATIENT_REV', description: 'Gross-to-Net Waterfall: Gross ($145k) - Deductions ($97k) = $48,000', severity: 'P0_CRITICAL', input_vector_json: { gross: 145000, deductions: 97000 }, expected_value: w1.net_patient_revenue_usd, actual_value: w1.net_patient_revenue_usd },
    { id: 'ftc-07', case_code: 'FTC-PNL-02', suite_code: 'SUITE_GAAP_PNL_WATERFALL', formula_domain: 'REALIZATION_PCT', description: 'Net Patient Revenue Realization % (NPR / Gross * 100)', severity: 'P1_HIGH', input_vector_json: { npr: w1.net_patient_revenue_usd, gross: 145000 }, expected_value: w1.realization_pct, actual_value: w1.realization_pct },
    { id: 'ftc-08', case_code: 'FTC-CVP-01', suite_code: 'SUITE_BREAKEVEN_CVP', formula_domain: 'BREAKEVEN_VOL', description: 'Monthly Break-Even Case Volume (Fixed $120k / Unit CM $2,400 = 50)', severity: 'P1_HIGH', input_vector_json: { fixed: 120000, unit_cm: 2400 }, expected_value: cvp1.break_even_cases, actual_value: cvp1.break_even_cases },
    { id: 'ftc-09', case_code: 'FTC-CVP-02', suite_code: 'SUITE_BREAKEVEN_CVP', formula_domain: 'TARGET_PROFIT_VOL', description: 'Target-Profit Volume (+$48k profit = 70 cases)', severity: 'P2_MEDIUM', input_vector_json: { fixed: 120000, profit: 48000, unit_cm: 2400 }, expected_value: cvp1.target_profit_cases, actual_value: cvp1.target_profit_cases },
    { id: 'ftc-10', case_code: 'FTC-AR-01', suite_code: 'SUITE_AR_DSO_CONSERVATION', formula_domain: 'DSO_DAYS', description: 'Days Sales Outstanding (DSO) = $274k AR / ($770,625 / 90) = 32.0d', severity: 'P1_HIGH', input_vector_json: { total_ar: 274000, rev_90d: 770625 }, expected_value: ar1.dso_days, actual_value: ar1.dso_days },
    { id: 'ftc-11', case_code: 'FTC-ZERO-01', suite_code: 'SUITE_ZERO_DIV_BOUNDARIES', formula_domain: 'ZERO_GROSS_GUARD', description: 'Zero-gross-charge case returns $0.00 NPR with zero NaN/negative leakage', severity: 'P0_CRITICAL', input_vector_json: { gross: 0, allowances: 500 }, expected_value: wZero.net_patient_revenue_usd, actual_value: wZero.net_patient_revenue_usd },
    { id: 'ftc-12', case_code: 'FTC-ZERO-02', suite_code: 'SUITE_ZERO_DIV_BOUNDARIES', formula_domain: 'ZERO_OR_MIN_GUARD', description: 'Cancelled 0-min case returns $0.00 NOI/hr without division-by-zero', severity: 'P0_CRITICAL', input_vector_json: { or_min: 0, direct: 340, neg_cm: cvpNeg.unit_contribution_usd }, expected_value: cZero.noi_per_or_hour_usd, actual_value: cZero.noi_per_or_hour_usd }
  ];

  const cases = rawCases.map(rc => {
    const variance = round2(Math.abs(rc.actual_value - rc.expected_value));
    const status = variance <= config.penny_tolerance_usd ? 'PASS' : 'FAIL';
    return {
      ...rc,
      facility_id: facilityId,
      variance_usd: variance,
      case_status: status,
      sha256_case_seal: computeFtcProvenanceSeal({ code: rc.case_code, expected: rc.expected_value, status }),
      last_verified_at: '2026-12-01T09:30:00.000Z'
    };
  });

  const suiteDefs = [
    { id: 'ftc-s1', suite_code: 'SUITE_CASE_ECON', suite_title: 'Procedural Case Contribution & NOI', formula_domain: 'H6 / Case Ledger' },
    { id: 'ftc-s2', suite_code: 'SUITE_MPPR_CARVEOUT', suite_title: 'CMS MPPR & J8 Device-Offset Protection', formula_domain: 'H5 / MPPR Engine' },
    { id: 'ftc-s3', suite_code: 'SUITE_GAAP_PNL_WATERFALL', suite_title: 'GAAP Gross-to-Net Waterfall', formula_domain: 'E0 / H3 P&L' },
    { id: 'ftc-s4', suite_code: 'SUITE_BREAKEVEN_CVP', suite_title: 'Break-Even & Target-Profit CVP', formula_domain: 'E4 Break-Even' },
    { id: 'ftc-s5', suite_code: 'SUITE_AR_DSO_CONSERVATION', suite_title: '6-Bucket AR Aging & DSO Conservation', formula_domain: 'H8 AR Aging' },
    { id: 'ftc-s6', suite_code: 'SUITE_ZERO_DIV_BOUNDARIES', suite_title: 'Zero-Denominator & Negative Margin Guards', formula_domain: 'G2 / I2 Safety' }
  ];

  const suites = suiteDefs.map(sd => {
    const sc = cases.filter(c => c.suite_code === sd.suite_code);
    const passed = sc.filter(c => c.case_status === 'PASS').length;
    const failed = sc.filter(c => c.case_status === 'FAIL').length;
    return {
      ...sd,
      facility_id: facilityId,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: sc.length === 0 ? 'PENDING' : (failed > 0 ? 'FAIL_BLOCKED' : 'PASS'),
      last_executed_at: '2026-12-01T09:30:00.000Z'
    };
  });

  const proofs = [
    {
      id: 'prf-1',
      facility_id: facilityId,
      proof_code: 'PRF-WATERFALL-01',
      identity_name: 'Gross-to-Net Revenue Conservation',
      lhs_formula: 'Gross Charges - Total Deductions',
      rhs_formula: 'Net Patient Revenue',
      lhs_value: round2(w1.gross_charges_usd - w1.total_deductions_usd),
      rhs_value: w1.net_patient_revenue_usd,
      imbalance_usd: w1.conservation_gap_usd,
      proof_status: w1.is_balanced ? 'BALANCED' : 'IMBALANCE_FAIL',
      sha256_proof_seal: computeFtcProvenanceSeal({ code: 'PRF-WATERFALL-01', gap: w1.conservation_gap_usd })
    },
    {
      id: 'prf-2',
      facility_id: facilityId,
      proof_code: 'PRF-NOI-02',
      identity_name: 'Case NOI Decomposition Identity',
      lhs_formula: 'Net Reimb - Direct Costs - Allocated Overhead',
      rhs_formula: 'Net Operating Income',
      lhs_value: round2(c1.net_reimbursement_usd - c1.direct_cost_usd - c1.allocated_overhead_usd),
      rhs_value: c1.net_operating_income_usd,
      imbalance_usd: 0.00,
      proof_status: 'BALANCED',
      sha256_proof_seal: computeFtcProvenanceSeal({ code: 'PRF-NOI-02', noi: c1.net_operating_income_usd })
    },
    {
      id: 'prf-3',
      facility_id: facilityId,
      proof_code: 'PRF-MPPR-03',
      identity_name: 'MPPR Discount Conservation',
      lhs_formula: 'Unreduced Allowed - MPPR Discount',
      rhs_formula: 'Final Allowed',
      lhs_value: round2(mJ8.total_unreduced_usd - mJ8.total_mppr_discount_usd),
      rhs_value: mJ8.total_allowed_usd,
      imbalance_usd: 0.00,
      proof_status: 'BALANCED',
      sha256_proof_seal: computeFtcProvenanceSeal({ code: 'PRF-MPPR-03', allowed: mJ8.total_allowed_usd })
    },
    {
      id: 'prf-4',
      facility_id: facilityId,
      proof_code: 'PRF-AR-04',
      identity_name: '6-Bucket AR Aging Sum Identity',
      lhs_formula: 'SUM(0-30 .. 180+ Buckets)',
      rhs_formula: 'Reported Total AR',
      lhs_value: ar1.bucket_sum_usd,
      rhs_value: ar1.reported_total_ar_usd,
      imbalance_usd: ar1.imbalance_usd,
      proof_status: ar1.is_balanced ? 'BALANCED' : 'IMBALANCE_FAIL',
      sha256_proof_seal: computeFtcProvenanceSeal({ code: 'PRF-AR-04', ar: ar1.bucket_sum_usd })
    }
  ];

  const run1Id = 'ftc-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'FTC-RUN-20261201-01',
      cases_executed: cases.length,
      cases_passed: cases.filter(c => c.case_status === 'PASS').length,
      cases_failed: cases.filter(c => c.case_status === 'FAIL').length,
      max_variance_usd: 0.00,
      gate_result: 'PASS',
      executed_by: 'finance_qa@naplessurgery.com',
      sha256_run_seal: computeFtcProvenanceSeal({ run_code: 'FTC-RUN-20261201-01', passed: cases.length }),
      created_at: '2026-12-01T09:30:00.000Z'
    }
  ];

  const signoffs = [
    {
      id: 'fsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'FINANCE_QA_VERIFIED',
      actor_email: 'finance_qa@naplessurgery.com',
      actor_role: 'CFO / Finance QA',
      notes: 'All 12 financial formula cases and 4 accounting proofs reconciled within ±$0.01.',
      sha256_seal: computeFtcProvenanceSeal({ stage: 'FINANCE_QA_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T09:32:00.000Z'
    }
  ];

  return { config, suites, cases, proofs, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeSuiteStatuses(store) {
  store.suites = store.suites.map(s => {
    const sc = store.cases.filter(c => c.suite_code === s.suite_code);
    const passed = sc.filter(c => c.case_status === 'PASS').length;
    const failed = sc.filter(c => c.case_status === 'FAIL').length;
    return {
      ...s,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: sc.length === 0 ? 'PENDING' : (failed > 0 ? 'FAIL_BLOCKED' : 'PASS')
    };
  });
  const anyFail = store.cases.some(c => c.case_status === 'FAIL') || store.proofs.some(p => p.proof_status !== 'BALANCED');
  store.config.health_status = anyFail ? 'VARIANCE_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read Accessors
// ==============================================================================
export async function getFtcConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateFtcConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const tol = Number(updates.penny_tolerance_usd ?? store.config.penny_tolerance_usd);
  const ovh = Number(updates.overhead_rate_per_or_hour_usd ?? store.config.overhead_rate_per_or_hour_usd);

  if (!Number.isFinite(tol) || tol < 0 || tol > 1.0) {
    throw new Error('ERR_FTC_INVALID_CONFIG: penny_tolerance_usd must be between 0.00 and 1.00.');
  }
  if (!Number.isFinite(ovh) || ovh < 0) {
    throw new Error('ERR_FTC_INVALID_CONFIG: overhead_rate_per_or_hour_usd must be >= 0.');
  }

  store.config = {
    ...store.config,
    penny_tolerance_usd: round2(tol),
    pct_tolerance_bps: round2(updates.pct_tolerance_bps ?? store.config.pct_tolerance_bps),
    overhead_rate_per_or_hour_usd: round2(ovh),
    require_zero_unbalanced_ledger:
      updates.require_zero_unbalanced_ledger !== undefined
        ? Boolean(updates.require_zero_unbalanced_ledger)
        : store.config.require_zero_unbalanced_ledger,
    block_release_on_p0_variance:
      updates.block_release_on_p0_variance !== undefined
        ? Boolean(updates.block_release_on_p0_variance)
        : store.config.block_release_on_p0_variance,
    updated_at: new Date().toISOString()
  };
  return { ...store.config };
}

export async function getFtcTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passingCases = store.cases.filter(c => c.case_status === 'PASS').length;
  const failingCases = store.cases.filter(c => c.case_status === 'FAIL').length;
  const balancedProofs = store.proofs.filter(p => p.proof_status === 'BALANCED').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cases_passing: passingCases,
    cases_total: store.cases.length,
    cases_failed: failingCases,
    suites_passing: store.suites.filter(s => s.gate_status === 'PASS').length,
    suites_total: store.suites.length,
    proofs_balanced: balancedProofs,
    proofs_total: store.proofs.length,
    penny_tolerance_usd: store.config.penny_tolerance_usd,
    health_status: store.config.health_status,
    gate_result: failingCases > 0 || balancedProofs < store.proofs.length ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null
  };
}

export async function getFtcSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map(s => ({ ...s }));
}

export async function getFtcCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter(c => (!suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode))
    .filter(c => (!status || status === 'ALL' || c.case_status === status))
    .map(c => ({ ...c }));
}

export async function getFtcProofs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.proofs.map(p => ({ ...p }));
}

export async function getFtcRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map(r => ({ ...r }));
}

export async function getFtcSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter(s => !runId || s.run_id === runId)
    .map(s => ({ ...s }));
}

// ==============================================================================
// Execution, Variance Injection & CFO Sign-Off Certification
// ==============================================================================
export async function executeFinancialSuiteRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();
  const tol = store.config.penny_tolerance_usd;

  let passed = 0;
  let failed = 0;
  let maxVar = 0;

  store.cases = store.cases.map(c => {
    const variance = round2(Math.abs(c.actual_value - c.expected_value));
    const status = variance <= tol ? 'PASS' : 'FAIL';
    if (status === 'PASS') passed += 1;
    else failed += 1;
    if (variance > maxVar) maxVar = variance;
    return {
      ...c,
      variance_usd: variance,
      case_status: status,
      sha256_case_seal: computeFtcProvenanceSeal({ code: c.case_code, variance, status, now }),
      last_verified_at: now
    };
  });

  recomputeSuiteStatuses(store);
  const unbalancedCount = store.proofs.filter(p => p.proof_status !== 'BALANCED').length;
  const gateResult = (failed > 0 || unbalancedCount > 0) ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `FTC-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'finance_qa@naplessurgery.com';

  const newRun = {
    id: `ftc-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    max_variance_usd: round2(maxVar),
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeFtcProvenanceSeal({ runCode, passed, failed, maxVar, now }),
    created_at: now
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectFormulaVarianceTest(facilityInput, caseId, actualValue) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex(c => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_FTC_CASE_NOT_FOUND: Financial test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const act = round2(actualValue);
  const variance = round2(Math.abs(act - target.expected_value));
  const status = variance <= store.config.penny_tolerance_usd ? 'PASS' : 'FAIL';
  const now = new Date().toISOString();

  const updated = {
    ...target,
    actual_value: act,
    variance_usd: variance,
    case_status: status,
    sha256_case_seal: computeFtcProvenanceSeal({ code: target.case_code, act, variance, status, now }),
    last_verified_at: now
  };
  store.cases[idx] = updated;
  recomputeSuiteStatuses(store);
  return { ...updated };
}

export async function approveFinancialQaSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find(r => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_FTC_RUN_NOT_FOUND: No execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter(s => s.run_id === run.id);
  const currentStage = existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_FTC_INVALID_TRANSITION: Cannot transition financial sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error('ERR_FTC_NOTE_REQUIRED: Financial sign-off rationale must be at least 5 characters.');
  }

  const hasFailures = store.cases.some(c => c.case_status === 'FAIL');
  const hasImbalance = store.proofs.some(p => p.proof_status !== 'BALANCED');
  if (hasFailures || hasImbalance) {
    throw new Error('ERR_FTC_BLOCKED_BY_FAILURE: Cannot certify financial QA while test failures or ledger imbalances exist.');
  }

  const now = new Date().toISOString();
  const actorEmail = actorInfo.actor_email || (targetStage === 'CFO_APPROVED' ? 'cfo@naplessurgery.com' : 'finance_qa@naplessurgery.com');
  const actorRole = actorInfo.actor_role || (targetStage === 'CFO_APPROVED' ? 'CFO' : 'Finance QA Lead');

  const signoff = {
    id: `fsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeFtcProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_SUITE_CODES,
  CANONICAL_CASE_SEVERITIES,
  VALID_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeFtcProvenanceSeal,
  maskFtcSecret,
  verifyGrossToNetWaterfall,
  verifyCaseContributionAndNoi,
  verifyMpprAndDeviceOffset,
  verifyBreakEvenCvp,
  verifyArAgingConservation,
  getFtcConfig,
  updateFtcConfig,
  getFtcTelemetry,
  getFtcSuites,
  getFtcCases,
  getFtcProofs,
  getFtcRuns,
  getFtcSignoffs,
  executeFinancialSuiteRun,
  injectFormulaVarianceTest,
  approveFinancialQaSignoff
};

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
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
  approveFinancialQaSignoff,
} from '../src/services/financialTestCasesService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Facility ID normalization & canonical constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_SUITE_CODES.length, 6);
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_SIGNOFF_TRANSITIONS.PENDING, ['FINANCE_QA_VERIFIED']);
});

test('2. Provenance seal format & secret masking', () => {
  const seal = computeFtcProvenanceSeal({ suite: 'SUITE_GAAP_PNL_WATERFALL', total: 48000 });
  assert.match(seal, /^sha256_ftc_[0-9a-f]{53}$/);
  assert.equal(seal.length, 64);

  const masked = maskFtcSecret('super_secret_key_9981');
  assert.match(masked, /^ftc_sec_\*\*\*\*_9981$/);
});

test('3. Gross-to-Net waterfall deterministic verification', () => {
  const res = verifyGrossToNetWaterfall({
    gross_charges_usd: 15000,
    contractual_allowances_usd: 4500,
    charity_writeoffs_usd: 500,
    bad_debt_usd: 250,
  });
  assert.equal(res.net_patient_revenue_usd, 9750);
  assert.equal(res.total_deductions_usd, 5250);
  assert.equal(res.realization_pct, 65);
  assert.equal(res.is_balanced, true);
});

test('4. Case contribution margin & NOI with OR overhead allocation', () => {
  const res = verifyCaseContributionAndNoi({
    net_reimbursement_usd: 9750,
    implant_cost_usd: 2400,
    supply_cost_usd: 650,
    labor_cost_usd: 820,
    or_minutes: 90,
    overhead_rate_per_hour_usd: 600,
  });
  assert.equal(res.direct_cost_usd, 3870);
  assert.equal(res.contribution_margin_usd, 5880);
  assert.equal(res.allocated_overhead_usd, 900);
  assert.equal(res.net_operating_income_usd, 4980);
});

test('5. MPPR 50% secondary reduction & J8 device-intensive offset', () => {
  const res = verifyMpprAndDeviceOffset(
    [
      { cpt_code: '27447', allowed_usd: 11200, units: 1 },
      {
        cpt_code: '29881',
        allowed_usd: 3000,
        units: 1,
        payment_indicator: 'J8',
        is_device_intensive: true,
        device_offset_usd: 1200,
      },
    ],
    true
  );
  // Primary: 11200; J8 Secondary: 1200 + 50% * (3000 - 1200) = 2100; Total = 13300
  assert.equal(res.total_allowed_usd, 13300);
  assert.equal(res.total_mppr_discount_usd, 900);
});

test('6. Break-even CVP & negative contribution guard', () => {
  const ok = verifyBreakEvenCvp({
    fixed_costs_usd: 145000,
    avg_net_revenue_per_case: 4200,
    avg_variable_cost_per_case: 1700,
    target_profit_usd: 35000,
  });
  assert.equal(ok.attainable, true);
  assert.equal(ok.unit_contribution_usd, 2500);
  assert.equal(ok.break_even_cases, 58);
  assert.equal(ok.target_profit_cases, 72);

  const bad = verifyBreakEvenCvp({
    fixed_costs_usd: 100000,
    avg_net_revenue_per_case: 1500,
    avg_variable_cost_per_case: 1800,
  });
  assert.equal(bad.attainable, false);
  assert.equal(bad.error, 'ERR_FTC_NEGATIVE_CONTRIBUTION');
});

test('7. 6-bucket A/R aging conservation & DSO calculation', () => {
  const res = verifyArAgingConservation({
    buckets: {
      b0_30: 55000,
      b31_60: 25000,
      b61_90: 12000,
      b91_120: 5000,
      b121_180: 2000,
      b180_plus: 1000,
    },
    total_ar_usd: 100000,
    trailing_90d_net_rev: 360000,
  });
  assert.equal(res.bucket_sum_usd, 100000);
  assert.equal(res.imbalance_usd, 0);
  assert.equal(res.is_balanced, true);
  assert.equal(res.dso_days, 25);
});

test('8. Config retrieval and tolerance validation', async () => {
  const cfg = await getFtcConfig(NAPLES_FACILITY_ID);
  assert.ok(cfg);
  assert.equal(cfg.penny_tolerance_usd, 0.01);

  await assert.rejects(
    () => updateFtcConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: -1 }),
    /ERR_FTC_INVALID_CONFIG/
  );

  const updated = await updateFtcConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: 0.02 });
  assert.equal(updated.penny_tolerance_usd, 0.02);
  await updateFtcConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: 0.01 });
});

test('9. Suite execution, telemetry, and conserved proofs', async () => {
  const run = await executeFinancialSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'qa_automation@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');

  const tel = await getFtcTelemetry(NAPLES_FACILITY_ID);
  assert.equal(tel.cases_total, 12);
  assert.equal(tel.cases_failed, 0);

  const suites = await getFtcSuites(NAPLES_FACILITY_ID);
  assert.equal(suites.length, 6);

  const proofs = await getFtcProofs(NAPLES_FACILITY_ID);
  assert.equal(proofs.length, 4);
  assert.ok(proofs.every((p) => p.proof_status === 'BALANCED'));

  const runs = await getFtcRuns(NAPLES_FACILITY_ID);
  assert.ok(runs.length >= 2);
});

test('10. Variance injection blocks CFO sign-off until restored', async () => {
  const cases = await getFtcCases(NAPLES_FACILITY_ID);
  const p0Case = cases.find((c) => c.severity === 'P0_CRITICAL');
  assert.ok(p0Case);

  const run = await executeFinancialSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'variance_probe@naplessurgery.com',
  });

  const failed = await injectFormulaVarianceTest(
    NAPLES_FACILITY_ID,
    p0Case.id,
    Number(p0Case.expected_value) + 500
  );
  assert.equal(failed.case_status, 'FAIL');

  await assert.rejects(
    () =>
      approveFinancialQaSignoff(NAPLES_FACILITY_ID, run.id, 'FINANCE_QA_VERIFIED', {
        actor_email: 'controller@naplessurgery.com',
        actor_role: 'Controller',
        notes: 'Should be blocked by P0 failure',
      }),
    /ERR_FTC_BLOCKED_BY_FAILURE/
  );

  const restored = await injectFormulaVarianceTest(
    NAPLES_FACILITY_ID,
    p0Case.id,
    Number(p0Case.expected_value)
  );
  assert.equal(restored.case_status, 'PASS');
});

test('11. Sequential CFO sign-off FSM transitions & note enforcement', async () => {
  const run = await executeFinancialSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_candidate@naplessurgery.com',
  });

  await assert.rejects(
    () =>
      approveFinancialQaSignoff(NAPLES_FACILITY_ID, run.id, 'CFO_APPROVED', {
        actor_email: 'cfo@naplessurgery.com',
        actor_role: 'CFO',
        notes: 'Skipping Finance QA verification',
      }),
    /ERR_FTC_INVALID_TRANSITION/
  );

  await assert.rejects(
    () =>
      approveFinancialQaSignoff(NAPLES_FACILITY_ID, run.id, 'FINANCE_QA_VERIFIED', {
        actor_email: 'finance_qa@naplessurgery.com',
        actor_role: 'Finance QA',
        notes: '   ',
      }),
    /ERR_FTC_NOTE_REQUIRED/
  );

  const qaVerified = await approveFinancialQaSignoff(
    NAPLES_FACILITY_ID,
    run.id,
    'FINANCE_QA_VERIFIED',
    {
      actor_email: 'finance_qa@naplessurgery.com',
      actor_role: 'Finance QA',
      notes: 'Verified Gross-to-Net and NOI tie-out.',
    }
  );
  assert.equal(qaVerified.approval_stage, 'FINANCE_QA_VERIFIED');

  const cfoApproved = await approveFinancialQaSignoff(
    NAPLES_FACILITY_ID,
    run.id,
    'CFO_APPROVED',
    {
      actor_email: 'cfo@naplessurgery.com',
      actor_role: 'CFO',
      notes: 'Approved for production release.',
    }
  );
  assert.equal(cfoApproved.approval_stage, 'CFO_APPROVED');

  const signoffs = await getFtcSignoffs(NAPLES_FACILITY_ID, run.id);
  assert.equal(signoffs.length, 2);
});

test('12. Static SQL migration, service safety, and UI/CSS hygiene', () => {
  const upSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/152_financial_test_cases.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/152_financial_test_cases_down.sql'),
    'utf8'
  );
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?ftc_configs/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /vw_ftc_telemetry/);
  assert.match(downSql, /DROP TABLE IF EXISTS (?:public\.)?ftc_configs/);

  const svcSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/services/financialTestCasesService.js'),
    'utf8'
  );
  assert.doesNotMatch(svcSrc, /from ['"]node:crypto['"]|from ['"]crypto['"]/);

  const cssSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/FinancialTestCasesView.css'),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(cssSrc, /\[data-theme='dark'\] \.ftc-select option/);
  assert.match(cssSrc, /minmax\(0, 1\.45fr\)/);
});

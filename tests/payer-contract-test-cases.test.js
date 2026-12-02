import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_PCT_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_PCT_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computePctProvenanceSeal,
  maskPctSecret,
  evaluateMedicareAscPercent,
  evaluateImplantCarveOut,
  evaluateCaseRateAndTieredGrouper,
  evaluateEffectiveDateWindow,
  evaluateUnderpaymentVariance,
  getPctConfig,
  updatePctConfig,
  getPctTelemetry,
  getPctSuites,
  getPctCases,
  getPctProofs,
  getPctRuns,
  getPctSignoffs,
  executePayerContractSuiteRun,
  injectContractVarianceTest,
  approvePayerContractSignoff,
} from '../src/services/payerContractTestCasesService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Facility ID normalization & canonical constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_PCT_SUITES.length, 5);
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_PCT_SIGNOFF_TRANSITIONS.PENDING, ['MANAGED_CARE_QA_VERIFIED']);
});

test('2. Provenance seal format & secret masking', () => {
  const seal = computePctProvenanceSeal({ suite: 'SUITE_PCT_MEDICARE_ASC', allowed: 4640 });
  assert.match(seal, /^sha256_pct_[0-9a-f]{53}$/);
  assert.equal(seal.length, 64);

  const masked = maskPctSecret('payer_secret_key_1830');
  assert.match(masked, /^pct_sec_\*\*\*\*_1830$/);
});

test('3. Medicare ASC % fee schedule & J8 device-offset MPPR protection', () => {
  const primary = evaluateMedicareAscPercent({
    medicare_asc_rate_usd: 3200,
    contract_pct_of_medicare: 145,
    is_primary: true,
  });
  assert.equal(primary.final_allowed_usd, 4640);
  assert.equal(primary.mppr_reduction_usd, 0);

  const secondaryJ8 = evaluateMedicareAscPercent({
    medicare_asc_rate_usd: 2000,
    contract_pct_of_medicare: 145,
    mppr_applicable: true,
    is_primary: false,
    device_offset_usd: 900,
  });
  // Base = 2900; deviceOffset = 900; non-device = 2000 * 50% = 1000; final = 1900
  assert.equal(secondaryJ8.base_contract_allowed_usd, 2900);
  assert.equal(secondaryJ8.mppr_reduction_usd, 1000);
  assert.equal(secondaryJ8.final_allowed_usd, 1900);
});

test('4. Commercial implant carve-out & stop-loss cap enforcement', () => {
  const uncapped = evaluateImplantCarveOut({
    base_allowed_usd: 4800,
    implant_invoice_usd: 3600,
    carveout_threshold_usd: 1500,
    carveout_pct: 100,
    cap_usd: 5000,
  });
  assert.equal(uncapped.eligible_excess_usd, 2100);
  assert.equal(uncapped.carveout_reimbursement_usd, 2100);
  assert.equal(uncapped.total_allowed_usd, 6900);

  const capped = evaluateImplantCarveOut({
    base_allowed_usd: 4800,
    implant_invoice_usd: 9500,
    carveout_threshold_usd: 1500,
    carveout_pct: 80,
    cap_usd: 4000,
  });
  assert.equal(capped.carveout_reimbursement_usd, 4000);
  assert.equal(capped.total_allowed_usd, 8800);
});

test('5. Bundled case-rate & outlier threshold trigger', () => {
  const flat = evaluateCaseRateAndTieredGrouper({
    grouper_tier_rate_usd: 7400,
    outlier_threshold_usd: 18000,
    total_billed_usd: 15000,
    outlier_pct: 40,
  });
  assert.equal(flat.outlier_triggered, false);
  assert.equal(flat.total_allowed_usd, 7400);

  const outlier = evaluateCaseRateAndTieredGrouper({
    grouper_tier_rate_usd: 7400,
    outlier_threshold_usd: 18000,
    total_billed_usd: 24000,
    outlier_pct: 40,
  });
  assert.equal(outlier.outlier_triggered, true);
  assert.equal(outlier.outlier_addon_usd, 2400);
  assert.equal(outlier.total_allowed_usd, 9800);
});

test('6. DOS effective-date window selection & precedence override', () => {
  const res = evaluateEffectiveDateWindow({
    dos_iso: '2026-06-15',
    contract_versions: [
      {
        version_code: 'BCBS-2025',
        effective_from: '2025-01-01',
        effective_to: '2025-12-31',
        rate_usd: 4100,
        precedence: 1,
      },
      {
        version_code: 'BCBS-STD-2026',
        effective_from: '2026-01-01',
        effective_to: '2026-12-31',
        rate_usd: 4450,
        precedence: 1,
      },
      {
        version_code: 'BCBS-ORTHO-2026',
        effective_from: '2026-01-01',
        effective_to: '2026-12-31',
        rate_usd: 5600,
        precedence: 10,
      },
    ],
  });
  assert.equal(res.matched, true);
  assert.equal(res.contract_version, 'BCBS-ORTHO-2026');
  assert.equal(res.rate_usd, 5600);

  const expired = evaluateEffectiveDateWindow({
    dos_iso: '2024-05-01',
    contract_versions: [
      {
        version_code: 'BCBS-2025',
        effective_from: '2025-01-01',
        effective_to: '2025-12-31',
        rate_usd: 4100,
      },
    ],
  });
  assert.equal(expired.matched, false);
  assert.equal(expired.error, 'ERR_PCT_NO_ACTIVE_CONTRACT');
});

test('7. 835 remittance underpayment variance detection', () => {
  const conserved = evaluateUnderpaymentVariance({
    expected_allowed_usd: 6250,
    payer_remitted_usd: 5000,
    patient_resp_usd: 1250,
  });
  assert.equal(conserved.variance_usd, 0);
  assert.equal(conserved.remittance_status, 'CONSERVED');

  const underpaid = evaluateUnderpaymentVariance({
    expected_allowed_usd: 6250,
    payer_remitted_usd: 4600,
    patient_resp_usd: 1250,
  });
  assert.equal(underpaid.variance_usd, 400);
  assert.equal(underpaid.remittance_status, 'UNDERPAID');
});

test('8. Config retrieval and tolerance validation', async () => {
  const cfg = await getPctConfig(NAPLES_FACILITY_ID);
  assert.ok(cfg);
  assert.equal(cfg.penny_tolerance_usd, 0.01);

  await assert.rejects(
    () => updatePctConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: -0.5 }),
    /ERR_PCT_INVALID_CONFIG/
  );

  const updated = await updatePctConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: 0.05 });
  assert.equal(updated.penny_tolerance_usd, 0.05);
  await updatePctConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: 0.01 });
});

test('9. Suite execution, telemetry, runs, and precedence proofs', async () => {
  const run = await executePayerContractSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'qa_automation@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');

  const tel = await getPctTelemetry(NAPLES_FACILITY_ID);
  assert.equal(tel.cases_total, 10);
  assert.equal(tel.cases_failed, 0);

  const suites = await getPctSuites(NAPLES_FACILITY_ID);
  assert.equal(suites.length, 5);

  const proofs = await getPctProofs(NAPLES_FACILITY_ID);
  assert.equal(proofs.length, 3);
  assert.ok(proofs.every((p) => p.proof_status === 'VERIFIED'));

  const runs = await getPctRuns(NAPLES_FACILITY_ID);
  assert.ok(runs.length >= 2);
});

test('10. Variance injection blocks Managed Care QA sign-off until restored', async () => {
  const cases = await getPctCases(NAPLES_FACILITY_ID);
  const p0Case = cases.find((c) => c.severity === 'P0_CRITICAL');
  assert.ok(p0Case);

  const run = await executePayerContractSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'variance_probe@naplessurgery.com',
  });

  const failed = await injectContractVarianceTest(
    NAPLES_FACILITY_ID,
    p0Case.id,
    Number(p0Case.expected_allowed_usd) + 250
  );
  assert.equal(failed.case_status, 'FAIL');

  await assert.rejects(
    () =>
      approvePayerContractSignoff(NAPLES_FACILITY_ID, run.id, 'MANAGED_CARE_QA_VERIFIED', {
        actor_email: 'managed_care_qa@naplessurgery.com',
        actor_role: 'Managed Care QA',
        notes: 'Should be blocked by P0 failure',
      }),
    /ERR_PCT_BLOCKED_BY_FAILURE/
  );

  const restored = await injectContractVarianceTest(
    NAPLES_FACILITY_ID,
    p0Case.id,
    Number(p0Case.expected_allowed_usd)
  );
  assert.equal(restored.case_status, 'PASS');
});

test('11. Sequential Managed Care QA -> CFO sign-off FSM transitions & note enforcement', async () => {
  const run = await executePayerContractSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_candidate@naplessurgery.com',
  });

  await assert.rejects(
    () =>
      approvePayerContractSignoff(NAPLES_FACILITY_ID, run.id, 'CFO_APPROVED', {
        actor_email: 'cfo@naplessurgery.com',
        actor_role: 'CFO',
        notes: 'Skipping Managed Care QA verification',
      }),
    /ERR_PCT_INVALID_TRANSITION/
  );

  await assert.rejects(
    () =>
      approvePayerContractSignoff(NAPLES_FACILITY_ID, run.id, 'MANAGED_CARE_QA_VERIFIED', {
        actor_email: 'managed_care_qa@naplessurgery.com',
        actor_role: 'Managed Care QA',
        notes: '  ',
      }),
    /ERR_PCT_NOTE_REQUIRED/
  );

  const qaVerified = await approvePayerContractSignoff(
    NAPLES_FACILITY_ID,
    run.id,
    'MANAGED_CARE_QA_VERIFIED',
    {
      actor_email: 'managed_care_qa@naplessurgery.com',
      actor_role: 'Managed Care QA',
      notes: 'Verified Medicare %, Carve-Outs, and DOS effective-date precedence.',
    }
  );
  assert.equal(qaVerified.approval_stage, 'MANAGED_CARE_QA_VERIFIED');

  const cfoApproved = await approvePayerContractSignoff(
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

  const signoffs = await getPctSignoffs(NAPLES_FACILITY_ID, run.id);
  assert.equal(signoffs.length, 2);
});

test('12. Static SQL migration, service safety, and UI/CSS hygiene', () => {
  const upSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/153_payer_contract_test_cases.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/153_payer_contract_test_cases_down.sql'),
    'utf8'
  );
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?pct_configs/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /vw_pct_telemetry/);
  assert.match(downSql, /DROP TABLE IF EXISTS (?:public\.)?pct_configs/);

  const svcSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/services/payerContractTestCasesService.js'),
    'utf8'
  );
  assert.doesNotMatch(svcSrc, /from ['"]node:crypto['"]|from ['"]crypto['"]/);

  const cssSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/PayerContractTestCasesView.css'),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(cssSrc, /\[data-theme='dark'\] \.pct-select option/);
  assert.match(cssSrc, /minmax\(0, 1\.45fr\)/);
});

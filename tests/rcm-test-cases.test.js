import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_RCM_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_RCM_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeRcmProvenanceSeal,
  maskRcmSecret,
  evaluateClaimScrubAnd837,
  evaluateEra835CarcBalance,
  evaluateCashPostingAndSuspense,
  evaluateDenialAndAppealRecovery,
  evaluateArRollForward,
  getRcmConfig,
  updateRcmConfig,
  getRcmTelemetry,
  getRcmSuites,
  getRcmCases,
  getRcmProofs,
  getRcmRuns,
  getRcmSignoffs,
  executeRcmSuiteRun,
  injectRcmVarianceProbe,
  approveRcmSignoff,
} from '../src/services/rcmTestCasesService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Facility ID normalization & canonical constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_RCM_SUITES.length, 5);
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_RCM_SIGNOFF_TRANSITIONS.PENDING, ['RCM_QA_VERIFIED']);
});

test('2. Provenance seal format & secret masking', () => {
  const seal = computeRcmProvenanceSeal({ suite: 'SUITE_RCM_ERA_835_CARC', balanced: true });
  assert.match(seal, /^sha256_rcm_[0-9a-f]{53}$/);
  assert.equal(seal.length, 64);

  const masked = maskRcmSecret('rcm_secret_key_1850');
  assert.match(masked, /^rcm_sec_\*\*\*\*_1850$/);
});

test('3. 837 claim scrubbing & timely filing guard', () => {
  const clean = evaluateClaimScrubAnd837({
    billed_usd: 12450,
    line_items_sum_usd: 12450,
    has_npi: true,
    has_icd10: true,
    timely_filing_days: 14,
    payer_limit_days: 90,
  });
  assert.equal(clean.clean_claim, true);
  assert.equal(clean.status, 'READY_837');

  const dirty = evaluateClaimScrubAnd837({
    billed_usd: 8200,
    line_items_sum_usd: 8000,
    has_npi: false,
    timely_filing_days: 95,
    payer_limit_days: 90,
  });
  assert.equal(dirty.clean_claim, false);
  assert.equal(dirty.status, 'ERR_RCM_SCRUB_FAILED');
  assert.ok(dirty.errors.includes('LINE_SUM_MISMATCH'));
  assert.ok(dirty.errors.includes('TIMELY_FILING_EXPIRED'));
});

test('4. 835 ERA & CARC balancing identity', () => {
  const balanced = evaluateEra835CarcBalance({
    billed_usd: 12450,
    paid_usd: 4950,
    contractual_adj_usd: 6800,
    patient_resp_usd: 700,
    denial_adj_usd: 0,
  });
  assert.equal(balanced.accounted_usd, 12450);
  assert.equal(balanced.imbalance_usd, 0);
  assert.equal(balanced.is_balanced, true);

  const skewed = evaluateEra835CarcBalance({
    billed_usd: 12450,
    paid_usd: 4950,
    contractual_adj_usd: 6500,
    patient_resp_usd: 700,
  });
  assert.equal(skewed.is_balanced, false);
  assert.equal(skewed.imbalance_usd, 300);
});

test('5. Double-entry cash posting, refunds & suspense conservation', () => {
  const res = evaluateCashPostingAndSuspense({
    batch_deposit_usd: 15000,
    posted_claims_usd: 14250,
    refund_usd: 500,
    suspense_usd: 1250,
  });
  assert.equal(res.net_posted_usd, 15000);
  assert.equal(res.variance_usd, 0);
  assert.equal(res.is_balanced, true);
});

test('6. Denial & timely appeal recovery verifier', () => {
  const timely = evaluateDenialAndAppealRecovery({
    denial_code: 'CO-97',
    denied_usd: 4600,
    appeal_submitted_days: 22,
    appeal_limit_days: 60,
    recovered_usd: 4140,
  });
  assert.equal(timely.timely_appeal, true);
  assert.equal(timely.recovery_pct, 90);

  const expired = evaluateDenialAndAppealRecovery({
    denial_code: 'CO-29',
    denied_usd: 3100,
    appeal_submitted_days: 75,
    appeal_limit_days: 60,
    recovered_usd: 0,
  });
  assert.equal(expired.timely_appeal, false);
  assert.equal(expired.recovery_pct, 0);
});

test('7. AR roll-forward conservation verifier', () => {
  const res = evaluateArRollForward({
    beginning_ar_usd: 260000,
    new_charges_usd: 410000,
    cash_collections_usd: 165000,
    adjustments_usd: 231000,
    ending_ar_reported_usd: 274000,
  });
  assert.equal(res.computed_ending_ar_usd, 274000);
  assert.equal(res.drift_usd, 0);
  assert.equal(res.is_conserved, true);
});

test('8. Config retrieval and tolerance validation', async () => {
  const cfg = await getRcmConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.penny_tolerance_usd, 0.01);

  await assert.rejects(
    () => updateRcmConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: -1 }),
    /ERR_RCM_INVALID_CONFIG/
  );

  const updated = await updateRcmConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: 0.05 });
  assert.equal(updated.penny_tolerance_usd, 0.05);
  await updateRcmConfig(NAPLES_FACILITY_ID, { penny_tolerance_usd: 0.01 });
});

test('9. Suite execution, telemetry, proofs, and runs', async () => {
  const run = await executeRcmSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'rcm_automation@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');

  const tel = await getRcmTelemetry(NAPLES_FACILITY_ID);
  assert.equal(tel.cases_total, 10);
  assert.equal(tel.cases_failed, 0);

  const suites = await getRcmSuites(NAPLES_FACILITY_ID);
  assert.equal(suites.length, 5);

  const proofs = await getRcmProofs(NAPLES_FACILITY_ID);
  assert.equal(proofs.length, 3);
  assert.ok(proofs.every((p) => p.proof_status === 'BALANCED'));

  const runs = await getRcmRuns(NAPLES_FACILITY_ID);
  assert.ok(runs.length >= 2);
});

test('10. Variance probe blocks RCM QA sign-off until restored', async () => {
  const cases = await getRcmCases(NAPLES_FACILITY_ID);
  const p0Case = cases.find((c) => c.severity === 'P0_CRITICAL');
  assert.ok(p0Case);

  const run = await executeRcmSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'variance_probe@naplessurgery.com',
  });

  const failed = await injectRcmVarianceProbe(
    NAPLES_FACILITY_ID,
    p0Case.id,
    Number(p0Case.expected_amount_usd) + 350
  );
  assert.equal(failed.case_status, 'FAIL');

  await assert.rejects(
    () =>
      approveRcmSignoff(NAPLES_FACILITY_ID, run.id, 'RCM_QA_VERIFIED', {
        actor_email: 'rcm_qa@naplessurgery.com',
        actor_role: 'RCM QA Lead',
        notes: 'Should be blocked by P0 failure',
      }),
    /ERR_RCM_BLOCKED_BY_FAILURE/
  );

  const restored = await injectRcmVarianceProbe(
    NAPLES_FACILITY_ID,
    p0Case.id,
    Number(p0Case.expected_amount_usd)
  );
  assert.equal(restored.case_status, 'PASS');
});

test('11. Sequential RCM QA -> Rev Cycle VP sign-off FSM transitions & note enforcement', async () => {
  const run = await executeRcmSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_candidate@naplessurgery.com',
  });

  await assert.rejects(
    () =>
      approveRcmSignoff(NAPLES_FACILITY_ID, run.id, 'REV_CYCLE_VP_APPROVED', {
        actor_email: 'rev_cycle_vp@naplessurgery.com',
        actor_role: 'VP Revenue Cycle',
        notes: 'Skipping RCM QA verification',
      }),
    /ERR_RCM_INVALID_TRANSITION/
  );

  await assert.rejects(
    () =>
      approveRcmSignoff(NAPLES_FACILITY_ID, run.id, 'RCM_QA_VERIFIED', {
        actor_email: 'rcm_qa@naplessurgery.com',
        actor_role: 'RCM QA Lead',
        notes: '  ',
      }),
    /ERR_RCM_NOTE_REQUIRED/
  );

  const qaVerified = await approveRcmSignoff(NAPLES_FACILITY_ID, run.id, 'RCM_QA_VERIFIED', {
    actor_email: 'rcm_qa@naplessurgery.com',
    actor_role: 'RCM QA Lead',
    notes: '837, 835 CARC, cash posting, and AR roll-forward balanced cleanly.',
  });
  assert.equal(qaVerified.approval_stage, 'RCM_QA_VERIFIED');

  const vpApproved = await approveRcmSignoff(
    NAPLES_FACILITY_ID,
    run.id,
    'REV_CYCLE_VP_APPROVED',
    {
      actor_email: 'rev_cycle_vp@naplessurgery.com',
      actor_role: 'VP Revenue Cycle',
      notes: 'RCM release certified for production.',
    }
  );
  assert.equal(vpApproved.approval_stage, 'REV_CYCLE_VP_APPROVED');

  const signoffs = await getRcmSignoffs(NAPLES_FACILITY_ID, run.id);
  assert.equal(signoffs.length, 2);
});

test('12. Static SQL migration, service safety, and UI/CSS hygiene', () => {
  const upSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/155_rcm_test_cases.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/155_rcm_test_cases_down.sql'),
    'utf8'
  );
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?rcm_qa_configs/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /vw_rcm_qa_telemetry/);
  assert.match(downSql, /DROP TABLE IF EXISTS (?:public\.)?rcm_qa_configs/);

  const svcSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/services/rcmTestCasesService.js'),
    'utf8'
  );
  assert.doesNotMatch(svcSrc, /from ['"]node:crypto['"]|from ['"]crypto['"]/);

  const cssSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/RcmTestCasesView.css'),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(cssSrc, /\[data-theme='dark'\] \.rcm-select option/);
  assert.match(cssSrc, /minmax\(0, 1\.45fr\)/);
});

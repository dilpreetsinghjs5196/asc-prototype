import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_IMP_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_IMP_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeImpProvenanceSeal,
  maskImpSecret,
  evaluateCsvSchemaAndTypes,
  evaluateEntityFuzzyMatch,
  evaluateBatchIdempotency,
  evaluateErrorPathQuarantine,
  evaluatePartialBatchRollback,
  getImpConfig,
  updateImpConfig,
  getImpTelemetry,
  getImpSuites,
  getImpCases,
  getImpProofs,
  getImpRuns,
  getImpSignoffs,
  executeImpSuiteRun,
  injectImpErrorProbe,
  approveImpSignoff,
} from '../src/services/importTestCasesService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Facility ID normalization & canonical constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_IMP_SUITES.length, 5);
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_IMP_SIGNOFF_TRANSITIONS.PENDING, ['DATA_QA_VERIFIED']);
});

test('2. Provenance seal format & secret masking', () => {
  const seal = computeImpProvenanceSeal({ suite: 'SUITE_IMP_SCHEMA_VALIDATION', valid: true });
  assert.match(seal, /^sha256_imp_[0-9a-f]{53}$/);
  assert.equal(seal.length, 64);

  const masked = maskImpSecret('imp_secret_key_1860');
  assert.match(masked, /^imp_sec_\*\*\*\*_1860$/);
});

test('3. CSV schema & data-type validation', () => {
  const valid = evaluateCsvSchemaAndTypes({
    headers: ['mrn', 'dos', 'cpt_code', 'charge_usd'],
    rows: [{ mrn: 'MRN-1001', dos: '2026-11-10', cpt_code: '29881', charge_usd: 4200 }],
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.outcome, 'SCHEMA_VALID');

  const missingCol = evaluateCsvSchemaAndTypes({
    headers: ['mrn', 'dos'],
    rows: [],
  });
  assert.equal(missingCol.valid, false);
  assert.equal(missingCol.outcome, 'ERR_IMP_MISSING_COLUMNS');
});

test('4. Entity matching (MRN exact + normalized name)', () => {
  const mrnHit = evaluateEntityFuzzyMatch({
    incoming_mrn: 'MRN-1001',
    incoming_name: 'Different Name',
    existing_patients: [{ id: 'pat-1', mrn: 'MRN-1001', name: 'Patient Alpha' }],
  });
  assert.equal(mrnHit.matched, true);
  assert.equal(mrnHit.match_method, 'MRN_EXACT');
  assert.equal(mrnHit.confidence, 1.0);

  const newEntity = evaluateEntityFuzzyMatch({
    incoming_mrn: 'MRN-9999',
    incoming_name: 'New Patient',
    existing_patients: [{ id: 'pat-1', mrn: 'MRN-1001', name: 'Patient Alpha' }],
  });
  assert.equal(newEntity.matched, false);
  assert.equal(newEntity.disposition, 'NEW_ENTITY');
});

test('5. SHA-256 batch idempotency & duplicate replay guard', () => {
  const fresh = evaluateBatchIdempotency({
    file_sha256: 'hash_new',
    existing_hashes: ['hash_old'],
  });
  assert.equal(fresh.accepted, true);
  assert.equal(fresh.outcome, 'NEW_BATCH');

  const dup = evaluateBatchIdempotency({
    file_sha256: 'hash_old',
    existing_hashes: ['hash_old'],
  });
  assert.equal(dup.accepted, false);
  assert.equal(dup.outcome, 'ERR_IMP_DUPLICATE_BATCH');
});

test('6. Error-path quarantine & row conservation', () => {
  const ok = evaluateErrorPathQuarantine({
    total_rows: 100,
    committed_rows: 97,
    quarantined_rows: 3,
    max_error_pct: 5.0,
  });
  assert.equal(ok.conserved, true);
  assert.equal(ok.within_threshold, true);
  assert.equal(ok.outcome, 'QUARANTINE_CONSERVED');

  const exceeded = evaluateErrorPathQuarantine({
    total_rows: 100,
    committed_rows: 88,
    quarantined_rows: 12,
    max_error_pct: 5.0,
  });
  assert.equal(exceeded.within_threshold, false);
  assert.equal(exceeded.outcome, 'ERR_IMP_THRESHOLD_EXCEEDED');
});

test('7. Atomic rollback & zero partial commit leak guard', () => {
  const cleanRollback = evaluatePartialBatchRollback({
    batch_atomic: true,
    error_count: 4,
    committed_rows: 0,
  });
  assert.equal(cleanRollback.safe, true);
  assert.equal(cleanRollback.outcome, 'ROLLED_BACK_CLEAN');

  const leak = evaluatePartialBatchRollback({
    batch_atomic: true,
    error_count: 4,
    committed_rows: 12,
  });
  assert.equal(leak.safe, false);
  assert.equal(leak.outcome, 'ERR_IMP_PARTIAL_COMMIT_LEAK');
});

test('8. Config retrieval & max_row_error_pct validation', async () => {
  const cfg = await getImpConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.max_row_error_pct, 5.0);

  await assert.rejects(
    () => updateImpConfig(NAPLES_FACILITY_ID, { max_row_error_pct: 80 }),
    /ERR_IMP_INVALID_CONFIG/
  );

  const updated = await updateImpConfig(NAPLES_FACILITY_ID, { max_row_error_pct: 7.5 });
  assert.equal(updated.max_row_error_pct, 7.5);
  await updateImpConfig(NAPLES_FACILITY_ID, { max_row_error_pct: 5.0 });
});

test('9. Suite execution, telemetry, proofs & runs', async () => {
  const run = await executeImpSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'data_automation@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');

  const tel = await getImpTelemetry(NAPLES_FACILITY_ID);
  assert.equal(tel.cases_total, 10);
  assert.equal(tel.cases_failed, 0);

  const suites = await getImpSuites(NAPLES_FACILITY_ID);
  assert.equal(suites.length, 5);

  const proofs = await getImpProofs(NAPLES_FACILITY_ID);
  assert.equal(proofs.length, 2);
  assert.ok(proofs.every((p) => p.proof_status === 'CONSERVED'));

  const runs = await getImpRuns(NAPLES_FACILITY_ID);
  assert.ok(runs.length >= 2);
});

test('10. Error probe blocks Data QA sign-off until restored', async () => {
  const cases = await getImpCases(NAPLES_FACILITY_ID);
  const p0Case = cases.find((c) => c.severity === 'P0_CRITICAL');
  assert.ok(p0Case);

  const run = await executeImpSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'error_probe@naplessurgery.com',
  });

  const failed = await injectImpErrorProbe(
    NAPLES_FACILITY_ID,
    p0Case.id,
    'ERR_IMP_SIMULATED_FAILURE'
  );
  assert.equal(failed.case_status, 'FAIL');

  await assert.rejects(
    () =>
      approveImpSignoff(NAPLES_FACILITY_ID, run.id, 'DATA_QA_VERIFIED', {
        actor_email: 'data_qa@naplessurgery.com',
        actor_role: 'Data QA Lead',
        notes: 'Should be blocked by P0 failure',
      }),
    /ERR_IMP_BLOCKED_BY_FAILURE/
  );

  const restored = await injectImpErrorProbe(
    NAPLES_FACILITY_ID,
    p0Case.id,
    p0Case.expected_outcome
  );
  assert.equal(restored.case_status, 'PASS');
});

test('11. Sequential Data QA -> Data Eng sign-off FSM transitions & note enforcement', async () => {
  const run = await executeImpSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_candidate@naplessurgery.com',
  });

  await assert.rejects(
    () =>
      approveImpSignoff(NAPLES_FACILITY_ID, run.id, 'DATA_ENG_APPROVED', {
        actor_email: 'data_eng@naplessurgery.com',
        actor_role: 'Data Engineering Lead',
        notes: 'Skipping Data QA verification',
      }),
    /ERR_IMP_INVALID_TRANSITION/
  );

  await assert.rejects(
    () =>
      approveImpSignoff(NAPLES_FACILITY_ID, run.id, 'DATA_QA_VERIFIED', {
        actor_email: 'data_qa@naplessurgery.com',
        actor_role: 'Data QA Lead',
        notes: '  ',
      }),
    /ERR_IMP_NOTE_REQUIRED/
  );

  const qaVerified = await approveImpSignoff(NAPLES_FACILITY_ID, run.id, 'DATA_QA_VERIFIED', {
    actor_email: 'data_qa@naplessurgery.com',
    actor_role: 'Data QA Lead',
    notes: 'Schema, entity match, idempotency, and atomic rollback verified.',
  });
  assert.equal(qaVerified.approval_stage, 'DATA_QA_VERIFIED');

  const engApproved = await approveImpSignoff(NAPLES_FACILITY_ID, run.id, 'DATA_ENG_APPROVED', {
    actor_email: 'data_eng@naplessurgery.com',
    actor_role: 'Data Engineering Lead',
    notes: 'Import pipeline certified for production.',
  });
  assert.equal(engApproved.approval_stage, 'DATA_ENG_APPROVED');

  const signoffs = await getImpSignoffs(NAPLES_FACILITY_ID, run.id);
  assert.equal(signoffs.length, 2);
});

test('12. Static SQL migration, service safety, and UI/CSS hygiene', () => {
  const upSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/156_import_test_cases.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/156_import_test_cases_down.sql'),
    'utf8'
  );
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?imp_qa_configs/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /vw_imp_qa_telemetry/);
  assert.match(downSql, /DROP TABLE IF EXISTS (?:public\.)?imp_qa_configs/);

  const svcSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/services/importTestCasesService.js'),
    'utf8'
  );
  assert.doesNotMatch(svcSrc, /from ['"]node:crypto['"]|from ['"]crypto['"]/);

  const cssSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/ImportTestCasesView.css'),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(cssSrc, /\[data-theme='dark'\] \.imp-select option/);
  assert.match(cssSrc, /minmax\(0, 1\.45fr\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_OPT_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_OPT_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeOptProvenanceSeal,
  maskOptSecret,
  evaluateRoomNoOverlapAndTurnover,
  evaluateSurgeonDoubleBooking,
  evaluateBlockCapacityAndOvertime,
  evaluateEquipmentAndAnesthesiaConstraint,
  evaluateObjectiveUpliftQuality,
  getOptConfig,
  updateOptConfig,
  getOptTelemetry,
  getOptSuites,
  getOptCases,
  getOptProofs,
  getOptRuns,
  getOptSignoffs,
  executeOptSuiteRun,
  injectOptConstraintProbe,
  approveOptSignoff,
} from '../src/services/schedulingOptimizerTestsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Facility ID normalization & canonical constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_OPT_SUITES.length, 5);
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_OPT_SIGNOFF_TRANSITIONS.PENDING, ['OR_QA_VERIFIED']);
});

test('2. Provenance seal format & secret masking', () => {
  const seal = computeOptProvenanceSeal({ suite: 'SUITE_OPT_ROOM_NO_OVERLAP', feasible: true });
  assert.match(seal, /^sha256_opt_[0-9a-f]{53}$/);
  assert.equal(seal.length, 64);

  const masked = maskOptSecret('opt_secret_key_1880');
  assert.match(masked, /^opt_sec_\*\*\*\*_1880$/);
});

test('3. OR room disjointness & turnover buffer check', () => {
  const ok = evaluateRoomNoOverlapAndTurnover({
    cases: [
      { case_id: 'C1', or_room: 'OR-1', start_min: 450, end_min: 540 },
      { case_id: 'C2', or_room: 'OR-1', start_min: 570, end_min: 660 },
    ],
    min_turnover_minutes: 25,
  });
  assert.equal(ok.feasible, true);
  assert.equal(ok.outcome, 'CONFLICT_FREE');

  const overlap = evaluateRoomNoOverlapAndTurnover({
    cases: [
      { case_id: 'C1', or_room: 'OR-1', start_min: 450, end_min: 540 },
      { case_id: 'C2', or_room: 'OR-1', start_min: 550, end_min: 640 },
    ],
    min_turnover_minutes: 25,
  });
  assert.equal(overlap.feasible, false);
  assert.equal(overlap.outcome, 'ERR_OPT_ROOM_OVERLAP');
});

test('4. Surgeon double-booking & concurrent OR guard', () => {
  const ok = evaluateSurgeonDoubleBooking({
    assignments: [
      { surgeon_id: 'DR-PRYSI', or_room: 'OR-1', start_min: 450, end_min: 540 },
      { surgeon_id: 'DR-PRYSI', or_room: 'OR-2', start_min: 570, end_min: 660 },
    ],
  });
  assert.equal(ok.feasible, true);
  assert.equal(ok.outcome, 'SURGEON_CONFLICT_FREE');

  const conflict = evaluateSurgeonDoubleBooking({
    assignments: [
      { surgeon_id: 'DR-PRYSI', or_room: 'OR-1', start_min: 450, end_min: 540 },
      { surgeon_id: 'DR-PRYSI', or_room: 'OR-2', start_min: 500, end_min: 590 },
    ],
  });
  assert.equal(conflict.feasible, false);
  assert.equal(conflict.outcome, 'ERR_OPT_SURGEON_DOUBLE_BOOKED');
});

test('5. Block capacity & overtime horizon check', () => {
  const within = evaluateBlockCapacityAndOvertime({
    block_end_min: 960,
    last_case_end_min: 975,
    max_overtime_minutes: 30,
  });
  assert.equal(within.within_limit, true);
  assert.equal(within.outcome, 'WITHIN_CAPACITY');

  const exceeded = evaluateBlockCapacityAndOvertime({
    block_end_min: 960,
    last_case_end_min: 1020,
    max_overtime_minutes: 30,
  });
  assert.equal(exceeded.within_limit, false);
  assert.equal(exceeded.outcome, 'ERR_OPT_OVERTIME_EXCEEDED');
});

test('6. Equipment tray & anesthesia staffing feasibility', () => {
  const ok = evaluateEquipmentAndAnesthesiaConstraint({
    required_equipment: ['C_ARM', 'ARTHROSCOPY_TOWER'],
    available_equipment: ['C_ARM', 'ARTHROSCOPY_TOWER'],
    anesthesia_slots_needed: 2,
    anesthesia_slots_available: 3,
  });
  assert.equal(ok.feasible, true);
  assert.equal(ok.outcome, 'RESOURCES_FEASIBLE');

  const shortage = evaluateEquipmentAndAnesthesiaConstraint({
    required_equipment: ['ROBOT_ORTHO'],
    available_equipment: ['C_ARM'],
    anesthesia_slots_needed: 2,
    anesthesia_slots_available: 2,
  });
  assert.equal(shortage.feasible, false);
  assert.equal(shortage.outcome, 'ERR_OPT_RESOURCE_SHORTAGE');
});

test('7. Objective quality & NOI uplift check', () => {
  const improved = evaluateObjectiveUpliftQuality({
    baseline_noi_usd: 42000,
    optimized_noi_usd: 48300,
    baseline_util_pct: 74.0,
    optimized_util_pct: 84.5,
    min_uplift_pct: 5.0,
  });
  assert.equal(improved.improved, true);
  assert.equal(improved.noi_uplift_pct, 15);
  assert.equal(improved.outcome, 'OBJECTIVE_IMPROVED');

  const regressed = evaluateObjectiveUpliftQuality({
    baseline_noi_usd: 42000,
    optimized_noi_usd: 40500,
    baseline_util_pct: 74.0,
    optimized_util_pct: 71.0,
    min_uplift_pct: 5.0,
  });
  assert.equal(regressed.improved, false);
  assert.equal(regressed.outcome, 'ERR_OPT_OBJECTIVE_REGRESSION');
});

test('8. Config retrieval & turnover/overtime validation', async () => {
  const cfg = await getOptConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.min_turnover_minutes, 25);

  await assert.rejects(
    () => updateOptConfig(NAPLES_FACILITY_ID, { min_turnover_minutes: -5 }),
    /ERR_OPT_INVALID_CONFIG/
  );

  const updated = await updateOptConfig(NAPLES_FACILITY_ID, { min_turnover_minutes: 30 });
  assert.equal(updated.min_turnover_minutes, 30);
  await updateOptConfig(NAPLES_FACILITY_ID, { min_turnover_minutes: 25 });
});

test('9. Suite execution, telemetry, proofs & runs', async () => {
  const run = await executeOptSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'or_automation@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');

  const tel = await getOptTelemetry(NAPLES_FACILITY_ID);
  assert.equal(tel.cases_total, 10);
  assert.equal(tel.cases_failed, 0);

  const suites = await getOptSuites(NAPLES_FACILITY_ID);
  assert.equal(suites.length, 5);

  const proofs = await getOptProofs(NAPLES_FACILITY_ID);
  assert.equal(proofs.length, 2);
  assert.ok(proofs.every((p) => p.proof_status === 'VERIFIED'));

  const runs = await getOptRuns(NAPLES_FACILITY_ID);
  assert.ok(runs.length >= 2);
});

test('10. Constraint probe blocks OR QA sign-off until restored', async () => {
  const cases = await getOptCases(NAPLES_FACILITY_ID);
  const p0Case = cases.find((c) => c.severity === 'P0_CRITICAL');
  assert.ok(p0Case);

  const run = await executeOptSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'constraint_probe@naplessurgery.com',
  });

  const failed = await injectOptConstraintProbe(
    NAPLES_FACILITY_ID,
    p0Case.id,
    'ERR_OPT_SIMULATED_VIOLATION'
  );
  assert.equal(failed.case_status, 'FAIL');

  await assert.rejects(
    () =>
      approveOptSignoff(NAPLES_FACILITY_ID, run.id, 'OR_QA_VERIFIED', {
        actor_email: 'or_qa@naplessurgery.com',
        actor_role: 'OR Operations QA',
        notes: 'Should be blocked by P0 constraint failure',
      }),
    /ERR_OPT_BLOCKED_BY_FAILURE/
  );

  const restored = await injectOptConstraintProbe(
    NAPLES_FACILITY_ID,
    p0Case.id,
    p0Case.expected_outcome
  );
  assert.equal(restored.case_status, 'PASS');
});

test('11. Sequential OR QA -> Medical Director sign-off FSM transitions & note enforcement', async () => {
  const run = await executeOptSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_candidate@naplessurgery.com',
  });

  await assert.rejects(
    () =>
      approveOptSignoff(NAPLES_FACILITY_ID, run.id, 'MEDICAL_DIR_APPROVED', {
        actor_email: 'medical_dir@naplessurgery.com',
        actor_role: 'Medical Director',
        notes: 'Skipping OR QA verification',
      }),
    /ERR_OPT_INVALID_TRANSITION/
  );

  await assert.rejects(
    () =>
      approveOptSignoff(NAPLES_FACILITY_ID, run.id, 'OR_QA_VERIFIED', {
        actor_email: 'or_qa@naplessurgery.com',
        actor_role: 'OR Operations QA',
        notes: '  ',
      }),
    /ERR_OPT_NOTE_REQUIRED/
  );

  const verified = await approveOptSignoff(NAPLES_FACILITY_ID, run.id, 'OR_QA_VERIFIED', {
    actor_email: 'or_qa@naplessurgery.com',
    actor_role: 'OR Operations QA',
    notes: 'All CP-SAT room, surgeon, turnover, and NOI uplift checks passed.',
  });
  assert.equal(verified.approval_stage, 'OR_QA_VERIFIED');

  const approved = await approveOptSignoff(
    NAPLES_FACILITY_ID,
    run.id,
    'MEDICAL_DIR_APPROVED',
    {
      actor_email: 'medical_dir@naplessurgery.com',
      actor_role: 'Medical Director',
      notes: 'Optimizer release certified for clinical scheduling.',
    }
  );
  assert.equal(approved.approval_stage, 'MEDICAL_DIR_APPROVED');

  const signoffs = await getOptSignoffs(NAPLES_FACILITY_ID, run.id);
  assert.equal(signoffs.length, 2);
});

test('12. Static SQL migration, service safety, and UI/CSS hygiene', () => {
  const upSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/158_scheduling_optimizer_tests.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/158_scheduling_optimizer_tests_down.sql'),
    'utf8'
  );
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?opt_qa_configs/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /vw_opt_qa_telemetry/);
  assert.match(downSql, /DROP TABLE IF EXISTS (?:public\.)?opt_qa_configs/);

  const svcSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/services/schedulingOptimizerTestsService.js'),
    'utf8'
  );
  assert.doesNotMatch(svcSrc, /from ['"]node:crypto['"]|from ['"]crypto['"]/);

  const cssSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/SchedulingOptimizerTestsView.css'),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(cssSrc, /\[data-theme='dark'\] \.opt-select option/);
  assert.match(cssSrc, /minmax\(0, 1\.45fr\)/);
});

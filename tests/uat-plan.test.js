import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_UAT_PERSONAS,
  CANONICAL_UAT_SEVERITIES,
  VALID_UAT_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeUatProvenanceSeal,
  maskUatSecret,
  evaluatePersonaCoverage,
  evaluateDefectGate,
  evaluateScenarioSignoffReadiness,
  evaluateRbacPersonaBoundary,
  evaluateExecutiveGoLiveReadiness,
  getUatConfig,
  updateUatConfig,
  getUatTelemetry,
  getUatPersonaTracks,
  getUatScenarios,
  getUatDefects,
  getUatRuns,
  getUatSignoffs,
  executeUatCycleRun,
  injectUatDefectProbe,
  approveUatSignoff,
} from '../src/services/uatPlanService.js';

test('IA.1 — Facility normalization & 7 canonical UAT personas', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000077'), '00000000-0000-0000-0000-000000000077');
  assert.equal(CANONICAL_UAT_PERSONAS.length, 7);
  assert.deepEqual(CANONICAL_UAT_PERSONAS, [
    'PERSONA_ADMIN',
    'PERSONA_SCHEDULER',
    'PERSONA_BILLING',
    'PERSONA_CODER',
    'PERSONA_FINANCE',
    'PERSONA_CLINICAL',
    'PERSONA_SURGEON',
  ]);
  assert.deepEqual(CANONICAL_UAT_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_UAT_SIGNOFF_TRANSITIONS.PENDING, ['UAT_LEAD_VERIFIED']);
  assert.deepEqual(VALID_UAT_SIGNOFF_TRANSITIONS.UAT_LEAD_VERIFIED, ['EXECUTIVE_GO_LIVE_APPROVED']);
  assert.deepEqual(VALID_UAT_SIGNOFF_TRANSITIONS.EXECUTIVE_GO_LIVE_APPROVED, []);
});

test('IA.2 — Deterministic UAT provenance seal & secret masking', () => {
  const sealA = computeUatProvenanceSeal({ scenario: 'UAT-ADM-01', status: 'PASS' });
  const sealB = computeUatProvenanceSeal({ scenario: 'UAT-ADM-01', status: 'PASS' });
  const sealC = computeUatProvenanceSeal({ scenario: 'UAT-ADM-01', status: 'FAIL' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_uat_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskUatSecret('uat_prod_token_9f4a'), /^uat_sec_\*\*\*\*_9f4a$/);
  assert.equal(maskUatSecret(''), 'uat_sec_****_unset');
});

test('IA.3 — evaluatePersonaCoverage requires all 7 personas passing', () => {
  const fullTracks = CANONICAL_UAT_PERSONAS.map((p) => ({
    persona_code: p,
    total_scenarios: 2,
    failed_scenarios: 0,
    blocked_scenarios: 0,
  }));
  const pass = evaluatePersonaCoverage({ persona_tracks: fullTracks, min_coverage_pct: 100 });
  assert.equal(pass.passed, true);
  assert.equal(pass.covered_personas, 7);
  assert.equal(pass.coverage_pct, 100);
  assert.equal(pass.outcome, 'COVERAGE_COMPLETE');

  const partial = evaluatePersonaCoverage({
    persona_tracks: fullTracks.slice(0, 6),
    min_coverage_pct: 100,
  });
  assert.equal(partial.passed, false);
  assert.equal(partial.outcome, 'ERR_UAT_INCOMPLETE_PERSONA_COVERAGE');
});

test('IA.4 — evaluateDefectGate blocks on open P0 or P1 defects', () => {
  const clear = evaluateDefectGate({
    defects: [{ defect_status: 'RESOLVED', severity: 'P0_CRITICAL' }],
    max_open_p0: 0,
    max_open_p1: 0,
  });
  assert.equal(clear.passed, true);
  assert.equal(clear.outcome, 'DEFECT_GATE_CLEAR');

  const blocked = evaluateDefectGate({
    defects: [{ defect_status: 'OPEN', severity: 'P1_HIGH' }],
    max_open_p0: 0,
    max_open_p1: 0,
  });
  assert.equal(blocked.passed, false);
  assert.equal(blocked.outcome, 'ERR_UAT_P0_P1_BLOCKER');
});

test('IA.5 — evaluateScenarioSignoffReadiness & evaluateRbacPersonaBoundary', () => {
  const ready = evaluateScenarioSignoffReadiness({
    scenarios: [{ scenario_status: 'PASS' }, { scenario_status: 'PASS' }],
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'UAT_SCENARIOS_READY');

  const failed = evaluateScenarioSignoffReadiness({
    scenarios: [{ scenario_status: 'PASS' }, { scenario_status: 'FAIL' }],
  });
  assert.equal(failed.ready, false);
  assert.equal(failed.outcome, 'ERR_UAT_SCENARIO_FAILURE');

  const allowed = evaluateRbacPersonaBoundary({
    persona_code: 'PERSONA_FINANCE',
    allowed_personas: ['PERSONA_ADMIN', 'PERSONA_FINANCE'],
  });
  assert.equal(allowed.authorized, true);
  assert.equal(allowed.outcome, 'RBAC_BOUNDARY_OK');

  const denied = evaluateRbacPersonaBoundary({
    persona_code: 'PERSONA_SURGEON',
    allowed_personas: ['PERSONA_ADMIN', 'PERSONA_BILLING'],
  });
  assert.equal(denied.authorized, false);
  assert.equal(denied.outcome, 'ERR_UAT_UNAUTHORIZED_PERSONA');
});

test('IA.6 — evaluateExecutiveGoLiveReadiness enforces all 3 gates', () => {
  const go = evaluateExecutiveGoLiveReadiness({
    coverage_ok: true,
    defect_gate_ok: true,
    all_personas_signed: true,
  });
  assert.equal(go.ready, true);
  assert.equal(go.outcome, 'GO_LIVE_READY');

  const noGo = evaluateExecutiveGoLiveReadiness({
    coverage_ok: true,
    defect_gate_ok: false,
    all_personas_signed: true,
  });
  assert.equal(noGo.ready, false);
  assert.equal(noGo.outcome, 'ERR_UAT_GO_LIVE_BLOCKED');
});

test('IA.7 — Config retrieval & validation rejects invalid coverage or negative defect caps', async () => {
  const cfg = await getUatConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.min_persona_coverage_pct, 100);

  await assert.rejects(
    () => updateUatConfig(NAPLES_FACILITY_ID, { min_persona_coverage_pct: 0 }),
    /ERR_UAT_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateUatConfig(NAPLES_FACILITY_ID, { max_open_p0_defects: -1 }),
    /ERR_UAT_INVALID_CONFIG/,
  );

  const updated = await updateUatConfig(NAPLES_FACILITY_ID, { max_open_p1_defects: 1 });
  assert.equal(updated.max_open_p1_defects, 1);
  await updateUatConfig(NAPLES_FACILITY_ID, { max_open_p1_defects: 0 });
});

test('IA.8 — executeUatCycleRun verifies 7 personas, 14 scenarios, and sealed PASS telemetry', async () => {
  const run = await executeUatCycleRun(NAPLES_FACILITY_ID, {
    executed_by: 'uat_lead@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.scenarios_executed, 14);
  assert.equal(run.scenarios_passed, 14);
  assert.equal(run.personas_covered, 7);
  assert.match(run.sha256_run_seal, /^sha256_uat_[0-9a-f]{53}$/);

  const telemetry = await getUatTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.personas_passing, 7);
  assert.equal(telemetry.personas_total, 7);
  assert.equal(telemetry.scenarios_passing, 14);
  assert.equal(telemetry.scenarios_total, 14);
  assert.equal(telemetry.gate_result, 'PASS');

  const tracks = await getUatPersonaTracks(NAPLES_FACILITY_ID);
  const scenarios = await getUatScenarios(NAPLES_FACILITY_ID);
  const defects = await getUatDefects(NAPLES_FACILITY_ID);
  const runs = await getUatRuns(NAPLES_FACILITY_ID);

  assert.equal(tracks.length, 7);
  assert.equal(scenarios.length, 14);
  assert.ok(defects.length >= 1);
  assert.ok(runs.length >= 1);
});

test('IA.9 — Persona & status filters return accurate scenario subsets', async () => {
  const billingScenarios = await getUatScenarios(NAPLES_FACILITY_ID, {
    persona_code: 'PERSONA_BILLING',
  });
  assert.equal(billingScenarios.length, 2);
  assert.ok(billingScenarios.every((s) => s.persona_code === 'PERSONA_BILLING'));

  const surgeonScenarios = await getUatScenarios(NAPLES_FACILITY_ID, {
    persona_code: 'PERSONA_SURGEON',
  });
  assert.equal(surgeonScenarios.length, 2);
});

test('IA.10 — injectUatDefectProbe creates open blocker, blocks signoff, and resolves cleanly', async () => {
  const probed = await injectUatDefectProbe(
    NAPLES_FACILITY_ID,
    'UAT-BIL-01',
    'FAIL',
    'Simulated 835 ERA variance flag mismatch during UAT.',
  );
  assert.equal(probed.scenario_status, 'FAIL');

  const runBlocked = await executeUatCycleRun(NAPLES_FACILITY_ID, {
    executed_by: 'uat_lead@naplessurgery.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveUatSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'UAT_LEAD_VERIFIED', {
      notes: 'Attempting UAT signoff with open P0/P1 defect',
    }),
    /ERR_UAT_BLOCKED_BY_DEFECT/,
  );

  const restored = await injectUatDefectProbe(NAPLES_FACILITY_ID, 'UAT-BIL-01', 'PASS');
  assert.equal(restored.scenario_status, 'PASS');
});

test('IA.11 — Sequential signoff FSM (PENDING -> UAT_LEAD_VERIFIED -> EXECUTIVE_GO_LIVE_APPROVED)', async () => {
  const cleanRun = await executeUatCycleRun(NAPLES_FACILITY_ID, {
    executed_by: 'uat_lead@naplessurgery.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveUatSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'EXECUTIVE_GO_LIVE_APPROVED', {
      notes: 'Skipping UAT Lead verification step',
    }),
    /ERR_UAT_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveUatSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'UAT_LEAD_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_UAT_NOTE_REQUIRED/,
  );

  const step1 = await approveUatSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'UAT_LEAD_VERIFIED', {
    actor_email: 'uat_lead@naplessurgery.com',
    notes: 'Verified all 7 persona tracks (14/14 scenarios) with zero open P0/P1 defects.',
  });
  assert.equal(step1.approval_stage, 'UAT_LEAD_VERIFIED');

  const step2 = await approveUatSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'EXECUTIVE_GO_LIVE_APPROVED', {
    actor_email: 'exec_sponsor@naplessurgery.com',
    notes: 'Executive Go-Live approved for production release.',
  });
  assert.equal(step2.approval_stage, 'EXECUTIVE_GO_LIVE_APPROVED');

  const signoffs = await getUatSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('IA.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/160_uat_plan.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/160_uat_plan_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/uatPlanService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/UatPlanView.css'), 'utf8');

  for (const tbl of [
    'uat_qa_configs',
    'uat_persona_tracks',
    'uat_scenarios',
    'uat_defect_logs',
    'uat_execution_runs',
    'uat_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_uat_qa_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.uat-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

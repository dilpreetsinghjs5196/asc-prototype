import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_ONB_MILESTONES,
  CANONICAL_RESPONSIBILITY_PARTIES,
  VALID_ONB_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeOnbProvenanceSeal,
  maskOnbSecret,
  evaluateMilestoneTimeline,
  evaluateResponsibilityReadiness,
  evaluateConnectorAndBaaGate,
  evaluateParallelRunReconciliation,
  evaluateGoLiveHandoffGate,
  getOnbConfig,
  updateOnbConfig,
  getOnbTelemetry,
  getOnbMilestones,
  getOnbTasks,
  getOnbBlockers,
  getOnbRuns,
  getOnbSignoffs,
  executeOnbReadinessRun,
  injectOnbBlockerProbe,
  approveOnbSignoff,
} from '../src/services/customerOnboardingService.js';

test('J0.1 — Facility normalization & 5 canonical onboarding milestones + 3 RACI parties', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000055'), '00000000-0000-0000-0000-000000000055');
  assert.equal(CANONICAL_ONB_MILESTONES.length, 5);
  assert.deepEqual(CANONICAL_RESPONSIBILITY_PARTIES, ['ASC_CUSTOMER', 'ASCANALYST_IMPL', 'SHARED']);
  assert.deepEqual(VALID_ONB_SIGNOFF_TRANSITIONS.PENDING, ['IMPL_LEAD_VERIFIED']);
  assert.deepEqual(VALID_ONB_SIGNOFF_TRANSITIONS.IMPL_LEAD_VERIFIED, ['CUSTOMER_GO_LIVE_ACCEPTED']);
  assert.deepEqual(VALID_ONB_SIGNOFF_TRANSITIONS.CUSTOMER_GO_LIVE_ACCEPTED, []);
});

test('J0.2 — Deterministic onboarding provenance seal & secret masking', () => {
  const sealA = computeOnbProvenanceSeal({ task_code: 'ONB-KCK-01', status: 'COMPLETE' });
  const sealB = computeOnbProvenanceSeal({ task_code: 'ONB-KCK-01', status: 'COMPLETE' });
  const sealC = computeOnbProvenanceSeal({ task_code: 'ONB-KCK-01', status: 'BLOCKED' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_onb_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskOnbSecret('onb_prod_kickoff_4d2b'), /^onb_sec_\*\*\*\*_4d2b$/);
  assert.equal(maskOnbSecret(''), 'onb_sec_****_unset');
});

test('J0.3 — evaluateMilestoneTimeline & evaluateResponsibilityReadiness', () => {
  const onTrack = evaluateMilestoneTimeline({
    current_day: 24,
    target_go_live_days: 30,
    completed_milestones: 4,
    total_milestones: 5,
  });
  assert.equal(onTrack.on_track, true);
  assert.equal(onTrack.outcome, 'ONBOARDING_ON_TRACK');

  const slipped = evaluateMilestoneTimeline({
    current_day: 35,
    target_go_live_days: 30,
    completed_milestones: 4,
    total_milestones: 5,
  });
  assert.equal(slipped.on_track, false);
  assert.equal(slipped.outcome, 'ERR_ONB_TIMELINE_SLIPPAGE');

  const partyOk = evaluateResponsibilityReadiness({
    party: 'ASC_CUSTOMER',
    tasks: [{ responsibility_party: 'ASC_CUSTOMER', task_status: 'COMPLETE' }],
  });
  assert.equal(partyOk.passed, true);
  assert.equal(partyOk.outcome, 'PARTY_TASKS_COMPLETE');

  const partyBlocked = evaluateResponsibilityReadiness({
    party: 'ASC_CUSTOMER',
    tasks: [{ responsibility_party: 'ASC_CUSTOMER', task_status: 'BLOCKED' }],
  });
  assert.equal(partyBlocked.passed, false);
  assert.equal(partyBlocked.outcome, 'ERR_ONB_PARTY_TASK_INCOMPLETE');
});

test('J0.4 — evaluateConnectorAndBaaGate enforces BAA + EHR + Clearinghouse', () => {
  const ok = evaluateConnectorAndBaaGate({
    baa_signed: true,
    ehr_connected: true,
    clearinghouse_connected: true,
  });
  assert.equal(ok.passed, true);
  assert.equal(ok.outcome, 'CONNECTORS_AND_BAA_READY');

  const missing = evaluateConnectorAndBaaGate({
    baa_signed: false,
    ehr_connected: true,
    clearinghouse_connected: true,
  });
  assert.equal(missing.passed, false);
  assert.equal(missing.outcome, 'ERR_ONB_PREREQUISITE_MISSING');
});

test('J0.5 — evaluateParallelRunReconciliation enforces <= $0.01 variance & UAT signoff', () => {
  const ok = evaluateParallelRunReconciliation({
    ledger_variance_usd: 0,
    max_variance_usd: 0.01,
    uat_signed: true,
  });
  assert.equal(ok.passed, true);
  assert.equal(ok.outcome, 'PARALLEL_RUN_RECONCILED');

  const variance = evaluateParallelRunReconciliation({
    ledger_variance_usd: 145.5,
    max_variance_usd: 0.01,
    uat_signed: true,
  });
  assert.equal(variance.passed, false);
  assert.equal(variance.outcome, 'ERR_ONB_RECONCILIATION_VARIANCE');
});

test('J0.6 — evaluateGoLiveHandoffGate enforces 0 blockers, 100% completion & signed BAA', () => {
  const ready = evaluateGoLiveHandoffGate({
    open_p0_blockers: 0,
    completion_pct: 100,
    baa_signed: true,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'CUSTOMER_GO_LIVE_READY');

  const blocked = evaluateGoLiveHandoffGate({
    open_p0_blockers: 1,
    completion_pct: 100,
    baa_signed: true,
  });
  assert.equal(blocked.ready, false);
  assert.equal(blocked.outcome, 'ERR_ONB_GO_LIVE_BLOCKED');
});

test('J0.7 — Config retrieval & validation rejects out-of-range target days or negative P0 cap', async () => {
  const cfg = await getOnbConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.target_go_live_days, 30);

  await assert.rejects(
    () => updateOnbConfig(NAPLES_FACILITY_ID, { target_go_live_days: 3 }),
    /ERR_ONB_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateOnbConfig(NAPLES_FACILITY_ID, { max_open_p0_blockers: -1 }),
    /ERR_ONB_INVALID_CONFIG/,
  );

  const updated = await updateOnbConfig(NAPLES_FACILITY_ID, { target_go_live_days: 45 });
  assert.equal(updated.target_go_live_days, 45);
  await updateOnbConfig(NAPLES_FACILITY_ID, { target_go_live_days: 30 });
});

test('J0.8 — executeOnbReadinessRun verifies 5 milestones, 10 tasks, and 100% PASS telemetry', async () => {
  const run = await executeOnbReadinessRun(NAPLES_FACILITY_ID, {
    executed_by: 'impl_lead@ascanalyst.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.tasks_evaluated, 10);
  assert.equal(run.tasks_completed, 10);
  assert.equal(run.completion_pct, 100);
  assert.match(run.sha256_run_seal, /^sha256_onb_[0-9a-f]{53}$/);

  const telemetry = await getOnbTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.milestones_complete, 5);
  assert.equal(telemetry.milestones_total, 5);
  assert.equal(telemetry.tasks_completed, 10);
  assert.equal(telemetry.tasks_total, 10);
  assert.equal(telemetry.gate_result, 'PASS');

  const milestones = await getOnbMilestones(NAPLES_FACILITY_ID);
  const tasks = await getOnbTasks(NAPLES_FACILITY_ID);
  const blockers = await getOnbBlockers(NAPLES_FACILITY_ID);
  const runs = await getOnbRuns(NAPLES_FACILITY_ID);

  assert.equal(milestones.length, 5);
  assert.equal(tasks.length, 10);
  assert.ok(blockers.length >= 1);
  assert.ok(runs.length >= 1);
});

test('J0.9 — Milestone & responsibility party filters return accurate task subsets', async () => {
  const customerTasks = await getOnbTasks(NAPLES_FACILITY_ID, {
    responsibility_party: 'ASC_CUSTOMER',
  });
  assert.equal(customerTasks.length, 3);
  assert.ok(customerTasks.every((t) => t.responsibility_party === 'ASC_CUSTOMER'));

  const connectorTasks = await getOnbTasks(NAPLES_FACILITY_ID, {
    milestone_code: 'MILESTONE_DATA_CONNECTORS',
  });
  assert.equal(connectorTasks.length, 2);
});

test('J0.10 — injectOnbBlockerProbe opens blocker, blocks customer go-live, and resolves cleanly', async () => {
  const probed = await injectOnbBlockerProbe(
    NAPLES_FACILITY_ID,
    'ONB-CON-01',
    'BLOCKED',
    'Simulated HST EHR SFTP credential delay during onboarding.',
  );
  assert.equal(probed.task_status, 'BLOCKED');

  const runBlocked = await executeOnbReadinessRun(NAPLES_FACILITY_ID, {
    executed_by: 'impl_lead@ascanalyst.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveOnbSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'IMPL_LEAD_VERIFIED', {
      notes: 'Attempting onboarding signoff with open P0 blocker',
    }),
    /ERR_ONB_BLOCKED_BY_INCOMPLETE_TASKS/,
  );

  const resolved = await injectOnbBlockerProbe(NAPLES_FACILITY_ID, 'ONB-CON-01', 'COMPLETE');
  assert.equal(resolved.task_status, 'COMPLETE');
});

test('J0.11 — Sequential signoff FSM (PENDING -> IMPL_LEAD_VERIFIED -> CUSTOMER_GO_LIVE_ACCEPTED)', async () => {
  const cleanRun = await executeOnbReadinessRun(NAPLES_FACILITY_ID, {
    executed_by: 'impl_lead@ascanalyst.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveOnbSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CUSTOMER_GO_LIVE_ACCEPTED', {
      notes: 'Skipping Implementation Lead verification step',
    }),
    /ERR_ONB_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveOnbSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'IMPL_LEAD_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_ONB_NOTE_REQUIRED/,
  );

  const step1 = await approveOnbSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'IMPL_LEAD_VERIFIED', {
    actor_email: 'impl_lead@ascanalyst.com',
    notes: 'Verified all 5 milestones and 10/10 onboarding tasks with $0.00 variance.',
  });
  assert.equal(step1.approval_stage, 'IMPL_LEAD_VERIFIED');

  const step2 = await approveOnbSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CUSTOMER_GO_LIVE_ACCEPTED', {
    actor_email: 'admin@naplessurgery.com',
    notes: 'Naples Surgery Center accepts production go-live and CSM handoff.',
  });
  assert.equal(step2.approval_stage, 'CUSTOMER_GO_LIVE_ACCEPTED');

  const signoffs = await getOnbSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('J0.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/163_customer_onboarding.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/163_customer_onboarding_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/customerOnboardingService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/CustomerOnboardingView.css'), 'utf8');

  for (const tbl of [
    'onb_configs',
    'onb_milestone_phases',
    'onb_checklist_tasks',
    'onb_blocker_logs',
    'onb_execution_runs',
    'onb_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_onb_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.onb-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

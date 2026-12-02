import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_CHM_DOMAINS,
  VALID_CHM_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeChmProvenanceSeal,
  maskChmSecret,
  evaluateChangeRiskAndApproval,
  evaluateCommunicationLeadTime,
  evaluateTrainingCompletionGate,
  evaluateReleaseNotesCompleteness,
  evaluateChangeReleaseReadiness,
  getChmConfig,
  updateChmConfig,
  getChmTelemetry,
  getChmDomains,
  getChmControls,
  getChmChangeRequests,
  executeChmAuditRun,
  injectChmChangeProbe,
  approveChmSignoff,
} from '../src/services/changeManagementService.js';

const ROOT = process.cwd();

test('J6.1 — Facility normalization & 5 canonical Change Management domains', () => {
  assert.equal(normalizeFacilityId('fac-naples-01'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: 'naples-surgery-center' }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_CHM_DOMAINS.length, 5);
  assert.deepEqual(VALID_CHM_SIGNOFF_TRANSITIONS.PENDING, ['CHANGE_MANAGER_APPROVED']);
  assert.deepEqual(VALID_CHM_SIGNOFF_TRANSITIONS.CHANGE_MANAGER_APPROVED, ['CAB_RELEASE_CERTIFIED']);
});

test('J6.2 — Deterministic Change Management provenance seal & secret masking', () => {
  const sealA = computeChmProvenanceSeal({ run: 'CHM-1', pass: true });
  const sealB = computeChmProvenanceSeal({ run: 'CHM-1', pass: true });
  assert.equal(sealA, sealB);
  assert.ok(sealA.startsWith('sha256_chm_'));
  assert.equal(maskChmSecret('raw_secret_token_8841'), 'chm_sec_****_8841');
  assert.equal(maskChmSecret(''), 'chm_sec_****_unset');
});

test('J6.3 — evaluateChangeRiskAndApproval & evaluateCommunicationLeadTime', () => {
  const missingRollback = evaluateChangeRiskAndApproval({
    risk_tier: 'HIGH',
    cab_approved: true,
    rollback_verified: false,
  });
  assert.equal(missingRollback.approved, false);
  assert.equal(missingRollback.outcome, 'ERR_CHM_ROLLBACK_MISSING');

  const unapprovedCab = evaluateChangeRiskAndApproval({
    risk_tier: 'CRITICAL',
    cab_approved: false,
    rollback_verified: true,
  });
  assert.equal(unapprovedCab.approved, false);
  assert.equal(unapprovedCab.outcome, 'ERR_CHM_CAB_UNAPPROVED');

  const shortNotice = evaluateCommunicationLeadTime({
    change_type: 'NORMAL',
    notice_hours: 12,
    min_notice_hours: 48,
  });
  assert.equal(shortNotice.compliant, false);
  assert.equal(shortNotice.outcome, 'ERR_CHM_INSUFFICIENT_NOTICE');

  const emergencyOk = evaluateCommunicationLeadTime({
    change_type: 'EMERGENCY',
    post_notice_within_1h: true,
  });
  assert.equal(emergencyOk.compliant, true);
  assert.equal(emergencyOk.outcome, 'EMERGENCY_NOTICE_COMPLIANT');
});

test('J6.4 — evaluateTrainingCompletionGate & evaluateReleaseNotesCompleteness', () => {
  const trainFail = evaluateTrainingCompletionGate({
    role_impacting: true,
    training_completion_pct: 82,
    min_training_pct: 95,
  });
  assert.equal(trainFail.compliant, false);
  assert.equal(trainFail.outcome, 'ERR_CHM_TRAINING_INCOMPLETE');

  const notesFail = evaluateReleaseNotesCompleteness({
    release_version: 'v2026.12.02',
    summary: '',
    rollback_link: 'docs/rollback.md',
  });
  assert.equal(notesFail.complete, false);
  assert.equal(notesFail.outcome, 'ERR_CHM_RELEASE_NOTES_INCOMPLETE');

  const notesPass = evaluateReleaseNotesCompleteness({
    release_version: 'v2026.12.02',
    summary: 'Operations suite J6 release',
    breaking_changes_disclosed: true,
    rollback_link: 'docs/phases/J6_CHANGE_MANAGEMENT.md',
  });
  assert.equal(notesPass.complete, true);
});

test('J6.5 — evaluateChangeReleaseReadiness enforces all gates together', () => {
  const ok = evaluateChangeReleaseReadiness({
    controls: [{ control_status: 'PASS' }],
    risk_tier: 'HIGH',
    cab_approved: true,
    rollback_verified: true,
    change_type: 'NORMAL',
    notice_hours: 48,
    min_notice_hours: 48,
    training_completion_pct: 98,
    min_training_pct: 95,
    release_version: 'v2026.12.02',
    summary: 'Full release',
    rollback_link: 'docs/rollback.md',
    pir_verified: true,
  });
  assert.equal(ok.ready, true);
  assert.equal(ok.outcome, 'CHANGE_RELEASE_READY');
});

test('J6.6 — Config retrieval & validation rejects invalid notice or training bounds', async () => {
  const fac = '00000000-0000-0000-0000-000000000601';
  const cfg = await getChmConfig(fac);
  assert.equal(cfg.min_notice_hours, 48);
  assert.equal(cfg.min_training_pct, 95);

  await assert.rejects(
    () => updateChmConfig(fac, { min_notice_hours: 0 }),
    /ERR_CHM_INVALID_CONFIG/
  );
  await assert.rejects(
    () => updateChmConfig(fac, { min_training_pct: 40 }),
    /ERR_CHM_INVALID_CONFIG/
  );
});

test('J6.7 — executeChmAuditRun verifies 5 domains, 10 controls & change requests', async () => {
  const fac = '00000000-0000-0000-0000-000000000602';
  const domains = await getChmDomains(fac);
  const controls = await getChmControls(fac);
  const reqs = await getChmChangeRequests(fac);
  assert.equal(domains.length, 5);
  assert.equal(controls.length, 10);
  assert.ok(reqs.length >= 3);

  const run = await executeChmAuditRun(fac, { executed_by: 'qa_lead@ascanalyst.com' });
  assert.equal(run.controls_checked, 10);
  assert.equal(run.controls_passed, 10);
  assert.equal(run.gate_result, 'PASS');
  assert.ok(run.provenance_seal.startsWith('sha256_chm_'));
});

test('J6.8 — Domain & status filters return accurate Change Management control subsets', async () => {
  const fac = '00000000-0000-0000-0000-000000000603';
  const commControls = await getChmControls(fac, { domain_code: 'CHM_COMMUNICATION_PLAN' });
  assert.equal(commControls.length, 2);
  assert.ok(commControls.every((c) => c.domain_code === 'CHM_COMMUNICATION_PLAN'));
});

test('J6.9 — injectChmChangeProbe simulates breach, blocks CAB release, and restores cleanly', async () => {
  const fac = '00000000-0000-0000-0000-000000000604';
  const breach = await injectChmChangeProbe(fac, 'CHM-COM-01', 'BREACH');
  assert.equal(breach.control_status, 'FAIL');
  assert.equal(breach.health_status, 'BLOCKED');

  await assert.rejects(
    () =>
      approveChmSignoff(fac, {
        stage_code: 'CHANGE_MANAGER_APPROVED',
        notes: 'Attempt signoff while breached',
      }),
    /ERR_CHM_GATE_BLOCKED/
  );

  const restored = await injectChmChangeProbe(fac, 'CHM-COM-01', 'RESTORE');
  assert.equal(restored.control_status, 'PASS');
  assert.equal(restored.health_status, 'GOVERNED');
});

test('J6.10 — Sequential signoff FSM (PENDING -> CHANGE_MANAGER_APPROVED -> CAB_RELEASE_CERTIFIED)', async () => {
  const fac = '00000000-0000-0000-0000-000000000605';
  await assert.rejects(
    () =>
      approveChmSignoff(fac, {
        stage_code: 'CAB_RELEASE_CERTIFIED',
        notes: 'Skip manager gate',
      }),
    /ERR_CHM_INVALID_SIGNOFF_TRANSITION/
  );

  const s1 = await approveChmSignoff(fac, {
    stage_code: 'CHANGE_MANAGER_APPROVED',
    notes: 'Change manager verified notice and training',
  });
  assert.equal(s1.status, 'APPROVED');

  const s2 = await approveChmSignoff(fac, {
    stage_code: 'CAB_RELEASE_CERTIFIED',
    notes: 'CAB chair certified release',
  });
  assert.equal(s2.status, 'APPROVED');
  const tel = await getChmTelemetry(fac);
  assert.equal(tel.current_signoff_stage, 'CAB_RELEASE_CERTIFIED');
});

test('J6.11 — Multi-tenant facility isolation keeps separate Change Management states per facility UUID', async () => {
  const facA = '00000000-0000-0000-0000-000000000606';
  const facB = '00000000-0000-0000-0000-000000000607';
  await injectChmChangeProbe(facA, 'CHM-TRN-02', 'BREACH');

  const telA = await getChmTelemetry(facA);
  const telB = await getChmTelemetry(facB);
  assert.equal(telA.overall_gate, 'FAIL');
  assert.equal(telB.overall_gate, 'PASS');
});

test('J6.12 — Static checks: SQL migration tables/RLS, browser-safe crypto & CSS hygiene', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/169_change_management.sql'),
    'utf8'
  );
  for (const tbl of [
    'chm_configs',
    'chm_domain_tracks',
    'chm_controls',
    'chm_change_requests',
    'chm_execution_runs',
    'chm_signoff_approvals',
  ]) {
    assert.ok(sql.includes(tbl), `Missing table ${tbl}`);
  }
  assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(sql.includes('app.current_facility_id'));

  const svc = fs.readFileSync(
    path.join(ROOT, 'src/services/changeManagementService.js'),
    'utf8'
  );
  assert.equal(svc.includes('node:crypto'), false);

  const css = fs.readFileSync(
    path.join(ROOT, 'src/components/ChangeManagementView.css'),
    'utf8'
  );
  assert.equal(/#7c3aed|#8b5cf6|#a855f7|purple/i.test(css), false);
});

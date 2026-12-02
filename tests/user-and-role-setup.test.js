import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_URS_DOMAINS,
  CANONICAL_URS_ROLES,
  VALID_URS_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeUrsProvenanceSeal,
  maskUrsSecret,
  evaluateUserInvitationPolicy,
  evaluateRoleLeastPrivilege,
  evaluateSegregationOfDuties,
  evaluateAccessReviewStaleness,
  evaluateIamCertificationReadiness,
  getUrsConfig,
  updateUrsConfig,
  getUrsTelemetry,
  getUrsDomains,
  getUrsAssignments,
  getUrsLogs,
  getUrsRuns,
  getUrsSignoffs,
  inviteUrsUser,
  executeUrsAccessReviewRun,
  injectUrsViolationProbe,
  approveUrsSignoff,
} from '../src/services/userAndRoleSetupService.js';

test('J3.1 — Facility normalization, 5 IAM domains & 10 canonical RBAC roles', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000022'), '00000000-0000-0000-0000-000000000022');
  assert.equal(CANONICAL_URS_DOMAINS.length, 5);
  assert.equal(CANONICAL_URS_ROLES.length, 10);
  assert.deepEqual(VALID_URS_SIGNOFF_TRANSITIONS.PENDING, ['IAM_ADMIN_REVIEWED']);
  assert.deepEqual(VALID_URS_SIGNOFF_TRANSITIONS.IAM_ADMIN_REVIEWED, ['CISO_ACCESS_CERTIFIED']);
  assert.deepEqual(VALID_URS_SIGNOFF_TRANSITIONS.CISO_ACCESS_CERTIFIED, []);
});

test('J3.2 — Deterministic IAM provenance seal & secret masking', () => {
  const sealA = computeUrsProvenanceSeal({ code: 'URS-IAM-01', status: 'CERTIFIED' });
  const sealB = computeUrsProvenanceSeal({ code: 'URS-IAM-01', status: 'CERTIFIED' });
  const sealC = computeUrsProvenanceSeal({ code: 'URS-IAM-01', status: 'FLAGGED' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_urs_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskUrsSecret('urs_prod_iam_5c2a'), /^urs_sec_\*\*\*\*_5c2a$/);
  assert.equal(maskUrsSecret(''), 'urs_sec_****_unset');
});

test('J3.3 — evaluateUserInvitationPolicy & evaluateRoleLeastPrivilege', () => {
  const invOk = evaluateUserInvitationPolicy({
    email: 'nurse@naplessurgery.com',
    role: 'clinical_director',
    invite_expiry_hours: 48,
    mfa_required: true,
  });
  assert.equal(invOk.passed, true);
  assert.equal(invOk.outcome, 'INVITE_POLICY_VALID');

  const invBad = evaluateUserInvitationPolicy({
    email: 'invalid-email',
    role: 'super_god',
    invite_expiry_hours: 48,
    mfa_required: true,
  });
  assert.equal(invBad.passed, false);
  assert.equal(invBad.outcome, 'ERR_URS_INVALID_INVITE');

  const lpOk = evaluateRoleLeastPrivilege({ role: 'coder', facility_scoped: true, mfa_enabled: true });
  assert.equal(lpOk.passed, true);
  assert.equal(lpOk.outcome, 'LEAST_PRIVILEGE_OK');

  const lpBad = evaluateRoleLeastPrivilege({ role: 'coder', facility_scoped: true, mfa_enabled: false });
  assert.equal(lpBad.passed, false);
  assert.equal(lpBad.outcome, 'ERR_URS_PRIVILEGE_VIOLATION');
});

test('J3.4 — evaluateSegregationOfDuties detects Coder+Billing & Admin+CFO conflicts', () => {
  const clean = evaluateSegregationOfDuties({ roles_held: ['scheduler'] });
  assert.equal(clean.passed, true);
  assert.equal(clean.outcome, 'SOD_CLEAN');

  const conflict1 = evaluateSegregationOfDuties({ roles_held: ['coder', 'billing_specialist'] });
  assert.equal(conflict1.passed, false);
  assert.equal(conflict1.outcome, 'ERR_URS_SOD_CONFLICT');

  const conflict2 = evaluateSegregationOfDuties({ roles_held: ['facility_admin', 'finance_cfo'] });
  assert.equal(conflict2.passed, false);
  assert.equal(conflict2.outcome, 'ERR_URS_SOD_CONFLICT');
});

test('J3.5 — evaluateAccessReviewStaleness & evaluateIamCertificationReadiness', () => {
  const active = evaluateAccessReviewStaleness({
    last_login_days_ago: 5,
    stale_account_days: 30,
    review_status: 'CERTIFIED',
  });
  assert.equal(active.passed, true);
  assert.equal(active.outcome, 'ACCESS_ACTIVE_CERTIFIED');

  const stale = evaluateAccessReviewStaleness({
    last_login_days_ago: 45,
    stale_account_days: 30,
    review_status: 'CERTIFIED',
  });
  assert.equal(stale.passed, false);
  assert.equal(stale.outcome, 'ERR_URS_STALE_OR_UNREVIEWED');

  const ready = evaluateIamCertificationReadiness({
    flagged_users: 0,
    mfa_compliance_pct: 100,
    sod_conflicts: 0,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'IAM_CERTIFICATION_READY');
});

test('J3.6 — Config retrieval & validation rejects out-of-range invite expiry or cadence', async () => {
  const cfg = await getUrsConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.invite_expiry_hours, 48);

  await assert.rejects(
    () => updateUrsConfig(NAPLES_FACILITY_ID, { invite_expiry_hours: 0 }),
    /ERR_URS_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateUrsConfig(NAPLES_FACILITY_ID, { access_review_cadence_days: 10 }),
    /ERR_URS_INVALID_CONFIG/,
  );

  const updated = await updateUrsConfig(NAPLES_FACILITY_ID, { invite_expiry_hours: 72 });
  assert.equal(updated.invite_expiry_hours, 72);
  await updateUrsConfig(NAPLES_FACILITY_ID, { invite_expiry_hours: 48 });
});

test('J3.7 — executeUrsAccessReviewRun & inviteUrsUser maintain sealed audit log', async () => {
  const invited = await inviteUrsUser(NAPLES_FACILITY_ID, {
    user_email: 'new.scheduler@naplessurgery.com',
    assigned_role: 'scheduler',
    actor_email: 'admin@naplessurgery.com',
  });
  assert.equal(invited.invite_status, 'INVITED');
  assert.equal(invited.assigned_role, 'scheduler');

  const run = await executeUrsAccessReviewRun(NAPLES_FACILITY_ID, {
    executed_by: 'admin@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.users_reviewed, 11);
  assert.equal(run.users_certified, 11);
  assert.equal(run.mfa_compliance_pct, 100);
  assert.match(run.sha256_run_seal, /^sha256_urs_[0-9a-f]{53}$/);

  const telemetry = await getUrsTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.domains_compliant, 5);
  assert.equal(telemetry.users_certified, 11);
  assert.equal(telemetry.gate_result, 'PASS');

  const domains = await getUrsDomains(NAPLES_FACILITY_ID);
  const logs = await getUrsLogs(NAPLES_FACILITY_ID);
  const runs = await getUrsRuns(NAPLES_FACILITY_ID);
  assert.equal(domains.length, 5);
  assert.ok(logs.length >= 2);
  assert.ok(runs.length >= 1);
});

test('J3.8 — Role & status filters return accurate user assignment subsets', async () => {
  const schedulers = await getUrsAssignments(NAPLES_FACILITY_ID, { assigned_role: 'scheduler' });
  assert.ok(schedulers.length >= 2);
  assert.ok(schedulers.every((a) => a.assigned_role === 'scheduler'));
});

test('J3.9 — injectUrsViolationProbe flags MFA gap, blocks CISO certification, and recertifies cleanly', async () => {
  const flagged = await injectUrsViolationProbe(NAPLES_FACILITY_ID, 'URS-IAM-08', 'FLAGGED');
  assert.equal(flagged.review_status, 'FLAGGED');
  assert.equal(flagged.mfa_enabled, false);

  const runBlocked = await executeUrsAccessReviewRun(NAPLES_FACILITY_ID, {
    executed_by: 'admin@naplessurgery.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveUrsSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'IAM_ADMIN_REVIEWED', {
      notes: 'Attempting signoff while MFA violation is flagged',
    }),
    /ERR_URS_BLOCKED_BY_VIOLATION/,
  );

  const recertified = await injectUrsViolationProbe(NAPLES_FACILITY_ID, 'URS-IAM-08', 'CERTIFIED');
  assert.equal(recertified.review_status, 'CERTIFIED');
  assert.equal(recertified.mfa_enabled, true);
});

test('J3.10 — Sequential signoff FSM (PENDING -> IAM_ADMIN_REVIEWED -> CISO_ACCESS_CERTIFIED)', async () => {
  const cleanRun = await executeUrsAccessReviewRun(NAPLES_FACILITY_ID, {
    executed_by: 'admin@naplessurgery.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveUrsSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CISO_ACCESS_CERTIFIED', {
      notes: 'Skipping IAM Admin review step',
    }),
    /ERR_URS_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveUrsSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'IAM_ADMIN_REVIEWED', {
      notes: 'ok',
    }),
    /ERR_URS_NOTE_REQUIRED/,
  );

  const step1 = await approveUrsSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'IAM_ADMIN_REVIEWED', {
    actor_email: 'admin@naplessurgery.com',
    notes: 'Verified all facility user role assignments with 100% MFA.',
  });
  assert.equal(step1.approval_stage, 'IAM_ADMIN_REVIEWED');

  const step2 = await approveUrsSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CISO_ACCESS_CERTIFIED', {
    actor_email: 'ciso@naplessurgery.com',
    notes: 'CISO certified quarterly access review and SoD compliance.',
  });
  assert.equal(step2.approval_stage, 'CISO_ACCESS_CERTIFIED');

  const signoffs = await getUrsSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('J3.11 — Multi-tenant facility isolation keeps separate IAM states per facility UUID', async () => {
  const otherFacility = '00000000-0000-0000-0000-000000000077';
  await injectUrsViolationProbe(otherFacility, 'URS-IAM-01', 'FLAGGED');
  const otherTel = await getUrsTelemetry(otherFacility);
  assert.equal(otherTel.gate_result, 'FAIL_BLOCKED');

  const naplesTel = await getUrsTelemetry(NAPLES_FACILITY_ID);
  assert.equal(naplesTel.gate_result, 'PASS');
});

test('J3.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/166_user_and_role_setup.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/166_user_and_role_setup_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/userAndRoleSetupService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/UserRoleSetupView.css'), 'utf8');

  for (const tbl of [
    'urs_configs',
    'urs_domain_tracks',
    'urs_user_assignments',
    'urs_access_review_logs',
    'urs_review_runs',
    'urs_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_urs_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.urs-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

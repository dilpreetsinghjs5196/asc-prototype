import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_REL_DOMAINS,
  CANONICAL_REL_SEVERITIES,
  VALID_REL_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeRelProvenanceSeal,
  maskRelSecret,
  evaluateBuildLintTestGate,
  evaluateMigrationRollbackGate,
  evaluatePhase18SignoffMatrix,
  evaluateRollbackReadiness,
  evaluateReleaseGoLiveGate,
  getRelConfig,
  updateRelConfig,
  getRelTelemetry,
  getRelGateDomains,
  getRelChecklistItems,
  getRelBlockers,
  getRelRuns,
  getRelSignoffs,
  executeRelChecklistRun,
  injectRelBlockerProbe,
  approveRelSignoff,
} from '../src/services/releaseChecklistService.js';

test('IC.1 — Facility normalization & 5 canonical release gate domains', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000066'), '00000000-0000-0000-0000-000000000066');
  assert.equal(CANONICAL_REL_DOMAINS.length, 5);
  assert.deepEqual(CANONICAL_REL_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_REL_SIGNOFF_TRANSITIONS.PENDING, ['RELEASE_MANAGER_VERIFIED']);
  assert.deepEqual(VALID_REL_SIGNOFF_TRANSITIONS.RELEASE_MANAGER_VERIFIED, ['PRODUCTION_GO_LIVE_APPROVED']);
  assert.deepEqual(VALID_REL_SIGNOFF_TRANSITIONS.PRODUCTION_GO_LIVE_APPROVED, []);
});

test('IC.2 — Deterministic release provenance seal & secret masking', () => {
  const sealA = computeRelProvenanceSeal({ item_code: 'REL-BLD-01', status: 'PASS' });
  const sealB = computeRelProvenanceSeal({ item_code: 'REL-BLD-01', status: 'PASS' });
  const sealC = computeRelProvenanceSeal({ item_code: 'REL-BLD-01', status: 'FAIL' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_rel_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskRelSecret('rel_prod_deploy_8a1d'), /^rel_sec_\*\*\*\*_8a1d$/);
  assert.equal(maskRelSecret(''), 'rel_sec_****_unset');
});

test('IC.3 — evaluateBuildLintTestGate & evaluateMigrationRollbackGate', () => {
  const bldOk = evaluateBuildLintTestGate({
    build_ok: true,
    lint_errors: 0,
    test_pass_rate_pct: 100,
    min_pass_rate_pct: 100,
  });
  assert.equal(bldOk.passed, true);
  assert.equal(bldOk.outcome, 'BUILD_LINT_TESTS_OK');

  const bldFail = evaluateBuildLintTestGate({
    build_ok: true,
    lint_errors: 2,
    test_pass_rate_pct: 100,
    min_pass_rate_pct: 100,
  });
  assert.equal(bldFail.passed, false);
  assert.equal(bldFail.outcome, 'ERR_REL_BUILD_TEST_FAILED');

  const migOk = evaluateMigrationRollbackGate({
    up_migrations_count: 13,
    down_migrations_count: 13,
    rls_verified: true,
  });
  assert.equal(migOk.passed, true);
  assert.equal(migOk.outcome, 'MIGRATIONS_RLS_READY');

  const migFail = evaluateMigrationRollbackGate({
    up_migrations_count: 13,
    down_migrations_count: 12,
    rls_verified: true,
  });
  assert.equal(migFail.passed, false);
  assert.equal(migFail.outcome, 'ERR_REL_MIGRATION_OR_RLS_GAP');
});

test('IC.4 — evaluatePhase18SignoffMatrix detects missing upstream gates', () => {
  const required = ['I0', 'I2', 'I4', 'I9', 'IA', 'IB'];
  const ok = evaluatePhase18SignoffMatrix({ signed_phases: required, required_phases: required });
  assert.equal(ok.passed, true);
  assert.equal(ok.outcome, 'PHASE18_GATES_SIGNED');

  const missing = evaluatePhase18SignoffMatrix({
    signed_phases: ['I0', 'I2', 'I4', 'I9'],
    required_phases: required,
  });
  assert.equal(missing.passed, false);
  assert.deepEqual(missing.missing_phases, ['IA', 'IB']);
  assert.equal(missing.outcome, 'ERR_REL_UPSTREAM_GATE_MISSING');
});

test('IC.5 — evaluateRollbackReadiness enforces rollback window & runbook verification', () => {
  const ok = evaluateRollbackReadiness({
    rollback_window_min: 10,
    max_window_min: 15,
    runbook_verified: true,
  });
  assert.equal(ok.passed, true);
  assert.equal(ok.outcome, 'ROLLBACK_READY');

  const slow = evaluateRollbackReadiness({
    rollback_window_min: 25,
    max_window_min: 15,
    runbook_verified: true,
  });
  assert.equal(slow.passed, false);
  assert.equal(slow.outcome, 'ERR_REL_ROLLBACK_UNREADY');
});

test('IC.6 — evaluateReleaseGoLiveGate enforces zero P0/P1 & all gates signed', () => {
  const ready = evaluateReleaseGoLiveGate({
    open_p0: 0,
    open_p1: 0,
    all_items_pass: true,
    all_gates_signed: true,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'RELEASE_GO_LIVE_READY');

  const blocked = evaluateReleaseGoLiveGate({
    open_p0: 1,
    open_p1: 0,
    all_items_pass: true,
    all_gates_signed: true,
  });
  assert.equal(blocked.ready, false);
  assert.equal(blocked.outcome, 'ERR_REL_GO_LIVE_BLOCKED');
});

test('IC.7 — Config retrieval & validation rejects out-of-range rollback window or pass rate', async () => {
  const cfg = await getRelConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.rollback_window_minutes, 15);

  await assert.rejects(
    () => updateRelConfig(NAPLES_FACILITY_ID, { rollback_window_minutes: 2 }),
    /ERR_REL_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateRelConfig(NAPLES_FACILITY_ID, { min_test_pass_rate_pct: 105 }),
    /ERR_REL_INVALID_CONFIG/,
  );

  const updated = await updateRelConfig(NAPLES_FACILITY_ID, { rollback_window_minutes: 20 });
  assert.equal(updated.rollback_window_minutes, 20);
  await updateRelConfig(NAPLES_FACILITY_ID, { rollback_window_minutes: 15 });
});

test('IC.8 — executeRelChecklistRun verifies 5 domains, 10 items, and sealed PASS telemetry', async () => {
  const run = await executeRelChecklistRun(NAPLES_FACILITY_ID, {
    release_version: 'v1.18.0-rc2',
    executed_by: 'release_mgr@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.items_checked, 10);
  assert.equal(run.items_passed, 10);
  assert.equal(run.open_p0_p1_blockers, 0);
  assert.match(run.sha256_run_seal, /^sha256_rel_[0-9a-f]{53}$/);

  const telemetry = await getRelTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.domains_passing, 5);
  assert.equal(telemetry.domains_total, 5);
  assert.equal(telemetry.items_passing, 10);
  assert.equal(telemetry.items_total, 10);
  assert.equal(telemetry.gate_result, 'PASS');

  const domains = await getRelGateDomains(NAPLES_FACILITY_ID);
  const items = await getRelChecklistItems(NAPLES_FACILITY_ID);
  const blockers = await getRelBlockers(NAPLES_FACILITY_ID);
  const runs = await getRelRuns(NAPLES_FACILITY_ID);

  assert.equal(domains.length, 5);
  assert.equal(items.length, 10);
  assert.ok(blockers.length >= 1);
  assert.ok(runs.length >= 1);
});

test('IC.9 — Domain & status filters return accurate checklist item subsets', async () => {
  const dbItems = await getRelChecklistItems(NAPLES_FACILITY_ID, {
    domain_code: 'GATE_DB_MIGRATIONS_RLS',
  });
  assert.equal(dbItems.length, 2);
  assert.ok(dbItems.every((i) => i.domain_code === 'GATE_DB_MIGRATIONS_RLS'));
});

test('IC.10 — injectRelBlockerProbe opens blocker, holds go-live signoff, and resolves cleanly', async () => {
  const probed = await injectRelBlockerProbe(
    NAPLES_FACILITY_ID,
    'REL-BLD-01',
    'FAIL',
    'Simulated ESLint regression during release gate audit.',
  );
  assert.equal(probed.item_status, 'FAIL');

  const runBlocked = await executeRelChecklistRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_mgr@naplessurgery.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveRelSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'RELEASE_MANAGER_VERIFIED', {
      notes: 'Attempting release signoff with open P0 blocker',
    }),
    /ERR_REL_BLOCKED_BY_GATE_FAILURE/,
  );

  const resolved = await injectRelBlockerProbe(NAPLES_FACILITY_ID, 'REL-BLD-01', 'PASS');
  assert.equal(resolved.item_status, 'PASS');
});

test('IC.11 — Sequential signoff FSM (PENDING -> RELEASE_MANAGER_VERIFIED -> PRODUCTION_GO_LIVE_APPROVED)', async () => {
  const cleanRun = await executeRelChecklistRun(NAPLES_FACILITY_ID, {
    release_version: 'v1.18.0-ga',
    executed_by: 'release_mgr@naplessurgery.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveRelSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'PRODUCTION_GO_LIVE_APPROVED', {
      notes: 'Skipping Release Manager verification step',
    }),
    /ERR_REL_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveRelSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'RELEASE_MANAGER_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_REL_NOTE_REQUIRED/,
  );

  const step1 = await approveRelSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'RELEASE_MANAGER_VERIFIED', {
    actor_email: 'release_mgr@naplessurgery.com',
    notes: 'Verified all 5 release domains and 10/10 checklist gates for v1.18.0-ga.',
  });
  assert.equal(step1.approval_stage, 'RELEASE_MANAGER_VERIFIED');

  const step2 = await approveRelSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'PRODUCTION_GO_LIVE_APPROVED', {
    actor_email: 'vp_eng@naplessurgery.com',
    notes: 'Production Go-Live approved for Naples Surgery Center.',
  });
  assert.equal(step2.approval_stage, 'PRODUCTION_GO_LIVE_APPROVED');

  const signoffs = await getRelSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('IC.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/162_release_checklist.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/162_release_checklist_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/releaseChecklistService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/ReleaseChecklistView.css'), 'utf8');

  for (const tbl of [
    'rel_qa_configs',
    'rel_gate_domains',
    'rel_checklist_items',
    'rel_blocker_logs',
    'rel_execution_runs',
    'rel_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_rel_qa_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.rel-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

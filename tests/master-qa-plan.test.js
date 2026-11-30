/**
 * ==============================================================================
 * Test Suite: master-qa-plan.test.js
 * Module 18: QA & Production Readiness (Phase I0)
 * Tests: Telemetry & Release Seal Verification, Facility Alias Resolution,
 *        Config Threshold Bounds Guard, Domain & Release Gate Evaluation Math,
 *        Domain Status & Defect Severity Filters, Execute Master QA Run,
 *        P1 Blocker Blocks Authorize Release + Fix Unblocks Release,
 *        Sequential Certification Transition & Note Guards, Environment Gates,
 *        Dual Facade Parity, Migration 148 UP/DOWN SQL,
 *        Zero Prohibited Color Tokens, Dark Dropdown + Anti-Clipping CSS & App.jsx.
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import service, {
  NAPLES_FACILITY_ID,
  normalizeFacilityId,
  computeMqaProvenanceSeal,
  maskMqaSecret,
  evaluateDomainStatus,
  evaluateReleaseGate,
  getMqaConfig,
  updateMqaConfig,
  getMqaTelemetry,
  getMqaDomains,
  getMqaReleaseBlockers,
  getMqaEnvironmentGates,
  executeMasterQaRun,
  logReleaseBlocker,
  resolveReleaseBlocker,
  authorizeProductionRelease
} from '../src/services/masterQaPlanService.js';

import * as facade from '../src/lib/masterQaPlanService.js';

describe('Phase I0: Master QA Strategy & Production Release Readiness', () => {

  test('1. Telemetry returns accurate Naples QA pass metrics, 11/11 domains passing, and sha256_mqa_ seal', async () => {
    const telemetry = await getMqaTelemetry(NAPLES_FACILITY_ID);
    assert.ok(telemetry);
    assert.equal(telemetry.facility_id, NAPLES_FACILITY_ID);
    assert.equal(telemetry.latest_run_code, 'MQA-RUN-2026-1130-01');
    assert.equal(telemetry.domains_total, 11);
    assert.equal(telemetry.domains_passing, 11);
    assert.equal(telemetry.open_blocker_count, 0);
    assert.equal(telemetry.release_readiness, 'GO_READY');
    assert.ok(telemetry.latest_sync_seal.startsWith('sha256_mqa_'));
    assert.equal(telemetry.latest_sync_seal.length, 64);
  });

  test('2. Facility UUID alias resolution normalizes strings and objects cleanly', () => {
    assert.equal(normalizeFacilityId('fac-naples-01'), NAPLES_FACILITY_ID);
    assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
    assert.equal(normalizeFacilityId({ id: 'fac-naples-01' }), NAPLES_FACILITY_ID);
    assert.equal(normalizeFacilityId({ uuid: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  });

  test('3. Config retrieval, masked secret, and invalid pass-rate/P95 SLA bounds guard', async () => {
    const cfg = await getMqaConfig('fac-naples-01');
    assert.ok(cfg.client_secret_encrypted.startsWith('mqa_sec_****_'));
    assert.equal(maskMqaSecret('raw_mqa_secret_1800'), 'mqa_sec_****_1800');

    await assert.rejects(
      () => updateMqaConfig(NAPLES_FACILITY_ID, { min_domain_pass_rate_pct: 30 }),
      /ERR_MQA_INVALID_CONFIG/
    );
    await assert.rejects(
      () => updateMqaConfig(NAPLES_FACILITY_ID, { max_api_p95_ms: 10 }),
      /ERR_MQA_INVALID_CONFIG/
    );
  });

  test('4. evaluateDomainStatus & evaluateReleaseGate enforce P0/P1 blocking, build failure, and 0-case pending guard', () => {
    const domPass = evaluateDomainStatus({ total_cases: 20, passed_cases: 20, failed_cases: 0 });
    assert.equal(domPass.gate_status, 'PASS');

    const domPending = evaluateDomainStatus({ total_cases: 0, passed_cases: 0 });
    assert.equal(domPending.gate_status, 'PENDING');

    const gateBlockedP1 = evaluateReleaseGate(
      { tests_passed: 300, tests_failed: 0, lint_errors: 0, build_passed: true },
      [{ severity: 'P1_HIGH', defect_status: 'OPEN' }]
    );
    assert.equal(gateBlockedP1.is_release_blocked, true);
    assert.equal(gateBlockedP1.release_readiness, 'BLOCKED_P0_P1');

    const gateBuildFail = evaluateReleaseGate(
      { tests_passed: 300, tests_failed: 0, lint_errors: 0, build_passed: false },
      []
    );
    assert.equal(gateBuildFail.release_readiness, 'BLOCKED_BUILD_FAIL');
  });

  test('5. Domain gate status and blocker severity filters return exact subset rows', async () => {
    const passing = await getMqaDomains(NAPLES_FACILITY_ID, { gate_status: 'PASS' });
    assert.equal(passing.length, 11);

    const p0Defects = await getMqaReleaseBlockers(NAPLES_FACILITY_ID, { severity: 'P0_CRITICAL' });
    assert.equal(p0Defects.length, 1);
    assert.equal(p0Defects[0].defect_code, 'BUG-1701');
  });

  test('6. executeMasterQaRun creates sealed CI/CD verification run snapshot', async () => {
    const run = await executeMasterQaRun(NAPLES_FACILITY_ID, {
      run_code: 'MQA-RUN-TEST-02',
      suites_executed: 33,
      tests_passed: 347,
      tests_failed: 0
    });
    assert.equal(run.run_code, 'MQA-RUN-TEST-02');
    assert.equal(run.tests_passed, 347);
    assert.equal(run.release_readiness, 'GO_READY');
    assert.ok(run.sha256_run_seal.startsWith('sha256_mqa_'));
  });

  test('7. Logging an open P1 blocker blocks production release; verifying fix restores GO_READY', async () => {
    const blk = await logReleaseBlocker(NAPLES_FACILITY_ID, {
      severity: 'P1_HIGH',
      qa_domain_code: 'FINANCIAL_RECON_I2',
      title: 'Sub-penny rounding discrepancy in H6 overhead allocation'
    });
    assert.equal(blk.blocks_release, true);

    const runsBefore = await service.getMqaTestRuns(NAPLES_FACILITY_ID);
    assert.equal(runsBefore[0].release_readiness, 'BLOCKED_P0_P1');

    await assert.rejects(
      () => authorizeProductionRelease(NAPLES_FACILITY_ID, runsBefore[0].id, 'ENG_LEAD_VERIFIED', { notes: 'Trying while blocked' }),
      /ERR_MQA_RELEASE_BLOCKED/
    );

    const resolved = await resolveReleaseBlocker(NAPLES_FACILITY_ID, blk.id, { defect_status: 'VERIFIED_FIXED' });
    assert.equal(resolved.blocks_release, false);

    const telAfter = await getMqaTelemetry(NAPLES_FACILITY_ID);
    assert.equal(telAfter.release_readiness, 'GO_READY');
  });

  test('8. authorizeProductionRelease enforces sequential stage order and >=5 char rationale notes', async () => {
    const freshRun = await executeMasterQaRun(NAPLES_FACILITY_ID, { run_code: 'MQA-RUN-CERT-03' });

    await assert.rejects(
      () => authorizeProductionRelease(NAPLES_FACILITY_ID, freshRun.id, 'PROD_RELEASE_AUTHORIZED', { notes: 'Skip stages' }),
      /ERR_MQA_INVALID_TRANSITION/
    );

    await assert.rejects(
      () => authorizeProductionRelease(NAPLES_FACILITY_ID, freshRun.id, 'QA_LEAD_VERIFIED', { notes: 'ok' }),
      /ERR_MQA_NOTE_REQUIRED/
    );

    const s1 = await authorizeProductionRelease(NAPLES_FACILITY_ID, freshRun.id, 'QA_LEAD_VERIFIED', { notes: 'QA verified 347 tests cleanly' });
    assert.equal(s1.certification_stage, 'QA_LEAD_VERIFIED');

    const s2 = await authorizeProductionRelease(NAPLES_FACILITY_ID, freshRun.id, 'ENG_LEAD_VERIFIED', { notes: 'Engineering approved production build' });
    assert.equal(s2.certification_stage, 'ENG_LEAD_VERIFIED');

    const s3 = await authorizeProductionRelease(NAPLES_FACILITY_ID, freshRun.id, 'PROD_RELEASE_AUTHORIZED', { notes: 'Authorized production deployment window' });
    assert.equal(s3.certification_stage, 'PROD_RELEASE_AUTHORIZED');
    assert.ok(s3.sha256_seal.startsWith('sha256_mqa_'));
  });

  test('9. Environment readiness gates return reconciled Dev/Staging/UAT/Prod records', async () => {
    const envs = await getMqaEnvironmentGates(NAPLES_FACILITY_ID);
    assert.equal(envs.length, 4);
    assert.ok(envs.some(e => e.env_code === 'STAGING_SUPABASE' && e.rls_enforced === true));
  });

  test('10. Dual facade parity between src/services and src/lib', () => {
    assert.equal(facade.NAPLES_FACILITY_ID, service.NAPLES_FACILITY_ID);
    assert.equal(typeof facade.evaluateReleaseGate, 'function');
    assert.equal(typeof facade.logReleaseBlocker, 'function');
    assert.equal(typeof facade.authorizeProductionRelease, 'function');
    assert.equal(computeMqaProvenanceSeal({ a: 1 }), facade.computeMqaProvenanceSeal({ a: 1 }));
  });

  test('11. Migration 148 UP/DOWN SQL files contain required 6 tables, view, RLS, and seeds', () => {
    const upSql = fs.readFileSync(path.resolve('supabase/migrations/148_master_qa_plan.sql'), 'utf8');
    const downSql = fs.readFileSync(path.resolve('supabase/migrations/148_master_qa_plan_down.sql'), 'utf8');

    [
      'mqa_configs',
      'mqa_qa_domains',
      'mqa_test_runs',
      'mqa_release_blockers',
      'mqa_environment_gates',
      'mqa_signoff_decisions',
      'vw_mqa_telemetry',
      'chk_mqa_thresholds'
    ].forEach(token => {
      assert.ok(upSql.includes(token), `Missing ${token} in 148_master_qa_plan.sql`);
    });
    assert.ok(upSql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(downSql.includes('DROP TABLE IF EXISTS public.mqa_configs CASCADE'));
  });

  test('12. Zero prohibited color tokens, dark dropdown + anti-clipping CSS, browser-safe crypto & App.jsx wiring', () => {
    const filesToInspect = [
      'src/services/masterQaPlanService.js',
      'src/components/MasterQaPlanView.jsx',
      'src/components/MasterQaPlanView.css'
    ];
    const forbidden = /\b(purple|violet|indigo|magenta|fuchsia)\b/i;

    filesToInspect.forEach(file => {
      const content = fs.readFileSync(path.resolve(file), 'utf8');
      assert.equal(forbidden.test(content), false, `Found forbidden color token in ${file}`);
      assert.equal(content.includes("from 'crypto'"), false, `Found unsafe Node crypto import in ${file}`);
    });

    const css = fs.readFileSync(path.resolve('src/components/MasterQaPlanView.css'), 'utf8');
    assert.ok(css.includes('[data-theme="dark"] .mqa-select option'));
    assert.ok(css.includes('minmax(0, 1.45fr)'));

    const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
    assert.ok(appJsx.includes('MasterQaPlanView'));
    assert.ok(appJsx.includes("activeTab === 'master_qa_plan'"));
  });
});

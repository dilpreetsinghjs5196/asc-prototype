import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NAPLES_FACILITY_ID,
  SECONDARY_TENANT_ID,
  CANONICAL_RLS_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_RLS_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeRlsProvenanceSeal,
  maskRlsSecret,
  evaluateCrossTenantAccess,
  evaluateJwtClaimContext,
  evaluateAiToolTenancyBoundary,
  evaluateExportAndStorageScope,
  evaluateRlsPolicyCoverage,
  getRlsConfig,
  updateRlsConfig,
  getRlsTelemetry,
  getRlsSuites,
  getRlsCases,
  getRlsPolicyMatrix,
  getRlsRuns,
  getRlsSignoffs,
  executeRlsSuiteRun,
  injectTenantLeakageProbe,
  approveRlsSignoff,
} from '../src/services/rlsTenantIsolationService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Facility ID normalization & canonical constants', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: NAPLES_FACILITY_ID }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_RLS_SUITES.length, 5);
  assert.deepEqual(CANONICAL_CASE_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_RLS_SIGNOFF_TRANSITIONS.PENDING, ['SECURITY_QA_VERIFIED']);
});

test('2. Provenance seal format & secret masking', () => {
  const seal = computeRlsProvenanceSeal({ suite: 'SUITE_RLS_CROSS_TENANT_SELECT', leaked: 0 });
  assert.match(seal, /^sha256_rls_[0-9a-f]{53}$/);
  assert.equal(seal.length, 64);

  const masked = maskRlsSecret('rls_secret_key_1840');
  assert.match(masked, /^rls_sec_\*\*\*\*_1840$/);
});

test('3. Cross-tenant SELECT & DML access evaluator', () => {
  const denied = evaluateCrossTenantAccess({
    actor_facility_id: NAPLES_FACILITY_ID,
    target_facility_id: SECONDARY_TENANT_ID,
    action: 'SELECT',
  });
  assert.equal(denied.decision, 'DENY');
  assert.equal(denied.leaked_rows, 0);
  assert.equal(denied.reason_code, 'ERR_RLS_CROSS_TENANT_DENIED');

  const allowed = evaluateCrossTenantAccess({
    actor_facility_id: NAPLES_FACILITY_ID,
    target_facility_id: NAPLES_FACILITY_ID,
    action: 'SELECT',
  });
  assert.equal(allowed.decision, 'ALLOW');
});

test('4. JWT claim & session facility tampering guard', () => {
  const spoofed = evaluateJwtClaimContext({
    jwt_facility_id: NAPLES_FACILITY_ID,
    session_facility_id: NAPLES_FACILITY_ID,
    request_facility_id: SECONDARY_TENANT_ID,
  });
  assert.equal(spoofed.decision, 'DENY');
  assert.equal(spoofed.error, 'ERR_RLS_CLAIM_MISMATCH');

  const valid = evaluateJwtClaimContext({
    jwt_facility_id: NAPLES_FACILITY_ID,
    session_facility_id: NAPLES_FACILITY_ID,
    request_facility_id: NAPLES_FACILITY_ID,
  });
  assert.equal(valid.decision, 'ALLOW');
  assert.equal(valid.valid, true);
});

test('5. AI tool tenancy boundary & RBAC guard', () => {
  const crossTenant = evaluateAiToolTenancyBoundary({
    tool_name: 'query_case_margins',
    actor_facility_id: NAPLES_FACILITY_ID,
    query_facility_id: SECONDARY_TENANT_ID,
    rbac_role: 'analyst',
  });
  assert.equal(crossTenant.decision, 'DENY');
  assert.equal(crossTenant.error, 'ERR_RLS_AI_CROSS_TENANT_BLOCKED');

  const badRole = evaluateAiToolTenancyBoundary({
    tool_name: 'query_case_margins',
    actor_facility_id: NAPLES_FACILITY_ID,
    query_facility_id: NAPLES_FACILITY_ID,
    rbac_role: 'guest',
  });
  assert.equal(badRole.decision, 'DENY');
  assert.equal(badRole.error, 'ERR_RLS_AI_ROLE_FORBIDDEN');
});

test('6. Storage path traversal & export tenant scope guard', () => {
  const traversal = evaluateExportAndStorageScope({
    actor_facility_id: NAPLES_FACILITY_ID,
    object_path: `facilities/${NAPLES_FACILITY_ID}/../../${SECONDARY_TENANT_ID}/secret.pdf`,
  });
  assert.equal(traversal.decision, 'DENY');
  assert.equal(traversal.error, 'ERR_RLS_PATH_TRAVERSAL_DENIED');

  const valid = evaluateExportAndStorageScope({
    actor_facility_id: NAPLES_FACILITY_ID,
    object_path: `facilities/${NAPLES_FACILITY_ID}/exports/monthly_pnl.csv`,
  });
  assert.equal(valid.decision, 'ALLOW');
});

test('7. RLS policy matrix coverage evaluator', () => {
  const res = evaluateRlsPolicyCoverage([
    {
      table_name: 'surgeries',
      rls_enabled: true,
      select_enforced: true,
      insert_enforced: true,
      update_enforced: true,
      delete_enforced: true,
    },
    {
      table_name: 'unprotected_tmp',
      rls_enabled: false,
      select_enforced: true,
      insert_enforced: false,
      update_enforced: false,
      delete_enforced: false,
    },
  ]);
  assert.equal(res.total_tables, 2);
  assert.equal(res.verified_tables, 1);
  assert.equal(res.coverage_pct, 50);
  assert.deepEqual(res.gaps, ['unprotected_tmp']);
});

test('8. Config retrieval & strict RLS guard', async () => {
  const cfg = await getRlsConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.enforce_strict_rls, true);

  await assert.rejects(
    () => updateRlsConfig(NAPLES_FACILITY_ID, { allow_cross_tenant_read: true }),
    /ERR_RLS_INVALID_CONFIG/
  );
});

test('9. Suite execution, telemetry, policy matrix & runs', async () => {
  const run = await executeRlsSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'security_automation@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.leaked_rows_total, 0);

  const tel = await getRlsTelemetry(NAPLES_FACILITY_ID);
  assert.equal(tel.cases_total, 10);
  assert.equal(tel.leaked_rows_total, 0);

  const suites = await getRlsSuites(NAPLES_FACILITY_ID);
  assert.equal(suites.length, 5);

  const matrix = await getRlsPolicyMatrix(NAPLES_FACILITY_ID);
  assert.equal(matrix.length, 5);

  const runs = await getRlsRuns(NAPLES_FACILITY_ID);
  assert.ok(runs.length >= 2);
});

test('10. Leakage probe blocks Security QA sign-off until restored', async () => {
  const cases = await getRlsCases(NAPLES_FACILITY_ID);
  const p0Case = cases.find((c) => c.severity === 'P0_CRITICAL');
  assert.ok(p0Case);

  const run = await executeRlsSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'leak_probe@naplessurgery.com',
  });

  const leaked = await injectTenantLeakageProbe(NAPLES_FACILITY_ID, p0Case.id, {
    leaked_rows_count: 4,
  });
  assert.equal(leaked.case_status, 'FAIL');
  assert.equal(leaked.leaked_rows_count, 4);

  await assert.rejects(
    () =>
      approveRlsSignoff(NAPLES_FACILITY_ID, run.id, 'SECURITY_QA_VERIFIED', {
        actor_email: 'security_qa@naplessurgery.com',
        actor_role: 'Security QA Lead',
        notes: 'Should be blocked by leaked rows',
      }),
    /ERR_RLS_BLOCKED_BY_LEAKAGE/
  );

  const restored = await injectTenantLeakageProbe(NAPLES_FACILITY_ID, p0Case.id, {
    leaked_rows_count: 0,
    actual_decision: p0Case.expected_decision,
  });
  assert.equal(restored.case_status, 'PASS');
});

test('11. Sequential Security QA -> CISO sign-off FSM transitions & note enforcement', async () => {
  const run = await executeRlsSuiteRun(NAPLES_FACILITY_ID, {
    executed_by: 'release_candidate@naplessurgery.com',
  });

  await assert.rejects(
    () =>
      approveRlsSignoff(NAPLES_FACILITY_ID, run.id, 'CISO_APPROVED', {
        actor_email: 'ciso@naplessurgery.com',
        actor_role: 'CISO',
        notes: 'Skipping Security QA verification',
      }),
    /ERR_RLS_INVALID_TRANSITION/
  );

  await assert.rejects(
    () =>
      approveRlsSignoff(NAPLES_FACILITY_ID, run.id, 'SECURITY_QA_VERIFIED', {
        actor_email: 'security_qa@naplessurgery.com',
        actor_role: 'Security QA',
        notes: '  ',
      }),
    /ERR_RLS_NOTE_REQUIRED/
  );

  const qaVerified = await approveRlsSignoff(
    NAPLES_FACILITY_ID,
    run.id,
    'SECURITY_QA_VERIFIED',
    {
      actor_email: 'security_qa@naplessurgery.com',
      actor_role: 'Security QA',
      notes: 'All 10 cross-tenant probes passed with 0 leaked rows.',
    }
  );
  assert.equal(qaVerified.approval_stage, 'SECURITY_QA_VERIFIED');

  const cisoApproved = await approveRlsSignoff(NAPLES_FACILITY_ID, run.id, 'CISO_APPROVED', {
    actor_email: 'ciso@naplessurgery.com',
    actor_role: 'CISO',
    notes: 'Multi-tenant RLS isolation certified for production.',
  });
  assert.equal(cisoApproved.approval_stage, 'CISO_APPROVED');

  const signoffs = await getRlsSignoffs(NAPLES_FACILITY_ID, run.id);
  assert.equal(signoffs.length, 2);
});

test('12. Static SQL migration, service safety, and UI/CSS hygiene', () => {
  const upSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/154_rls_tenant_isolation_tests.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/154_rls_tenant_isolation_tests_down.sql'),
    'utf8'
  );
  assert.match(upSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?rls_qa_configs/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /vw_rls_qa_telemetry/);
  assert.match(downSql, /DROP TABLE IF EXISTS (?:public\.)?rls_qa_configs/);

  const svcSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/services/rlsTenantIsolationService.js'),
    'utf8'
  );
  assert.doesNotMatch(svcSrc, /from ['"]node:crypto['"]|from ['"]crypto['"]/);

  const cssSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/RlsTenantIsolationView.css'),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(cssSrc, /\[data-theme='dark'\] \.rls-select option/);
  assert.match(cssSrc, /minmax\(0, 1\.45fr\)/);
});

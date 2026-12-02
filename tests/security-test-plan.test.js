import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_SEC_SUITES,
  CANONICAL_SEC_SEVERITIES,
  VALID_SEC_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeSecProvenanceSeal,
  maskSecSecret,
  evaluateSastSecretScan,
  evaluateDastOwaspProbe,
  evaluateDependencyCveAudit,
  evaluatePentestExploitGate,
  evaluateRemediationSla,
  getSecConfig,
  updateSecConfig,
  getSecTelemetry,
  getSecSuites,
  getSecCases,
  getSecFindings,
  getSecRuns,
  getSecSignoffs,
  executeSecScanRun,
  injectSecVulnerabilityProbe,
  approveSecSignoff,
} from '../src/services/securityTestPlanService.js';

test('IB.1 — Facility normalization & 5 canonical security suites', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000088'), '00000000-0000-0000-0000-000000000088');
  assert.equal(CANONICAL_SEC_SUITES.length, 5);
  assert.deepEqual(CANONICAL_SEC_SEVERITIES, ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM']);
  assert.deepEqual(VALID_SEC_SIGNOFF_TRANSITIONS.PENDING, ['SEC_ENGINEER_VERIFIED']);
  assert.deepEqual(VALID_SEC_SIGNOFF_TRANSITIONS.SEC_ENGINEER_VERIFIED, ['CISO_GO_LIVE_APPROVED']);
  assert.deepEqual(VALID_SEC_SIGNOFF_TRANSITIONS.CISO_GO_LIVE_APPROVED, []);
});

test('IB.2 — Deterministic security provenance seal & secret masking', () => {
  const sealA = computeSecProvenanceSeal({ case_code: 'SEC-SAST-01', status: 'PASS' });
  const sealB = computeSecProvenanceSeal({ case_code: 'SEC-SAST-01', status: 'PASS' });
  const sealC = computeSecProvenanceSeal({ case_code: 'SEC-SAST-01', status: 'FAIL' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_sec_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskSecSecret('sec_prod_scanner_7c3e'), /^sec_sec_\*\*\*\*_7c3e$/);
  assert.equal(maskSecSecret(''), 'sec_sec_****_unset');
});

test('IB.3 — evaluateSastSecretScan & evaluateDastOwaspProbe', () => {
  const sastOk = evaluateSastSecretScan({ critical_findings: 0, secret_leaks: 0 });
  assert.equal(sastOk.passed, true);
  assert.equal(sastOk.outcome, 'SAST_CLEAN');

  const sastFail = evaluateSastSecretScan({ critical_findings: 0, secret_leaks: 1 });
  assert.equal(sastFail.passed, false);
  assert.equal(sastFail.outcome, 'ERR_SEC_SAST_FINDING');

  const dastOk = evaluateDastOwaspProbe({ auth_bypass_count: 0, sqli_xss_count: 0, ssrf_count: 0 });
  assert.equal(dastOk.passed, true);
  assert.equal(dastOk.outcome, 'DAST_CLEAN');

  const dastFail = evaluateDastOwaspProbe({ auth_bypass_count: 1, sqli_xss_count: 0, ssrf_count: 0 });
  assert.equal(dastFail.passed, false);
  assert.equal(dastFail.outcome, 'ERR_SEC_DAST_EXPLOIT');
});

test('IB.4 — evaluateDependencyCveAudit enforces critical & high CVE caps', () => {
  const ok = evaluateDependencyCveAudit({ critical_cves: 0, high_cves: 0, max_critical: 0, max_high: 0 });
  assert.equal(ok.passed, true);
  assert.equal(ok.outcome, 'SCA_CLEAN');

  const blocked = evaluateDependencyCveAudit({ critical_cves: 1, high_cves: 0, max_critical: 0, max_high: 0 });
  assert.equal(blocked.passed, false);
  assert.equal(blocked.outcome, 'ERR_SEC_VULN_CVE_BLOCK');
});

test('IB.5 — evaluatePentestExploitGate rejects privilege escalation or tenant escape', () => {
  const pass = evaluatePentestExploitGate({ privilege_escalations: 0, tenant_escapes: 0 });
  assert.equal(pass.passed, true);
  assert.equal(pass.outcome, 'PENTEST_PASSED');

  const fail = evaluatePentestExploitGate({ privilege_escalations: 0, tenant_escapes: 1 });
  assert.equal(fail.passed, false);
  assert.equal(fail.outcome, 'ERR_SEC_PENTEST_EXPLOIT');
});

test('IB.6 — evaluateRemediationSla enforces 24h P0 and 72h P1 turnaround', () => {
  const p0Ok = evaluateRemediationSla({
    severity: 'P0_CRITICAL',
    hours_elapsed: 12,
    critical_sla_hours: 24,
    high_sla_hours: 72,
    remediated: true,
  });
  assert.equal(p0Ok.within_sla, true);
  assert.equal(p0Ok.outcome, 'REMEDIATION_WITHIN_SLA');

  const p0Breach = evaluateRemediationSla({
    severity: 'P0_CRITICAL',
    hours_elapsed: 30,
    critical_sla_hours: 24,
    high_sla_hours: 72,
    remediated: true,
  });
  assert.equal(p0Breach.within_sla, false);
  assert.equal(p0Breach.outcome, 'ERR_SEC_REMEDIATION_SLA_BREACH');
});

test('IB.7 — Config retrieval & validation rejects invalid SLA bounds', async () => {
  const cfg = await getSecConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.critical_remediation_sla_hours, 24);

  await assert.rejects(
    () => updateSecConfig(NAPLES_FACILITY_ID, { critical_remediation_sla_hours: 0 }),
    /ERR_SEC_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateSecConfig(NAPLES_FACILITY_ID, { critical_remediation_sla_hours: 48, high_remediation_sla_hours: 24 }),
    /ERR_SEC_INVALID_CONFIG/,
  );

  const updated = await updateSecConfig(NAPLES_FACILITY_ID, { high_remediation_sla_hours: 48 });
  assert.equal(updated.high_remediation_sla_hours, 48);
  await updateSecConfig(NAPLES_FACILITY_ID, { high_remediation_sla_hours: 72 });
});

test('IB.8 — executeSecScanRun verifies 5 suites, 10 controls, and sealed PASS telemetry', async () => {
  const run = await executeSecScanRun(NAPLES_FACILITY_ID, {
    executed_by: 'sec_eng@naplessurgery.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.cases_executed, 10);
  assert.equal(run.cases_passed, 10);
  assert.equal(run.open_critical_high, 0);
  assert.match(run.sha256_run_seal, /^sha256_sec_[0-9a-f]{53}$/);

  const telemetry = await getSecTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.suites_passing, 5);
  assert.equal(telemetry.suites_total, 5);
  assert.equal(telemetry.cases_passing, 10);
  assert.equal(telemetry.cases_total, 10);
  assert.equal(telemetry.gate_result, 'PASS');

  const suites = await getSecSuites(NAPLES_FACILITY_ID);
  const cases = await getSecCases(NAPLES_FACILITY_ID);
  const findings = await getSecFindings(NAPLES_FACILITY_ID);
  const runs = await getSecRuns(NAPLES_FACILITY_ID);

  assert.equal(suites.length, 5);
  assert.equal(cases.length, 10);
  assert.ok(findings.length >= 1);
  assert.ok(runs.length >= 1);
});

test('IB.9 — Suite & status filters return accurate security case subsets', async () => {
  const pentestCases = await getSecCases(NAPLES_FACILITY_ID, {
    suite_code: 'SUITE_SEC_PENTEST_EXPLOIT',
  });
  assert.equal(pentestCases.length, 2);
  assert.ok(pentestCases.every((c) => c.suite_code === 'SUITE_SEC_PENTEST_EXPLOIT'));
});

test('IB.10 — injectSecVulnerabilityProbe opens finding, blocks CISO signoff, and remediates cleanly', async () => {
  const probed = await injectSecVulnerabilityProbe(
    NAPLES_FACILITY_ID,
    'SEC-DAST-01',
    'FAIL',
    'Simulated BOLA / JWT tampering vulnerability during DAST scan.',
  );
  assert.equal(probed.case_status, 'FAIL');

  const runBlocked = await executeSecScanRun(NAPLES_FACILITY_ID, {
    executed_by: 'sec_eng@naplessurgery.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveSecSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'SEC_ENGINEER_VERIFIED', {
      notes: 'Attempting signoff while P0 vulnerability is open',
    }),
    /ERR_SEC_BLOCKED_BY_VULNERABILITY/,
  );

  const remediated = await injectSecVulnerabilityProbe(NAPLES_FACILITY_ID, 'SEC-DAST-01', 'PASS');
  assert.equal(remediated.case_status, 'PASS');
});

test('IB.11 — Sequential signoff FSM (PENDING -> SEC_ENGINEER_VERIFIED -> CISO_GO_LIVE_APPROVED)', async () => {
  const cleanRun = await executeSecScanRun(NAPLES_FACILITY_ID, {
    executed_by: 'sec_eng@naplessurgery.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveSecSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CISO_GO_LIVE_APPROVED', {
      notes: 'Skipping Security Engineer verification step',
    }),
    /ERR_SEC_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveSecSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'SEC_ENGINEER_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_SEC_NOTE_REQUIRED/,
  );

  const step1 = await approveSecSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'SEC_ENGINEER_VERIFIED', {
    actor_email: 'sec_eng@naplessurgery.com',
    notes: 'Verified SAST, DAST, SCA, Pentest & Remediation SLA suites with 0 open P0/P1.',
  });
  assert.equal(step1.approval_stage, 'SEC_ENGINEER_VERIFIED');

  const step2 = await approveSecSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CISO_GO_LIVE_APPROVED', {
    actor_email: 'ciso@naplessurgery.com',
    notes: 'CISO Go-Live security certification granted.',
  });
  assert.equal(step2.approval_stage, 'CISO_GO_LIVE_APPROVED');

  const signoffs = await getSecSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('IB.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/161_security_test_plan.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/161_security_test_plan_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/securityTestPlanService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/SecurityTestPlanView.css'), 'utf8');

  for (const tbl of [
    'sec_qa_configs',
    'sec_test_suites',
    'sec_test_cases',
    'sec_vulnerability_findings',
    'sec_execution_runs',
    'sec_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_sec_qa_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.sec-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

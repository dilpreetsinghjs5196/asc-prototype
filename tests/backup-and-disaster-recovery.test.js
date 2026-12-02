import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_BDR_DOMAINS,
  VALID_BDR_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeBdrProvenanceSeal,
  maskBdrSecret,
  evaluateRpoCompliance,
  evaluateRtoCompliance,
  evaluateBackupEncryptionAndChecksum,
  evaluateRestoreDrillRecency,
  evaluateDrFailoverReadiness,
  getBdrConfig,
  updateBdrConfig,
  getBdrTelemetry,
  getBdrDomains,
  getBdrControls,
  getBdrDrills,
  getBdrRuns,
  getBdrSignoffs,
  executeBdrAuditRun,
  injectBdrDrillProbe,
  approveBdrSignoff,
} from '../src/services/backupAndDisasterRecoveryService.js';

test('J5.1 — Facility normalization & 5 canonical BDR domains', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000009'), '00000000-0000-0000-0000-000000000009');
  assert.equal(CANONICAL_BDR_DOMAINS.length, 5);
  assert.deepEqual(VALID_BDR_SIGNOFF_TRANSITIONS.PENDING, ['SRE_DR_VERIFIED']);
  assert.deepEqual(VALID_BDR_SIGNOFF_TRANSITIONS.SRE_DR_VERIFIED, ['CISO_DR_CERTIFIED']);
  assert.deepEqual(VALID_BDR_SIGNOFF_TRANSITIONS.CISO_DR_CERTIFIED, []);
});

test('J5.2 — Deterministic BDR provenance seal & secret masking', () => {
  const sealA = computeBdrProvenanceSeal({ control_code: 'BDR-BAK-01', status: 'PASS' });
  const sealB = computeBdrProvenanceSeal({ control_code: 'BDR-BAK-01', status: 'PASS' });
  const sealC = computeBdrProvenanceSeal({ control_code: 'BDR-BAK-01', status: 'FAIL' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_bdr_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskBdrSecret('bdr_prod_kms_7f4c'), /^bdr_sec_\*\*\*\*_7f4c$/);
  assert.equal(maskBdrSecret(''), 'bdr_sec_****_unset');
});

test('J5.3 — evaluateRpoCompliance & evaluateRtoCompliance', () => {
  const rpoOk = evaluateRpoCompliance({ rpo_measured_min: 5, rpo_target_minutes: 15 });
  assert.equal(rpoOk.within_sla, true);
  assert.equal(rpoOk.outcome, 'RPO_WITHIN_SLA');

  const rpoBreach = evaluateRpoCompliance({ rpo_measured_min: 30, rpo_target_minutes: 15 });
  assert.equal(rpoBreach.within_sla, false);
  assert.equal(rpoBreach.outcome, 'ERR_BDR_RPO_BREACH');

  const rtoOk = evaluateRtoCompliance({ rto_measured_min: 28, rto_target_minutes: 60 });
  assert.equal(rtoOk.within_sla, true);
  assert.equal(rtoOk.outcome, 'RTO_WITHIN_SLA');

  const rtoBreach = evaluateRtoCompliance({ rto_measured_min: 95, rto_target_minutes: 60 });
  assert.equal(rtoBreach.within_sla, false);
  assert.equal(rtoBreach.outcome, 'ERR_BDR_RTO_BREACH');
});

test('J5.4 — evaluateBackupEncryptionAndChecksum & evaluateRestoreDrillRecency', () => {
  const intOk = evaluateBackupEncryptionAndChecksum({
    encrypted: true,
    checksum_verified: true,
    retention_days: 35,
    min_retention_days: 30,
  });
  assert.equal(intOk.passed, true);
  assert.equal(intOk.outcome, 'BACKUP_INTEGRITY_OK');

  const intBad = evaluateBackupEncryptionAndChecksum({
    encrypted: false,
    checksum_verified: true,
    retention_days: 35,
    min_retention_days: 30,
  });
  assert.equal(intBad.passed, false);
  assert.equal(intBad.outcome, 'ERR_BDR_BACKUP_INTEGRITY_FAIL');

  const drillOk = evaluateRestoreDrillRecency({ days_since_drill: 12, max_cadence_days: 90, drill_passed: true });
  assert.equal(drillOk.passed, true);
  assert.equal(drillOk.outcome, 'DR_DRILL_CURRENT');

  const drillOld = evaluateRestoreDrillRecency({ days_since_drill: 120, max_cadence_days: 90, drill_passed: true });
  assert.equal(drillOld.passed, false);
  assert.equal(drillOld.outcome, 'ERR_BDR_DRILL_OVERDUE_OR_FAILED');
});

test('J5.5 — evaluateDrFailoverReadiness enforces RPO, RTO, integrity & drill recency', () => {
  const ready = evaluateDrFailoverReadiness({ rpo_ok: true, rto_ok: true, integrity_ok: true, drill_ok: true });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'DR_FAILOVER_READY');

  const unready = evaluateDrFailoverReadiness({ rpo_ok: true, rto_ok: false, integrity_ok: true, drill_ok: true });
  assert.equal(unready.ready, false);
  assert.equal(unready.outcome, 'ERR_BDR_FAILOVER_UNREADY');
});

test('J5.6 — Config retrieval & validation rejects invalid RPO/RTO or retention bounds', async () => {
  const cfg = await getBdrConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.rpo_target_minutes, 15);
  assert.equal(cfg.rto_target_minutes, 60);

  await assert.rejects(
    () => updateBdrConfig(NAPLES_FACILITY_ID, { rpo_target_minutes: 0 }),
    /ERR_BDR_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateBdrConfig(NAPLES_FACILITY_ID, { rpo_target_minutes: 60, rto_target_minutes: 30 }),
    /ERR_BDR_INVALID_CONFIG/,
  );

  const updated = await updateBdrConfig(NAPLES_FACILITY_ID, { rto_target_minutes: 45 });
  assert.equal(updated.rto_target_minutes, 45);
  await updateBdrConfig(NAPLES_FACILITY_ID, { rto_target_minutes: 60 });
});

test('J5.7 — executeBdrAuditRun verifies 5 domains, 10 controls, and RPO/RTO telemetry', async () => {
  const run = await executeBdrAuditRun(NAPLES_FACILITY_ID, {
    executed_by: 'sre_lead@ascanalyst.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.controls_checked, 10);
  assert.equal(run.controls_passed, 10);
  assert.ok(run.max_rpo_min <= 15);
  assert.ok(run.max_rto_min <= 60);
  assert.match(run.sha256_run_seal, /^sha256_bdr_[0-9a-f]{53}$/);

  const telemetry = await getBdrTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.domains_passing, 5);
  assert.equal(telemetry.controls_passing, 10);
  assert.equal(telemetry.gate_result, 'PASS');

  const domains = await getBdrDomains(NAPLES_FACILITY_ID);
  const controls = await getBdrControls(NAPLES_FACILITY_ID);
  const drills = await getBdrDrills(NAPLES_FACILITY_ID);
  const runs = await getBdrRuns(NAPLES_FACILITY_ID);

  assert.equal(domains.length, 5);
  assert.equal(controls.length, 10);
  assert.ok(drills.length >= 1);
  assert.ok(runs.length >= 1);
});

test('J5.8 — Domain & status filters return accurate BDR control subsets', async () => {
  const slaControls = await getBdrControls(NAPLES_FACILITY_ID, { domain_code: 'BDR_RPO_RTO_SLA' });
  assert.equal(slaControls.length, 2);
  assert.ok(slaControls.every((c) => c.domain_code === 'BDR_RPO_RTO_SLA'));
});

test('J5.9 — injectBdrDrillProbe simulates RPO/RTO breach, blocks CISO DR cert, and restores cleanly', async () => {
  const breached = await injectBdrDrillProbe(NAPLES_FACILITY_ID, 'BDR-SLA-01', 'FAIL', 45, 110);
  assert.equal(breached.control_status, 'FAIL');
  assert.equal(breached.rpo_measured_min, 45);
  assert.equal(breached.rto_measured_min, 110);

  const runBlocked = await executeBdrAuditRun(NAPLES_FACILITY_ID, {
    executed_by: 'sre_lead@ascanalyst.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveBdrSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'SRE_DR_VERIFIED', {
      notes: 'Attempting DR signoff while RPO/RTO breach is active',
    }),
    /ERR_BDR_BLOCKED_BY_FAILURE/,
  );

  const restored = await injectBdrDrillProbe(NAPLES_FACILITY_ID, 'BDR-SLA-01', 'PASS', 5, 22);
  assert.equal(restored.control_status, 'PASS');
  assert.equal(restored.rpo_measured_min, 5);
});

test('J5.10 — Sequential signoff FSM (PENDING -> SRE_DR_VERIFIED -> CISO_DR_CERTIFIED)', async () => {
  const cleanRun = await executeBdrAuditRun(NAPLES_FACILITY_ID, {
    executed_by: 'sre_lead@ascanalyst.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveBdrSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CISO_DR_CERTIFIED', {
      notes: 'Skipping SRE DR verification step',
    }),
    /ERR_BDR_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveBdrSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'SRE_DR_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_BDR_NOTE_REQUIRED/,
  );

  const step1 = await approveBdrSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'SRE_DR_VERIFIED', {
    actor_email: 'sre_lead@ascanalyst.com',
    notes: 'Verified PITR backups, cross-region sync, RPO <= 15m and RTO <= 60m.',
  });
  assert.equal(step1.approval_stage, 'SRE_DR_VERIFIED');

  const step2 = await approveBdrSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'CISO_DR_CERTIFIED', {
    actor_email: 'ciso@ascanalyst.com',
    notes: 'CISO certified quarterly Disaster Recovery & KMS encryption compliance.',
  });
  assert.equal(step2.approval_stage, 'CISO_DR_CERTIFIED');

  const signoffs = await getBdrSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('J5.11 — Multi-tenant facility isolation keeps separate BDR states per facility UUID', async () => {
  const otherFacility = '00000000-0000-0000-0000-000000000055';
  await injectBdrDrillProbe(otherFacility, 'BDR-BAK-01', 'FAIL', 40, 90);
  const otherTel = await getBdrTelemetry(otherFacility);
  assert.equal(otherTel.gate_result, 'FAIL_BLOCKED');

  const naplesTel = await getBdrTelemetry(NAPLES_FACILITY_ID);
  assert.equal(naplesTel.gate_result, 'PASS');
});

test('J5.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/168_backup_and_disaster_recovery.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/168_backup_and_disaster_recovery_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/backupAndDisasterRecoveryService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/BackupDisasterRecoveryView.css'), 'utf8');

  for (const tbl of [
    'bdr_configs',
    'bdr_domain_tracks',
    'bdr_recovery_controls',
    'bdr_drill_logs',
    'bdr_execution_runs',
    'bdr_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_bdr_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.bdr-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

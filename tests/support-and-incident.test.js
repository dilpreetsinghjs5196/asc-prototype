import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_SUP_DOMAINS,
  CANONICAL_SUP_SEVERITIES,
  CANONICAL_ESCALATION_TIERS,
  VALID_SUP_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeSupProvenanceSeal,
  maskSupSecret,
  evaluateTriageResponseSla,
  evaluateEscalationRouting,
  evaluateIncidentContainment,
  evaluatePostmortemRcaGate,
  evaluateOpsIncidentClosureReadiness,
  getSupConfig,
  updateSupConfig,
  getSupTelemetry,
  getSupDomains,
  getSupTickets,
  getSupLogs,
  getSupRuns,
  getSupSignoffs,
  createSupTicket,
  executeSupSlaRun,
  injectSupIncidentProbe,
  approveSupSignoff,
} from '../src/services/supportAndIncidentService.js';

test('J4.1 — Facility normalization, 5 support domains, 4 severities & 3 escalation tiers', () => {
  assert.equal(normalizeFacilityId(null), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('naples-surgery-center'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId('00000000-0000-0000-0000-000000000011'), '00000000-0000-0000-0000-000000000011');
  assert.equal(CANONICAL_SUP_DOMAINS.length, 5);
  assert.equal(CANONICAL_SUP_SEVERITIES.length, 4);
  assert.equal(CANONICAL_ESCALATION_TIERS.length, 3);
  assert.deepEqual(VALID_SUP_SIGNOFF_TRANSITIONS.PENDING, ['INCIDENT_CMDR_VERIFIED']);
  assert.deepEqual(VALID_SUP_SIGNOFF_TRANSITIONS.INCIDENT_CMDR_VERIFIED, ['VP_OPS_CLOSED']);
  assert.deepEqual(VALID_SUP_SIGNOFF_TRANSITIONS.VP_OPS_CLOSED, []);
});

test('J4.2 — Deterministic support/incident provenance seal & secret masking', () => {
  const sealA = computeSupProvenanceSeal({ ticket_code: 'INC-1003', status: 'CLOSED' });
  const sealB = computeSupProvenanceSeal({ ticket_code: 'INC-1003', status: 'CLOSED' });
  const sealC = computeSupProvenanceSeal({ ticket_code: 'INC-1003', status: 'OPEN' });

  assert.equal(sealA.length, 64);
  assert.match(sealA, /^sha256_sup_[0-9a-f]{53}$/);
  assert.equal(sealA, sealB);
  assert.notEqual(sealA, sealC);

  assert.match(maskSupSecret('sup_prod_oncall_9d1e'), /^sup_sec_\*\*\*\*_9d1e$/);
  assert.equal(maskSupSecret(''), 'sup_sec_****_unset');
});

test('J4.3 — evaluateTriageResponseSla & evaluateEscalationRouting', () => {
  const sev1Ok = evaluateTriageResponseSla({
    severity: 'SEV1_CRITICAL',
    response_min: 10,
    sev1_sla_min: 15,
    sev2_sla_min: 60,
  });
  assert.equal(sev1Ok.within_sla, true);
  assert.equal(sev1Ok.outcome, 'RESPONSE_WITHIN_SLA');

  const sev1Breach = evaluateTriageResponseSla({
    severity: 'SEV1_CRITICAL',
    response_min: 25,
    sev1_sla_min: 15,
    sev2_sla_min: 60,
  });
  assert.equal(sev1Breach.within_sla, false);
  assert.equal(sev1Breach.outcome, 'ERR_SUP_RESPONSE_SLA_BREACH');

  const escOk = evaluateEscalationRouting({
    severity: 'SEV1_CRITICAL',
    escalation_tier: 'L3_ENGINEERING',
    acknowledged: true,
  });
  assert.equal(escOk.passed, true);
  assert.equal(escOk.outcome, 'ESCALATION_ROUTED_OK');

  const escFail = evaluateEscalationRouting({
    severity: 'SEV1_CRITICAL',
    escalation_tier: 'L1_SUPPORT',
    acknowledged: true,
  });
  assert.equal(escFail.passed, false);
  assert.equal(escFail.outcome, 'ERR_SUP_ESCALATION_MISSING');
});

test('J4.4 — evaluateIncidentContainment & evaluatePostmortemRcaGate', () => {
  const contained = evaluateIncidentContainment({ open_sev1_sev2: 0, max_open_sev1_sev2: 0 });
  assert.equal(contained.passed, true);
  assert.equal(contained.outcome, 'CONTAINMENT_OK');

  const active = evaluateIncidentContainment({ open_sev1_sev2: 1, max_open_sev1_sev2: 0 });
  assert.equal(active.passed, false);
  assert.equal(active.outcome, 'ERR_SUP_ACTIVE_SEV1_SEV2');

  const rcaOk = evaluatePostmortemRcaGate({ severity: 'SEV1_CRITICAL', rca_completed: true, require_rca: true });
  assert.equal(rcaOk.passed, true);
  assert.equal(rcaOk.outcome, 'RCA_COMPLETE');

  const rcaMissing = evaluatePostmortemRcaGate({ severity: 'SEV2_HIGH', rca_completed: false, require_rca: true });
  assert.equal(rcaMissing.passed, false);
  assert.equal(rcaMissing.outcome, 'ERR_SUP_RCA_REQUIRED');
});

test('J4.5 — evaluateOpsIncidentClosureReadiness enforces zero open SEV1/2, 100% SLA & 0 RCA gaps', () => {
  const ready = evaluateOpsIncidentClosureReadiness({
    open_sev1_sev2: 0,
    sla_compliance_pct: 100,
    rca_gaps: 0,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'INCIDENT_CLOSURE_READY');

  const blocked = evaluateOpsIncidentClosureReadiness({
    open_sev1_sev2: 1,
    sla_compliance_pct: 100,
    rca_gaps: 0,
  });
  assert.equal(blocked.ready, false);
  assert.equal(blocked.outcome, 'ERR_SUP_CLOSURE_BLOCKED');
});

test('J4.6 — Config retrieval & validation rejects invalid SLA bounds', async () => {
  const cfg = await getSupConfig(NAPLES_FACILITY_ID);
  assert.equal(cfg.facility_id, NAPLES_FACILITY_ID);
  assert.equal(cfg.sev1_response_sla_min, 15);

  await assert.rejects(
    () => updateSupConfig(NAPLES_FACILITY_ID, { sev1_response_sla_min: 1 }),
    /ERR_SUP_INVALID_CONFIG/,
  );

  await assert.rejects(
    () => updateSupConfig(NAPLES_FACILITY_ID, { sev1_response_sla_min: 45, sev2_response_sla_min: 30 }),
    /ERR_SUP_INVALID_CONFIG/,
  );

  const updated = await updateSupConfig(NAPLES_FACILITY_ID, { sev1_response_sla_min: 10 });
  assert.equal(updated.sev1_response_sla_min, 10);
  await updateSupConfig(NAPLES_FACILITY_ID, { sev1_response_sla_min: 15 });
});

test('J4.7 — createSupTicket routes severity & executeSupSlaRun audits 100% SLA telemetry', async () => {
  const run = await executeSupSlaRun(NAPLES_FACILITY_ID, {
    executed_by: 'inc_cmdr@ascanalyst.com',
  });
  assert.equal(run.gate_result, 'PASS');
  assert.equal(run.tickets_audited, 10);
  assert.equal(run.sla_compliance_pct, 100);
  assert.match(run.sha256_run_seal, /^sha256_sup_[0-9a-f]{53}$/);

  const telemetry = await getSupTelemetry(NAPLES_FACILITY_ID);
  assert.equal(telemetry.domains_nominal, 5);
  assert.equal(telemetry.tickets_closed, 10);
  assert.equal(telemetry.gate_result, 'PASS');

  const ticket = await createSupTicket(NAPLES_FACILITY_ID, {
    ticket_title: 'Test SEV3 scheduling UI tooltip alignment',
    severity: 'SEV3_MEDIUM',
    reporter_email: 'scheduler@naplessurgery.com',
  });
  assert.equal(ticket.escalation_tier, 'L1_SUPPORT');
  await injectSupIncidentProbe(NAPLES_FACILITY_ID, ticket.ticket_code, 'CLOSED');

  const domains = await getSupDomains(NAPLES_FACILITY_ID);
  const logs = await getSupLogs(NAPLES_FACILITY_ID);
  const runs = await getSupRuns(NAPLES_FACILITY_ID);
  assert.equal(domains.length, 5);
  assert.ok(logs.length >= 2);
  assert.ok(runs.length >= 1);
});

test('J4.8 — Severity & status filters return accurate ticket subsets', async () => {
  const sev1Tickets = await getSupTickets(NAPLES_FACILITY_ID, { severity: 'SEV1_CRITICAL' });
  assert.equal(sev1Tickets.length, 2);
  assert.ok(sev1Tickets.every((t) => t.severity === 'SEV1_CRITICAL'));
});

test('J4.9 — injectSupIncidentProbe escalates SEV1, blocks VP Ops closure, and closes cleanly with RCA', async () => {
  const opened = await injectSupIncidentProbe(NAPLES_FACILITY_ID, 'INC-1003', 'OPEN');
  assert.equal(opened.ticket_status, 'OPEN');
  assert.equal(opened.rca_completed, false);

  const runBlocked = await executeSupSlaRun(NAPLES_FACILITY_ID, {
    executed_by: 'inc_cmdr@ascanalyst.com',
  });
  assert.equal(runBlocked.gate_result, 'FAIL_BLOCKED');

  await assert.rejects(
    () => approveSupSignoff(NAPLES_FACILITY_ID, runBlocked.id, 'INCIDENT_CMDR_VERIFIED', {
      notes: 'Attempting closure while SEV1 incident is active',
    }),
    /ERR_SUP_BLOCKED_BY_OPEN_INCIDENT/,
  );

  const closed = await injectSupIncidentProbe(NAPLES_FACILITY_ID, 'INC-1003', 'CLOSED');
  assert.equal(closed.ticket_status, 'CLOSED');
  assert.equal(closed.rca_completed, true);
});

test('J4.10 — Sequential signoff FSM (PENDING -> INCIDENT_CMDR_VERIFIED -> VP_OPS_CLOSED)', async () => {
  const cleanRun = await executeSupSlaRun(NAPLES_FACILITY_ID, {
    executed_by: 'inc_cmdr@ascanalyst.com',
  });
  assert.equal(cleanRun.gate_result, 'PASS');

  await assert.rejects(
    () => approveSupSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'VP_OPS_CLOSED', {
      notes: 'Skipping Incident Commander verification step',
    }),
    /ERR_SUP_INVALID_TRANSITION/,
  );

  await assert.rejects(
    () => approveSupSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'INCIDENT_CMDR_VERIFIED', {
      notes: 'ok',
    }),
    /ERR_SUP_NOTE_REQUIRED/,
  );

  const step1 = await approveSupSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'INCIDENT_CMDR_VERIFIED', {
    actor_email: 'inc_cmdr@ascanalyst.com',
    notes: 'Verified all SEV1/SEV2 incidents resolved within SLA with RCA published.',
  });
  assert.equal(step1.approval_stage, 'INCIDENT_CMDR_VERIFIED');

  const step2 = await approveSupSignoff(NAPLES_FACILITY_ID, cleanRun.id, 'VP_OPS_CLOSED', {
    actor_email: 'vp_ops@ascanalyst.com',
    notes: 'VP Operations closed weekly support and incident review cycle.',
  });
  assert.equal(step2.approval_stage, 'VP_OPS_CLOSED');

  const signoffs = await getSupSignoffs(NAPLES_FACILITY_ID, cleanRun.id);
  assert.equal(signoffs.length, 2);
});

test('J4.11 — Multi-tenant facility isolation keeps separate incident states per facility UUID', async () => {
  const otherFacility = '00000000-0000-0000-0000-000000000066';
  await injectSupIncidentProbe(otherFacility, 'INC-1003', 'OPEN');
  const otherTel = await getSupTelemetry(otherFacility);
  assert.equal(otherTel.gate_result, 'FAIL_BLOCKED');

  const naplesTel = await getSupTelemetry(NAPLES_FACILITY_ID);
  assert.equal(naplesTel.gate_result, 'PASS');
});

test('J4.12 — Static checks: SQL migration tables/RLS, browser-safe crypto, and CSS color/layout hygiene', () => {
  const root = process.cwd();
  const upSql = fs.readFileSync(path.join(root, 'supabase/migrations/167_support_and_incident_process.sql'), 'utf8');
  const downSql = fs.readFileSync(path.join(root, 'supabase/migrations/167_support_and_incident_process_down.sql'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/supportAndIncidentService.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/components/SupportIncidentView.css'), 'utf8');

  for (const tbl of [
    'sup_configs',
    'sup_domain_tracks',
    'sup_incident_tickets',
    'sup_escalation_logs',
    'sup_sla_runs',
    'sup_signoff_approvals',
  ]) {
    assert.match(upSql, new RegExp(`CREATE TABLE IF NOT EXISTS (?:public\\.)?${tbl}`));
    assert.match(downSql, new RegExp(`DROP TABLE IF EXISTS (?:public\\.)?${tbl}`));
  }

  assert.match(upSql, /vw_sup_telemetry/);
  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(upSql, /app\.current_facility_id/);

  assert.doesNotMatch(svc, /from\s+['"]node:crypto['"]/);
  assert.doesNotMatch(css, /purple|violet|indigo|magenta|fuchsia/i);
  assert.match(css, /\[data-theme='dark'\]\s+\.sup-select\s+option/);
  assert.match(css, /minmax\(0,\s*1\.45fr\)/);
});

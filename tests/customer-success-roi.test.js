import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAPLES_FACILITY_ID,
  CANONICAL_CSR_DOMAINS,
  VALID_CSR_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeCsrProvenanceSeal,
  maskCsrSecret,
  evaluateAdoptionReadiness,
  evaluateOutcomeAttribution,
  evaluateDeterministicRoi,
  evaluateCustomerHealthScore,
  evaluateQbrCertificationReadiness,
  getCsrConfig,
  updateCsrConfig,
  getCsrTelemetry,
  getCsrDomains,
  getCsrControls,
  getCsrRoiSnapshots,
  executeCsrAuditRun,
  injectCsrValueProbe,
  approveCsrSignoff,
} from '../src/services/customerSuccessRoiService.js';

const ROOT = process.cwd();

test('J7.1 — Facility normalization & 5 canonical Customer Success ROI domains', () => {
  assert.equal(normalizeFacilityId('fac-naples-01'), NAPLES_FACILITY_ID);
  assert.equal(normalizeFacilityId({ id: 'naples-surgery-center' }), NAPLES_FACILITY_ID);
  assert.equal(CANONICAL_CSR_DOMAINS.length, 5);
  assert.deepEqual(VALID_CSR_SIGNOFF_TRANSITIONS.PENDING, ['CSM_VALUE_VERIFIED']);
  assert.deepEqual(VALID_CSR_SIGNOFF_TRANSITIONS.CSM_VALUE_VERIFIED, ['EXECUTIVE_ROI_CERTIFIED']);
});

test('J7.2 — Deterministic CSR provenance seal & secret masking', () => {
  const sealA = computeCsrProvenanceSeal({ quarter: '2026-Q4', roi: 5.0 });
  const sealB = computeCsrProvenanceSeal({ quarter: '2026-Q4', roi: 5.0 });
  assert.equal(sealA, sealB);
  assert.ok(sealA.startsWith('sha256_csr_'));
  assert.equal(maskCsrSecret('raw_csr_secret_7731'), 'csr_sec_****_7731');
  assert.equal(maskCsrSecret(''), 'csr_sec_****_unset');
});

test('J7.3 — evaluateAdoptionReadiness & evaluateOutcomeAttribution', () => {
  const lowSeat = evaluateAdoptionReadiness({
    active_user_pct: 64,
    min_adoption_pct: 80,
    weekly_brief_open_rate: 90,
  });
  assert.equal(lowSeat.compliant, false);
  assert.equal(lowSeat.outcome, 'ERR_CSR_LOW_SEAT_ADOPTION');

  const noEvidence = evaluateOutcomeAttribution({
    realized_savings_usd: 150000,
    verified_evidence_count: 0,
    attribution_confidence_pct: 95,
  });
  assert.equal(noEvidence.attributed, false);
  assert.equal(noEvidence.outcome, 'ERR_CSR_EVIDENCE_MISSING');

  const validAttr = evaluateOutcomeAttribution({
    realized_savings_usd: 240000,
    verified_evidence_count: 14,
    attribution_confidence_pct: 96,
  });
  assert.equal(validAttr.attributed, true);
  assert.equal(validAttr.outcome, 'OUTCOME_EVIDENCE_VERIFIED');
});

test('J7.4 — evaluateDeterministicRoi computes net benefit, ROI multiple & payback months', () => {
  const roi = evaluateDeterministicRoi({
    realized_savings_usd: 240000,
    annual_subscription_usd: 48000,
    min_roi_multiple: 3.0,
  });
  assert.equal(roi.net_benefit_usd, 192000);
  assert.equal(roi.roi_multiple, 5.0);
  assert.equal(roi.payback_months, 2.4);
  assert.equal(roi.compliant, true);

  const lowRoi = evaluateDeterministicRoi({
    realized_savings_usd: 72000,
    annual_subscription_usd: 48000,
    min_roi_multiple: 3.0,
  });
  assert.equal(lowRoi.roi_multiple, 1.5);
  assert.equal(lowRoi.compliant, false);
  assert.equal(lowRoi.outcome, 'ERR_CSR_BELOW_ROI_TARGET');
});

test('J7.5 — evaluateCustomerHealthScore & evaluateQbrCertificationReadiness', () => {
  const healthy = evaluateCustomerHealthScore({
    active_user_pct: 88,
    attribution_confidence_pct: 96,
    roi_multiple: 5.0,
    stability_score: 98,
  });
  assert.equal(healthy.health_status, 'HEALTHY');
  assert.ok(healthy.health_score >= 80);

  const ready = evaluateQbrCertificationReadiness({
    controls: [{ control_status: 'PASS' }],
    active_user_pct: 88,
    min_adoption_pct: 80,
    weekly_brief_open_rate: 92,
    realized_savings_usd: 240000,
    annual_subscription_usd: 48000,
    min_roi_multiple: 3.0,
    verified_evidence_count: 14,
    attribution_confidence_pct: 96,
    stability_score: 98,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.outcome, 'QBR_VALUE_CERTIFIED_READY');
});

test('J7.6 — Config retrieval & validation rejects invalid adoption or ROI bounds', async () => {
  const fac = '00000000-0000-0000-0000-000000000701';
  const cfg = await getCsrConfig(fac);
  assert.equal(cfg.min_adoption_pct, 80);
  assert.equal(cfg.min_roi_multiple, 3.0);

  await assert.rejects(
    () => updateCsrConfig(fac, { min_adoption_pct: 10 }),
    /ERR_CSR_INVALID_CONFIG/
  );
  await assert.rejects(
    () => updateCsrConfig(fac, { min_roi_multiple: 0.5 }),
    /ERR_CSR_INVALID_CONFIG/
  );
});

test('J7.7 — executeCsrAuditRun verifies 5 domains, 10 controls & quarterly ROI snapshots', async () => {
  const fac = '00000000-0000-0000-0000-000000000702';
  const domains = await getCsrDomains(fac);
  const controls = await getCsrControls(fac);
  const snapshots = await getCsrRoiSnapshots(fac);
  assert.equal(domains.length, 5);
  assert.equal(controls.length, 10);
  assert.equal(snapshots.length, 3);

  const run = await executeCsrAuditRun(fac, { executed_by: 'csm_lead@ascanalyst.com' });
  assert.equal(run.controls_checked, 10);
  assert.equal(run.controls_passed, 10);
  assert.equal(run.observed_roi_multiple, 5.0);
  assert.equal(run.gate_result, 'PASS');
  assert.ok(run.provenance_seal.startsWith('sha256_csr_'));
});

test('J7.8 — Domain & status filters return accurate CSR control subsets', async () => {
  const fac = '00000000-0000-0000-0000-000000000703';
  const roiControls = await getCsrControls(fac, { domain_code: 'CSR_ROI_CALCULATION' });
  assert.equal(roiControls.length, 2);
  assert.ok(roiControls.every((c) => c.domain_code === 'CSR_ROI_CALCULATION'));
});

test('J7.9 — injectCsrValueProbe simulates drop, blocks QBR signoff, and restores cleanly', async () => {
  const fac = '00000000-0000-0000-0000-000000000704';
  const breach = await injectCsrValueProbe(fac, 'CSR-ADP-01', 'BREACH');
  assert.equal(breach.control_status, 'FAIL');
  assert.equal(breach.health_status, 'AT_RISK');

  await assert.rejects(
    () =>
      approveCsrSignoff(fac, {
        stage_code: 'CSM_VALUE_VERIFIED',
        notes: 'Attempt signoff while breached',
      }),
    /ERR_CSR_GATE_BLOCKED/
  );

  const restored = await injectCsrValueProbe(fac, 'CSR-ADP-01', 'RESTORE');
  assert.equal(restored.control_status, 'PASS');
  assert.equal(restored.health_status, 'HEALTHY');
});

test('J7.10 — Sequential signoff FSM (PENDING -> CSM_VALUE_VERIFIED -> EXECUTIVE_ROI_CERTIFIED)', async () => {
  const fac = '00000000-0000-0000-0000-000000000705';
  await assert.rejects(
    () =>
      approveCsrSignoff(fac, {
        stage_code: 'EXECUTIVE_ROI_CERTIFIED',
        notes: 'Skip CSM step',
      }),
    /ERR_CSR_INVALID_SIGNOFF_TRANSITION/
  );

  const s1 = await approveCsrSignoff(fac, {
    stage_code: 'CSM_VALUE_VERIFIED',
    notes: 'CSM verified adoption and realized value',
  });
  assert.equal(s1.status, 'APPROVED');

  const s2 = await approveCsrSignoff(fac, {
    stage_code: 'EXECUTIVE_ROI_CERTIFIED',
    notes: 'CFO certified 5.00x ROI',
  });
  assert.equal(s2.status, 'APPROVED');
  const tel = await getCsrTelemetry(fac);
  assert.equal(tel.current_signoff_stage, 'EXECUTIVE_ROI_CERTIFIED');
});

test('J7.11 — Multi-tenant facility isolation keeps separate CSR states per facility UUID', async () => {
  const facA = '00000000-0000-0000-0000-000000000706';
  const facB = '00000000-0000-0000-0000-000000000707';
  await injectCsrValueProbe(facA, 'CSR-VAL-01', 'BREACH');

  const telA = await getCsrTelemetry(facA);
  const telB = await getCsrTelemetry(facB);
  assert.equal(telA.overall_gate, 'FAIL');
  assert.equal(telB.overall_gate, 'PASS');
});

test('J7.12 — Static checks: SQL migration tables/RLS, browser-safe crypto & CSS hygiene', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/170_customer_success_roi_tracking.sql'),
    'utf8'
  );
  for (const tbl of [
    'csr_configs',
    'csr_domain_tracks',
    'csr_controls',
    'csr_roi_snapshots',
    'csr_execution_runs',
    'csr_signoff_approvals',
  ]) {
    assert.ok(sql.includes(tbl), `Missing table ${tbl}`);
  }
  assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(sql.includes('app.current_facility_id'));

  const svc = fs.readFileSync(
    path.join(ROOT, 'src/services/customerSuccessRoiService.js'),
    'utf8'
  );
  assert.equal(svc.includes('node:crypto'), false);

  const css = fs.readFileSync(
    path.join(ROOT, 'src/components/CustomerSuccessRoiView.css'),
    'utf8'
  );
  assert.equal(/#7c3aed|#8b5cf6|#a855f7|purple/i.test(css), false);
});

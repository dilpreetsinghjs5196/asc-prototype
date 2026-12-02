/**
 * ==============================================================================
 * Service: backupAndDisasterRecoveryService.js
 * Module 19: Operations (Phase J5)
 * Description: Deterministic Backup, Recovery, RPO/RTO SLA Verification,
 *              Encryption/Checksum Integrity, Quarterly Restore Drill &
 *              Sequential SRE -> CISO Disaster Recovery Certification Engine.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_BDR_DOMAINS = [
  'BDR_AUTOMATED_BACKUPS',
  'BDR_CROSS_REGION_REPLICA',
  'BDR_RPO_RTO_SLA',
  'BDR_RESTORE_DRILL',
  'BDR_FAILOVER_RUNBOOK',
];

export const VALID_BDR_SIGNOFF_TRANSITIONS = {
  PENDING: ['SRE_DR_VERIFIED'],
  SRE_DR_VERIFIED: ['CISO_DR_CERTIFIED'],
  CISO_DR_CERTIFIED: [],
};

export function normalizeFacilityId(facilityInput) {
  if (!facilityInput) return NAPLES_FACILITY_ID;
  if (typeof facilityInput === 'object') {
    const rawId =
      facilityInput.id ||
      facilityInput.facility_id ||
      facilityInput.facilityId ||
      facilityInput.uuid;
    return normalizeFacilityId(rawId);
  }
  const str = String(facilityInput).trim();
  if (
    str === 'fac-naples-01' ||
    str === 'naples-surgery-center' ||
    str.toLowerCase().includes('naples')
  ) {
    return NAPLES_FACILITY_ID;
  }
  return str || NAPLES_FACILITY_ID;
}

export function computeBdrProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_bdr_${digest.slice(0, 53)}`;
}

export function maskBdrSecret(rawSecret) {
  if (!rawSecret) return 'bdr_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('bdr_sec_****_')) return str;
  return `bdr_sec_****_${str.slice(-4)}`;
}

/**
 * 1. RPO SLA Compliance Evaluator
 */
export function evaluateRpoCompliance(input = {}) {
  const measured = Number(input.rpo_measured_min ?? 0);
  const target = Number(input.rpo_target_minutes ?? 15);
  const withinSla = measured >= 0 && measured <= target;
  return {
    rpo_measured_min: measured,
    rpo_target_minutes: target,
    within_sla: withinSla,
    outcome: withinSla ? 'RPO_WITHIN_SLA' : 'ERR_BDR_RPO_BREACH',
  };
}

/**
 * 2. RTO SLA Compliance Evaluator
 */
export function evaluateRtoCompliance(input = {}) {
  const measured = Number(input.rto_measured_min ?? 0);
  const target = Number(input.rto_target_minutes ?? 60);
  const withinSla = measured >= 0 && measured <= target;
  return {
    rto_measured_min: measured,
    rto_target_minutes: target,
    within_sla: withinSla,
    outcome: withinSla ? 'RTO_WITHIN_SLA' : 'ERR_BDR_RTO_BREACH',
  };
}

/**
 * 3. Backup KMS Encryption, Checksum & Retention Evaluator
 */
export function evaluateBackupEncryptionAndChecksum(input = {}) {
  const encrypted = Boolean(input.encrypted);
  const checksumOk = Boolean(input.checksum_verified);
  const retention = Number(input.retention_days ?? 35);
  const minRetention = Number(input.min_retention_days ?? 30);
  const passed = encrypted && checksumOk && retention >= minRetention;
  return {
    encrypted,
    checksum_verified: checksumOk,
    retention_days: retention,
    passed,
    outcome: passed ? 'BACKUP_INTEGRITY_OK' : 'ERR_BDR_BACKUP_INTEGRITY_FAIL',
  };
}

/**
 * 4. Quarterly Restore Drill Recency Evaluator
 */
export function evaluateRestoreDrillRecency(input = {}) {
  const daysSince = Number(input.days_since_drill ?? 0);
  const maxDays = Number(input.max_cadence_days ?? 90);
  const drillPassed = Boolean(input.drill_passed);
  const passed = drillPassed && daysSince >= 0 && daysSince <= maxDays;
  return {
    days_since_drill: daysSince,
    max_cadence_days: maxDays,
    passed,
    outcome: passed ? 'DR_DRILL_CURRENT' : 'ERR_BDR_DRILL_OVERDUE_OR_FAILED',
  };
}

/**
 * 5. Overall Disaster Recovery Failover Readiness Gate
 */
export function evaluateDrFailoverReadiness(input = {}) {
  const rpoOk = Boolean(input.rpo_ok);
  const rtoOk = Boolean(input.rto_ok);
  const integrityOk = Boolean(input.integrity_ok);
  const drillOk = Boolean(input.drill_ok);
  const ready = rpoOk && rtoOk && integrityOk && drillOk;
  return {
    ready,
    outcome: ready ? 'DR_FAILOVER_READY' : 'ERR_BDR_FAILOVER_UNREADY',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `bdr-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    rpo_target_minutes: 15,
    rto_target_minutes: 60,
    backup_retention_days: 35,
    require_kms_encryption: true,
    require_quarterly_dr_drill: true,
    bdr_secret_masked: maskBdrSecret('bdr_prod_kms_7f4c'),
    health_status: 'RESILIENT',
    updated_at: '2026-12-02T13:30:00.000Z',
  };

  const controlDefs = [
    {
      id: 'bdr-ctl-1',
      control_code: 'BDR-BAK-01',
      domain_code: 'BDR_AUTOMATED_BACKUPS',
      control_title: 'Continuous Postgres WAL Archiving & Point-in-Time Recovery (PITR)',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 5,
      rto_measured_min: 18,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'WAL archived every 5m with AES-256 KMS; PITR tested',
    },
    {
      id: 'bdr-ctl-2',
      control_code: 'BDR-BAK-02',
      domain_code: 'BDR_AUTOMATED_BACKUPS',
      control_title: 'Immutable Object-Lock Daily Snapshot & 35-Day Retention',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 10,
      rto_measured_min: 24,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'WORM object lock active; SHA-256 snapshot manifest verified',
    },
    {
      id: 'bdr-ctl-3',
      control_code: 'BDR-REP-01',
      domain_code: 'BDR_CROSS_REGION_REPLICA',
      control_title: 'Cross-Region Read Replica Sync Lag (US-East -> US-West)',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 2,
      rto_measured_min: 15,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'Async replica lag < 2m over TLS 1.3 private link',
    },
    {
      id: 'bdr-ctl-4',
      control_code: 'BDR-REP-02',
      domain_code: 'BDR_CROSS_REGION_REPLICA',
      control_title: '835/837P & Clinical Attachment Geo-Redundant S3 Replication',
      recovery_tier: 'TIER2_HIGH',
      rpo_measured_min: 8,
      rto_measured_min: 25,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'CRR replication 100% synced with KMS CMK key parity',
    },
    {
      id: 'bdr-ctl-5',
      control_code: 'BDR-SLA-01',
      domain_code: 'BDR_RPO_RTO_SLA',
      control_title: 'Primary Database & Auth RPO <= 15m / RTO <= 60m Gate',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 5,
      rto_measured_min: 22,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'Measured RPO 5m <= 15m, RTO 22m <= 60m',
    },
    {
      id: 'bdr-ctl-6',
      control_code: 'BDR-SLA-02',
      domain_code: 'BDR_RPO_RTO_SLA',
      control_title: 'CP-SAT Scheduler & Financial Ledger Cold-Start Recovery',
      recovery_tier: 'TIER2_HIGH',
      rpo_measured_min: 5,
      rto_measured_min: 19,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'Stateless compute re-hydrates in 19m with ledger parity',
    },
    {
      id: 'bdr-ctl-7',
      control_code: 'BDR-DRL-01',
      domain_code: 'BDR_RESTORE_DRILL',
      control_title: 'Quarterly Isolated Staging Restore & Financial Tie-Out Drill',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 5,
      rto_measured_min: 28,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'Restored 100% Naples ASC tables; $0.00 ledger variance',
    },
    {
      id: 'bdr-ctl-8',
      control_code: 'BDR-DRL-02',
      domain_code: 'BDR_RESTORE_DRILL',
      control_title: 'Post-Restore Multi-Tenant RLS Policy & Audit Seal Check',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 5,
      rto_measured_min: 20,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'All 168 migrations & RLS policies verified post-restore',
    },
    {
      id: 'bdr-ctl-9',
      control_code: 'BDR-FLV-01',
      domain_code: 'BDR_FAILOVER_RUNBOOK',
      control_title: 'DNS / Traffic Manager Failover & Replica Promotion Runbook',
      recovery_tier: 'TIER1_CRITICAL',
      rpo_measured_min: 3,
      rto_measured_min: 24,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'Automated failover cutover verified in 24m',
    },
    {
      id: 'bdr-ctl-10',
      control_code: 'BDR-FLV-02',
      domain_code: 'BDR_FAILOVER_RUNBOOK',
      control_title: 'On-Call DR Communication Tree & Customer Status Page Hook',
      recovery_tier: 'TIER2_HIGH',
      rpo_measured_min: 5,
      rto_measured_min: 15,
      encrypted: true,
      checksum_verified: true,
      control_status: 'PASS',
      evidence_note: 'PagerDuty DR escalation & status webhook verified',
    },
  ];

  const controls = controlDefs.map((cd) => ({
    ...cd,
    facility_id: facilityId,
    sha256_control_seal: computeBdrProvenanceSeal({
      code: cd.control_code,
      rpo: cd.rpo_measured_min,
      rto: cd.rto_measured_min,
      status: cd.control_status,
    }),
    last_tested_at: '2026-12-02T13:30:00.000Z',
  }));

  const domainMeta = [
    { id: 'bdr-dom-1', domain_code: 'BDR_AUTOMATED_BACKUPS', domain_name: 'Automated Backups & PITR', owner_role: 'Database SRE' },
    { id: 'bdr-dom-2', domain_code: 'BDR_CROSS_REGION_REPLICA', domain_name: 'Cross-Region Replication', owner_role: 'Cloud Infra Lead' },
    { id: 'bdr-dom-3', domain_code: 'BDR_RPO_RTO_SLA', domain_name: 'RPO / RTO SLA Gates', owner_role: 'SRE Lead' },
    { id: 'bdr-dom-4', domain_code: 'BDR_RESTORE_DRILL', domain_name: 'Isolated Restore Drills', owner_role: 'QA / Data Eng' },
    { id: 'bdr-dom-5', domain_code: 'BDR_FAILOVER_RUNBOOK', domain_name: 'Failover & Runbooks', owner_role: 'Incident Cmdr' },
  ];

  const domains = domainMeta.map((dm) => {
    const dc = controls.filter((c) => c.domain_code === dm.domain_code);
    const passing = dc.filter((c) => c.control_status === 'PASS').length;
    const failing = dc.length - passing;
    return {
      ...dm,
      facility_id: facilityId,
      total_controls: dc.length,
      passing_controls: passing,
      failing_controls: failing,
      gate_status: failing > 0 ? 'FAIL_BLOCKED' : 'PASS',
      last_verified_at: '2026-12-02T13:30:00.000Z',
    };
  });

  const drills = [
    {
      id: 'bdr-drl-1',
      facility_id: facilityId,
      drill_code: 'BDR-DRILL-2026Q4',
      control_code: 'BDR-DRL-01',
      drill_type: 'QUARTERLY_ISOLATED_RESTORE',
      rpo_achieved_min: 5,
      rto_achieved_min: 28,
      drill_status: 'PASSED',
      summary: 'Q4 isolated PITR restore drill completed in 28m (target <= 60m) with $0.00 ledger variance.',
      executed_by: 'sre_lead@ascanalyst.com',
      sha256_drill_seal: computeBdrProvenanceSeal({ code: 'BDR-DRILL-2026Q4', rto: 28 }),
      created_at: '2026-12-01T22:00:00.000Z',
    },
  ];

  const run1Id = 'bdr-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'BDR-RUN-20261202-01',
      controls_checked: controls.length,
      controls_passed: controls.length,
      controls_failed: 0,
      max_rpo_min: 10,
      max_rto_min: 28,
      gate_result: 'PASS',
      executed_by: 'sre_lead@ascanalyst.com',
      sha256_run_seal: computeBdrProvenanceSeal({ run_code: 'BDR-RUN-20261202-01', passed: 10 }),
      created_at: '2026-12-02T13:30:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'bdrsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'SRE_DR_VERIFIED',
      actor_email: 'sre_lead@ascanalyst.com',
      actor_role: 'SRE / Infrastructure Lead',
      notes: 'All 10 backup & DR controls verified: max RPO 10m <= 15m, max RTO 28m <= 60m.',
      sha256_seal: computeBdrProvenanceSeal({ stage: 'SRE_DR_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-02T13:31:00.000Z',
    },
  ];

  return { config, domains, controls, drills, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeDomains(store) {
  store.domains = store.domains.map((d) => {
    const dc = store.controls.filter((c) => c.domain_code === d.domain_code);
    const passing = dc.filter((c) => c.control_status === 'PASS').length;
    const failing = dc.length - passing;
    return {
      ...d,
      total_controls: dc.length,
      passing_controls: passing,
      failing_controls: failing,
      gate_status: dc.length === 0 ? 'PENDING' : failing > 0 ? 'FAIL_BLOCKED' : 'PASS',
    };
  });

  const anyFail = store.controls.some((c) => c.control_status !== 'PASS');
  store.config.health_status = anyFail ? 'DR_AT_RISK' : 'RESILIENT';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getBdrConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateBdrConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const rpo = Number(updates.rpo_target_minutes ?? store.config.rpo_target_minutes);
  const rto = Number(updates.rto_target_minutes ?? store.config.rto_target_minutes);
  const ret = Number(updates.backup_retention_days ?? store.config.backup_retention_days);

  if (rpo < 1 || rpo > 1440 || rto < rpo || rto > 2880 || ret < 7 || ret > 2555) {
    throw new Error('ERR_BDR_INVALID_CONFIG: RPO (1..1440m), RTO >= RPO (<= 2880m), retention (7..2555d) out of range.');
  }

  store.config = {
    ...store.config,
    rpo_target_minutes: Math.round(rpo),
    rto_target_minutes: Math.round(rto),
    backup_retention_days: Math.round(ret),
    require_kms_encryption:
      updates.require_kms_encryption !== undefined
        ? Boolean(updates.require_kms_encryption)
        : store.config.require_kms_encryption,
    require_quarterly_dr_drill:
      updates.require_quarterly_dr_drill !== undefined
        ? Boolean(updates.require_quarterly_dr_drill)
        : store.config.require_quarterly_dr_drill,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getBdrTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passing = store.controls.filter((c) => c.control_status === 'PASS').length;
  const failing = store.controls.length - passing;
  const domainsPassing = store.domains.filter((d) => d.gate_status === 'PASS').length;
  const maxRpo = store.controls.reduce((m, c) => Math.max(m, c.rpo_measured_min), 0);
  const maxRto = store.controls.reduce((m, c) => Math.max(m, c.rto_measured_min), 0);

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    domains_passing: domainsPassing,
    domains_total: store.domains.length,
    controls_passing: passing,
    controls_total: store.controls.length,
    controls_failed: failing,
    max_rpo_min: maxRpo,
    max_rto_min: maxRto,
    health_status: store.config.health_status,
    gate_result: failing > 0 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getBdrDomains(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.domains.map((d) => ({ ...d }));
}

export async function getBdrControls(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { domain_code: domainCode, control_status: status } = options;
  return store.controls
    .filter((c) => !domainCode || domainCode === 'ALL' || c.domain_code === domainCode)
    .filter((c) => !status || status === 'ALL' || c.control_status === status)
    .map((c) => ({ ...c }));
}

export async function getBdrDrills(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.drills.map((d) => ({ ...d }));
}

export async function getBdrRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getBdrSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// DR Audit Execution, RPO/RTO Breach Probe & CISO DR Certification
// ==============================================================================
export async function executeBdrAuditRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  store.controls = store.controls.map((c) => {
    const rpoOk = c.rpo_measured_min <= store.config.rpo_target_minutes;
    const rtoOk = c.rto_measured_min <= store.config.rto_target_minutes;
    const ok = c.control_status === 'PASS' && rpoOk && rtoOk && c.encrypted && c.checksum_verified;
    if (ok) passed += 1;
    else failed += 1;
    return {
      ...c,
      control_status: ok ? 'PASS' : 'FAIL',
      sha256_control_seal: computeBdrProvenanceSeal({
        code: c.control_code,
        rpo: c.rpo_measured_min,
        rto: c.rto_measured_min,
        status: ok ? 'PASS' : 'FAIL',
        now,
      }),
      last_tested_at: now,
    };
  });

  recomputeDomains(store);
  const maxRpo = store.controls.reduce((m, c) => Math.max(m, c.rpo_measured_min), 0);
  const maxRto = store.controls.reduce((m, c) => Math.max(m, c.rto_measured_min), 0);
  const gateResult = failed > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `BDR-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'sre_lead@ascanalyst.com';

  const newRun = {
    id: `bdr-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    controls_checked: store.controls.length,
    controls_passed: passed,
    controls_failed: failed,
    max_rpo_min: maxRpo,
    max_rto_min: maxRto,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeBdrProvenanceSeal({ runCode, passed, failed, maxRpo, maxRto, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectBdrDrillProbe(
  facilityInput,
  controlId,
  targetStatus = 'FAIL',
  rpoMin = 45,
  rtoMin = 110
) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.controls.findIndex((c) => c.id === controlId || c.control_code === controlId);
  if (idx === -1) {
    throw new Error(`ERR_BDR_CONTROL_NOT_FOUND: BDR control '${controlId}' not found.`);
  }

  const target = store.controls[idx];
  const now = new Date().toISOString();
  const isPass = targetStatus === 'PASS';
  const nextRpo = isPass ? 5 : Number(rpoMin);
  const nextRto = isPass ? 22 : Number(rtoMin);

  const updated = {
    ...target,
    rpo_measured_min: nextRpo,
    rto_measured_min: nextRto,
    control_status: isPass ? 'PASS' : 'FAIL',
    evidence_note: isPass
      ? `Restored within SLA (RPO ${nextRpo}m, RTO ${nextRto}m)`
      : `DR Drill Breach Probe: RPO ${nextRpo}m / RTO ${nextRto}m exceeded SLA`,
    sha256_control_seal: computeBdrProvenanceSeal({
      code: target.control_code,
      rpo: nextRpo,
      rto: nextRto,
      status: isPass ? 'PASS' : 'FAIL',
      now,
    }),
    last_tested_at: now,
  };
  store.controls[idx] = updated;

  store.drills.unshift({
    id: `bdr-drl-${Date.now()}`,
    facility_id: store.config.facility_id,
    drill_code: `BDR-DRILL-${String(store.drills.length + 1).padStart(3, '0')}`,
    control_code: target.control_code,
    drill_type: isPass ? 'REMEDIATION_RETEST' : 'FAILOVER_BREACH_PROBE',
    rpo_achieved_min: nextRpo,
    rto_achieved_min: nextRto,
    drill_status: isPass ? 'PASSED' : 'FAILED',
    summary: updated.evidence_note,
    executed_by: 'sre_lead@ascanalyst.com',
    sha256_drill_seal: computeBdrProvenanceSeal({ code: target.control_code, isPass, now }),
    created_at: now,
  });

  recomputeDomains(store);
  return { ...updated };
}

export async function approveBdrSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_BDR_RUN_NOT_FOUND: No DR audit run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_BDR_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_BDR_INVALID_TRANSITION: Cannot transition DR sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_BDR_NOTE_REQUIRED: DR sign-off rationale must be at least 5 characters.'
    );
  }

  const anyFail = store.controls.some((c) => c.control_status !== 'PASS');
  if (anyFail) {
    throw new Error(
      'ERR_BDR_BLOCKED_BY_FAILURE: Cannot certify DR readiness while backup or RPO/RTO controls fail.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CISO_DR_CERTIFIED' ? 'ciso@ascanalyst.com' : 'sre_lead@ascanalyst.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CISO_DR_CERTIFIED' ? 'CISO / Compliance' : 'SRE / Infrastructure Lead');

  const signoff = {
    id: `bdrsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeBdrProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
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
};

/**
 * ==============================================================================
 * Service: changeManagementService.js
 * Module 19: Operations (Phase J6)
 * Description: Deterministic Change Control, Stakeholder Communication Lead Time,
 *              Role-Based Training Readiness, Release Notes Completeness &
 *              Sequential Change Manager -> CAB Release Certification Engine.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_CHM_DOMAINS = [
  'CHM_CAB_GOVERNANCE',
  'CHM_COMMUNICATION_PLAN',
  'CHM_TRAINING_READINESS',
  'CHM_RELEASE_NOTES',
  'CHM_POST_IMPLEMENTATION',
];

export const VALID_CHM_SIGNOFF_TRANSITIONS = {
  PENDING: ['CHANGE_MANAGER_APPROVED'],
  CHANGE_MANAGER_APPROVED: ['CAB_RELEASE_CERTIFIED'],
  CAB_RELEASE_CERTIFIED: [],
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

export function computeChmProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_chm_${digest.slice(0, 53)}`;
}

export function maskChmSecret(rawSecret) {
  if (!rawSecret) return 'chm_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('chm_sec_****_')) return str;
  return `chm_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Change Risk Classification & CAB Approval Evaluator
 */
export function evaluateChangeRiskAndApproval(input = {}) {
  const riskTier = String(input.risk_tier || 'MEDIUM').toUpperCase();
  const cabRequired = riskTier === 'HIGH' || riskTier === 'CRITICAL' || Boolean(input.require_cab_for_high_risk);
  const cabApproved = Boolean(input.cab_approved);
  const rollbackVerified = Boolean(input.rollback_verified);

  if (!rollbackVerified) {
    return {
      risk_tier: riskTier,
      cab_required: cabRequired,
      cab_approved: cabApproved,
      rollback_verified: false,
      approved: false,
      outcome: 'ERR_CHM_ROLLBACK_MISSING',
    };
  }
  if (cabRequired && !cabApproved) {
    return {
      risk_tier: riskTier,
      cab_required: true,
      cab_approved: false,
      rollback_verified: true,
      approved: false,
      outcome: 'ERR_CHM_CAB_UNAPPROVED',
    };
  }
  return {
    risk_tier: riskTier,
    cab_required: cabRequired,
    cab_approved: cabApproved,
    rollback_verified: true,
    approved: true,
    outcome: 'CAB_GOVERNANCE_VERIFIED',
  };
}

/**
 * 2. Stakeholder Communication Lead-Time Evaluator
 */
export function evaluateCommunicationLeadTime(input = {}) {
  const changeType = String(input.change_type || 'NORMAL').toUpperCase();
  const noticeHours = Number(input.notice_hours ?? 0);
  const minNoticeHours = Number(input.min_notice_hours ?? 48);

  if (changeType === 'EMERGENCY') {
    const postNoticeWithin1h = Boolean(input.post_notice_within_1h);
    return {
      change_type: changeType,
      notice_hours: noticeHours,
      min_notice_hours: 0,
      compliant: postNoticeWithin1h,
      outcome: postNoticeWithin1h ? 'EMERGENCY_NOTICE_COMPLIANT' : 'ERR_CHM_EMERGENCY_NOTICE_LATE',
    };
  }

  const compliant = noticeHours >= minNoticeHours;
  return {
    change_type: changeType,
    notice_hours: noticeHours,
    min_notice_hours: minNoticeHours,
    compliant,
    outcome: compliant ? 'NOTICE_LEAD_TIME_COMPLIANT' : 'ERR_CHM_INSUFFICIENT_NOTICE',
  };
}

/**
 * 3. Role-Based Training Completion Gate Evaluator
 */
export function evaluateTrainingCompletionGate(input = {}) {
  const roleImpacting = input.role_impacting !== false;
  const pct = Number(input.training_completion_pct ?? 0);
  const minPct = Number(input.min_training_pct ?? 95);

  if (!roleImpacting) {
    return {
      role_impacting: false,
      training_completion_pct: pct,
      min_training_pct: minPct,
      compliant: true,
      outcome: 'TRAINING_NOT_REQUIRED',
    };
  }

  const compliant = pct >= minPct && pct <= 100;
  return {
    role_impacting: true,
    training_completion_pct: pct,
    min_training_pct: minPct,
    compliant,
    outcome: compliant ? 'TRAINING_GATE_PASSED' : 'ERR_CHM_TRAINING_INCOMPLETE',
  };
}

/**
 * 4. Release Notes Completeness Evaluator
 */
export function evaluateReleaseNotesCompleteness(input = {}) {
  const hasVersion = Boolean(String(input.release_version || '').trim());
  const hasSummary = Boolean(String(input.summary || '').trim());
  const breakingDisclosed = input.breaking_changes_disclosed !== false;
  const hasRollbackLink = Boolean(String(input.rollback_link || '').trim());

  const complete = hasVersion && hasSummary && breakingDisclosed && hasRollbackLink;
  return {
    has_version: hasVersion,
    has_summary: hasSummary,
    breaking_changes_disclosed: breakingDisclosed,
    has_rollback_link: hasRollbackLink,
    complete,
    outcome: complete ? 'RELEASE_NOTES_COMPLETE' : 'ERR_CHM_RELEASE_NOTES_INCOMPLETE',
  };
}

/**
 * 5. Overall Change Release Readiness Evaluator
 */
export function evaluateChangeReleaseReadiness(input = {}) {
  const controls = Array.isArray(input.controls) ? input.controls : [];
  const failingControls = controls.filter((c) => c.control_status === 'FAIL').length;

  const cabEval = evaluateChangeRiskAndApproval(input);
  const commEval = evaluateCommunicationLeadTime(input);
  const trainEval = evaluateTrainingCompletionGate(input);
  const notesEval = evaluateReleaseNotesCompleteness(input);
  const pirVerified = input.pir_verified !== false;

  const ready =
    failingControls === 0 &&
    cabEval.approved &&
    commEval.compliant &&
    trainEval.compliant &&
    notesEval.complete &&
    pirVerified;

  let blockingReason = null;
  if (failingControls > 0) blockingReason = 'ERR_CHM_CONTROL_FAILURE';
  else if (!cabEval.approved) blockingReason = cabEval.outcome;
  else if (!commEval.compliant) blockingReason = commEval.outcome;
  else if (!trainEval.compliant) blockingReason = trainEval.outcome;
  else if (!notesEval.complete) blockingReason = notesEval.outcome;
  else if (!pirVerified) blockingReason = 'ERR_CHM_PIR_OPEN';

  return {
    ready,
    failing_controls: failingControls,
    cab_approved: cabEval.approved,
    communication_compliant: commEval.compliant,
    training_compliant: trainEval.compliant,
    release_notes_complete: notesEval.complete,
    pir_verified: pirVerified,
    blocking_reason: blockingReason,
    outcome: ready ? 'CHANGE_RELEASE_READY' : blockingReason,
  };
}

const DOMAIN_METADATA = {
  CHM_CAB_GOVERNANCE: {
    domain_name: 'CAB Governance & Risk Classification',
    owner_role: 'CAB_Chair',
  },
  CHM_COMMUNICATION_PLAN: {
    domain_name: 'Stakeholder Communication & Notice Windows',
    owner_role: 'Change_Manager',
  },
  CHM_TRAINING_READINESS: {
    domain_name: 'Role-Based Training & SOP Enablement',
    owner_role: 'Clinical_Ops_Trainer',
  },
  CHM_RELEASE_NOTES: {
    domain_name: 'Versioned Release Notes & Rollback Links',
    owner_role: 'Release_Lead',
  },
  CHM_POST_IMPLEMENTATION: {
    domain_name: 'Post-Implementation Review (PIR) & Closure',
    owner_role: 'Change_Manager',
  },
};

function createSeedControls() {
  const now = new Date().toISOString();
  return [
    {
      control_code: 'CHM-CAB-01',
      domain_code: 'CHM_CAB_GOVERNANCE',
      title: 'Standard vs Normal vs Emergency Risk Classification',
      control_status: 'PASS',
      owner_role: 'CAB_Chair',
      evidence_summary: 'Every change ticket classified into LOW/MEDIUM/HIGH/CRITICAL with impact matrix.',
      notice_hours: 72,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-CAB-02',
      domain_code: 'CHM_CAB_GOVERNANCE',
      title: 'Peer Review & Verified Rollback Plan Gate',
      control_status: 'PASS',
      owner_role: 'Release_Lead',
      evidence_summary: '100% of production PRs include peer approval + tested down-migration script.',
      notice_hours: 72,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-COM-01',
      domain_code: 'CHM_COMMUNICATION_PLAN',
      title: '48-Hour Advance Stakeholder Maintenance Notice',
      control_status: 'PASS',
      owner_role: 'Change_Manager',
      evidence_summary: 'Facility Admins & Scheduling Leads notified >= 48h prior to maintenance windows.',
      notice_hours: 48,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-COM-02',
      domain_code: 'CHM_COMMUNICATION_PLAN',
      title: 'Emergency Change Post-Deploy Notification SLA',
      control_status: 'PASS',
      owner_role: 'Change_Manager',
      evidence_summary: 'Emergency hotfix alerts dispatched to executive & clinical stakeholders within 30m.',
      notice_hours: 48,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-TRN-01',
      domain_code: 'CHM_TRAINING_READINESS',
      title: 'Role-Based SOP & Quick-Reference Enablement',
      control_status: 'PASS',
      owner_role: 'Clinical_Ops_Trainer',
      evidence_summary: 'Updated SOP guides published for Billing, Coding, Scheduling & OR Staff.',
      notice_hours: 48,
      training_pct: 98.5,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-TRN-02',
      domain_code: 'CHM_TRAINING_READINESS',
      title: '95% Training Completion Gate Prior to Cutover',
      control_status: 'PASS',
      owner_role: 'Clinical_Ops_Trainer',
      evidence_summary: 'LMS completion verified at 98.5% (>= 95% threshold) across active facility staff.',
      notice_hours: 48,
      training_pct: 98.5,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-REL-01',
      domain_code: 'CHM_RELEASE_NOTES',
      title: 'Semantic Versioned Release Notes & User Impact Summary',
      control_status: 'PASS',
      owner_role: 'Release_Lead',
      evidence_summary: 'Release v2026.12.02 published with clinical/billing impact & migration summary.',
      notice_hours: 48,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-REL-02',
      domain_code: 'CHM_RELEASE_NOTES',
      title: 'Breaking-Change Disclosure & Linked Rollback Runbook',
      control_status: 'PASS',
      owner_role: 'Release_Lead',
      evidence_summary: 'Breaking API/schema notes and rollback runbook URLs attached to release manifest.',
      notice_hours: 48,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-PIR-01',
      domain_code: 'CHM_POST_IMPLEMENTATION',
      title: 'Post-Implementation Review (PIR) Telemetry Check',
      control_status: 'PASS',
      owner_role: 'Change_Manager',
      evidence_summary: '48h post-release error rate < 0.05% and P95 latency within baseline SLA.',
      notice_hours: 48,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
    {
      control_code: 'CHM-PIR-02',
      domain_code: 'CHM_POST_IMPLEMENTATION',
      title: 'Change Ticket Closure & Immutable Audit Provenance',
      control_status: 'PASS',
      owner_role: 'CAB_Chair',
      evidence_summary: 'All closed changes sealed with SHA-256 provenance and linked PIR sign-off.',
      notice_hours: 48,
      training_pct: 100,
      release_notes_verified: true,
      rollback_plan_verified: true,
      last_checked_at: now,
    },
  ];
}

function createSeedChangeRequests(facilityId) {
  const now = new Date().toISOString();
  return [
    {
      change_code: 'CHM-2026-001',
      title: 'Phase 19 Operations Suite Rollout (J0-J6)',
      change_type: 'NORMAL',
      risk_tier: 'HIGH',
      release_version: 'v2026.12.02',
      notice_hours: 72,
      training_completion_pct: 98.5,
      release_notes_complete: true,
      rollback_verified: true,
      cab_approved: true,
      pir_status: 'CLOSED',
      status: 'RELEASED',
      provenance_seal: computeChmProvenanceSeal({ facilityId, change_code: 'CHM-2026-001', ts: now }),
      created_at: now,
    },
    {
      change_code: 'CHM-2026-002',
      title: 'Cosmetic & Self-Pay Fee Override Checkbox + Zero Anesthesia Default',
      change_type: 'STANDARD',
      risk_tier: 'LOW',
      release_version: 'v2026.12.01',
      notice_hours: 48,
      training_completion_pct: 100,
      release_notes_complete: true,
      rollback_verified: true,
      cab_approved: true,
      pir_status: 'CLOSED',
      status: 'RELEASED',
      provenance_seal: computeChmProvenanceSeal({ facilityId, change_code: 'CHM-2026-002', ts: now }),
      created_at: now,
    },
    {
      change_code: 'CHM-2026-003',
      title: 'Payer Contract Effective-Date RLS Migration (164-169)',
      change_type: 'NORMAL',
      risk_tier: 'HIGH',
      release_version: 'v2026.11.28',
      notice_hours: 72,
      training_completion_pct: 96.0,
      release_notes_complete: true,
      rollback_verified: true,
      cab_approved: true,
      pir_status: 'CLOSED',
      status: 'RELEASED',
      provenance_seal: computeChmProvenanceSeal({ facilityId, change_code: 'CHM-2026-003', ts: now }),
      created_at: now,
    },
  ];
}

const facilityStore = new Map();

function ensureFacilityState(facilityInput) {
  const facilityId = normalizeFacilityId(facilityInput);
  if (facilityStore.has(facilityId)) {
    return facilityStore.get(facilityId);
  }

  const now = new Date().toISOString();
  const controls = createSeedControls();
  const changeRequests = createSeedChangeRequests(facilityId);

  const initialRun = {
    run_code: 'CHM-RUN-1001',
    executed_by: 'change_manager@ascanalyst.com',
    controls_checked: controls.length,
    controls_passed: controls.length,
    controls_failed: 0,
    min_notice_hours_observed: 48,
    min_training_pct_observed: 98.5,
    gate_result: 'PASS',
    provenance_seal: computeChmProvenanceSeal({ facilityId, run: 'CHM-RUN-1001', ts: now }),
    executed_at: now,
  };

  const state = {
    facilityId,
    config: {
      facility_id: facilityId,
      min_notice_hours: 48,
      min_training_pct: 95,
      require_cab_for_high_risk: true,
      require_release_notes: true,
      require_pir_closure: true,
      chm_secret_masked: 'chm_sec_****_9a2e',
      health_status: 'GOVERNED',
      updated_at: now,
    },
    controls,
    changeRequests,
    runs: [initialRun],
    signoffs: [
      {
        stage_code: 'PENDING',
        signer_role: 'Release_Lead',
        signer_email: 'release_lead@ascanalyst.com',
        status: 'COMPLETED',
        notes: 'Initial change package & release notes prepared.',
        provenance_seal: computeChmProvenanceSeal({ facilityId, stage: 'PENDING' }),
        signed_at: now,
      },
      {
        stage_code: 'CHANGE_MANAGER_APPROVED',
        signer_role: 'Change_Manager',
        signer_email: 'change_manager@ascanalyst.com',
        status: 'PENDING',
        notes: '',
        provenance_seal: null,
        signed_at: null,
      },
      {
        stage_code: 'CAB_RELEASE_CERTIFIED',
        signer_role: 'CAB_Chair',
        signer_email: 'cab_chair@ascanalyst.com',
        status: 'PENDING',
        notes: '',
        provenance_seal: null,
        signed_at: null,
      },
    ],
    currentSignoffStage: 'PENDING',
  };

  facilityStore.set(facilityId, state);
  return state;
}

function buildDomainSummaries(state) {
  return CANONICAL_CHM_DOMAINS.map((domainCode) => {
    const meta = DOMAIN_METADATA[domainCode];
    const items = state.controls.filter((c) => c.domain_code === domainCode);
    const passing = items.filter((c) => c.control_status === 'PASS').length;
    const failing = items.filter((c) => c.control_status === 'FAIL').length;
    return {
      facility_id: state.facilityId,
      domain_code: domainCode,
      domain_name: meta.domain_name,
      owner_role: meta.owner_role,
      total_controls: items.length,
      passing_controls: passing,
      failing_controls: failing,
      gate_status: failing > 0 ? 'FAIL' : 'PASS',
      last_verified_at: items[0]?.last_checked_at || new Date().toISOString(),
    };
  });
}

export async function getChmConfig(facilityInput) {
  const state = ensureFacilityState(facilityInput);
  return { ...state.config };
}

export async function updateChmConfig(facilityInput, patch = {}) {
  const state = ensureFacilityState(facilityInput);
  const nextNotice = Number(patch.min_notice_hours ?? state.config.min_notice_hours);
  const nextTraining = Number(patch.min_training_pct ?? state.config.min_training_pct);

  if (!Number.isFinite(nextNotice) || nextNotice < 1 || nextNotice > 720) {
    throw new Error('ERR_CHM_INVALID_CONFIG: min_notice_hours must be between 1 and 720.');
  }
  if (!Number.isFinite(nextTraining) || nextTraining < 50 || nextTraining > 100) {
    throw new Error('ERR_CHM_INVALID_CONFIG: min_training_pct must be between 50 and 100.');
  }

  state.config = {
    ...state.config,
    min_notice_hours: nextNotice,
    min_training_pct: nextTraining,
    require_cab_for_high_risk:
      patch.require_cab_for_high_risk ?? state.config.require_cab_for_high_risk,
    require_release_notes: patch.require_release_notes ?? state.config.require_release_notes,
    require_pir_closure: patch.require_pir_closure ?? state.config.require_pir_closure,
    updated_at: new Date().toISOString(),
  };

  return { ...state.config };
}

export async function getChmDomains(facilityInput) {
  const state = ensureFacilityState(facilityInput);
  return buildDomainSummaries(state);
}

export async function getChmControls(facilityInput, filters = {}) {
  const state = ensureFacilityState(facilityInput);
  const domainFilter = filters.domain_code || 'ALL';
  const statusFilter = filters.control_status || 'ALL';

  return state.controls
    .filter((c) => (domainFilter === 'ALL' ? true : c.domain_code === domainFilter))
    .filter((c) => (statusFilter === 'ALL' ? true : c.control_status === statusFilter))
    .map((c) => ({ ...c }));
}

export async function getChmChangeRequests(facilityInput) {
  const state = ensureFacilityState(facilityInput);
  return state.changeRequests.map((r) => ({ ...r }));
}

export async function getChmRuns(facilityInput) {
  const state = ensureFacilityState(facilityInput);
  return state.runs.map((r) => ({ ...r }));
}

export async function getChmSignoffs(facilityInput) {
  const state = ensureFacilityState(facilityInput);
  return state.signoffs.map((s) => ({ ...s }));
}

export async function getChmTelemetry(facilityInput) {
  const state = ensureFacilityState(facilityInput);
  const total = state.controls.length;
  const passing = state.controls.filter((c) => c.control_status === 'PASS').length;
  const failing = state.controls.filter((c) => c.control_status === 'FAIL').length;
  const minNoticeObserved = Math.min(...state.controls.map((c) => Number(c.notice_hours)));
  const minTrainingObserved = Math.min(...state.controls.map((c) => Number(c.training_pct)));

  const readiness = evaluateChangeReleaseReadiness({
    controls: state.controls,
    risk_tier: 'HIGH',
    require_cab_for_high_risk: state.config.require_cab_for_high_risk,
    cab_approved: true,
    rollback_verified: state.controls.every((c) => c.rollback_plan_verified),
    change_type: 'NORMAL',
    notice_hours: minNoticeObserved,
    min_notice_hours: state.config.min_notice_hours,
    role_impacting: true,
    training_completion_pct: minTrainingObserved,
    min_training_pct: state.config.min_training_pct,
    release_version: 'v2026.12.02',
    summary: 'Phase 19 Operations release',
    breaking_changes_disclosed: true,
    rollback_link: 'docs/phases/J6_CHANGE_MANAGEMENT.md#rollback',
    pir_verified: state.changeRequests.every((r) => r.pir_status === 'CLOSED'),
  });

  state.config.health_status = readiness.ready ? 'GOVERNED' : 'BLOCKED';

  return {
    facility_id: state.facilityId,
    total_controls: total,
    passing_controls: passing,
    failing_controls: failing,
    min_notice_hours_observed: minNoticeObserved,
    min_training_pct_observed: minTrainingObserved,
    total_change_requests: state.changeRequests.length,
    overall_gate: readiness.ready ? 'PASS' : 'FAIL',
    blocking_reason: readiness.blocking_reason,
    health_status: state.config.health_status,
    current_signoff_stage: state.currentSignoffStage,
  };
}

export async function executeChmAuditRun(facilityInput, options = {}) {
  const state = ensureFacilityState(facilityInput);
  const now = new Date().toISOString();
  const executedBy = options.executed_by || 'change_manager@ascanalyst.com';

  const passing = state.controls.filter((c) => c.control_status === 'PASS').length;
  const failing = state.controls.filter((c) => c.control_status === 'FAIL').length;
  const minNoticeObserved = Math.min(...state.controls.map((c) => Number(c.notice_hours)));
  const minTrainingObserved = Math.min(...state.controls.map((c) => Number(c.training_pct)));
  const gateResult = failing === 0 ? 'PASS' : 'FAIL';

  const runCode = `CHM-RUN-${1001 + state.runs.length}`;
  const run = {
    run_code: runCode,
    executed_by: executedBy,
    controls_checked: state.controls.length,
    controls_passed: passing,
    controls_failed: failing,
    min_notice_hours_observed: minNoticeObserved,
    min_training_pct_observed: minTrainingObserved,
    gate_result: gateResult,
    provenance_seal: computeChmProvenanceSeal({
      facilityId: state.facilityId,
      runCode,
      passing,
      failing,
      ts: now,
    }),
    executed_at: now,
  };

  state.runs = [run, ...state.runs];
  return { ...run };
}

export async function injectChmChangeProbe(facilityInput, controlCode, mode = 'BREACH') {
  const state = ensureFacilityState(facilityInput);
  const now = new Date().toISOString();
  const target = state.controls.find((c) => c.control_code === controlCode) || state.controls[0];

  if (mode === 'BREACH') {
    target.control_status = 'FAIL';
    target.notice_hours = 4;
    target.training_pct = 62.0;
    target.release_notes_verified = false;
    target.evidence_summary = `PROBE BREACH: ${target.control_code} failed notice/training/release-notes gate.`;
    target.last_checked_at = now;
    state.config.health_status = 'BLOCKED';
  } else {
    target.control_status = 'PASS';
    target.notice_hours = Math.max(48, state.config.min_notice_hours);
    target.training_pct = 98.5;
    target.release_notes_verified = true;
    target.rollback_plan_verified = true;
    target.evidence_summary = `RESTORED: ${target.control_code} verified within Change Management SLA.`;
    target.last_checked_at = now;
    const anyFail = state.controls.some((c) => c.control_status === 'FAIL');
    state.config.health_status = anyFail ? 'BLOCKED' : 'GOVERNED';
  }

  return {
    control_code: target.control_code,
    control_status: target.control_status,
    health_status: state.config.health_status,
    provenance_seal: computeChmProvenanceSeal({
      facilityId: state.facilityId,
      controlCode: target.control_code,
      mode,
      ts: now,
    }),
  };
}

export async function approveChmSignoff(facilityInput, payload = {}) {
  const state = ensureFacilityState(facilityInput);
  const targetStage = payload.stage_code;
  const notes = String(payload.notes || '').trim();
  const signerEmail = String(payload.signer_email || '').trim();

  if (!notes) {
    throw new Error('ERR_CHM_SIGNOFF_NOTES_REQUIRED: Sign-off notes are mandatory.');
  }

  const allowedNext = VALID_CHM_SIGNOFF_TRANSITIONS[state.currentSignoffStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_CHM_INVALID_SIGNOFF_TRANSITION: Cannot transition from ${state.currentSignoffStage} to ${targetStage}.`
    );
  }

  const telemetry = await getChmTelemetry(state.facilityId);
  if (telemetry.overall_gate !== 'PASS') {
    throw new Error(
      `ERR_CHM_GATE_BLOCKED: Cannot approve ${targetStage} while Change Management gate is FAIL (${telemetry.blocking_reason}).`
    );
  }

  const now = new Date().toISOString();
  const seal = computeChmProvenanceSeal({
    facilityId: state.facilityId,
    stage: targetStage,
    signerEmail,
    notes,
    ts: now,
  });

  state.signoffs = state.signoffs.map((s) =>
    s.stage_code === targetStage
      ? {
          ...s,
          status: 'APPROVED',
          signer_email: signerEmail || s.signer_email,
          notes,
          provenance_seal: seal,
          signed_at: now,
        }
      : s
  );
  state.currentSignoffStage = targetStage;

  return {
    stage_code: targetStage,
    status: 'APPROVED',
    provenance_seal: seal,
    signed_at: now,
  };
}

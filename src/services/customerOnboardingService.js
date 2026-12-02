/**
 * ==============================================================================
 * Service: customerOnboardingService.js
 * Module 19: Operations (Phase J0)
 * Description: Deterministic Customer Onboarding Workflow, RACI Responsibility
 *              Tracking, 30-Day Milestone Gating, Parallel Run Reconciliation &
 *              Sequential Implementation Lead -> Customer Go-Live Acceptance.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_ONB_MILESTONES = [
  'MILESTONE_CONTRACT_KICKOFF',
  'MILESTONE_DATA_CONNECTORS',
  'MILESTONE_MASTER_DATA_FEE_LOAD',
  'MILESTONE_PARALLEL_RUN_UAT',
  'MILESTONE_GO_LIVE_HANDOFF',
];

export const CANONICAL_RESPONSIBILITY_PARTIES = [
  'ASC_CUSTOMER',
  'ASCANALYST_IMPL',
  'SHARED',
];

export const VALID_ONB_SIGNOFF_TRANSITIONS = {
  PENDING: ['IMPL_LEAD_VERIFIED'],
  IMPL_LEAD_VERIFIED: ['CUSTOMER_GO_LIVE_ACCEPTED'],
  CUSTOMER_GO_LIVE_ACCEPTED: [],
};

function round2(val) {
  return Number((Number(val) || 0).toFixed(2));
}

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

export function computeOnbProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_onb_${digest.slice(0, 53)}`;
}

export function maskOnbSecret(rawSecret) {
  if (!rawSecret) return 'onb_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('onb_sec_****_')) return str;
  return `onb_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Onboarding Milestone Timeline Evaluator
 */
export function evaluateMilestoneTimeline(input = {}) {
  const currentDay = Number(input.current_day ?? 1);
  const targetDays = Number(input.target_go_live_days ?? 30);
  const completed = Number(input.completed_milestones ?? 0);
  const total = Number(input.total_milestones ?? 5);
  const onTrack = currentDay <= targetDays && (currentDay < targetDays || completed >= total);
  return {
    current_day: currentDay,
    target_go_live_days: targetDays,
    completed_milestones: completed,
    on_track: onTrack,
    outcome: onTrack ? 'ONBOARDING_ON_TRACK' : 'ERR_ONB_TIMELINE_SLIPPAGE',
  };
}

/**
 * 2. Responsibility Party Readiness Evaluator (ASC_CUSTOMER / ASCANALYST_IMPL / SHARED)
 */
export function evaluateResponsibilityReadiness(input = {}) {
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  const party = String(input.party || 'ASC_CUSTOMER');
  const partyTasks = tasks.filter((t) => t.responsibility_party === party);
  const incomplete = partyTasks.filter((t) => t.task_status !== 'COMPLETE').length;
  const passed = partyTasks.length > 0 && incomplete === 0;
  return {
    party,
    total_party_tasks: partyTasks.length,
    incomplete_tasks: incomplete,
    passed,
    outcome: passed ? 'PARTY_TASKS_COMPLETE' : 'ERR_ONB_PARTY_TASK_INCOMPLETE',
  };
}

/**
 * 3. BAA & Data Connector Prerequisite Gate
 */
export function evaluateConnectorAndBaaGate(input = {}) {
  const baaSigned = Boolean(input.baa_signed);
  const ehrConnected = Boolean(input.ehr_connected);
  const clearinghouseConnected = Boolean(input.clearinghouse_connected);
  const passed = baaSigned && ehrConnected && clearinghouseConnected;
  return {
    baa_signed: baaSigned,
    ehr_connected: ehrConnected,
    clearinghouse_connected: clearinghouseConnected,
    passed,
    outcome: passed ? 'CONNECTORS_AND_BAA_READY' : 'ERR_ONB_PREREQUISITE_MISSING',
  };
}

/**
 * 4. Parallel Run Financial Reconciliation Evaluator
 */
export function evaluateParallelRunReconciliation(input = {}) {
  const variance = Math.abs(Number(input.ledger_variance_usd ?? 0));
  const maxVariance = Number(input.max_variance_usd ?? 0.01);
  const uatSigned = Boolean(input.uat_signed);
  const passed = variance <= maxVariance && uatSigned;
  return {
    ledger_variance_usd: round2(variance),
    uat_signed: uatSigned,
    passed,
    outcome: passed ? 'PARALLEL_RUN_RECONCILED' : 'ERR_ONB_RECONCILIATION_VARIANCE',
  };
}

/**
 * 5. Final Customer Go-Live Handoff Gate
 */
export function evaluateGoLiveHandoffGate(input = {}) {
  const openP0 = Number(input.open_p0_blockers ?? 0);
  const completionPct = round2(input.completion_pct ?? 0);
  const baaSigned = Boolean(input.baa_signed);
  const ready = openP0 === 0 && completionPct >= 100 && baaSigned;
  return {
    ready,
    outcome: ready ? 'CUSTOMER_GO_LIVE_READY' : 'ERR_ONB_GO_LIVE_BLOCKED',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `onb-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    target_go_live_days: 30,
    require_baa_signed: true,
    require_parallel_reconciliation: true,
    max_open_p0_blockers: 0,
    onb_secret_masked: maskOnbSecret('onb_prod_kickoff_4d2b'),
    health_status: 'ON_TRACK',
    updated_at: '2026-12-02T09:55:00.000Z',
  };

  const taskDefs = [
    {
      id: 'onb-tsk-1',
      task_code: 'ONB-KCK-01',
      milestone_code: 'MILESTONE_CONTRACT_KICKOFF',
      task_title: 'Execute HIPAA BAA & Provision Multi-Tenant Facility Workspace',
      responsibility_party: 'SHARED',
      owner_role: 'Legal / Implementation Lead',
      severity: 'P0_CRITICAL',
      due_day: 2,
      deliverable_spec: 'Signed BAA on file & facility UUID isolated via RLS',
      evidence_note: 'BAA executed; Naples Surgery Center workspace provisioned',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-2',
      task_code: 'ONB-KCK-02',
      milestone_code: 'MILESTONE_CONTRACT_KICKOFF',
      task_title: 'Assign ASC Champions (Admin, Scheduler, Billing, Coder, CFO)',
      responsibility_party: 'ASC_CUSTOMER',
      owner_role: 'ASC Administrator',
      severity: 'P1_HIGH',
      due_day: 3,
      deliverable_spec: 'Named RACI owners & SSO/RBAC accounts activated',
      evidence_note: 'All 7 ASC persona leads provisioned with MFA',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-3',
      task_code: 'ONB-CON-01',
      milestone_code: 'MILESTONE_DATA_CONNECTORS',
      task_title: 'Configure SIS / HST EHR Case Log & OR Schedule Feed',
      responsibility_party: 'ASCANALYST_IMPL',
      owner_role: 'Data Integration Engineer',
      severity: 'P0_CRITICAL',
      due_day: 7,
      deliverable_spec: 'Nightly & intraday HL7/CSV sync passing schema validation',
      evidence_note: 'HST EHR connector synced 1,420 historical surgical cases',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-4',
      task_code: 'ONB-CON-02',
      milestone_code: 'MILESTONE_DATA_CONNECTORS',
      task_title: 'Connect Clearinghouse 837P / 835 ERA & Accounting Export',
      responsibility_party: 'SHARED',
      owner_role: 'Billing Lead / Integration Eng',
      severity: 'P0_CRITICAL',
      due_day: 10,
      deliverable_spec: '835 remittance & GL mapping verified with 0 unmapped payers',
      evidence_note: '837P/835 SFTP & QuickBooks/NetSuite GL mapping active',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-5',
      task_code: 'ONB-MST-01',
      milestone_code: 'MILESTONE_MASTER_DATA_FEE_LOAD',
      task_title: 'Load Operating Rooms, Surgeon Roster, Block Templates & Preference Cards',
      responsibility_party: 'ASC_CUSTOMER',
      owner_role: 'OR Scheduler / Clinical Dir',
      severity: 'P0_CRITICAL',
      due_day: 14,
      deliverable_spec: '100% active OR rooms, surgeons & implant trays verified',
      evidence_note: '4 ORs, 18 surgeons & 94 preference cards loaded',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-6',
      task_code: 'ONB-MST-02',
      milestone_code: 'MILESTONE_MASTER_DATA_FEE_LOAD',
      task_title: 'Ingest Payer Contracts, Medicare ASC Rates & MPPR/J8 Fee Schedules',
      responsibility_party: 'ASCANALYST_IMPL',
      owner_role: 'RCM Onboarding Specialist',
      severity: 'P0_CRITICAL',
      due_day: 18,
      deliverable_spec: 'Contracted fee schedules calibrated against 90-day 835s',
      evidence_note: '12 payer contracts & CMS ASC rates calibrated to $0.01',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-7',
      task_code: 'ONB-UAT-01',
      milestone_code: 'MILESTONE_PARALLEL_RUN_UAT',
      task_title: 'Execute 90-Day Historical P&L & A/R Parallel Run Reconciliation',
      responsibility_party: 'SHARED',
      owner_role: 'ASC CFO / Impl Lead',
      severity: 'P0_CRITICAL',
      due_day: 22,
      deliverable_spec: 'Gross-to-Net, NOI & A/R aging match legacy ledger <= $0.01',
      evidence_note: 'Parallel run reconciled with $0.00 variance',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-8',
      task_code: 'ONB-UAT-02',
      milestone_code: 'MILESTONE_PARALLEL_RUN_UAT',
      task_title: 'Complete Role-Based Staff Training & Multi-Persona UAT Sign-Off',
      responsibility_party: 'ASC_CUSTOMER',
      owner_role: 'All 7 ASC Personas',
      severity: 'P1_HIGH',
      due_day: 25,
      deliverable_spec: '100% persona training & Phase IA UAT sign-off recorded',
      evidence_note: '7/7 persona leads trained and UAT certified',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-9',
      task_code: 'ONB-GOL-01',
      milestone_code: 'MILESTONE_GO_LIVE_HANDOFF',
      task_title: 'Production Cutover, Live Daily Admin Brief & Alerting Verification',
      responsibility_party: 'ASCANALYST_IMPL',
      owner_role: 'Implementation Lead / SRE',
      severity: 'P0_CRITICAL',
      due_day: 28,
      deliverable_spec: 'Live production traffic, daily brief & SLA alerts active',
      evidence_note: 'Production cutover completed with 0 P0/P1 incidents',
      task_status: 'COMPLETE',
    },
    {
      id: 'onb-tsk-10',
      task_code: 'ONB-GOL-02',
      milestone_code: 'MILESTONE_GO_LIVE_HANDOFF',
      task_title: '30-Day Hypercare Exit & Customer Success Manager (CSM) Handoff',
      responsibility_party: 'SHARED',
      owner_role: 'CSM / ASC Administrator',
      severity: 'P1_HIGH',
      due_day: 30,
      deliverable_spec: 'Hypercare scorecard signed & steady-state cadence scheduled',
      evidence_note: 'Weekly executive business review cadence established',
      task_status: 'COMPLETE',
    },
  ];

  const tasks = taskDefs.map((td) => ({
    ...td,
    facility_id: facilityId,
    sha256_task_seal: computeOnbProvenanceSeal({
      code: td.task_code,
      milestone: td.milestone_code,
      status: td.task_status,
    }),
    last_verified_at: '2026-12-02T09:55:00.000Z',
  }));

  const milestoneMeta = [
    { id: 'onb-ms-1', milestone_code: 'MILESTONE_CONTRACT_KICKOFF', milestone_name: '1. Contract, BAA & Kickoff', owner_party: 'SHARED', target_day: 3 },
    { id: 'onb-ms-2', milestone_code: 'MILESTONE_DATA_CONNECTORS', milestone_name: '2. EHR & Clearinghouse Connectors', owner_party: 'ASCANALYST_IMPL', target_day: 10 },
    { id: 'onb-ms-3', milestone_code: 'MILESTONE_MASTER_DATA_FEE_LOAD', milestone_name: '3. Master Data & Fee Schedules', owner_party: 'ASC_CUSTOMER', target_day: 18 },
    { id: 'onb-ms-4', milestone_code: 'MILESTONE_PARALLEL_RUN_UAT', milestone_name: '4. Parallel Run & UAT Training', owner_party: 'SHARED', target_day: 25 },
    { id: 'onb-ms-5', milestone_code: 'MILESTONE_GO_LIVE_HANDOFF', milestone_name: '5. Go-Live & CSM Handoff', owner_party: 'SHARED', target_day: 30 },
  ];

  const milestones = milestoneMeta.map((mm) => {
    const mt = tasks.filter((t) => t.milestone_code === mm.milestone_code);
    const completed = mt.filter((t) => t.task_status === 'COMPLETE').length;
    const blocked = mt.filter((t) => t.task_status === 'BLOCKED').length;
    return {
      ...mm,
      facility_id: facilityId,
      total_tasks: mt.length,
      completed_tasks: completed,
      blocked_tasks: blocked,
      gate_status: blocked > 0 ? 'BLOCKED' : completed === mt.length ? 'COMPLETE' : 'IN_PROGRESS',
      last_verified_at: '2026-12-02T09:55:00.000Z',
    };
  });

  const blockers = [
    {
      id: 'onb-blk-1',
      facility_id: facilityId,
      blocker_code: 'ONB-BLK-001',
      milestone_code: 'MILESTONE_DATA_CONNECTORS',
      task_code: 'ONB-CON-02',
      severity: 'P1_HIGH',
      blocker_status: 'RESOLVED',
      summary: 'Clearinghouse SFTP IP allowlist updated for Naples Surgery Center 835 ERA feed.',
      reported_by: 'impl_lead@ascanalyst.com',
      sha256_blocker_seal: computeOnbProvenanceSeal({ code: 'ONB-BLK-001', status: 'RESOLVED' }),
      created_at: '2026-12-01T16:00:00.000Z',
      resolved_at: '2026-12-01T17:30:00.000Z',
    },
  ];

  const run1Id = 'onb-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'ONB-RUN-20261202-01',
      cohort_name: 'Naples Surgery Center Go-Live',
      tasks_evaluated: tasks.length,
      tasks_completed: tasks.length,
      tasks_blocked: 0,
      completion_pct: 100,
      open_p0_blockers: 0,
      gate_result: 'PASS',
      executed_by: 'impl_lead@ascanalyst.com',
      sha256_run_seal: computeOnbProvenanceSeal({ run_code: 'ONB-RUN-20261202-01', completed: 10 }),
      created_at: '2026-12-02T09:55:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'onbsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'IMPL_LEAD_VERIFIED',
      actor_email: 'impl_lead@ascanalyst.com',
      actor_role: 'Implementation Lead',
      notes: 'All 5 onboarding milestones (10/10 tasks) completed within 30-day target with $0.00 parallel run variance.',
      sha256_seal: computeOnbProvenanceSeal({ stage: 'IMPL_LEAD_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-02T09:56:00.000Z',
    },
  ];

  return { config, milestones, tasks, blockers, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeMilestones(store) {
  store.milestones = store.milestones.map((m) => {
    const mt = store.tasks.filter((t) => t.milestone_code === m.milestone_code);
    const completed = mt.filter((t) => t.task_status === 'COMPLETE').length;
    const blocked = mt.filter((t) => t.task_status === 'BLOCKED').length;
    return {
      ...m,
      total_tasks: mt.length,
      completed_tasks: completed,
      blocked_tasks: blocked,
      gate_status: mt.length === 0 ? 'PENDING' : blocked > 0 ? 'BLOCKED' : completed === mt.length ? 'COMPLETE' : 'IN_PROGRESS',
    };
  });

  const anyBlocked = store.tasks.some((t) => t.task_status !== 'COMPLETE');
  const openBlocker = store.blockers.some(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  );
  store.config.health_status = anyBlocked || openBlocker ? 'AT_RISK' : 'ON_TRACK';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getOnbConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateOnbConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const targetDays = Number(updates.target_go_live_days ?? store.config.target_go_live_days);
  const maxP0 = Number(updates.max_open_p0_blockers ?? store.config.max_open_p0_blockers);

  if (targetDays < 7 || targetDays > 180 || maxP0 < 0) {
    throw new Error('ERR_ONB_INVALID_CONFIG: Target go-live days must be 7..180 and max P0 blockers >= 0.');
  }

  store.config = {
    ...store.config,
    target_go_live_days: Math.round(targetDays),
    max_open_p0_blockers: Math.round(maxP0),
    require_baa_signed:
      updates.require_baa_signed !== undefined
        ? Boolean(updates.require_baa_signed)
        : store.config.require_baa_signed,
    require_parallel_reconciliation:
      updates.require_parallel_reconciliation !== undefined
        ? Boolean(updates.require_parallel_reconciliation)
        : store.config.require_parallel_reconciliation,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getOnbTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const completed = store.tasks.filter((t) => t.task_status === 'COMPLETE').length;
  const blocked = store.tasks.filter((t) => t.task_status === 'BLOCKED').length;
  const openBlockers = store.blockers.filter(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  ).length;
  const milestonesComplete = store.milestones.filter((m) => m.gate_status === 'COMPLETE').length;
  const completionPct = store.tasks.length > 0 ? round2((completed / store.tasks.length) * 100) : 0;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cohort_name: latest?.cohort_name || 'Naples Surgery Center Go-Live',
    milestones_complete: milestonesComplete,
    milestones_total: store.milestones.length,
    tasks_completed: completed,
    tasks_total: store.tasks.length,
    tasks_blocked: blocked,
    completion_pct: completionPct,
    open_p0_blockers: openBlockers,
    health_status: store.config.health_status,
    gate_result: blocked > 0 || openBlockers > 0 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getOnbMilestones(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.milestones.map((m) => ({ ...m }));
}

export async function getOnbTasks(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { milestone_code: milestoneCode, responsibility_party: party, task_status: status } = options;
  return store.tasks
    .filter((t) => !milestoneCode || milestoneCode === 'ALL' || t.milestone_code === milestoneCode)
    .filter((t) => !party || party === 'ALL' || t.responsibility_party === party)
    .filter((t) => !status || status === 'ALL' || t.task_status === status)
    .map((t) => ({ ...t }));
}

export async function getOnbBlockers(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { blocker_status: status } = options;
  return store.blockers
    .filter((b) => !status || status === 'ALL' || b.blocker_status === status)
    .map((b) => ({ ...b }));
}

export async function getOnbRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getOnbSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Onboarding Readiness Audit, Blocker Probe & Customer Go-Live Sign-Off
// ==============================================================================
export async function executeOnbReadinessRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let completed = 0;
  let blocked = 0;
  store.tasks = store.tasks.map((t) => {
    const ok = t.task_status === 'COMPLETE';
    if (ok) completed += 1;
    else blocked += 1;
    return {
      ...t,
      sha256_task_seal: computeOnbProvenanceSeal({
        code: t.task_code,
        milestone: t.milestone_code,
        status: t.task_status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeMilestones(store);
  const openBlockers = store.blockers.filter(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  ).length;
  const completionPct = store.tasks.length > 0 ? round2((completed / store.tasks.length) * 100) : 0;
  const gateResult = blocked > 0 || openBlockers > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `ONB-RUN-${Date.now().toString().slice(-6)}`;
  const cohortName = options.cohort_name || 'Naples Surgery Center Go-Live';
  const actor = options.executed_by || 'impl_lead@ascanalyst.com';

  const newRun = {
    id: `onb-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cohort_name: cohortName,
    tasks_evaluated: store.tasks.length,
    tasks_completed: completed,
    tasks_blocked: blocked,
    completion_pct: completionPct,
    open_p0_blockers: openBlockers,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeOnbProvenanceSeal({ runCode, cohortName, completed, blocked, openBlockers, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectOnbBlockerProbe(facilityInput, taskId, targetStatus = 'BLOCKED', summary = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.tasks.findIndex((t) => t.id === taskId || t.task_code === taskId);
  if (idx === -1) {
    throw new Error(`ERR_ONB_TASK_NOT_FOUND: Onboarding task '${taskId}' not found.`);
  }

  const target = store.tasks[idx];
  const now = new Date().toISOString();
  const normalizedStatus = targetStatus === 'COMPLETE' ? 'COMPLETE' : 'BLOCKED';

  const updated = {
    ...target,
    task_status: normalizedStatus,
    evidence_note:
      normalizedStatus === 'COMPLETE'
        ? target.deliverable_spec
        : summary || 'Onboarding Blocker Probe: Required deliverable or connector prerequisite missing.',
    sha256_task_seal: computeOnbProvenanceSeal({
      code: target.task_code,
      status: normalizedStatus,
      now,
    }),
    last_verified_at: now,
  };
  store.tasks[idx] = updated;

  if (normalizedStatus === 'BLOCKED') {
    const newBlocker = {
      id: `onb-blk-${Date.now()}`,
      facility_id: store.config.facility_id,
      blocker_code: `ONB-BLK-${String(store.blockers.length + 1).padStart(3, '0')}`,
      milestone_code: target.milestone_code,
      task_code: target.task_code,
      severity: target.severity === 'P0_CRITICAL' ? 'P0_CRITICAL' : 'P1_HIGH',
      blocker_status: 'OPEN',
      summary: updated.evidence_note,
      reported_by: 'impl_lead@ascanalyst.com',
      sha256_blocker_seal: computeOnbProvenanceSeal({ task_code: target.task_code, status: 'OPEN', now }),
      created_at: now,
      resolved_at: null,
    };
    store.blockers.unshift(newBlocker);
  } else {
    store.blockers = store.blockers.map((b) =>
      b.task_code === target.task_code && b.blocker_status === 'OPEN'
        ? { ...b, blocker_status: 'RESOLVED', resolved_at: now }
        : b
    );
  }

  recomputeMilestones(store);
  return { ...updated };
}

export async function approveOnbSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_ONB_RUN_NOT_FOUND: No onboarding readiness run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_ONB_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_ONB_INVALID_TRANSITION: Cannot transition onboarding sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_ONB_NOTE_REQUIRED: Onboarding sign-off rationale must be at least 5 characters.'
    );
  }

  const hasIncomplete = store.tasks.some((t) => t.task_status !== 'COMPLETE');
  const openBlockers = store.blockers.some(
    (b) => b.blocker_status === 'OPEN' && (b.severity === 'P0_CRITICAL' || b.severity === 'P1_HIGH')
  );
  if (hasIncomplete || openBlockers) {
    throw new Error(
      'ERR_ONB_BLOCKED_BY_INCOMPLETE_TASKS: Cannot accept customer go-live while onboarding tasks are blocked or P0/P1 blockers remain open.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CUSTOMER_GO_LIVE_ACCEPTED' ? 'admin@naplessurgery.com' : 'impl_lead@ascanalyst.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CUSTOMER_GO_LIVE_ACCEPTED' ? 'ASC Executive Sponsor' : 'Implementation Lead');

  const signoff = {
    id: `onbsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeOnbProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_ONB_MILESTONES,
  CANONICAL_RESPONSIBILITY_PARTIES,
  VALID_ONB_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeOnbProvenanceSeal,
  maskOnbSecret,
  evaluateMilestoneTimeline,
  evaluateResponsibilityReadiness,
  evaluateConnectorAndBaaGate,
  evaluateParallelRunReconciliation,
  evaluateGoLiveHandoffGate,
  getOnbConfig,
  updateOnbConfig,
  getOnbTelemetry,
  getOnbMilestones,
  getOnbTasks,
  getOnbBlockers,
  getOnbRuns,
  getOnbSignoffs,
  executeOnbReadinessRun,
  injectOnbBlockerProbe,
  approveOnbSignoff,
};

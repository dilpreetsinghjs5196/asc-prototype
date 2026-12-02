/**
 * ==============================================================================
 * Service: uatPlanService.js
 * Module 18: QA & Production Readiness (Phase IA)
 * Description: Deterministic User Acceptance Testing (UAT) Verification Engine
 *              covering all 7 ASC personas (Admin, Scheduler, Billing, Coder,
 *              Finance, Clinical, Surgeon), defect blocker gating, RBAC
 *              persona boundaries, UAT cycle execution, and sequential
 *              UAT Lead -> Executive Go-Live Sign-Off certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_UAT_PERSONAS = [
  'PERSONA_ADMIN',
  'PERSONA_SCHEDULER',
  'PERSONA_BILLING',
  'PERSONA_CODER',
  'PERSONA_FINANCE',
  'PERSONA_CLINICAL',
  'PERSONA_SURGEON',
];

export const CANONICAL_UAT_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_UAT_SIGNOFF_TRANSITIONS = {
  PENDING: ['UAT_LEAD_VERIFIED'],
  UAT_LEAD_VERIFIED: ['EXECUTIVE_GO_LIVE_APPROVED'],
  EXECUTIVE_GO_LIVE_APPROVED: [],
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

export function computeUatProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_uat_${digest.slice(0, 53)}`;
}

export function maskUatSecret(rawSecret) {
  if (!rawSecret) return 'uat_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('uat_sec_****_')) return str;
  return `uat_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Persona Coverage Evaluator across all 7 canonical ASC roles
 */
export function evaluatePersonaCoverage(input = {}) {
  const tracks = Array.isArray(input.persona_tracks) ? input.persona_tracks : [];
  const minCoverage = Number(input.min_coverage_pct ?? 100);
  const coveredSet = new Set(
    tracks
      .filter((t) => Number(t.total_scenarios) > 0 && Number(t.failed_scenarios) === 0 && Number(t.blocked_scenarios) === 0)
      .map((t) => t.persona_code)
  );
  const coveredCount = CANONICAL_UAT_PERSONAS.filter((p) => coveredSet.has(p)).length;
  const coveragePct = round2((coveredCount / CANONICAL_UAT_PERSONAS.length) * 100);
  const passed = coveragePct >= minCoverage;

  return {
    covered_personas: coveredCount,
    total_personas: CANONICAL_UAT_PERSONAS.length,
    coverage_pct: coveragePct,
    passed,
    outcome: passed ? 'COVERAGE_COMPLETE' : 'ERR_UAT_INCOMPLETE_PERSONA_COVERAGE',
  };
}

/**
 * 2. P0/P1 Defect Blocker Gate Evaluator
 */
export function evaluateDefectGate(input = {}) {
  const defects = Array.isArray(input.defects) ? input.defects : [];
  const maxOpenP0 = Number(input.max_open_p0 ?? 0);
  const maxOpenP1 = Number(input.max_open_p1 ?? 0);

  const openP0 = defects.filter((d) => d.defect_status === 'OPEN' && d.severity === 'P0_CRITICAL').length;
  const openP1 = defects.filter((d) => d.defect_status === 'OPEN' && d.severity === 'P1_HIGH').length;
  const passed = openP0 <= maxOpenP0 && openP1 <= maxOpenP1;

  return {
    open_p0: openP0,
    open_p1: openP1,
    passed,
    outcome: passed ? 'DEFECT_GATE_CLEAR' : 'ERR_UAT_P0_P1_BLOCKER',
  };
}

/**
 * 3. Scenario Sign-off Readiness Evaluator
 */
export function evaluateScenarioSignoffReadiness(input = {}) {
  const scenarios = Array.isArray(input.scenarios) ? input.scenarios : [];
  const total = scenarios.length;
  const passedCount = scenarios.filter((s) => s.scenario_status === 'PASS').length;
  const failedCount = scenarios.filter((s) => s.scenario_status === 'FAIL' || s.scenario_status === 'BLOCKED').length;
  const ready = total > 0 && failedCount === 0 && passedCount === total;

  return {
    total_scenarios: total,
    passed_scenarios: passedCount,
    failed_scenarios: failedCount,
    ready,
    outcome: ready ? 'UAT_SCENARIOS_READY' : 'ERR_UAT_SCENARIO_FAILURE',
  };
}

/**
 * 4. Persona RBAC Boundary Verifier
 */
export function evaluateRbacPersonaBoundary(input = {}) {
  const personaCode = String(input.persona_code || '');
  const allowedPersonas = Array.isArray(input.allowed_personas) ? input.allowed_personas : [];
  const authorized = CANONICAL_UAT_PERSONAS.includes(personaCode) && allowedPersonas.includes(personaCode);

  return {
    persona_code: personaCode,
    authorized,
    outcome: authorized ? 'RBAC_BOUNDARY_OK' : 'ERR_UAT_UNAUTHORIZED_PERSONA',
  };
}

/**
 * 5. Executive Go-Live Readiness Gate
 */
export function evaluateExecutiveGoLiveReadiness(input = {}) {
  const coverageOk = Boolean(input.coverage_ok);
  const defectGateOk = Boolean(input.defect_gate_ok);
  const allSigned = Boolean(input.all_personas_signed);
  const ready = coverageOk && defectGateOk && allSigned;

  return {
    ready,
    outcome: ready ? 'GO_LIVE_READY' : 'ERR_UAT_GO_LIVE_BLOCKED',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `uat-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    min_persona_coverage_pct: 100,
    max_open_p0_defects: 0,
    max_open_p1_defects: 0,
    require_all_7_personas_signed: true,
    uat_secret_masked: maskUatSecret('uat_prod_token_9f4a'),
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T14:40:00.000Z',
  };

  const scenarioDefs = [
    {
      id: 'uat-scn-1',
      scenario_code: 'UAT-ADM-01',
      persona_code: 'PERSONA_ADMIN',
      scenario_title: 'Facility Provisioning, RBAC Role Matrix & Audit Trail Review',
      workflow_module: 'Facility Management & RBAC',
      severity: 'P0_CRITICAL',
      expected_outcome: 'Admin creates user role, enforces facility RLS & exports audit log',
      actual_outcome: 'Role provisioned; RLS verified; audit entry sealed',
      scenario_status: 'PASS',
      tester_email: 'admin@naplessurgery.com',
    },
    {
      id: 'uat-scn-2',
      scenario_code: 'UAT-ADM-02',
      persona_code: 'PERSONA_ADMIN',
      scenario_title: 'PHI Export Redaction & Inactivity Session Timeout Guard',
      workflow_module: 'Security & Governance',
      severity: 'P1_HIGH',
      expected_outcome: 'Non-privileged export masks SSN/MRN and locks idle session',
      actual_outcome: 'Safe Harbor masking active; 15m idle lock verified',
      scenario_status: 'PASS',
      tester_email: 'admin@naplessurgery.com',
    },
    {
      id: 'uat-scn-3',
      scenario_code: 'UAT-SCH-01',
      persona_code: 'PERSONA_SCHEDULER',
      scenario_title: 'OR Block Assignment, Turnover Buffer & CP-SAT Re-Optimization',
      workflow_module: 'OR Block Schedule & Optimizer',
      severity: 'P0_CRITICAL',
      expected_outcome: 'Zero OR double-bookings; 15m turnover enforced; +14% NOI uplift',
      actual_outcome: 'Zero conflicts; 15m turnover enforced; +14.2% NOI uplift',
      scenario_status: 'PASS',
      tester_email: 'scheduler@naplessurgery.com',
    },
    {
      id: 'uat-scn-4',
      scenario_code: 'UAT-SCH-02',
      persona_code: 'PERSONA_SCHEDULER',
      scenario_title: 'Same-Day Cancellation Backfill & Surgeon Notification',
      workflow_module: 'Case Cancellations',
      severity: 'P1_HIGH',
      expected_outcome: 'Cancelled slot triggers waitlist backfill without surgeon overlap',
      actual_outcome: 'Waitlist case slotted in 420ms with clean block check',
      scenario_status: 'PASS',
      tester_email: 'scheduler@naplessurgery.com',
    },
    {
      id: 'uat-scn-5',
      scenario_code: 'UAT-BIL-01',
      persona_code: 'PERSONA_BILLING',
      scenario_title: '837P Claim Scrub, 835 ERA Auto-Posting & Variance Flagging',
      workflow_module: 'Claims & Remittance (RCM)',
      severity: 'P0_CRITICAL',
      expected_outcome: 'ERA payment posts cleanly; underpayment > $25 flags variance',
      actual_outcome: 'ERA posted; $48.50 payer variance flagged to workqueue',
      scenario_status: 'PASS',
      tester_email: 'billing@naplessurgery.com',
    },
    {
      id: 'uat-scn-6',
      scenario_code: 'UAT-BIL-02',
      persona_code: 'PERSONA_BILLING',
      scenario_title: 'Denial Appeal Packet Generation & 6-Bucket A/R Roll-Forward',
      workflow_module: 'Denial & AR Report',
      severity: 'P1_HIGH',
      expected_outcome: 'Appeal packet links EOB/CPT lineage; A/R roll-forward balances to $0.00',
      actual_outcome: 'Appeal packet exported; A/R conservation diff $0.00',
      scenario_status: 'PASS',
      tester_email: 'billing@naplessurgery.com',
    },
    {
      id: 'uat-scn-7',
      scenario_code: 'UAT-COD-01',
      persona_code: 'PERSONA_CODER',
      scenario_title: 'MPPR 50% Secondary Procedure Reduction & J8 Device-Intensive Offset',
      workflow_module: 'CPT Coding & Fee Schedule',
      severity: 'P0_CRITICAL',
      expected_outcome: 'Secondary CPT ranked 50%; J8 device offset applied accurately',
      actual_outcome: 'MPPR 50% & J8 offset verified against Medicare ASC schedule',
      scenario_status: 'PASS',
      tester_email: 'coder@naplessurgery.com',
    },
    {
      id: 'uat-scn-8',
      scenario_code: 'UAT-COD-02',
      persona_code: 'PERSONA_CODER',
      scenario_title: 'ICD-10 / CPT Medical Necessity & Modifier 59/RT/LT Validation',
      workflow_module: 'Surgical Case Log Coding',
      severity: 'P1_HIGH',
      expected_outcome: 'Missing laterality modifier blocks claim release pre-837P',
      actual_outcome: 'Missing RT/LT blocked cleanly with deterministic edit code',
      scenario_status: 'PASS',
      tester_email: 'coder@naplessurgery.com',
    },
    {
      id: 'uat-scn-9',
      scenario_code: 'UAT-FIN-01',
      persona_code: 'PERSONA_FINANCE',
      scenario_title: 'Gross-to-Net Waterfall, Management P&L & Break-Even CVP Reconciliation',
      workflow_module: 'Executive P&L & Finance',
      severity: 'P0_CRITICAL',
      expected_outcome: 'Net Revenue - Direct Costs - OR Overhead equals NOI to $0.01',
      actual_outcome: 'P&L and Board Package reconciled to $0.00 variance',
      scenario_status: 'PASS',
      tester_email: 'cfo@naplessurgery.com',
    },
    {
      id: 'uat-scn-10',
      scenario_code: 'UAT-FIN-02',
      persona_code: 'PERSONA_FINANCE',
      scenario_title: 'Rolling 13-Week Cash Forecast & Payer Contract Yield Drilldown',
      workflow_module: 'Cash Forecast & Payer Scorecard',
      severity: 'P1_HIGH',
      expected_outcome: 'Cash collections + A/R DSO match ledger & payer contract rates',
      actual_outcome: 'DSO 31.4 days and contract yield verified',
      scenario_status: 'PASS',
      tester_email: 'cfo@naplessurgery.com',
    },
    {
      id: 'uat-scn-11',
      scenario_code: 'UAT-CLN-01',
      persona_code: 'PERSONA_CLINICAL',
      scenario_title: 'Pre-Op Readiness Checklist, Implant Tray Allocation & Case Turnaround',
      workflow_module: 'Clinical Case Readiness',
      severity: 'P0_CRITICAL',
      expected_outcome: 'Missing implant tray alerts clinical lead 24h prior to DOS',
      actual_outcome: 'Tray shortage surfaced in readiness queue with zero delay',
      scenario_status: 'PASS',
      tester_email: 'clinical_dir@naplessurgery.com',
    },
    {
      id: 'uat-scn-12',
      scenario_code: 'UAT-CLN-02',
      persona_code: 'PERSONA_CLINICAL',
      scenario_title: 'PACU Recovery Milestone Timestamps & Anesthesia Staffing Ratio',
      workflow_module: 'Operating Room Master',
      severity: 'P1_HIGH',
      expected_outcome: 'Wheels-In/Out and PACU discharge timestamps persist cleanly',
      actual_outcome: 'All clinical timestamps validated and sealed',
      scenario_status: 'PASS',
      tester_email: 'clinical_dir@naplessurgery.com',
    },
    {
      id: 'uat-scn-13',
      scenario_code: 'UAT-SRG-01',
      persona_code: 'PERSONA_SURGEON',
      scenario_title: 'Surgeon Block Utilization Scorecard & Case Contribution Margin View',
      workflow_module: 'Surgeon Analytics',
      severity: 'P0_CRITICAL',
      expected_outcome: 'Surgeon sees own block utilization & case margin without cross-tenant leak',
      actual_outcome: 'Utilization 84.6% & case margin rendered accurately',
      scenario_status: 'PASS',
      tester_email: 'surgeon_lead@naplessurgery.com',
    },
    {
      id: 'uat-scn-14',
      scenario_code: 'UAT-SRG-02',
      persona_code: 'PERSONA_SURGEON',
      scenario_title: 'Preference Card Supply Cost Drilldown & AI Co-Pilot Grounded Q&A',
      workflow_module: 'Preference Cards & AI Analyst',
      severity: 'P1_HIGH',
      expected_outcome: 'AI Analyst cites exact preference card cost with zero hallucination',
      actual_outcome: '100% grounded citation returned for orthopedic tray cost',
      scenario_status: 'PASS',
      tester_email: 'surgeon_lead@naplessurgery.com',
    },
  ];

  const cases = scenarioDefs.map((sd) => ({
    ...sd,
    facility_id: facilityId,
    sha256_scenario_seal: computeUatProvenanceSeal({
      code: sd.scenario_code,
      persona: sd.persona_code,
      status: sd.scenario_status,
    }),
    last_verified_at: '2026-12-01T14:40:00.000Z',
  }));

  const trackMeta = [
    { persona_code: 'PERSONA_ADMIN', persona_label: 'Facility Admin', role_owner: 'super_admin / org_admin', reviewer_email: 'admin@naplessurgery.com' },
    { persona_code: 'PERSONA_SCHEDULER', persona_label: 'OR Scheduler', role_owner: 'scheduler', reviewer_email: 'scheduler@naplessurgery.com' },
    { persona_code: 'PERSONA_BILLING', persona_label: 'Billing Specialist', role_owner: 'billing_specialist', reviewer_email: 'billing@naplessurgery.com' },
    { persona_code: 'PERSONA_CODER', persona_label: 'Certified Coder', role_owner: 'coder', reviewer_email: 'coder@naplessurgery.com' },
    { persona_code: 'PERSONA_FINANCE', persona_label: 'Finance / CFO', role_owner: 'finance_cfo', reviewer_email: 'cfo@naplessurgery.com' },
    { persona_code: 'PERSONA_CLINICAL', persona_label: 'Clinical Director', role_owner: 'clinical_director', reviewer_email: 'clinical_dir@naplessurgery.com' },
    { persona_code: 'PERSONA_SURGEON', persona_label: 'Attending Surgeon', role_owner: 'surgeon', reviewer_email: 'surgeon_lead@naplessurgery.com' },
  ];

  const personaTracks = trackMeta.map((tm) => {
    const sc = cases.filter((c) => c.persona_code === tm.persona_code);
    const passed = sc.filter((c) => c.scenario_status === 'PASS').length;
    const failed = sc.filter((c) => c.scenario_status === 'FAIL').length;
    const blocked = sc.filter((c) => c.scenario_status === 'BLOCKED').length;
    return {
      id: `uat-trk-${tm.persona_code.toLowerCase()}`,
      facility_id: facilityId,
      ...tm,
      total_scenarios: sc.length,
      passed_scenarios: passed,
      failed_scenarios: failed,
      blocked_scenarios: blocked,
      gate_status: failed > 0 || blocked > 0 ? 'FAIL_BLOCKED' : 'PASS',
      last_executed_at: '2026-12-01T14:40:00.000Z',
    };
  });

  const defects = [
    {
      id: 'uat-def-1',
      facility_id: facilityId,
      defect_code: 'UAT-DEF-001',
      persona_code: 'PERSONA_SCHEDULER',
      scenario_code: 'UAT-SCH-01',
      severity: 'P1_HIGH',
      defect_status: 'RESOLVED',
      summary: 'OR block surgeon name contrast in dark theme verified and resolved prior to UAT freeze.',
      reported_by: 'scheduler@naplessurgery.com',
      sha256_defect_seal: computeUatProvenanceSeal({ code: 'UAT-DEF-001', status: 'RESOLVED' }),
      created_at: '2026-12-01T10:15:00.000Z',
      resolved_at: '2026-12-01T11:30:00.000Z',
    },
  ];

  const run1Id = 'uat-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'UAT-RUN-20261201-01',
      scenarios_executed: cases.length,
      scenarios_passed: cases.filter((c) => c.scenario_status === 'PASS').length,
      scenarios_failed: 0,
      personas_covered: 7,
      open_p0_p1_defects: 0,
      gate_result: 'PASS',
      executed_by: 'uat_lead@naplessurgery.com',
      sha256_run_seal: computeUatProvenanceSeal({ run_code: 'UAT-RUN-20261201-01', passed: 14 }),
      created_at: '2026-12-01T14:40:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'uatsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'UAT_LEAD_VERIFIED',
      actor_email: 'uat_lead@naplessurgery.com',
      actor_role: 'UAT Program Lead',
      notes: 'All 7 personas (Admin, Scheduler, Billing, Coder, Finance, Clinical, Surgeon) passed 14/14 UAT scenarios.',
      sha256_seal: computeUatProvenanceSeal({ stage: 'UAT_LEAD_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T14:42:00.000Z',
    },
  ];

  return { config, personaTracks, scenarios: cases, defects, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputePersonaTracks(store) {
  store.personaTracks = store.personaTracks.map((t) => {
    const sc = store.scenarios.filter((c) => c.persona_code === t.persona_code);
    const passed = sc.filter((c) => c.scenario_status === 'PASS').length;
    const failed = sc.filter((c) => c.scenario_status === 'FAIL').length;
    const blocked = sc.filter((c) => c.scenario_status === 'BLOCKED').length;
    return {
      ...t,
      total_scenarios: sc.length,
      passed_scenarios: passed,
      failed_scenarios: failed,
      blocked_scenarios: blocked,
      gate_status: sc.length === 0 ? 'PENDING' : failed > 0 || blocked > 0 ? 'FAIL_BLOCKED' : 'PASS',
    };
  });

  const anyFail = store.scenarios.some((s) => s.scenario_status === 'FAIL' || s.scenario_status === 'BLOCKED');
  const openBlocker = store.defects.some(
    (d) => d.defect_status === 'OPEN' && (d.severity === 'P0_CRITICAL' || d.severity === 'P1_HIGH')
  );
  store.config.health_status = anyFail || openBlocker ? 'UAT_BLOCKED' : 'HEALTHY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getUatConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateUatConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const minCov = Number(updates.min_persona_coverage_pct ?? store.config.min_persona_coverage_pct);
  const maxP0 = Number(updates.max_open_p0_defects ?? store.config.max_open_p0_defects);
  const maxP1 = Number(updates.max_open_p1_defects ?? store.config.max_open_p1_defects);

  if (!Number.isFinite(minCov) || minCov <= 0 || minCov > 100 || maxP0 < 0 || maxP1 < 0) {
    throw new Error('ERR_UAT_INVALID_CONFIG: Coverage must be 1..100% and defect caps must be >= 0.');
  }

  store.config = {
    ...store.config,
    min_persona_coverage_pct: round2(minCov),
    max_open_p0_defects: Math.round(maxP0),
    max_open_p1_defects: Math.round(maxP1),
    require_all_7_personas_signed:
      updates.require_all_7_personas_signed !== undefined
        ? Boolean(updates.require_all_7_personas_signed)
        : store.config.require_all_7_personas_signed,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getUatTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passing = store.scenarios.filter((s) => s.scenario_status === 'PASS').length;
  const failing = store.scenarios.filter((s) => s.scenario_status === 'FAIL' || s.scenario_status === 'BLOCKED').length;
  const openBlockers = store.defects.filter(
    (d) => d.defect_status === 'OPEN' && (d.severity === 'P0_CRITICAL' || d.severity === 'P1_HIGH')
  ).length;
  const personasPassing = store.personaTracks.filter((t) => t.gate_status === 'PASS').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    personas_passing: personasPassing,
    personas_total: store.personaTracks.length,
    scenarios_passing: passing,
    scenarios_total: store.scenarios.length,
    scenarios_failed: failing,
    open_p0_p1_defects: openBlockers,
    health_status: store.config.health_status,
    gate_result: failing > 0 || openBlockers > 0 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getUatPersonaTracks(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.personaTracks.map((t) => ({ ...t }));
}

export async function getUatScenarios(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { persona_code: personaCode, scenario_status: status } = options;
  return store.scenarios
    .filter((s) => !personaCode || personaCode === 'ALL' || s.persona_code === personaCode)
    .filter((s) => !status || status === 'ALL' || s.scenario_status === status)
    .map((s) => ({ ...s }));
}

export async function getUatDefects(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { defect_status: status } = options;
  return store.defects
    .filter((d) => !status || status === 'ALL' || d.defect_status === status)
    .map((d) => ({ ...d }));
}

export async function getUatRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getUatSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Execution, UAT Blocker Probe, Defect Resolution & Go-Live Sign-Off
// ==============================================================================
export async function executeUatCycleRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  store.scenarios = store.scenarios.map((s) => {
    const ok = s.scenario_status === 'PASS';
    if (ok) passed += 1;
    else failed += 1;
    return {
      ...s,
      sha256_scenario_seal: computeUatProvenanceSeal({
        code: s.scenario_code,
        persona: s.persona_code,
        status: s.scenario_status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputePersonaTracks(store);
  const openBlockers = store.defects.filter(
    (d) => d.defect_status === 'OPEN' && (d.severity === 'P0_CRITICAL' || d.severity === 'P1_HIGH')
  ).length;
  const personasCovered = store.personaTracks.filter((t) => t.gate_status === 'PASS').length;
  const gateResult = failed > 0 || openBlockers > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `UAT-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'uat_lead@naplessurgery.com';

  const newRun = {
    id: `uat-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    scenarios_executed: store.scenarios.length,
    scenarios_passed: passed,
    scenarios_failed: failed,
    personas_covered: personasCovered,
    open_p0_p1_defects: openBlockers,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeUatProvenanceSeal({ runCode, passed, failed, openBlockers, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectUatDefectProbe(facilityInput, scenarioId, targetStatus = 'FAIL', summary = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.scenarios.findIndex((s) => s.id === scenarioId || s.scenario_code === scenarioId);
  if (idx === -1) {
    throw new Error(`ERR_UAT_SCENARIO_NOT_FOUND: UAT scenario '${scenarioId}' not found.`);
  }

  const target = store.scenarios[idx];
  const now = new Date().toISOString();
  const normalizedStatus = targetStatus === 'PASS' ? 'PASS' : 'FAIL';

  const updated = {
    ...target,
    scenario_status: normalizedStatus,
    actual_outcome:
      normalizedStatus === 'PASS'
        ? target.expected_outcome
        : summary || 'UAT Blocker Probe: Persona workflow assertion failed during UAT cycle.',
    sha256_scenario_seal: computeUatProvenanceSeal({
      code: target.scenario_code,
      status: normalizedStatus,
      now,
    }),
    last_verified_at: now,
  };
  store.scenarios[idx] = updated;

  if (normalizedStatus === 'FAIL') {
    const newDefect = {
      id: `uat-def-${Date.now()}`,
      facility_id: store.config.facility_id,
      defect_code: `UAT-DEF-${String(store.defects.length + 1).padStart(3, '0')}`,
      persona_code: target.persona_code,
      scenario_code: target.scenario_code,
      severity: target.severity === 'P0_CRITICAL' ? 'P0_CRITICAL' : 'P1_HIGH',
      defect_status: 'OPEN',
      summary: updated.actual_outcome,
      reported_by: target.tester_email,
      sha256_defect_seal: computeUatProvenanceSeal({ scenario: target.scenario_code, status: 'OPEN', now }),
      created_at: now,
      resolved_at: null,
    };
    store.defects.unshift(newDefect);
  } else {
    store.defects = store.defects.map((d) =>
      d.scenario_code === target.scenario_code && d.defect_status === 'OPEN'
        ? { ...d, defect_status: 'RESOLVED', resolved_at: now }
        : d
    );
  }

  recomputePersonaTracks(store);
  return { ...updated };
}

export async function approveUatSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_UAT_RUN_NOT_FOUND: No UAT execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_UAT_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_UAT_INVALID_TRANSITION: Cannot transition UAT sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_UAT_NOTE_REQUIRED: UAT sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFailures = store.scenarios.some((s) => s.scenario_status !== 'PASS');
  const openBlockers = store.defects.some(
    (d) => d.defect_status === 'OPEN' && (d.severity === 'P0_CRITICAL' || d.severity === 'P1_HIGH')
  );
  if (hasFailures || openBlockers) {
    throw new Error(
      'ERR_UAT_BLOCKED_BY_DEFECT: Cannot certify UAT go-live while scenario failures or P0/P1 defects remain open.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'EXECUTIVE_GO_LIVE_APPROVED' ? 'exec_sponsor@naplessurgery.com' : 'uat_lead@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'EXECUTIVE_GO_LIVE_APPROVED' ? 'Executive Sponsor' : 'UAT Program Lead');

  const signoff = {
    id: `uatsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeUatProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_UAT_PERSONAS,
  CANONICAL_UAT_SEVERITIES,
  VALID_UAT_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeUatProvenanceSeal,
  maskUatSecret,
  evaluatePersonaCoverage,
  evaluateDefectGate,
  evaluateScenarioSignoffReadiness,
  evaluateRbacPersonaBoundary,
  evaluateExecutiveGoLiveReadiness,
  getUatConfig,
  updateUatConfig,
  getUatTelemetry,
  getUatPersonaTracks,
  getUatScenarios,
  getUatDefects,
  getUatRuns,
  getUatSignoffs,
  executeUatCycleRun,
  injectUatDefectProbe,
  approveUatSignoff,
};

/**
 * ==============================================================================
 * Service: supportAndIncidentService.js
 * Module 19: Operations (Phase J4)
 * Description: Deterministic Support Triage, Severity SLA (SEV1-SEV4),
 *              L1->L2->L3 Escalation Routing, Incident Containment & Postmortem
 *              RCA Verification Engine with Incident Commander -> VP Ops Closure.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_SUP_DOMAINS = [
  'SUP_INTAKE_TRIAGE',
  'SUP_SEVERITY_SLA',
  'SUP_ESCALATION_ONCALL',
  'SUP_INCIDENT_MITIGATION',
  'SUP_POSTMORTEM_RCA',
];

export const CANONICAL_SUP_SEVERITIES = [
  'SEV1_CRITICAL',
  'SEV2_HIGH',
  'SEV3_MEDIUM',
  'SEV4_LOW',
];

export const CANONICAL_ESCALATION_TIERS = [
  'L1_SUPPORT',
  'L2_APP_OPS',
  'L3_ENGINEERING',
];

export const VALID_SUP_SIGNOFF_TRANSITIONS = {
  PENDING: ['INCIDENT_CMDR_VERIFIED'],
  INCIDENT_CMDR_VERIFIED: ['VP_OPS_CLOSED'],
  VP_OPS_CLOSED: [],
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

export function computeSupProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_sup_${digest.slice(0, 53)}`;
}

export function maskSupSecret(rawSecret) {
  if (!rawSecret) return 'sup_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('sup_sec_****_')) return str;
  return `sup_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Triage Response SLA Evaluator (SEV1 <= 15m, SEV2 <= 60m)
 */
export function evaluateTriageResponseSla(input = {}) {
  const severity = String(input.severity || 'SEV2_HIGH');
  const responseMin = Number(input.response_min ?? 0);
  const sev1Sla = Number(input.sev1_sla_min ?? 15);
  const sev2Sla = Number(input.sev2_sla_min ?? 60);

  let limit = 240;
  if (severity === 'SEV1_CRITICAL') limit = sev1Sla;
  else if (severity === 'SEV2_HIGH') limit = sev2Sla;
  else if (severity === 'SEV4_LOW') limit = 1440;

  const withinSla = responseMin <= limit;
  return {
    severity,
    response_min: responseMin,
    sla_limit_min: limit,
    within_sla: withinSla,
    outcome: withinSla ? 'RESPONSE_WITHIN_SLA' : 'ERR_SUP_RESPONSE_SLA_BREACH',
  };
}

/**
 * 2. L1 -> L2 -> L3 Escalation Routing Evaluator
 */
export function evaluateEscalationRouting(input = {}) {
  const severity = String(input.severity || 'SEV2_HIGH');
  const tier = String(input.escalation_tier || 'L1_SUPPORT');
  const acknowledged = Boolean(input.acknowledged);

  let tierOk = CANONICAL_ESCALATION_TIERS.includes(tier);
  if (severity === 'SEV1_CRITICAL') {
    tierOk = tier === 'L3_ENGINEERING';
  } else if (severity === 'SEV2_HIGH') {
    tierOk = tier === 'L2_APP_OPS' || tier === 'L3_ENGINEERING';
  }

  const passed = tierOk && acknowledged;
  return {
    severity,
    escalation_tier: tier,
    passed,
    outcome: passed ? 'ESCALATION_ROUTED_OK' : 'ERR_SUP_ESCALATION_MISSING',
  };
}

/**
 * 3. Active SEV1/SEV2 Incident Containment Evaluator
 */
export function evaluateIncidentContainment(input = {}) {
  const openSev1Sev2 = Number(input.open_sev1_sev2 ?? 0);
  const maxAllowed = Number(input.max_open_sev1_sev2 ?? 0);
  const passed = openSev1Sev2 <= maxAllowed;
  return {
    open_sev1_sev2: openSev1Sev2,
    passed,
    outcome: passed ? 'CONTAINMENT_OK' : 'ERR_SUP_ACTIVE_SEV1_SEV2',
  };
}

/**
 * 4. Postmortem RCA Gate Evaluator for SEV1/SEV2
 */
export function evaluatePostmortemRcaGate(input = {}) {
  const severity = String(input.severity || 'SEV2_HIGH');
  const rcaCompleted = Boolean(input.rca_completed);
  const requireRca = Boolean(input.require_rca ?? true);
  const needsRca = requireRca && (severity === 'SEV1_CRITICAL' || severity === 'SEV2_HIGH');
  const passed = !needsRca || rcaCompleted;
  return {
    severity,
    rca_completed: rcaCompleted,
    passed,
    outcome: passed ? 'RCA_COMPLETE' : 'ERR_SUP_RCA_REQUIRED',
  };
}

/**
 * 5. Incident Closure & Operations Readiness Gate
 */
export function evaluateOpsIncidentClosureReadiness(input = {}) {
  const openSev1Sev2 = Number(input.open_sev1_sev2 ?? 0);
  const slaPct = round2(input.sla_compliance_pct ?? 0);
  const rcaGaps = Number(input.rca_gaps ?? 0);
  const ready = openSev1Sev2 === 0 && slaPct >= 100 && rcaGaps === 0;
  return {
    ready,
    outcome: ready ? 'INCIDENT_CLOSURE_READY' : 'ERR_SUP_CLOSURE_BLOCKED',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `sup-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    sev1_response_sla_min: 15,
    sev2_response_sla_min: 60,
    sev1_resolve_sla_hours: 4,
    require_rca_for_sev1_sev2: true,
    max_open_sev1_sev2: 0,
    sup_secret_masked: maskSupSecret('sup_prod_oncall_9d1e'),
    health_status: 'NOMINAL',
    updated_at: '2026-12-02T12:40:00.000Z',
  };

  const ticketDefs = [
    {
      id: 'sup-tkt-1',
      ticket_code: 'INC-1001',
      domain_code: 'SUP_INTAKE_TRIAGE',
      ticket_title: 'OR Block Surgeon Name Visibility in Dark Theme',
      severity: 'SEV2_HIGH',
      escalation_tier: 'L2_APP_OPS',
      response_min: 12,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'scheduler@naplessurgery.com',
    },
    {
      id: 'sup-tkt-2',
      ticket_code: 'INC-1002',
      domain_code: 'SUP_INTAKE_TRIAGE',
      ticket_title: 'Patient Registration Default Gender & MRN Validation',
      severity: 'SEV3_MEDIUM',
      escalation_tier: 'L1_SUPPORT',
      response_min: 25,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'admin@naplessurgery.com',
    },
    {
      id: 'sup-tkt-3',
      ticket_code: 'INC-1003',
      domain_code: 'SUP_SEVERITY_SLA',
      ticket_title: '835 ERA Remittance Batch Delay > 15m Alert Triage',
      severity: 'SEV1_CRITICAL',
      escalation_tier: 'L3_ENGINEERING',
      response_min: 7,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'billing@naplessurgery.com',
    },
    {
      id: 'sup-tkt-4',
      ticket_code: 'INC-1004',
      domain_code: 'SUP_SEVERITY_SLA',
      ticket_title: 'Plastic Case CPT Override Toggle & Anesthesia Default',
      severity: 'SEV2_HIGH',
      escalation_tier: 'L2_APP_OPS',
      response_min: 14,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'walsh_plastic@naplessurgery.com',
    },
    {
      id: 'sup-tkt-5',
      ticket_code: 'INC-1005',
      domain_code: 'SUP_ESCALATION_ONCALL',
      ticket_title: 'PagerDuty L1 -> L3 On-Call Escalation Failover Drill',
      severity: 'SEV2_HIGH',
      escalation_tier: 'L3_ENGINEERING',
      response_min: 9,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'sre@ascanalyst.com',
    },
    {
      id: 'sup-tkt-6',
      ticket_code: 'INC-1006',
      domain_code: 'SUP_ESCALATION_ONCALL',
      ticket_title: 'Clinical Case Readiness Tray Alert Routing Check',
      severity: 'SEV3_MEDIUM',
      escalation_tier: 'L2_APP_OPS',
      response_min: 30,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'clinical_dir@naplessurgery.com',
    },
    {
      id: 'sup-tkt-7',
      ticket_code: 'INC-1007',
      domain_code: 'SUP_INCIDENT_MITIGATION',
      ticket_title: 'CP-SAT Optimizer Timeout Mitigation & Fallback Plan',
      severity: 'SEV2_HIGH',
      escalation_tier: 'L3_ENGINEERING',
      response_min: 11,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'scheduler@naplessurgery.com',
    },
    {
      id: 'sup-tkt-8',
      ticket_code: 'INC-1008',
      domain_code: 'SUP_INCIDENT_MITIGATION',
      ticket_title: 'Clearinghouse SFTP IP Allowlist Containment Fix',
      severity: 'SEV3_MEDIUM',
      escalation_tier: 'L2_APP_OPS',
      response_min: 22,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'billing@naplessurgery.com',
    },
    {
      id: 'sup-tkt-9',
      ticket_code: 'INC-1009',
      domain_code: 'SUP_POSTMORTEM_RCA',
      ticket_title: 'Blameless Postmortem RCA: 835 Queue Backpressure',
      severity: 'SEV1_CRITICAL',
      escalation_tier: 'L3_ENGINEERING',
      response_min: 8,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'inc_cmdr@ascanalyst.com',
    },
    {
      id: 'sup-tkt-10',
      ticket_code: 'INC-1010',
      domain_code: 'SUP_POSTMORTEM_RCA',
      ticket_title: 'Quarterly Support Playbook & Customer Comms Audit',
      severity: 'SEV4_LOW',
      escalation_tier: 'L1_SUPPORT',
      response_min: 45,
      rca_completed: true,
      ticket_status: 'CLOSED',
      reporter_email: 'csm@ascanalyst.com',
    },
  ];

  const tickets = ticketDefs.map((td) => ({
    ...td,
    facility_id: facilityId,
    sha256_ticket_seal: computeSupProvenanceSeal({
      code: td.ticket_code,
      severity: td.severity,
      status: td.ticket_status,
    }),
    last_updated_at: '2026-12-02T12:40:00.000Z',
  }));

  const domainMeta = [
    { id: 'sup-dom-1', domain_code: 'SUP_INTAKE_TRIAGE', domain_name: 'Intake & Triage', owner_role: 'L1 Support Lead' },
    { id: 'sup-dom-2', domain_code: 'SUP_SEVERITY_SLA', domain_name: 'Severity & Response SLA', owner_role: 'Incident Commander' },
    { id: 'sup-dom-3', domain_code: 'SUP_ESCALATION_ONCALL', domain_name: 'L1->L3 Escalation', owner_role: 'On-Call SRE' },
    { id: 'sup-dom-4', domain_code: 'SUP_INCIDENT_MITIGATION', domain_name: 'Containment & Mitigation', owner_role: 'Engineering Lead' },
    { id: 'sup-dom-5', domain_code: 'SUP_POSTMORTEM_RCA', domain_name: 'Postmortem & RCA', owner_role: 'VP Operations' },
  ];

  const domains = domainMeta.map((dm) => {
    const dt = tickets.filter((t) => t.domain_code === dm.domain_code);
    const closed = dt.filter((t) => t.ticket_status === 'CLOSED').length;
    const openCrit = dt.filter(
      (t) => t.ticket_status !== 'CLOSED' && (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH')
    ).length;
    return {
      ...dm,
      facility_id: facilityId,
      total_tickets: dt.length,
      closed_tickets: closed,
      open_sev1_sev2: openCrit,
      gate_status: openCrit > 0 ? 'INCIDENT_ACTIVE' : 'NOMINAL',
      last_verified_at: '2026-12-02T12:40:00.000Z',
    };
  });

  const logs = [
    {
      id: 'sup-log-1',
      facility_id: facilityId,
      event_code: 'SUP-EVT-001',
      ticket_code: 'INC-1003',
      action_type: 'L3_ESCALATION_RESOLVED',
      severity: 'SEV1_CRITICAL',
      event_status: 'RESOLVED',
      summary: 'Escalated to L3 Engineering in 7m; 835 ERA worker scaled and RCA published.',
      actor_email: 'inc_cmdr@ascanalyst.com',
      sha256_event_seal: computeSupProvenanceSeal({ code: 'SUP-EVT-001', status: 'RESOLVED' }),
      created_at: '2026-12-02T10:15:00.000Z',
    },
  ];

  const run1Id = 'sup-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'SUP-RUN-20261202-01',
      tickets_audited: tickets.length,
      tickets_within_sla: tickets.length,
      open_sev1_sev2: 0,
      sla_compliance_pct: 100,
      gate_result: 'PASS',
      executed_by: 'inc_cmdr@ascanalyst.com',
      sha256_run_seal: computeSupProvenanceSeal({ run_code: 'SUP-RUN-20261202-01', closed: 10 }),
      created_at: '2026-12-02T12:40:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'supsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'INCIDENT_CMDR_VERIFIED',
      actor_email: 'inc_cmdr@ascanalyst.com',
      actor_role: 'Incident Commander',
      notes: 'All 10 support/incident tickets resolved within SLA; 0 open SEV1/SEV2 incidents.',
      sha256_seal: computeSupProvenanceSeal({ stage: 'INCIDENT_CMDR_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-02T12:41:00.000Z',
    },
  ];

  return { config, domains, tickets, logs, runs, signoffs };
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
    const dt = store.tickets.filter((t) => t.domain_code === d.domain_code);
    const closed = dt.filter((t) => t.ticket_status === 'CLOSED').length;
    const openCrit = dt.filter(
      (t) => t.ticket_status !== 'CLOSED' && (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH')
    ).length;
    return {
      ...d,
      total_tickets: dt.length,
      closed_tickets: closed,
      open_sev1_sev2: openCrit,
      gate_status: openCrit > 0 ? 'INCIDENT_ACTIVE' : 'NOMINAL',
    };
  });

  const anyOpenCrit = store.tickets.some(
    (t) => t.ticket_status !== 'CLOSED' && (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH')
  );
  store.config.health_status = anyOpenCrit ? 'INCIDENT_ACTIVE' : 'NOMINAL';
}

// ==============================================================================
// Read, Config & Ticket Accessors
// ==============================================================================
export async function getSupConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateSupConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const sev1Min = Number(updates.sev1_response_sla_min ?? store.config.sev1_response_sla_min);
  const sev2Min = Number(updates.sev2_response_sla_min ?? store.config.sev2_response_sla_min);
  const sev1ResolveHrs = Number(updates.sev1_resolve_sla_hours ?? store.config.sev1_resolve_sla_hours);
  const maxOpen = Number(updates.max_open_sev1_sev2 ?? store.config.max_open_sev1_sev2);

  if (sev1Min < 5 || sev1Min > 120 || sev2Min < sev1Min || sev1ResolveHrs < 1 || sev1ResolveHrs > 48 || maxOpen < 0) {
    throw new Error('ERR_SUP_INVALID_CONFIG: SEV1 SLA (5..120m), SEV2 >= SEV1, resolve (1..48h) out of range.');
  }

  store.config = {
    ...store.config,
    sev1_response_sla_min: Math.round(sev1Min),
    sev2_response_sla_min: Math.round(sev2Min),
    sev1_resolve_sla_hours: Math.round(sev1ResolveHrs),
    max_open_sev1_sev2: Math.round(maxOpen),
    require_rca_for_sev1_sev2:
      updates.require_rca_for_sev1_sev2 !== undefined
        ? Boolean(updates.require_rca_for_sev1_sev2)
        : store.config.require_rca_for_sev1_sev2,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getSupTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const closed = store.tickets.filter((t) => t.ticket_status === 'CLOSED').length;
  const openCrit = store.tickets.filter(
    (t) => t.ticket_status !== 'CLOSED' && (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH')
  ).length;
  const domainsNominal = store.domains.filter((d) => d.gate_status === 'NOMINAL').length;
  const withinSla = store.tickets.filter((t) =>
    evaluateTriageResponseSla({
      severity: t.severity,
      response_min: t.response_min,
      sev1_sla_min: store.config.sev1_response_sla_min,
      sev2_sla_min: store.config.sev2_response_sla_min,
    }).within_sla
  ).length;
  const slaPct = store.tickets.length > 0 ? round2((withinSla / store.tickets.length) * 100) : 100;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    domains_nominal: domainsNominal,
    domains_total: store.domains.length,
    tickets_closed: closed,
    tickets_total: store.tickets.length,
    open_sev1_sev2: openCrit,
    sla_compliance_pct: slaPct,
    health_status: store.config.health_status,
    gate_result: openCrit > store.config.max_open_sev1_sev2 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getSupDomains(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.domains.map((d) => ({ ...d }));
}

export async function getSupTickets(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { severity, ticket_status: status } = options;
  return store.tickets
    .filter((t) => !severity || severity === 'ALL' || t.severity === severity)
    .filter((t) => !status || status === 'ALL' || t.ticket_status === status)
    .map((t) => ({ ...t }));
}

export async function getSupLogs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.logs.map((l) => ({ ...l }));
}

export async function getSupRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getSupSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

export async function createSupTicket(facilityInput, ticketInput = {}) {
  const store = ensureFacilityStore(facilityInput);
  const title = String(ticketInput.ticket_title || '').trim();
  const severity = CANONICAL_SUP_SEVERITIES.includes(ticketInput.severity)
    ? ticketInput.severity
    : 'SEV2_HIGH';
  if (title.length < 4) {
    throw new Error('ERR_SUP_INVALID_TICKET: Ticket title must be at least 4 characters.');
  }

  const now = new Date().toISOString();
  const code = `INC-${1001 + store.tickets.length}`;
  const tier = severity === 'SEV1_CRITICAL' ? 'L3_ENGINEERING' : severity === 'SEV2_HIGH' ? 'L2_APP_OPS' : 'L1_SUPPORT';
  const entry = {
    id: `sup-tkt-${Date.now()}`,
    facility_id: store.config.facility_id,
    ticket_code: code,
    domain_code: 'SUP_INTAKE_TRIAGE',
    ticket_title: title,
    severity,
    escalation_tier: tier,
    response_min: 5,
    rca_completed: false,
    ticket_status: 'OPEN',
    reporter_email: ticketInput.reporter_email || 'admin@naplessurgery.com',
    sha256_ticket_seal: computeSupProvenanceSeal({ code, severity, status: 'OPEN', now }),
    last_updated_at: now,
  };
  store.tickets.unshift(entry);
  store.logs.unshift({
    id: `sup-log-${Date.now()}`,
    facility_id: store.config.facility_id,
    event_code: `SUP-EVT-${String(store.logs.length + 1).padStart(3, '0')}`,
    ticket_code: code,
    action_type: 'TICKET_TRIAGED',
    severity,
    event_status: 'OPEN',
    summary: `Opened ${code} (${severity}) routed to ${tier}: ${title}`,
    actor_email: entry.reporter_email,
    sha256_event_seal: computeSupProvenanceSeal({ code, action: 'TICKET_TRIAGED', now }),
    created_at: now,
  });

  recomputeDomains(store);
  return { ...entry };
}

// ==============================================================================
// SLA Audit Run, Incident Probe & VP Ops Closure Sign-Off
// ==============================================================================
export async function executeSupSlaRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let withinSla = 0;
  store.tickets = store.tickets.map((t) => {
    const ok = evaluateTriageResponseSla({
      severity: t.severity,
      response_min: t.response_min,
      sev1_sla_min: store.config.sev1_response_sla_min,
      sev2_sla_min: store.config.sev2_response_sla_min,
    }).within_sla;
    if (ok) withinSla += 1;
    return {
      ...t,
      sha256_ticket_seal: computeSupProvenanceSeal({
        code: t.ticket_code,
        severity: t.severity,
        status: t.ticket_status,
        now,
      }),
      last_updated_at: now,
    };
  });

  recomputeDomains(store);
  const openCrit = store.tickets.filter(
    (t) => t.ticket_status !== 'CLOSED' && (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH')
  ).length;
  const slaPct = store.tickets.length > 0 ? round2((withinSla / store.tickets.length) * 100) : 100;
  const gateResult = openCrit > store.config.max_open_sev1_sev2 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `SUP-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'inc_cmdr@ascanalyst.com';

  const newRun = {
    id: `sup-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    tickets_audited: store.tickets.length,
    tickets_within_sla: withinSla,
    open_sev1_sev2: openCrit,
    sla_compliance_pct: slaPct,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeSupProvenanceSeal({ runCode, withinSla, openCrit, slaPct, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectSupIncidentProbe(facilityInput, ticketId, targetStatus = 'OPEN', summary = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.tickets.findIndex((t) => t.id === ticketId || t.ticket_code === ticketId);
  if (idx === -1) {
    throw new Error(`ERR_SUP_TICKET_NOT_FOUND: Ticket '${ticketId}' not found.`);
  }

  const target = store.tickets[idx];
  const now = new Date().toISOString();
  const isClosed = targetStatus === 'CLOSED';

  const updated = {
    ...target,
    ticket_status: isClosed ? 'CLOSED' : 'OPEN',
    rca_completed: isClosed ? true : false,
    sha256_ticket_seal: computeSupProvenanceSeal({
      code: target.ticket_code,
      status: isClosed ? 'CLOSED' : 'OPEN',
      now,
    }),
    last_updated_at: now,
  };
  store.tickets[idx] = updated;

  store.logs.unshift({
    id: `sup-log-${Date.now()}`,
    facility_id: store.config.facility_id,
    event_code: `SUP-EVT-${String(store.logs.length + 1).padStart(3, '0')}`,
    ticket_code: target.ticket_code,
    action_type: isClosed ? 'INCIDENT_CLOSED_WITH_RCA' : 'SEV1_SEV2_ESCALATED',
    severity: target.severity,
    event_status: isClosed ? 'RESOLVED' : 'OPEN',
    summary: isClosed
      ? `Mitigated and closed ${target.ticket_code} with postmortem RCA completed.`
      : summary || `Active ${target.severity} incident escalated on ${target.ticket_code}.`,
    actor_email: 'inc_cmdr@ascanalyst.com',
    sha256_event_seal: computeSupProvenanceSeal({ code: target.ticket_code, isClosed, now }),
    created_at: now,
  });

  recomputeDomains(store);
  return { ...updated };
}

export async function approveSupSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_SUP_RUN_NOT_FOUND: No SLA audit run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_SUP_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_SUP_INVALID_TRANSITION: Cannot transition incident sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_SUP_NOTE_REQUIRED: Incident closure rationale must be at least 5 characters.'
    );
  }

  const openCrit = store.tickets.filter(
    (t) => t.ticket_status !== 'CLOSED' && (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH')
  ).length;
  const rcaMissing = store.config.require_rca_for_sev1_sev2 && store.tickets.some(
    (t) => (t.severity === 'SEV1_CRITICAL' || t.severity === 'SEV2_HIGH') && !t.rca_completed
  );
  if (openCrit > store.config.max_open_sev1_sev2 || rcaMissing) {
    throw new Error(
      'ERR_SUP_BLOCKED_BY_OPEN_INCIDENT: Cannot close incident cycle while SEV1/SEV2 tickets are open or RCA is incomplete.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'VP_OPS_CLOSED' ? 'vp_ops@ascanalyst.com' : 'inc_cmdr@ascanalyst.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'VP_OPS_CLOSED' ? 'VP Operations' : 'Incident Commander');

  const signoff = {
    id: `supsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeSupProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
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
};

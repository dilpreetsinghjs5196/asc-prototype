/**
 * ==============================================================================
 * Service: userAndRoleSetupService.js
 * Module 19: Operations (Phase J3)
 * Description: Deterministic User Invitation, Role Assignment, Segregation of
 *              Duties (SoD), MFA Compliance & Quarterly Access-Review Engine
 *              with Sequential IAM Admin -> CISO Access Certification.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_URS_DOMAINS = [
  'IAM_USER_INVITATION',
  'IAM_ROLE_ASSIGNMENT',
  'IAM_SEGREGATION_OF_DUTIES',
  'IAM_ACCESS_REVIEW_CERT',
  'IAM_OFFBOARDING_AUDIT',
];

export const CANONICAL_URS_ROLES = [
  'org_admin',
  'facility_admin',
  'scheduler',
  'billing_specialist',
  'coder',
  'finance_cfo',
  'clinical_director',
  'surgeon',
  'auditor_readonly',
  'ai_ops_reviewer',
];

export const VALID_URS_SIGNOFF_TRANSITIONS = {
  PENDING: ['IAM_ADMIN_REVIEWED'],
  IAM_ADMIN_REVIEWED: ['CISO_ACCESS_CERTIFIED'],
  CISO_ACCESS_CERTIFIED: [],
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

export function computeUrsProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_urs_${digest.slice(0, 53)}`;
}

export function maskUrsSecret(rawSecret) {
  if (!rawSecret) return 'urs_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('urs_sec_****_')) return str;
  return `urs_sec_****_${str.slice(-4)}`;
}

/**
 * 1. User Invitation Policy Validator
 */
export function evaluateUserInvitationPolicy(input = {}) {
  const email = String(input.email || '').trim().toLowerCase();
  const role = String(input.role || '').trim();
  const expiryHours = Number(input.invite_expiry_hours ?? 48);
  const mfaRequired = Boolean(input.mfa_required ?? true);

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const roleOk = CANONICAL_URS_ROLES.includes(role);
  const expiryOk = expiryHours >= 1 && expiryHours <= 168;
  const passed = emailOk && roleOk && expiryOk && mfaRequired;

  return {
    email_valid: emailOk,
    role_valid: roleOk,
    passed,
    outcome: passed ? 'INVITE_POLICY_VALID' : 'ERR_URS_INVALID_INVITE',
  };
}

/**
 * 2. Least-Privilege & MFA Enforcement Evaluator
 */
export function evaluateRoleLeastPrivilege(input = {}) {
  const role = String(input.role || '').trim();
  const facilityScoped = Boolean(input.facility_scoped);
  const mfaEnabled = Boolean(input.mfa_enabled);
  const passed = CANONICAL_URS_ROLES.includes(role) && facilityScoped && mfaEnabled;

  return {
    role,
    facility_scoped: facilityScoped,
    mfa_enabled: mfaEnabled,
    passed,
    outcome: passed ? 'LEAST_PRIVILEGE_OK' : 'ERR_URS_PRIVILEGE_VIOLATION',
  };
}

/**
 * 3. Segregation of Duties (SoD) Conflict Evaluator
 */
export function evaluateSegregationOfDuties(input = {}) {
  const roles = Array.isArray(input.roles_held) ? input.roles_held : [];
  const hasCoderAndBilling = roles.includes('coder') && roles.includes('billing_specialist');
  const hasAdminAndCfo = roles.includes('facility_admin') && roles.includes('finance_cfo');
  const conflict = hasCoderAndBilling || hasAdminAndCfo;

  return {
    roles_held: roles,
    sod_conflict: conflict,
    passed: !conflict,
    outcome: conflict ? 'ERR_URS_SOD_CONFLICT' : 'SOD_CLEAN',
  };
}

/**
 * 4. Access Review & Stale Account Evaluator
 */
export function evaluateAccessReviewStaleness(input = {}) {
  const daysAgo = Number(input.last_login_days_ago ?? 0);
  const staleLimit = Number(input.stale_account_days ?? 30);
  const status = String(input.review_status || 'CERTIFIED');
  const passed = daysAgo <= staleLimit && status === 'CERTIFIED';

  return {
    last_login_days_ago: daysAgo,
    stale_account_days: staleLimit,
    passed,
    outcome: passed ? 'ACCESS_ACTIVE_CERTIFIED' : 'ERR_URS_STALE_OR_UNREVIEWED',
  };
}

/**
 * 5. IAM Access Certification Readiness Gate
 */
export function evaluateIamCertificationReadiness(input = {}) {
  const flagged = Number(input.flagged_users ?? 0);
  const mfaPct = round2(input.mfa_compliance_pct ?? 0);
  const sodConflicts = Number(input.sod_conflicts ?? 0);
  const ready = flagged === 0 && mfaPct >= 100 && sodConflicts === 0;

  return {
    ready,
    outcome: ready ? 'IAM_CERTIFICATION_READY' : 'ERR_URS_CERTIFICATION_BLOCKED',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `urs-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    invite_expiry_hours: 48,
    require_mfa_all_roles: true,
    access_review_cadence_days: 90,
    stale_account_days: 30,
    enforce_sod_rules: true,
    urs_secret_masked: maskUrsSecret('urs_prod_iam_5c2a'),
    health_status: 'COMPLIANT',
    updated_at: '2026-12-02T11:55:00.000Z',
  };

  const assignmentDefs = [
    {
      id: 'urs-usr-1',
      assignment_code: 'URS-IAM-01',
      domain_code: 'IAM_USER_INVITATION',
      user_email: 'org_admin@naplessurgery.com',
      assigned_role: 'org_admin',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 1,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-2',
      assignment_code: 'URS-IAM-02',
      domain_code: 'IAM_USER_INVITATION',
      user_email: 'admin@naplessurgery.com',
      assigned_role: 'facility_admin',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 0,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-3',
      assignment_code: 'URS-IAM-03',
      domain_code: 'IAM_ROLE_ASSIGNMENT',
      user_email: 'scheduler@naplessurgery.com',
      assigned_role: 'scheduler',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 1,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-4',
      assignment_code: 'URS-IAM-04',
      domain_code: 'IAM_ROLE_ASSIGNMENT',
      user_email: 'clinical_dir@naplessurgery.com',
      assigned_role: 'clinical_director',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 2,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-5',
      assignment_code: 'URS-IAM-05',
      domain_code: 'IAM_SEGREGATION_OF_DUTIES',
      user_email: 'billing@naplessurgery.com',
      assigned_role: 'billing_specialist',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 1,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-6',
      assignment_code: 'URS-IAM-06',
      domain_code: 'IAM_SEGREGATION_OF_DUTIES',
      user_email: 'coder@naplessurgery.com',
      assigned_role: 'coder',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 3,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-7',
      assignment_code: 'URS-IAM-07',
      domain_code: 'IAM_ACCESS_REVIEW_CERT',
      user_email: 'cfo@naplessurgery.com',
      assigned_role: 'finance_cfo',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 1,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-8',
      assignment_code: 'URS-IAM-08',
      domain_code: 'IAM_ACCESS_REVIEW_CERT',
      user_email: 'walsh_plastic@naplessurgery.com',
      assigned_role: 'surgeon',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 2,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-9',
      assignment_code: 'URS-IAM-09',
      domain_code: 'IAM_OFFBOARDING_AUDIT',
      user_email: 'audit_ext@naplessurgery.com',
      assigned_role: 'auditor_readonly',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 7,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
    {
      id: 'urs-usr-10',
      assignment_code: 'URS-IAM-10',
      domain_code: 'IAM_OFFBOARDING_AUDIT',
      user_email: 'ai_reviewer@naplessurgery.com',
      assigned_role: 'ai_ops_reviewer',
      invite_status: 'ACCEPTED',
      mfa_enabled: true,
      last_login_days_ago: 4,
      sod_conflict: false,
      review_status: 'CERTIFIED',
    },
  ];

  const assignments = assignmentDefs.map((ad) => ({
    ...ad,
    facility_id: facilityId,
    sha256_assignment_seal: computeUrsProvenanceSeal({
      code: ad.assignment_code,
      email: ad.user_email,
      role: ad.assigned_role,
      status: ad.review_status,
    }),
    last_reviewed_at: '2026-12-02T11:55:00.000Z',
  }));

  const domainMeta = [
    { id: 'urs-dom-1', domain_code: 'IAM_USER_INVITATION', domain_name: 'User Invitations & MFA', owner_role: 'Facility Admin' },
    { id: 'urs-dom-2', domain_code: 'IAM_ROLE_ASSIGNMENT', domain_name: 'Least-Privilege RBAC', owner_role: 'Org Admin' },
    { id: 'urs-dom-3', domain_code: 'IAM_SEGREGATION_OF_DUTIES', domain_name: 'Segregation of Duties', owner_role: 'Compliance / CFO' },
    { id: 'urs-dom-4', domain_code: 'IAM_ACCESS_REVIEW_CERT', domain_name: 'Quarterly Access Review', owner_role: 'IAM Lead' },
    { id: 'urs-dom-5', domain_code: 'IAM_OFFBOARDING_AUDIT', domain_name: 'Offboarding & Audit', owner_role: 'Security / CISO' },
  ];

  const domains = domainMeta.map((dm) => {
    const dc = assignments.filter((a) => a.domain_code === dm.domain_code);
    const compliant = dc.filter((a) => a.review_status === 'CERTIFIED' && a.mfa_enabled && !a.sod_conflict).length;
    const violations = dc.length - compliant;
    return {
      ...dm,
      facility_id: facilityId,
      total_controls: dc.length,
      compliant_controls: compliant,
      violation_controls: violations,
      gate_status: violations > 0 ? 'VIOLATION_BLOCKED' : 'COMPLIANT',
      last_verified_at: '2026-12-02T11:55:00.000Z',
    };
  });

  const logs = [
    {
      id: 'urs-log-1',
      facility_id: facilityId,
      event_code: 'URS-EVT-001',
      assignment_code: 'URS-IAM-09',
      action_type: 'QUARTERLY_CERTIFICATION',
      severity: 'P1_HIGH',
      event_status: 'RESOLVED',
      summary: 'Recertified external auditor read-only scope with MFA & 90-day expiry.',
      actor_email: 'admin@naplessurgery.com',
      sha256_event_seal: computeUrsProvenanceSeal({ code: 'URS-EVT-001', status: 'RESOLVED' }),
      created_at: '2026-12-02T09:00:00.000Z',
    },
  ];

  const run1Id = 'urs-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'URS-RUN-20261202-01',
      users_reviewed: assignments.length,
      users_certified: assignments.length,
      users_flagged: 0,
      mfa_compliance_pct: 100,
      gate_result: 'PASS',
      executed_by: 'admin@naplessurgery.com',
      sha256_run_seal: computeUrsProvenanceSeal({ run_code: 'URS-RUN-20261202-01', certified: 10 }),
      created_at: '2026-12-02T11:55:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'urssgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'IAM_ADMIN_REVIEWED',
      actor_email: 'admin@naplessurgery.com',
      actor_role: 'Facility Administrator',
      notes: 'All 10 user role assignments certified with 100% MFA and zero SoD conflicts.',
      sha256_seal: computeUrsProvenanceSeal({ stage: 'IAM_ADMIN_REVIEWED', run_id: run1Id }),
      created_at: '2026-12-02T11:56:00.000Z',
    },
  ];

  return { config, domains, assignments, logs, runs, signoffs };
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
    const dc = store.assignments.filter((a) => a.domain_code === d.domain_code);
    const compliant = dc.filter((a) => a.review_status === 'CERTIFIED' && a.mfa_enabled && !a.sod_conflict).length;
    const violations = dc.length - compliant;
    return {
      ...d,
      total_controls: dc.length,
      compliant_controls: compliant,
      violation_controls: violations,
      gate_status: dc.length === 0 ? 'PENDING' : violations > 0 ? 'VIOLATION_BLOCKED' : 'COMPLIANT',
    };
  });

  const anyViolation = store.assignments.some(
    (a) => a.review_status !== 'CERTIFIED' || !a.mfa_enabled || a.sod_conflict
  );
  store.config.health_status = anyViolation ? 'IAM_ALERT' : 'COMPLIANT';
}

// ==============================================================================
// Read, Config & Invitation Accessors
// ==============================================================================
export async function getUrsConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateUrsConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const expiry = Number(updates.invite_expiry_hours ?? store.config.invite_expiry_hours);
  const cadence = Number(updates.access_review_cadence_days ?? store.config.access_review_cadence_days);
  const stale = Number(updates.stale_account_days ?? store.config.stale_account_days);

  if (expiry < 1 || expiry > 168 || cadence < 30 || cadence > 365 || stale < 7 || stale > 180) {
    throw new Error('ERR_URS_INVALID_CONFIG: Invite expiry (1..168h), review cadence (30..365d), stale (7..180d) out of range.');
  }

  store.config = {
    ...store.config,
    invite_expiry_hours: Math.round(expiry),
    access_review_cadence_days: Math.round(cadence),
    stale_account_days: Math.round(stale),
    require_mfa_all_roles:
      updates.require_mfa_all_roles !== undefined
        ? Boolean(updates.require_mfa_all_roles)
        : store.config.require_mfa_all_roles,
    enforce_sod_rules:
      updates.enforce_sod_rules !== undefined
        ? Boolean(updates.enforce_sod_rules)
        : store.config.enforce_sod_rules,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getUrsTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const certified = store.assignments.filter(
    (a) => a.review_status === 'CERTIFIED' && a.mfa_enabled && !a.sod_conflict
  ).length;
  const flagged = store.assignments.length - certified;
  const mfaCount = store.assignments.filter((a) => a.mfa_enabled).length;
  const mfaPct = store.assignments.length > 0 ? round2((mfaCount / store.assignments.length) * 100) : 100;
  const domainsCompliant = store.domains.filter((d) => d.gate_status === 'COMPLIANT').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    domains_compliant: domainsCompliant,
    domains_total: store.domains.length,
    users_certified: certified,
    users_total: store.assignments.length,
    users_flagged: flagged,
    mfa_compliance_pct: mfaPct,
    health_status: store.config.health_status,
    gate_result: flagged > 0 || mfaPct < 100 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getUrsDomains(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.domains.map((d) => ({ ...d }));
}

export async function getUrsAssignments(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { assigned_role: role, review_status: status } = options;
  return store.assignments
    .filter((a) => !role || role === 'ALL' || a.assigned_role === role)
    .filter((a) => !status || status === 'ALL' || a.review_status === status)
    .map((a) => ({ ...a }));
}

export async function getUrsLogs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.logs.map((l) => ({ ...l }));
}

export async function getUrsRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getUrsSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

export async function inviteUrsUser(facilityInput, inviteInput = {}) {
  const store = ensureFacilityStore(facilityInput);
  const check = evaluateUserInvitationPolicy({
    email: inviteInput.user_email,
    role: inviteInput.assigned_role,
    invite_expiry_hours: store.config.invite_expiry_hours,
    mfa_required: store.config.require_mfa_all_roles,
  });
  if (!check.passed) {
    throw new Error('ERR_URS_INVALID_INVITE: Valid email and canonical RBAC role required.');
  }

  const now = new Date().toISOString();
  const code = `URS-IAM-${String(store.assignments.length + 1).padStart(2, '0')}`;
  const entry = {
    id: `urs-usr-${Date.now()}`,
    facility_id: store.config.facility_id,
    assignment_code: code,
    domain_code: 'IAM_USER_INVITATION',
    user_email: String(inviteInput.user_email).trim().toLowerCase(),
    assigned_role: String(inviteInput.assigned_role).trim(),
    invite_status: 'INVITED',
    mfa_enabled: true,
    last_login_days_ago: 0,
    sod_conflict: false,
    review_status: 'CERTIFIED',
    sha256_assignment_seal: computeUrsProvenanceSeal({ code, email: inviteInput.user_email, now }),
    last_reviewed_at: now,
  };
  store.assignments.unshift(entry);
  store.logs.unshift({
    id: `urs-log-${Date.now()}`,
    facility_id: store.config.facility_id,
    event_code: `URS-EVT-${String(store.logs.length + 1).padStart(3, '0')}`,
    assignment_code: code,
    action_type: 'USER_INVITED',
    severity: 'P1_HIGH',
    event_status: 'RESOLVED',
    summary: `Invited ${entry.user_email} as ${entry.assigned_role} (MFA required, ${store.config.invite_expiry_hours}h expiry).`,
    actor_email: inviteInput.actor_email || 'admin@naplessurgery.com',
    sha256_event_seal: computeUrsProvenanceSeal({ code, action: 'USER_INVITED', now }),
    created_at: now,
  });

  recomputeDomains(store);
  return { ...entry };
}

// ==============================================================================
// Access Review Run, Violation Probe & CISO Certification Sign-Off
// ==============================================================================
export async function executeUrsAccessReviewRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let certified = 0;
  let flagged = 0;
  store.assignments = store.assignments.map((a) => {
    const ok = a.review_status === 'CERTIFIED' && a.mfa_enabled && !a.sod_conflict;
    if (ok) certified += 1;
    else flagged += 1;
    return {
      ...a,
      sha256_assignment_seal: computeUrsProvenanceSeal({
        code: a.assignment_code,
        email: a.user_email,
        status: a.review_status,
        now,
      }),
      last_reviewed_at: now,
    };
  });

  recomputeDomains(store);
  const mfaCount = store.assignments.filter((a) => a.mfa_enabled).length;
  const mfaPct = store.assignments.length > 0 ? round2((mfaCount / store.assignments.length) * 100) : 100;
  const gateResult = flagged > 0 || mfaPct < 100 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `URS-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'admin@naplessurgery.com';

  const newRun = {
    id: `urs-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    users_reviewed: store.assignments.length,
    users_certified: certified,
    users_flagged: flagged,
    mfa_compliance_pct: mfaPct,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeUrsProvenanceSeal({ runCode, certified, flagged, mfaPct, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectUrsViolationProbe(facilityInput, assignmentId, targetStatus = 'FLAGGED', reason = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.assignments.findIndex((a) => a.id === assignmentId || a.assignment_code === assignmentId);
  if (idx === -1) {
    throw new Error(`ERR_URS_ASSIGNMENT_NOT_FOUND: Assignment '${assignmentId}' not found.`);
  }

  const target = store.assignments[idx];
  const now = new Date().toISOString();
  const isFlagged = targetStatus !== 'CERTIFIED';

  const updated = {
    ...target,
    mfa_enabled: isFlagged ? false : true,
    review_status: isFlagged ? 'FLAGGED' : 'CERTIFIED',
    sha256_assignment_seal: computeUrsProvenanceSeal({
      code: target.assignment_code,
      status: isFlagged ? 'FLAGGED' : 'CERTIFIED',
      now,
    }),
    last_reviewed_at: now,
  };
  store.assignments[idx] = updated;

  store.logs.unshift({
    id: `urs-log-${Date.now()}`,
    facility_id: store.config.facility_id,
    event_code: `URS-EVT-${String(store.logs.length + 1).padStart(3, '0')}`,
    assignment_code: target.assignment_code,
    action_type: isFlagged ? 'ACCESS_VIOLATION_FLAGGED' : 'ACCESS_RECERTIFIED',
    severity: 'P0_CRITICAL',
    event_status: isFlagged ? 'OPEN' : 'RESOLVED',
    summary: isFlagged
      ? reason || `IAM Violation Probe on ${target.user_email}: MFA disabled or stale privileged access.`
      : `Recertified ${target.user_email} with MFA enabled.`,
    actor_email: 'iam-guard@ascanalyst.local',
    sha256_event_seal: computeUrsProvenanceSeal({ code: target.assignment_code, isFlagged, now }),
    created_at: now,
  });

  recomputeDomains(store);
  return { ...updated };
}

export async function approveUrsSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_URS_RUN_NOT_FOUND: No access review run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_URS_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_URS_INVALID_TRANSITION: Cannot transition IAM sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_URS_NOTE_REQUIRED: IAM sign-off rationale must be at least 5 characters.'
    );
  }

  const hasViolation = store.assignments.some(
    (a) => a.review_status !== 'CERTIFIED' || !a.mfa_enabled || a.sod_conflict
  );
  if (hasViolation) {
    throw new Error(
      'ERR_URS_BLOCKED_BY_VIOLATION: Cannot certify IAM access review while flagged users, MFA gaps, or SoD conflicts exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CISO_ACCESS_CERTIFIED' ? 'ciso@naplessurgery.com' : 'admin@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CISO_ACCESS_CERTIFIED' ? 'CISO / Security Lead' : 'Facility Administrator');

  const signoff = {
    id: `urssgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeUrsProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_URS_DOMAINS,
  CANONICAL_URS_ROLES,
  VALID_URS_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeUrsProvenanceSeal,
  maskUrsSecret,
  evaluateUserInvitationPolicy,
  evaluateRoleLeastPrivilege,
  evaluateSegregationOfDuties,
  evaluateAccessReviewStaleness,
  evaluateIamCertificationReadiness,
  getUrsConfig,
  updateUrsConfig,
  getUrsTelemetry,
  getUrsDomains,
  getUrsAssignments,
  getUrsLogs,
  getUrsRuns,
  getUrsSignoffs,
  inviteUrsUser,
  executeUrsAccessReviewRun,
  injectUrsViolationProbe,
  approveUrsSignoff,
};

/**
 * ==============================================================================
 * Service: facilityConfigurationService.js
 * Module 19: Operations (Phase J1)
 * Description: Deterministic Facility Configuration Management covering Facility
 *              Settings (NPI/CCN/Timezone), Financial Assumptions (OR Overhead,
 *              Labor Burden, Target Margin/DSO), OR Master, Users/RBAC, Payers &
 *              Vendors with immutable change audit trail & CFO Sign-Off.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_FCFG_DOMAINS = [
  'DOMAIN_FACILITY_SETTINGS',
  'DOMAIN_FINANCIAL_ASSUMPTIONS',
  'DOMAIN_OPERATING_ROOMS',
  'DOMAIN_USERS_RBAC',
  'DOMAIN_PAYERS_VENDORS',
];

export const VALID_FCFG_SIGNOFF_TRANSITIONS = {
  PENDING: ['FACILITY_ADMIN_VERIFIED'],
  FACILITY_ADMIN_VERIFIED: ['CFO_CONFIG_APPROVED'],
  CFO_CONFIG_APPROVED: [],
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

export function computeFcfgProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_fcfg_${digest.slice(0, 52)}`;
}

export function maskFcfgSecret(rawSecret) {
  if (!rawSecret) return 'fcfg_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('fcfg_sec_****_')) return str;
  return `fcfg_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Facility Identity & NPI/CCN Validator
 */
export function evaluateFacilityIdentityNpi(input = {}) {
  const npi = String(input.npi_number || '').trim();
  const ccn = String(input.ccn_number || '').trim();
  const tz = String(input.timezone || '').trim();
  const valid = /^\d{10}$/.test(npi) && ccn.length >= 6 && tz.includes('/');
  return {
    npi_valid: /^\d{10}$/.test(npi),
    ccn_valid: ccn.length >= 6,
    valid,
    outcome: valid ? 'IDENTITY_VALID' : 'ERR_FCFG_INVALID_IDENTITY',
  };
}

/**
 * 2. Financial Assumptions Bounds Validator
 */
export function evaluateFinancialAssumptions(input = {}) {
  const overhead = Number(input.or_overhead_per_min_usd ?? 0);
  const burden = Number(input.labor_burden_pct ?? -1);
  const margin = Number(input.target_net_margin_pct ?? -1);
  const dso = Number(input.target_dso_days ?? 0);
  const valid =
    overhead > 0 &&
    overhead <= 500 &&
    burden >= 0 &&
    burden <= 100 &&
    margin >= 0 &&
    margin <= 100 &&
    dso >= 1 &&
    dso <= 180;
  return {
    or_overhead_per_min_usd: round2(overhead),
    labor_burden_pct: round2(burden),
    valid,
    outcome: valid ? 'FINANCIAL_ASSUMPTIONS_VALID' : 'ERR_FCFG_INVALID_ASSUMPTION',
  };
}

/**
 * 3. Operating Room & Turnover Buffer Validator
 */
export function evaluateOrRoomCapacityConfig(input = {}) {
  const rooms = Number(input.active_or_count ?? 0);
  const turnover = Number(input.default_turnover_min ?? 0);
  const valid = rooms >= 1 && turnover >= 5 && turnover <= 120;
  return {
    active_or_count: rooms,
    default_turnover_min: turnover,
    valid,
    outcome: valid ? 'OR_CONFIG_VALID' : 'ERR_FCFG_INVALID_OR_CONFIG',
  };
}

/**
 * 4. Users & RBAC Provisioning Safety Validator
 */
export function evaluateUserRbacProvisioning(input = {}) {
  const activeAdmins = Number(input.active_admins ?? 0);
  const mfaEnforced = Boolean(input.mfa_enforced);
  const valid = activeAdmins >= 1 && mfaEnforced;
  return {
    active_admins: activeAdmins,
    mfa_enforced: mfaEnforced,
    valid,
    outcome: valid ? 'RBAC_PROVISIONING_VALID' : 'ERR_FCFG_RBAC_UNSAFE',
  };
}

/**
 * 5. Payer & Vendor Master Readiness Validator
 */
export function evaluatePayerVendorReadiness(input = {}) {
  const activePayers = Number(input.active_payers ?? 0);
  const activeVendors = Number(input.active_vendors ?? 0);
  const unmappedPayers = Number(input.unmapped_payers ?? 0);
  const valid = activePayers >= 1 && activeVendors >= 1 && unmappedPayers === 0;
  return {
    active_payers: activePayers,
    active_vendors: activeVendors,
    unmapped_payers: unmappedPayers,
    valid,
    outcome: valid ? 'PAYER_VENDOR_READY' : 'ERR_FCFG_UNMAPPED_PAYER_VENDOR',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const profile = {
    id: `fcfg-prof-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    facility_name: 'Naples Surgery Center',
    npi_number: '1234567893',
    ccn_number: '10C0001001',
    timezone: 'America/New_York',
    or_overhead_per_min_usd: 28.5,
    labor_burden_pct: 24,
    target_net_margin_pct: 22,
    target_dso_days: 32,
    default_turnover_min: 15,
    active_or_count: 4,
    fcfg_secret_masked: maskFcfgSecret('fcfg_prod_token_6e9c'),
    health_status: 'VALIDATED',
    updated_at: '2026-12-02T10:08:00.000Z',
  };

  const itemDefs = [
    {
      id: 'fcfg-itm-1',
      item_code: 'FCFG-SET-01',
      domain_code: 'DOMAIN_FACILITY_SETTINGS',
      item_title: 'CMS Facility NPI (10-digit) & CCN Registration',
      config_scope: 'Facility Identity',
      severity: 'P0_CRITICAL',
      configured_value: 'NPI 1234567893 · CCN 10C0001001',
      validation_rule: '10-digit NPI & valid Medicare ASC CCN required for 837P',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-2',
      item_code: 'FCFG-SET-02',
      domain_code: 'DOMAIN_FACILITY_SETTINGS',
      item_title: 'IANA Timezone & Operating Hours Window',
      config_scope: 'Facility Schedule',
      severity: 'P1_HIGH',
      configured_value: 'America/New_York · 07:00-17:00',
      validation_rule: 'Canonical IANA timezone & deterministic OR day horizon',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-3',
      item_code: 'FCFG-FIN-01',
      domain_code: 'DOMAIN_FINANCIAL_ASSUMPTIONS',
      item_title: 'OR Overhead Rate per Minute & Clinical Labor Burden %',
      config_scope: 'Cost Accounting',
      severity: 'P0_CRITICAL',
      configured_value: '$28.50/min · 24.0% burden',
      validation_rule: 'OR overhead > $0 and labor burden 0..100%',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-4',
      item_code: 'FCFG-FIN-02',
      domain_code: 'DOMAIN_FINANCIAL_ASSUMPTIONS',
      item_title: 'Target Net Margin %, DSO Target & Capitalization Threshold',
      config_scope: 'Executive KPIs',
      severity: 'P1_HIGH',
      configured_value: '22.0% NOI · 32d DSO',
      validation_rule: 'Target margin 0..100% and DSO 1..180 days',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-5',
      item_code: 'FCFG-ORS-01',
      domain_code: 'DOMAIN_OPERATING_ROOMS',
      item_title: 'Active Operating Room Master (OR-1..OR-4) & Specialty Tags',
      config_scope: 'OR Master',
      severity: 'P0_CRITICAL',
      configured_value: '4 Active ORs (Ortho, Spine, GI, Ophth)',
      validation_rule: 'At least 1 active OR with valid room status & capacity',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-6',
      item_code: 'FCFG-ORS-02',
      domain_code: 'DOMAIN_OPERATING_ROOMS',
      item_title: 'Default Turnover Buffer & Overtime Cost Multiplier',
      config_scope: 'Scheduling Engine',
      severity: 'P0_CRITICAL',
      configured_value: '15 min turnover · 1.5x OT',
      validation_rule: 'Turnover buffer 5..120 min enforced by CP-SAT optimizer',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-7',
      item_code: 'FCFG-USR-01',
      domain_code: 'DOMAIN_USERS_RBAC',
      item_title: 'Active Facility Admin, MFA Enforcement & Role Matrix',
      config_scope: 'Identity & RBAC',
      severity: 'P0_CRITICAL',
      configured_value: '2 Admins · MFA 100% Enforced',
      validation_rule: '>= 1 active Facility Admin and 100% MFA on privileged roles',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-8',
      item_code: 'FCFG-USR-02',
      domain_code: 'DOMAIN_USERS_RBAC',
      item_title: 'Surgeon Roster NPI Mapping & Session Timeout Policy',
      config_scope: 'Clinical Users',
      severity: 'P1_HIGH',
      configured_value: '18 Surgeons Mapped · 15m Idle Lock',
      validation_rule: 'All attending surgeons have valid NPI & facility scope',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-9',
      item_code: 'FCFG-PVN-01',
      domain_code: 'DOMAIN_PAYERS_VENDORS',
      item_title: 'Payer Master, Clearinghouse IDs & Contract Fee Schedules',
      config_scope: 'Payers & RCM',
      severity: 'P0_CRITICAL',
      configured_value: '12 Active Payers · 0 Unmapped',
      validation_rule: 'Zero unmapped 835/837P payers; active Medicare ASC base rate',
      item_status: 'VALID',
    },
    {
      id: 'fcfg-itm-10',
      item_code: 'FCFG-PVN-02',
      domain_code: 'DOMAIN_PAYERS_VENDORS',
      item_title: 'Implant & Supply Vendor Catalog & Invoice Matching Rules',
      config_scope: 'Supply Chain',
      severity: 'P1_HIGH',
      configured_value: '14 Active Vendors · PO Tolerance 2%',
      validation_rule: 'Vendor catalog linked to preference cards & invoice import',
      item_status: 'VALID',
    },
  ];

  const items = itemDefs.map((id) => ({
    ...id,
    facility_id: facilityId,
    sha256_item_seal: computeFcfgProvenanceSeal({
      code: id.item_code,
      domain: id.domain_code,
      status: id.item_status,
    }),
    last_verified_at: '2026-12-02T10:08:00.000Z',
  }));

  const domainMeta = [
    { id: 'fcfg-dom-1', domain_code: 'DOMAIN_FACILITY_SETTINGS', domain_name: 'Facility Settings', owner_role: 'Facility Admin' },
    { id: 'fcfg-dom-2', domain_code: 'DOMAIN_FINANCIAL_ASSUMPTIONS', domain_name: 'Financial Assumptions', owner_role: 'CFO / Controller' },
    { id: 'fcfg-dom-3', domain_code: 'DOMAIN_OPERATING_ROOMS', domain_name: 'Operating Rooms', owner_role: 'OR Director' },
    { id: 'fcfg-dom-4', domain_code: 'DOMAIN_USERS_RBAC', domain_name: 'Users & RBAC', owner_role: 'Security Admin' },
    { id: 'fcfg-dom-5', domain_code: 'DOMAIN_PAYERS_VENDORS', domain_name: 'Payers & Vendors', owner_role: 'RCM / Supply Lead' },
  ];

  const domains = domainMeta.map((dm) => {
    const dc = items.filter((i) => i.domain_code === dm.domain_code);
    const validCount = dc.filter((i) => i.item_status === 'VALID').length;
    const invalidCount = dc.filter((i) => i.item_status === 'INVALID').length;
    return {
      ...dm,
      facility_id: facilityId,
      total_items: dc.length,
      valid_items: validCount,
      invalid_items: invalidCount,
      gate_status: invalidCount > 0 ? 'INVALID_BLOCKED' : 'VALID',
      last_verified_at: '2026-12-02T10:08:00.000Z',
    };
  });

  const changeLogs = [
    {
      id: 'fcfg-chg-1',
      facility_id: facilityId,
      change_code: 'FCFG-CHG-001',
      domain_code: 'DOMAIN_FINANCIAL_ASSUMPTIONS',
      item_code: 'FCFG-FIN-01',
      severity: 'P1_HIGH',
      change_status: 'APPLIED',
      before_value: '$27.00/min',
      after_value: '$28.50/min',
      actor_email: 'cfo@naplessurgery.com',
      sha256_change_seal: computeFcfgProvenanceSeal({ code: 'FCFG-CHG-001', after: '$28.50/min' }),
      created_at: '2026-12-02T08:45:00.000Z',
    },
  ];

  const run1Id = 'fcfg-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'FCFG-RUN-20261202-01',
      items_checked: items.length,
      items_valid: items.length,
      items_invalid: 0,
      gate_result: 'PASS',
      executed_by: 'admin@naplessurgery.com',
      sha256_run_seal: computeFcfgProvenanceSeal({ run_code: 'FCFG-RUN-20261202-01', valid: 10 }),
      created_at: '2026-12-02T10:08:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'fcfgsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'FACILITY_ADMIN_VERIFIED',
      actor_email: 'admin@naplessurgery.com',
      actor_role: 'Facility Administrator',
      notes: 'Verified facility NPI/CCN, 4 ORs, 18 surgeons, RBAC MFA, 12 payers & 14 vendors.',
      sha256_seal: computeFcfgProvenanceSeal({ stage: 'FACILITY_ADMIN_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-02T10:09:00.000Z',
    },
  ];

  return { profile, domains, items, changeLogs, runs, signoffs };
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
    const dc = store.items.filter((i) => i.domain_code === d.domain_code);
    const validCount = dc.filter((i) => i.item_status === 'VALID').length;
    const invalidCount = dc.filter((i) => i.item_status === 'INVALID').length;
    return {
      ...d,
      total_items: dc.length,
      valid_items: validCount,
      invalid_items: invalidCount,
      gate_status: dc.length === 0 ? 'PENDING' : invalidCount > 0 ? 'INVALID_BLOCKED' : 'VALID',
    };
  });

  const anyInvalid = store.items.some((i) => i.item_status !== 'VALID');
  store.profile.health_status = anyInvalid ? 'CONFIG_DRIFT' : 'VALIDATED';
}

// ==============================================================================
// Read & Profile Mutation Accessors
// ==============================================================================
export async function getFcfgProfile(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.profile };
}

export async function updateFcfgProfile(facilityInput, updates = {}, actorEmail = 'admin@naplessurgery.com') {
  const store = ensureFacilityStore(facilityInput);
  const overhead = Number(updates.or_overhead_per_min_usd ?? store.profile.or_overhead_per_min_usd);
  const burden = Number(updates.labor_burden_pct ?? store.profile.labor_burden_pct);
  const margin = Number(updates.target_net_margin_pct ?? store.profile.target_net_margin_pct);
  const dso = Number(updates.target_dso_days ?? store.profile.target_dso_days);
  const turnover = Number(updates.default_turnover_min ?? store.profile.default_turnover_min);
  const orCount = Number(updates.active_or_count ?? store.profile.active_or_count);

  if (
    overhead <= 0 ||
    burden < 0 ||
    burden > 100 ||
    margin < 0 ||
    margin > 100 ||
    dso < 1 ||
    dso > 180 ||
    turnover < 5 ||
    turnover > 120 ||
    orCount < 1
  ) {
    throw new Error('ERR_FCFG_INVALID_PROFILE: Financial assumptions or OR bounds are out of valid range.');
  }

  const now = new Date().toISOString();
  const prevOverhead = store.profile.or_overhead_per_min_usd;

  store.profile = {
    ...store.profile,
    facility_name: updates.facility_name ? String(updates.facility_name).trim() : store.profile.facility_name,
    timezone: updates.timezone ? String(updates.timezone).trim() : store.profile.timezone,
    or_overhead_per_min_usd: round2(overhead),
    labor_burden_pct: round2(burden),
    target_net_margin_pct: round2(margin),
    target_dso_days: Math.round(dso),
    default_turnover_min: Math.round(turnover),
    active_or_count: Math.round(orCount),
    updated_at: now,
  };

  store.changeLogs.unshift({
    id: `fcfg-chg-${Date.now()}`,
    facility_id: store.profile.facility_id,
    change_code: `FCFG-CHG-${String(store.changeLogs.length + 1).padStart(3, '0')}`,
    domain_code: 'DOMAIN_FINANCIAL_ASSUMPTIONS',
    item_code: 'FCFG-FIN-01',
    severity: 'P1_HIGH',
    change_status: 'APPLIED',
    before_value: `$${prevOverhead}/min`,
    after_value: `$${store.profile.or_overhead_per_min_usd}/min · ${store.profile.default_turnover_min}m turnover`,
    actor_email: actorEmail,
    sha256_change_seal: computeFcfgProvenanceSeal({ before: prevOverhead, after: store.profile.or_overhead_per_min_usd, now }),
    created_at: now,
  });

  return { ...store.profile };
}

export async function getFcfgTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const validCount = store.items.filter((i) => i.item_status === 'VALID').length;
  const invalidCount = store.items.filter((i) => i.item_status !== 'VALID').length;
  const domainsValid = store.domains.filter((d) => d.gate_status === 'VALID').length;

  return {
    facility_id: store.profile.facility_id,
    facility_name: store.profile.facility_name,
    latest_run_code: latest?.run_code || null,
    domains_valid: domainsValid,
    domains_total: store.domains.length,
    items_valid: validCount,
    items_total: store.items.length,
    items_invalid: invalidCount,
    active_or_count: store.profile.active_or_count,
    or_overhead_per_min_usd: store.profile.or_overhead_per_min_usd,
    health_status: store.profile.health_status,
    gate_result: invalidCount > 0 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getFcfgDomains(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.domains.map((d) => ({ ...d }));
}

export async function getFcfgItems(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { domain_code: domainCode, item_status: status } = options;
  return store.items
    .filter((i) => !domainCode || domainCode === 'ALL' || i.domain_code === domainCode)
    .filter((i) => !status || status === 'ALL' || i.item_status === status)
    .map((i) => ({ ...i }));
}

export async function getFcfgChangeLogs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.changeLogs.map((c) => ({ ...c }));
}

export async function getFcfgRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getFcfgSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Validation Run, Drift Probe & CFO Configuration Sign-Off
// ==============================================================================
export async function executeFcfgValidationRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let validCount = 0;
  let invalidCount = 0;
  store.items = store.items.map((i) => {
    const ok = i.item_status === 'VALID';
    if (ok) validCount += 1;
    else invalidCount += 1;
    return {
      ...i,
      sha256_item_seal: computeFcfgProvenanceSeal({
        code: i.item_code,
        domain: i.domain_code,
        status: i.item_status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeDomains(store);
  const gateResult = invalidCount > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `FCFG-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'admin@naplessurgery.com';

  const newRun = {
    id: `fcfg-run-${Date.now()}`,
    facility_id: store.profile.facility_id,
    run_code: runCode,
    items_checked: store.items.length,
    items_valid: validCount,
    items_invalid: invalidCount,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeFcfgProvenanceSeal({ runCode, validCount, invalidCount, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectFcfgDriftProbe(facilityInput, itemId, targetStatus = 'INVALID', note = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.items.findIndex((i) => i.id === itemId || i.item_code === itemId);
  if (idx === -1) {
    throw new Error(`ERR_FCFG_ITEM_NOT_FOUND: Configuration item '${itemId}' not found.`);
  }

  const target = store.items[idx];
  const now = new Date().toISOString();
  const normalizedStatus = targetStatus === 'VALID' ? 'VALID' : 'INVALID';

  const updated = {
    ...target,
    item_status: normalizedStatus,
    validation_rule:
      normalizedStatus === 'VALID'
        ? target.validation_rule
        : note || 'Config Drift Probe: Unmapped payer or invalid assumption detected.',
    sha256_item_seal: computeFcfgProvenanceSeal({
      code: target.item_code,
      status: normalizedStatus,
      now,
    }),
    last_verified_at: now,
  };
  store.items[idx] = updated;

  store.changeLogs.unshift({
    id: `fcfg-chg-${Date.now()}`,
    facility_id: store.profile.facility_id,
    change_code: `FCFG-CHG-${String(store.changeLogs.length + 1).padStart(3, '0')}`,
    domain_code: target.domain_code,
    item_code: target.item_code,
    severity: target.severity,
    change_status: normalizedStatus === 'VALID' ? 'RESTORED' : 'DRIFT_DETECTED',
    before_value: target.item_status,
    after_value: normalizedStatus,
    actor_email: 'config-guard@ascanalyst.local',
    sha256_change_seal: computeFcfgProvenanceSeal({ item_code: target.item_code, status: normalizedStatus, now }),
    created_at: now,
  });

  recomputeDomains(store);
  return { ...updated };
}

export async function approveFcfgSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_FCFG_RUN_NOT_FOUND: No configuration validation run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_FCFG_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_FCFG_INVALID_TRANSITION: Cannot transition configuration sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_FCFG_NOTE_REQUIRED: Configuration sign-off rationale must be at least 5 characters.'
    );
  }

  const hasInvalid = store.items.some((i) => i.item_status !== 'VALID');
  if (hasInvalid) {
    throw new Error(
      'ERR_FCFG_BLOCKED_BY_INVALID_ITEM: Cannot approve facility configuration while invalid items or config drift exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CFO_CONFIG_APPROVED' ? 'cfo@naplessurgery.com' : 'admin@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CFO_CONFIG_APPROVED' ? 'CFO / Controller' : 'Facility Administrator');

  const signoff = {
    id: `fcfgsgn-${Date.now()}`,
    facility_id: store.profile.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeFcfgProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_FCFG_DOMAINS,
  VALID_FCFG_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeFcfgProvenanceSeal,
  maskFcfgSecret,
  evaluateFacilityIdentityNpi,
  evaluateFinancialAssumptions,
  evaluateOrRoomCapacityConfig,
  evaluateUserRbacProvisioning,
  evaluatePayerVendorReadiness,
  getFcfgProfile,
  updateFcfgProfile,
  getFcfgTelemetry,
  getFcfgDomains,
  getFcfgItems,
  getFcfgChangeLogs,
  getFcfgRuns,
  getFcfgSignoffs,
  executeFcfgValidationRun,
  injectFcfgDriftProbe,
  approveFcfgSignoff,
};

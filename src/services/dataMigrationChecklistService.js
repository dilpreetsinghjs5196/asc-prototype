/**
 * ==============================================================================
 * Service: dataMigrationChecklistService.js
 * Module 19: Operations (Phase J2)
 * Description: Deterministic Data Migration & Reconciliation Engine covering
 *              Row-Count Parity, Financial Tie-Out (<= $0.01), Duplicate & FK
 *              Referential Integrity, Match-Rate Thresholds, Variance Probing
 *              and Sequential Data Engineer -> CFO Migration Approval.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_DMIG_DOMAINS = [
  'MIG_PATIENTS_PROVIDERS',
  'MIG_CASES_OR_SCHEDULE',
  'MIG_CLAIMS_REMITTANCE_AR',
  'MIG_PAYERS_VENDORS_COSTS',
  'MIG_RECONCILIATION_CUTOVER',
];

export const VALID_DMIG_SIGNOFF_TRANSITIONS = {
  PENDING: ['DATA_ENG_RECONCILED'],
  DATA_ENG_RECONCILED: ['CFO_MIGRATION_APPROVED'],
  CFO_MIGRATION_APPROVED: [],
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

export function computeDmigProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_dmig_${digest.slice(0, 52)}`;
}

export function maskDmigSecret(rawSecret) {
  if (!rawSecret) return 'dmig_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('dmig_sec_****_')) return str;
  return `dmig_sec_****_${str.slice(-4)}`;
}

/**
 * 1. Row-Count Parity Evaluator
 */
export function evaluateRowCountParity(input = {}) {
  const src = Number(input.source_count ?? 0);
  const tgt = Number(input.target_count ?? 0);
  const maxVar = Number(input.max_variance ?? 0);
  const diff = Math.abs(src - tgt);
  const passed = src >= 0 && diff <= maxVar;
  return {
    source_count: src,
    target_count: tgt,
    row_diff: diff,
    passed,
    outcome: passed ? 'ROW_COUNT_PARITY_OK' : 'ERR_DMIG_ROW_COUNT_MISMATCH',
  };
}

/**
 * 2. Financial Ledger Tie-Out Evaluator
 */
export function evaluateFinancialTieOut(input = {}) {
  const srcUsd = Number(input.source_total_usd ?? 0);
  const tgtUsd = Number(input.target_total_usd ?? 0);
  const maxVar = Number(input.max_variance_usd ?? 0.01);
  const variance = round2(Math.abs(srcUsd - tgtUsd));
  const passed = variance <= maxVar;
  return {
    source_total_usd: round2(srcUsd),
    target_total_usd: round2(tgtUsd),
    variance_usd: variance,
    passed,
    outcome: passed ? 'FINANCIAL_TIE_OUT_OK' : 'ERR_DMIG_FINANCIAL_VARIANCE',
  };
}

/**
 * 3. Duplicate & Foreign-Key Referential Integrity Evaluator
 */
export function evaluateDuplicateAndFkIntegrity(input = {}) {
  const dupes = Number(input.duplicate_keys ?? 0);
  const orphans = Number(input.orphan_fks ?? 0);
  const passed = dupes === 0 && orphans === 0;
  return {
    duplicate_keys: dupes,
    orphan_fks: orphans,
    passed,
    outcome: passed ? 'REFERENTIAL_INTEGRITY_OK' : 'ERR_DMIG_INTEGRITY_VIOLATION',
  };
}

/**
 * 4. Entity Match-Rate Threshold Evaluator
 */
export function evaluateMatchRateThreshold(input = {}) {
  const matched = Number(input.matched_records ?? 0);
  const total = Number(input.total_records ?? 0);
  const minPct = Number(input.min_match_rate_pct ?? 99.5);
  const ratePct = total > 0 ? round2((matched / total) * 100) : 100;
  const passed = ratePct >= minPct;
  return {
    match_rate_pct: ratePct,
    min_match_rate_pct: minPct,
    passed,
    outcome: passed ? 'MATCH_RATE_OK' : 'ERR_DMIG_LOW_MATCH_RATE',
  };
}

/**
 * 5. Cutover Readiness Gate
 */
export function evaluateMigrationCutoverReadiness(input = {}) {
  const allPass = Boolean(input.all_items_pass);
  const openExceptions = Number(input.open_exceptions ?? 0);
  const netVar = Math.abs(Number(input.net_variance_usd ?? 0));
  const maxVar = Number(input.max_variance_usd ?? 0.01);
  const ready = allPass && openExceptions === 0 && netVar <= maxVar;
  return {
    ready,
    outcome: ready ? 'CUTOVER_RECONCILED' : 'ERR_DMIG_CUTOVER_BLOCKED',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `dmig-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    max_financial_variance_usd: 0.01,
    max_row_count_variance: 0,
    min_match_rate_pct: 99.5,
    require_dual_reconciliation: true,
    dmig_secret_masked: maskDmigSecret('dmig_prod_etl_3b7f'),
    health_status: 'RECONCILED',
    updated_at: '2026-12-02T10:35:00.000Z',
  };

  const itemDefs = [
    {
      id: 'dmig-itm-1',
      item_code: 'DMIG-PAT-01',
      domain_code: 'MIG_PATIENTS_PROVIDERS',
      item_title: 'Patient Registry MRN Deduplication & Demographics Parity',
      entity_scope: 'Patients',
      severity: 'P0_CRITICAL',
      source_count: 4820,
      target_count: 4820,
      financial_variance_usd: 0,
      reconciliation_rule: '0 duplicate MRNs; 100% source-to-target patient count match',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-2',
      item_code: 'DMIG-PAT-02',
      domain_code: 'MIG_PATIENTS_PROVIDERS',
      item_title: 'Surgeon, Anesthesia & Referring Provider NPI Roster Migration',
      entity_scope: 'Providers',
      severity: 'P1_HIGH',
      source_count: 42,
      target_count: 42,
      financial_variance_usd: 0,
      reconciliation_rule: '100% active provider NPIs mapped with 0 orphan case links',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-3',
      item_code: 'DMIG-CAS-01',
      domain_code: 'MIG_CASES_OR_SCHEDULE',
      item_title: 'Historical Surgical Case Log & CPT/ICD-10 Line Item Migration',
      entity_scope: 'Surgical Cases',
      severity: 'P0_CRITICAL',
      source_count: 1420,
      target_count: 1420,
      financial_variance_usd: 0,
      reconciliation_rule: '1,420/1,420 historical cases migrated with valid DOS & CPTs',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-4',
      item_code: 'DMIG-CAS-02',
      domain_code: 'MIG_CASES_OR_SCHEDULE',
      item_title: 'OR Block Templates, Cancellations & Duration History Parity',
      entity_scope: 'OR Schedule',
      severity: 'P1_HIGH',
      source_count: 680,
      target_count: 680,
      financial_variance_usd: 0,
      reconciliation_rule: '100% block & cancellation logs linked to OR rooms',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-5',
      item_code: 'DMIG-RCM-01',
      domain_code: 'MIG_CLAIMS_REMITTANCE_AR',
      item_title: '837P Claims & 835 ERA Remittance Dollar Tie-Out',
      entity_scope: 'Claims & ERA',
      severity: 'P0_CRITICAL',
      source_count: 2910,
      target_count: 2910,
      financial_variance_usd: 0,
      reconciliation_rule: 'Gross billed, contractual adj & net paid match <= $0.01',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-6',
      item_code: 'DMIG-RCM-02',
      domain_code: 'MIG_CLAIMS_REMITTANCE_AR',
      item_title: 'Open A/R Aging 6-Bucket Opening Balance Reconciliation',
      entity_scope: 'Open A/R',
      severity: 'P0_CRITICAL',
      source_count: 412,
      target_count: 412,
      financial_variance_usd: 0,
      reconciliation_rule: 'Sum of 6 A/R buckets equals legacy trial balance <= $0.01',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-7',
      item_code: 'DMIG-PVN-01',
      domain_code: 'MIG_PAYERS_VENDORS_COSTS',
      item_title: 'Payer Contracts, Fee Schedules & Clearinghouse ID Mapping',
      entity_scope: 'Payers',
      severity: 'P0_CRITICAL',
      source_count: 12,
      target_count: 12,
      financial_variance_usd: 0,
      reconciliation_rule: '100% payer contract rates & Medicare ASC base rates verified',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-8',
      item_code: 'DMIG-PVN-02',
      domain_code: 'MIG_PAYERS_VENDORS_COSTS',
      item_title: 'Implant Vendors, Preference Cards & Direct Supply Cost Tie-Out',
      entity_scope: 'Vendors & Costs',
      severity: 'P1_HIGH',
      source_count: 94,
      target_count: 94,
      financial_variance_usd: 0,
      reconciliation_rule: '94 preference cards & direct supply costs tie to AP ledger',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-9',
      item_code: 'DMIG-REC-01',
      domain_code: 'MIG_RECONCILIATION_CUTOVER',
      item_title: 'Cross-Table Foreign Key & Orphan Record Zero-Tolerance Check',
      entity_scope: 'FK Integrity',
      severity: 'P0_CRITICAL',
      source_count: 10390,
      target_count: 10390,
      financial_variance_usd: 0,
      reconciliation_rule: '0 orphan FKs across patients, cases, claims & payments',
      item_status: 'PASS',
    },
    {
      id: 'dmig-itm-10',
      item_code: 'DMIG-REC-02',
      domain_code: 'MIG_RECONCILIATION_CUTOVER',
      item_title: 'Delta-Sync Freeze, SHA-256 Checksum & Cutover Window Sign-Off',
      entity_scope: 'Cutover',
      severity: 'P0_CRITICAL',
      source_count: 1,
      target_count: 1,
      financial_variance_usd: 0,
      reconciliation_rule: 'Source/target SHA-256 manifest parity confirmed pre-cutover',
      item_status: 'PASS',
    },
  ];

  const items = itemDefs.map((id) => ({
    ...id,
    facility_id: facilityId,
    sha256_item_seal: computeDmigProvenanceSeal({
      code: id.item_code,
      source: id.source_count,
      target: id.target_count,
      status: id.item_status,
    }),
    last_verified_at: '2026-12-02T10:35:00.000Z',
  }));

  const domainMeta = [
    { id: 'dmig-dom-1', domain_code: 'MIG_PATIENTS_PROVIDERS', domain_name: 'Patients & Providers', source_system: 'HST EHR' },
    { id: 'dmig-dom-2', domain_code: 'MIG_CASES_OR_SCHEDULE', domain_name: 'Cases & OR Schedule', source_system: 'HST / SIS' },
    { id: 'dmig-dom-3', domain_code: 'MIG_CLAIMS_REMITTANCE_AR', domain_name: 'Claims, ERA & A/R', source_system: 'Clearinghouse 835' },
    { id: 'dmig-dom-4', domain_code: 'MIG_PAYERS_VENDORS_COSTS', domain_name: 'Payers, Vendors & Costs', source_system: 'NetSuite / AP' },
    { id: 'dmig-dom-5', domain_code: 'MIG_RECONCILIATION_CUTOVER', domain_name: 'Integrity & Cutover', source_system: 'ETL Manifest' },
  ];

  const domains = domainMeta.map((dm) => {
    const dc = items.filter((i) => i.domain_code === dm.domain_code);
    const reconciled = dc.filter((i) => i.item_status === 'PASS').length;
    const failed = dc.filter((i) => i.item_status !== 'PASS').length;
    return {
      ...dm,
      facility_id: facilityId,
      total_items: dc.length,
      reconciled_items: reconciled,
      failed_items: failed,
      gate_status: failed > 0 ? 'VARIANCE_BLOCKED' : 'RECONCILED',
      last_verified_at: '2026-12-02T10:35:00.000Z',
    };
  });

  const exceptions = [
    {
      id: 'dmig-exc-1',
      facility_id: facilityId,
      exception_code: 'DMIG-EXC-001',
      domain_code: 'MIG_CLAIMS_REMITTANCE_AR',
      item_code: 'DMIG-RCM-02',
      severity: 'P1_HIGH',
      exception_status: 'RESOLVED',
      variance_usd: 0,
      summary: 'Reconciled 3 legacy credit-balance adjustments in A/R 120+ bucket to $0.00 variance.',
      reported_by: 'data_eng@ascanalyst.com',
      sha256_exception_seal: computeDmigProvenanceSeal({ code: 'DMIG-EXC-001', status: 'RESOLVED' }),
      created_at: '2026-12-02T07:30:00.000Z',
      resolved_at: '2026-12-02T08:15:00.000Z',
    },
  ];

  const totalSource = items.reduce((s, i) => s + i.source_count, 0);
  const totalTarget = items.reduce((s, i) => s + i.target_count, 0);
  const run1Id = 'dmig-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'DMIG-RUN-20261202-01',
      total_source_rows: totalSource,
      total_target_rows: totalTarget,
      net_variance_usd: 0,
      items_checked: items.length,
      items_passed: items.length,
      items_failed: 0,
      gate_result: 'PASS',
      executed_by: 'data_eng@ascanalyst.com',
      sha256_run_seal: computeDmigProvenanceSeal({ run_code: 'DMIG-RUN-20261202-01', totalTarget }),
      created_at: '2026-12-02T10:35:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'dmigsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'DATA_ENG_RECONCILED',
      actor_email: 'data_eng@ascanalyst.com',
      actor_role: 'Lead Data Engineer',
      notes: '100% row-count parity across 20,781 source/target rows and $0.00 financial ledger variance.',
      sha256_seal: computeDmigProvenanceSeal({ stage: 'DATA_ENG_RECONCILED', run_id: run1Id }),
      created_at: '2026-12-02T10:36:00.000Z',
    },
  ];

  return { config, domains, items, exceptions, runs, signoffs };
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
    const reconciled = dc.filter((i) => i.item_status === 'PASS').length;
    const failed = dc.filter((i) => i.item_status !== 'PASS').length;
    return {
      ...d,
      total_items: dc.length,
      reconciled_items: reconciled,
      failed_items: failed,
      gate_status: dc.length === 0 ? 'PENDING' : failed > 0 ? 'VARIANCE_BLOCKED' : 'RECONCILED',
    };
  });

  const anyFail = store.items.some((i) => i.item_status !== 'PASS');
  const openExc = store.exceptions.some(
    (e) => e.exception_status === 'OPEN' && (e.severity === 'P0_CRITICAL' || e.severity === 'P1_HIGH')
  );
  store.config.health_status = anyFail || openExc ? 'VARIANCE_ALERT' : 'RECONCILED';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getDmigConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateDmigConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const maxUsd = Number(updates.max_financial_variance_usd ?? store.config.max_financial_variance_usd);
  const maxRows = Number(updates.max_row_count_variance ?? store.config.max_row_count_variance);
  const minMatch = Number(updates.min_match_rate_pct ?? store.config.min_match_rate_pct);

  if (maxUsd < 0 || maxRows < 0 || minMatch <= 0 || minMatch > 100) {
    throw new Error('ERR_DMIG_INVALID_CONFIG: Variance caps must be >= 0 and match rate 1..100%.');
  }

  store.config = {
    ...store.config,
    max_financial_variance_usd: round2(maxUsd),
    max_row_count_variance: Math.round(maxRows),
    min_match_rate_pct: round2(minMatch),
    require_dual_reconciliation:
      updates.require_dual_reconciliation !== undefined
        ? Boolean(updates.require_dual_reconciliation)
        : store.config.require_dual_reconciliation,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getDmigTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passed = store.items.filter((i) => i.item_status === 'PASS').length;
  const failed = store.items.filter((i) => i.item_status !== 'PASS').length;
  const domainsReconciled = store.domains.filter((d) => d.gate_status === 'RECONCILED').length;
  const totalSource = store.items.reduce((s, i) => s + i.source_count, 0);
  const totalTarget = store.items.reduce((s, i) => s + i.target_count, 0);
  const netVariance = round2(store.items.reduce((s, i) => s + Math.abs(i.financial_variance_usd), 0));

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    domains_reconciled: domainsReconciled,
    domains_total: store.domains.length,
    items_passed: passed,
    items_total: store.items.length,
    items_failed: failed,
    total_source_rows: totalSource,
    total_target_rows: totalTarget,
    net_variance_usd: netVariance,
    health_status: store.config.health_status,
    gate_result: failed > 0 || netVariance > store.config.max_financial_variance_usd ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getDmigDomains(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.domains.map((d) => ({ ...d }));
}

export async function getDmigItems(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { domain_code: domainCode, item_status: status } = options;
  return store.items
    .filter((i) => !domainCode || domainCode === 'ALL' || i.domain_code === domainCode)
    .filter((i) => !status || status === 'ALL' || i.item_status === status)
    .map((i) => ({ ...i }));
}

export async function getDmigExceptions(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { exception_status: status } = options;
  return store.exceptions
    .filter((e) => !status || status === 'ALL' || e.exception_status === status)
    .map((e) => ({ ...e }));
}

export async function getDmigRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getDmigSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Reconciliation Run, Variance Probe & CFO Migration Approval
// ==============================================================================
export async function executeDmigReconciliationRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  store.items = store.items.map((i) => {
    const ok =
      i.item_status === 'PASS' &&
      Math.abs(i.source_count - i.target_count) <= store.config.max_row_count_variance &&
      Math.abs(i.financial_variance_usd) <= store.config.max_financial_variance_usd;
    if (ok) passed += 1;
    else failed += 1;
    return {
      ...i,
      sha256_item_seal: computeDmigProvenanceSeal({
        code: i.item_code,
        source: i.source_count,
        target: i.target_count,
        variance: i.financial_variance_usd,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeDomains(store);
  const totalSource = store.items.reduce((s, i) => s + i.source_count, 0);
  const totalTarget = store.items.reduce((s, i) => s + i.target_count, 0);
  const netVar = round2(store.items.reduce((s, i) => s + Math.abs(i.financial_variance_usd), 0));
  const openExc = store.exceptions.filter(
    (e) => e.exception_status === 'OPEN' && (e.severity === 'P0_CRITICAL' || e.severity === 'P1_HIGH')
  ).length;
  const gateResult = failed > 0 || openExc > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `DMIG-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'data_eng@ascanalyst.com';

  const newRun = {
    id: `dmig-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    total_source_rows: totalSource,
    total_target_rows: totalTarget,
    net_variance_usd: netVar,
    items_checked: store.items.length,
    items_passed: passed,
    items_failed: failed,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeDmigProvenanceSeal({ runCode, totalSource, totalTarget, netVar, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectDmigVarianceProbe(facilityInput, itemId, targetStatus = 'FAIL', varianceUsd = 125.5) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.items.findIndex((i) => i.id === itemId || i.item_code === itemId);
  if (idx === -1) {
    throw new Error(`ERR_DMIG_ITEM_NOT_FOUND: Migration item '${itemId}' not found.`);
  }

  const target = store.items[idx];
  const now = new Date().toISOString();
  const normalizedStatus = targetStatus === 'PASS' ? 'PASS' : 'FAIL';
  const appliedVariance = normalizedStatus === 'PASS' ? 0 : round2(varianceUsd);
  const appliedTargetCount = normalizedStatus === 'PASS' ? target.source_count : Math.max(0, target.source_count - 2);

  const updated = {
    ...target,
    target_count: appliedTargetCount,
    financial_variance_usd: appliedVariance,
    item_status: normalizedStatus,
    sha256_item_seal: computeDmigProvenanceSeal({
      code: target.item_code,
      target: appliedTargetCount,
      variance: appliedVariance,
      now,
    }),
    last_verified_at: now,
  };
  store.items[idx] = updated;

  if (normalizedStatus === 'FAIL') {
    store.exceptions.unshift({
      id: `dmig-exc-${Date.now()}`,
      facility_id: store.config.facility_id,
      exception_code: `DMIG-EXC-${String(store.exceptions.length + 1).padStart(3, '0')}`,
      domain_code: target.domain_code,
      item_code: target.item_code,
      severity: target.severity,
      exception_status: 'OPEN',
      variance_usd: appliedVariance,
      summary: `Reconciliation Variance Probe on ${target.item_code}: $${appliedVariance} / ${target.source_count - appliedTargetCount} rows.`,
      reported_by: 'recon-bot@ascanalyst.local',
      sha256_exception_seal: computeDmigProvenanceSeal({ item_code: target.item_code, variance: appliedVariance, now }),
      created_at: now,
      resolved_at: null,
    });
  } else {
    store.exceptions = store.exceptions.map((e) =>
      e.item_code === target.item_code && e.exception_status === 'OPEN'
        ? { ...e, exception_status: 'RESOLVED', resolved_at: now }
        : e
    );
  }

  recomputeDomains(store);
  return { ...updated };
}

export async function approveDmigSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_DMIG_RUN_NOT_FOUND: No migration reconciliation run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_DMIG_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_DMIG_INVALID_TRANSITION: Cannot transition migration sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_DMIG_NOTE_REQUIRED: Migration sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFail = store.items.some((i) => i.item_status !== 'PASS');
  const openExc = store.exceptions.some(
    (e) => e.exception_status === 'OPEN' && (e.severity === 'P0_CRITICAL' || e.severity === 'P1_HIGH')
  );
  if (hasFail || openExc) {
    throw new Error(
      'ERR_DMIG_BLOCKED_BY_VARIANCE: Cannot approve migration cutover while row-count or financial variances remain open.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CFO_MIGRATION_APPROVED' ? 'cfo@naplessurgery.com' : 'data_eng@ascanalyst.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CFO_MIGRATION_APPROVED' ? 'CFO / Controller' : 'Lead Data Engineer');

  const signoff = {
    id: `dmigsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeDmigProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_DMIG_DOMAINS,
  VALID_DMIG_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeDmigProvenanceSeal,
  maskDmigSecret,
  evaluateRowCountParity,
  evaluateFinancialTieOut,
  evaluateDuplicateAndFkIntegrity,
  evaluateMatchRateThreshold,
  evaluateMigrationCutoverReadiness,
  getDmigConfig,
  updateDmigConfig,
  getDmigTelemetry,
  getDmigDomains,
  getDmigItems,
  getDmigExceptions,
  getDmigRuns,
  getDmigSignoffs,
  executeDmigReconciliationRun,
  injectDmigVarianceProbe,
  approveDmigSignoff,
};

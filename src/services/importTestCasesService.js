/**
 * ==============================================================================
 * Service: importTestCasesService.js
 * Module 18: QA & Production Readiness (Phase I6)
 * Description: Deterministic Import Validation, Entity Matching, Batch
 *              Idempotency, Error-Path Quarantine & Atomic Rollback Verification
 *              Engine, with Sequential Data QA -> Data Engineering Sign-Off.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_IMP_SUITES = [
  'SUITE_IMP_SCHEMA_VALIDATION',
  'SUITE_IMP_ENTITY_MATCHING',
  'SUITE_IMP_IDEMPOTENCY_REPLAY',
  'SUITE_IMP_ERROR_QUARANTINE',
  'SUITE_IMP_ROLLBACK_ATOMICITY',
];

export const CANONICAL_CASE_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_IMP_SIGNOFF_TRANSITIONS = {
  PENDING: ['DATA_QA_VERIFIED'],
  DATA_QA_VERIFIED: ['DATA_ENG_APPROVED'],
  DATA_ENG_APPROVED: [],
};

/**
 * Normalizes facility identifier across strings, aliases, and facility objects.
 */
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

/**
 * Computes an immutable 64-character SHA-256 provenance seal prefixed with `sha256_imp_`.
 */
export function computeImpProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_imp_${digest.slice(0, 53)}`;
}

/**
 * Masks Import QA engine secrets strictly as `imp_sec_****_...`.
 */
export function maskImpSecret(rawSecret) {
  if (!rawSecret) return 'imp_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('imp_sec_****_')) return str;
  return `imp_sec_****_${str.slice(-4)}`;
}

/**
 * 1. CSV / Excel Schema & Data-Type Verifier
 */
export function evaluateCsvSchemaAndTypes(input = {}) {
  const headers = Array.isArray(input.headers) ? input.headers : [];
  const required = Array.isArray(input.required_headers)
    ? input.required_headers
    : ['mrn', 'dos', 'cpt_code', 'charge_usd'];
  const rows = Array.isArray(input.rows) ? input.rows : [];

  const missingHeaders = required.filter((h) => !headers.includes(h));
  if (missingHeaders.length > 0) {
    return {
      valid: false,
      outcome: 'ERR_IMP_MISSING_COLUMNS',
      missing_headers: missingHeaders,
      valid_rows: 0,
      error_rows: rows.length,
    };
  }

  let validRows = 0;
  let errorRows = 0;
  for (const r of rows) {
    const hasMrn = Boolean(String(r.mrn || '').trim());
    const hasDos = /^\d{4}-\d{2}-\d{2}$/.test(String(r.dos || ''));
    const validCharge = Number.isFinite(Number(r.charge_usd)) && Number(r.charge_usd) >= 0;
    if (hasMrn && hasDos && validCharge) validRows += 1;
    else errorRows += 1;
  }

  return {
    valid: errorRows === 0,
    outcome: errorRows === 0 ? 'SCHEMA_VALID' : 'QUARANTINE_PARTIAL',
    missing_headers: [],
    valid_rows: validRows,
    error_rows: errorRows,
  };
}

/**
 * 2. Deterministic Entity Matching (MRN Exact + Normalized Name Fallback)
 */
export function evaluateEntityFuzzyMatch(input = {}) {
  const mrn = String(input.incoming_mrn || '').trim();
  const name = String(input.incoming_name || '')
    .trim()
    .toLowerCase();
  const existing = Array.isArray(input.existing_patients) ? input.existing_patients : [];
  const minConf = Number(input.min_confidence ?? 0.9);

  const mrnHit = existing.find((p) => String(p.mrn || '').trim() === mrn && mrn !== '');
  if (mrnHit) {
    return {
      matched: true,
      match_method: 'MRN_EXACT',
      confidence: 1.0,
      disposition: 'AUTO_MATCHED',
      matched_id: mrnHit.id,
    };
  }

  const nameHit = existing.find(
    (p) =>
      String(p.name || '')
        .trim()
        .toLowerCase() === name && name !== ''
  );
  if (nameHit) {
    const conf = 0.92;
    return {
      matched: conf >= minConf,
      match_method: 'NAME_NORMALIZED',
      confidence: conf,
      disposition: conf >= minConf ? 'AUTO_MATCHED' : 'REVIEW_QUEUE',
      matched_id: nameHit.id,
    };
  }

  return {
    matched: false,
    match_method: 'NONE',
    confidence: 0,
    disposition: 'NEW_ENTITY',
    matched_id: null,
  };
}

/**
 * 3. SHA-256 Batch Idempotency & Replay Verifier
 */
export function evaluateBatchIdempotency(input = {}) {
  const hash = String(input.file_sha256 || '').trim();
  const existing = Array.isArray(input.existing_hashes) ? input.existing_hashes : [];
  if (!hash) {
    return { accepted: false, outcome: 'ERR_IMP_MISSING_HASH' };
  }
  if (existing.includes(hash)) {
    return { accepted: false, outcome: 'ERR_IMP_DUPLICATE_BATCH' };
  }
  return { accepted: true, outcome: 'NEW_BATCH' };
}

/**
 * 4. Error-Path Quarantine & Row Conservation Verifier
 */
export function evaluateErrorPathQuarantine(input = {}) {
  const total = Math.max(0, parseInt(input.total_rows ?? 0, 10) || 0);
  const committed = Math.max(0, parseInt(input.committed_rows ?? 0, 10) || 0);
  const quarantined = Math.max(0, parseInt(input.quarantined_rows ?? 0, 10) || 0);
  const maxErrPct = Math.max(0, Number(input.max_error_pct ?? 5.0));

  const accounted = committed + quarantined;
  const conserved = accounted === total;
  const errorPct = total > 0 ? Number(((quarantined / total) * 100).toFixed(2)) : 0;
  const withinThreshold = errorPct <= maxErrPct;

  return {
    total_rows: total,
    accounted_rows: accounted,
    conserved,
    error_pct: errorPct,
    within_threshold: withinThreshold,
    outcome: conserved && withinThreshold ? 'QUARANTINE_CONSERVED' : 'ERR_IMP_THRESHOLD_EXCEEDED',
  };
}

/**
 * 5. Atomic Rollback & Zero Partial Leak Verifier
 */
export function evaluatePartialBatchRollback(input = {}) {
  const atomic = input.batch_atomic !== false;
  const errorCount = Math.max(0, parseInt(input.error_count ?? 0, 10) || 0);
  const committedRows = Math.max(0, parseInt(input.committed_rows ?? 0, 10) || 0);

  if (atomic && errorCount > 0 && committedRows > 0) {
    return {
      safe: false,
      outcome: 'ERR_IMP_PARTIAL_COMMIT_LEAK',
    };
  }

  return {
    safe: true,
    outcome: errorCount > 0 ? 'ROLLED_BACK_CLEAN' : 'COMMITTED_CLEAN',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Safe)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    facility_id: facilityId,
    max_row_error_pct: 5.0,
    enforce_idempotency_hash: true,
    reject_partial_batches: true,
    block_release_on_p0_failure: true,
    client_secret_encrypted: 'imp_sec_****_naples_1860',
    sync_status: 'ACTIVE',
    health_status: 'HEALTHY',
    updated_at: '2026-12-01T11:50:00.000Z',
  };

  const sc1 = evaluateCsvSchemaAndTypes({
    headers: ['mrn', 'dos', 'cpt_code', 'charge_usd'],
    rows: [
      { mrn: 'MRN-1001', dos: '2026-11-10', cpt_code: '29881', charge_usd: 4200 },
      { mrn: 'MRN-1002', dos: '2026-11-11', cpt_code: '27447', charge_usd: 11200 },
    ],
  });
  const sc2 = evaluateCsvSchemaAndTypes({
    headers: ['mrn', 'dos', 'cpt_code'],
    rows: [{ mrn: 'MRN-1003', dos: '2026-11-12', cpt_code: '63030' }],
  });

  const m1 = evaluateEntityFuzzyMatch({
    incoming_mrn: 'MRN-1001',
    incoming_name: 'Patient Alpha',
    existing_patients: [{ id: 'pat-1', mrn: 'MRN-1001', name: 'Patient Alpha' }],
  });
  const m2 = evaluateEntityFuzzyMatch({
    incoming_mrn: 'MRN-NEW-99',
    incoming_name: 'Unmatched Patient',
    existing_patients: [{ id: 'pat-1', mrn: 'MRN-1001', name: 'Patient Alpha' }],
  });

  const id1 = evaluateBatchIdempotency({
    file_sha256: 'hash_batch_20261201_new',
    existing_hashes: ['hash_batch_20261130_old'],
  });
  const id2 = evaluateBatchIdempotency({
    file_sha256: 'hash_batch_20261130_old',
    existing_hashes: ['hash_batch_20261130_old'],
  });

  const q1 = evaluateErrorPathQuarantine({
    total_rows: 100,
    committed_rows: 97,
    quarantined_rows: 3,
    max_error_pct: 5.0,
  });
  const q2 = evaluateErrorPathQuarantine({
    total_rows: 100,
    committed_rows: 88,
    quarantined_rows: 12,
    max_error_pct: 5.0,
  });

  const rb1 = evaluatePartialBatchRollback({
    batch_atomic: true,
    error_count: 4,
    committed_rows: 0,
  });
  const rb2 = evaluatePartialBatchRollback({
    batch_atomic: true,
    error_count: 0,
    committed_rows: 50,
  });

  const rawCases = [
    { id: 'imp-01', case_code: 'IMP-SCH-01', suite_code: 'SUITE_IMP_SCHEMA_VALIDATION', source_connector: 'SIS Case CSV', validation_rule: 'Required Header + Types', severity: 'P0_CRITICAL', description: 'Valid 2-row SIS CSV passes all required columns and numeric charge checks', input_vector_json: { valid_rows: sc1.valid_rows }, expected_outcome: 'SCHEMA_VALID', actual_outcome: sc1.outcome, quarantined_rows: sc1.error_rows },
    { id: 'imp-02', case_code: 'IMP-SCH-02', suite_code: 'SUITE_IMP_SCHEMA_VALIDATION', source_connector: 'HST Billing CSV', validation_rule: 'Missing Column Reject', severity: 'P0_CRITICAL', description: 'CSV missing charge_usd column rejected pre-parse (ERR_IMP_MISSING_COLUMNS)', input_vector_json: { missing: sc2.missing_headers }, expected_outcome: 'ERR_IMP_MISSING_COLUMNS', actual_outcome: sc2.outcome, quarantined_rows: 0 },
    { id: 'imp-03', case_code: 'IMP-MTC-01', suite_code: 'SUITE_IMP_ENTITY_MATCHING', source_connector: 'Patient Registry', validation_rule: 'MRN Exact Match', severity: 'P0_CRITICAL', description: 'Exact MRN match resolves deterministically with 1.00 confidence', input_vector_json: { confidence: m1.confidence }, expected_outcome: 'AUTO_MATCHED', actual_outcome: m1.disposition, quarantined_rows: 0 },
    { id: 'imp-04', case_code: 'IMP-MTC-02', suite_code: 'SUITE_IMP_ENTITY_MATCHING', source_connector: 'Patient Registry', validation_rule: 'Unmatched New Entity', severity: 'P1_HIGH', description: 'Unmatched MRN & name routes cleanly to NEW_ENTITY without false merge', input_vector_json: { confidence: m2.confidence }, expected_outcome: 'NEW_ENTITY', actual_outcome: m2.disposition, quarantined_rows: 0 },
    { id: 'imp-05', case_code: 'IMP-IDM-01', suite_code: 'SUITE_IMP_IDEMPOTENCY_REPLAY', source_connector: '835 ERA Batch', validation_rule: 'Unique SHA-256 Accept', severity: 'P0_CRITICAL', description: 'Novel batch SHA-256 digest accepted as NEW_BATCH', input_vector_json: { accepted: id1.accepted }, expected_outcome: 'NEW_BATCH', actual_outcome: id1.outcome, quarantined_rows: 0 },
    { id: 'imp-06', case_code: 'IMP-IDM-02', suite_code: 'SUITE_IMP_IDEMPOTENCY_REPLAY', source_connector: '835 ERA Batch', validation_rule: 'Duplicate Replay Reject', severity: 'P0_CRITICAL', description: 'Re-uploaded identical batch digest rejected (ERR_IMP_DUPLICATE_BATCH)', input_vector_json: { accepted: id2.accepted }, expected_outcome: 'ERR_IMP_DUPLICATE_BATCH', actual_outcome: id2.outcome, quarantined_rows: 0 },
    { id: 'imp-07', case_code: 'IMP-QRT-01', suite_code: 'SUITE_IMP_ERROR_QUARANTINE', source_connector: 'Vendor Invoice CSV', validation_rule: '3% Error <= 5% Cap', severity: 'P1_HIGH', description: '97 committed + 3 quarantined = 100 total rows conserved within 5% threshold', input_vector_json: { error_pct: q1.error_pct }, expected_outcome: 'QUARANTINE_CONSERVED', actual_outcome: q1.outcome, quarantined_rows: 3 },
    { id: 'imp-08', case_code: 'IMP-QRT-02', suite_code: 'SUITE_IMP_ERROR_QUARANTINE', source_connector: 'Vendor Invoice CSV', validation_rule: '12% Error > 5% Cap', severity: 'P1_HIGH', description: '12% row error rate triggers ERR_IMP_THRESHOLD_EXCEEDED gate', input_vector_json: { error_pct: q2.error_pct }, expected_outcome: 'ERR_IMP_THRESHOLD_EXCEEDED', actual_outcome: q2.outcome, quarantined_rows: 0 },
    { id: 'imp-09', case_code: 'IMP-RBK-01', suite_code: 'SUITE_IMP_ROLLBACK_ATOMICITY', source_connector: 'Accounting GL CSV', validation_rule: 'Atomic Error Rollback', severity: 'P0_CRITICAL', description: 'Batch with 4 schema errors rolls back all writes (0 committed rows)', input_vector_json: { safe: rb1.safe }, expected_outcome: 'ROLLED_BACK_CLEAN', actual_outcome: rb1.outcome, quarantined_rows: 0 },
    { id: 'imp-10', case_code: 'IMP-RBK-02', suite_code: 'SUITE_IMP_ROLLBACK_ATOMICITY', source_connector: 'Payroll Export CSV', validation_rule: 'Clean Atomic Commit', severity: 'P2_MEDIUM', description: 'Zero-error 50-row payroll batch commits atomically (COMMITTED_CLEAN)', input_vector_json: { safe: rb2.safe }, expected_outcome: 'COMMITTED_CLEAN', actual_outcome: rb2.outcome, quarantined_rows: 0 },
  ];

  const cases = rawCases.map((rc) => {
    const status = rc.actual_outcome === rc.expected_outcome ? 'PASS' : 'FAIL';
    return {
      ...rc,
      facility_id: facilityId,
      case_status: status,
      sha256_case_seal: computeImpProvenanceSeal({
        code: rc.case_code,
        expected: rc.expected_outcome,
        actual: rc.actual_outcome,
        status,
      }),
      last_verified_at: '2026-12-01T11:50:00.000Z',
    };
  });

  const suiteDefs = [
    { id: 'imp-s1', suite_code: 'SUITE_IMP_SCHEMA_VALIDATION', suite_title: 'CSV / Excel Schema & Data-Type Validation', import_domain: 'CSV & Excel Ingestion' },
    { id: 'imp-s2', suite_code: 'SUITE_IMP_ENTITY_MATCHING', suite_title: 'MRN / Surgeon / CPT Deterministic Matching', import_domain: 'Entity Resolution' },
    { id: 'imp-s3', suite_code: 'SUITE_IMP_IDEMPOTENCY_REPLAY', suite_title: 'SHA-256 Batch Idempotency & Replay Guard', import_domain: 'Duplicate Prevention' },
    { id: 'imp-s4', suite_code: 'SUITE_IMP_ERROR_QUARANTINE', suite_title: 'Error-Path Exception Queue & Quarantine', import_domain: 'Exception Handling' },
    { id: 'imp-s5', suite_code: 'SUITE_IMP_ROLLBACK_ATOMICITY', suite_title: 'Atomic Batch Rollback & Zero Partial Leak', import_domain: 'Transaction Integrity' },
  ];

  const suites = suiteDefs.map((sd) => {
    const sc = cases.filter((c) => c.suite_code === sd.suite_code);
    const passed = sc.filter((c) => c.case_status === 'PASS').length;
    const failed = sc.filter((c) => c.case_status === 'FAIL').length;
    return {
      ...sd,
      facility_id: facilityId,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: sc.length === 0 ? 'PENDING' : failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
      last_executed_at: '2026-12-01T11:50:00.000Z',
    };
  });

  const proofs = [
    {
      id: 'imp-prf-1',
      facility_id: facilityId,
      proof_code: 'PRF-IMP-ROW-01',
      proof_name: 'Vendor Invoice Batch Row Conservation',
      source_connector: 'Vendor Invoice CSV',
      equation_expr: 'Committed (97) + Quarantined (3) = Total (100)',
      expected_rows_count: 100,
      actual_rows_count: 100,
      drift_rows: 0,
      proof_status: 'CONSERVED',
      sha256_proof_seal: computeImpProvenanceSeal({ code: 'PRF-IMP-ROW-01', rows: 100 }),
    },
    {
      id: 'imp-prf-2',
      facility_id: facilityId,
      proof_code: 'PRF-IMP-RBK-02',
      proof_name: 'Atomic Rollback Zero-Leak Proof',
      source_connector: 'Accounting GL CSV',
      equation_expr: 'Failed Batch Committed Rows = 0',
      expected_rows_count: 0,
      actual_rows_count: 0,
      drift_rows: 0,
      proof_status: 'CONSERVED',
      sha256_proof_seal: computeImpProvenanceSeal({ code: 'PRF-IMP-RBK-02', rows: 0 }),
    },
  ];

  const run1Id = 'imp-run-1201';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'IMP-RUN-20261201-01',
      cases_executed: cases.length,
      cases_passed: cases.filter((c) => c.case_status === 'PASS').length,
      cases_failed: cases.filter((c) => c.case_status === 'FAIL').length,
      quarantined_rows_total: cases.reduce((acc, c) => acc + (Number(c.quarantined_rows) || 0), 0),
      gate_result: 'PASS',
      executed_by: 'data_qa@naplessurgery.com',
      sha256_run_seal: computeImpProvenanceSeal({ run_code: 'IMP-RUN-20261201-01', passed: cases.length }),
      created_at: '2026-12-01T11:50:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'impsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'DATA_QA_VERIFIED',
      actor_email: 'data_qa@naplessurgery.com',
      actor_role: 'Data QA Lead',
      notes: 'All 10 import validation, matching, idempotency, and rollback cases passed.',
      sha256_seal: computeImpProvenanceSeal({ stage: 'DATA_QA_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-01T11:51:00.000Z',
    },
  ];

  return { config, suites, cases, proofs, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeSuiteStatuses(store) {
  store.suites = store.suites.map((s) => {
    const sc = store.cases.filter((c) => c.suite_code === s.suite_code);
    const passed = sc.filter((c) => c.case_status === 'PASS').length;
    const failed = sc.filter((c) => c.case_status === 'FAIL').length;
    return {
      ...s,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: sc.length === 0 ? 'PENDING' : failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
    };
  });
  const anyFail =
    store.cases.some((c) => c.case_status === 'FAIL') ||
    store.proofs.some((p) => p.proof_status !== 'CONSERVED');
  store.config.health_status = anyFail ? 'QUARANTINE_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getImpConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateImpConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const maxErr = Number(updates.max_row_error_pct ?? store.config.max_row_error_pct);
  if (!Number.isFinite(maxErr) || maxErr < 0 || maxErr > 50) {
    throw new Error('ERR_IMP_INVALID_CONFIG: max_row_error_pct must be between 0 and 50.');
  }

  store.config = {
    ...store.config,
    max_row_error_pct: Number(maxErr.toFixed(2)),
    enforce_idempotency_hash:
      updates.enforce_idempotency_hash !== undefined
        ? Boolean(updates.enforce_idempotency_hash)
        : store.config.enforce_idempotency_hash,
    reject_partial_batches:
      updates.reject_partial_batches !== undefined
        ? Boolean(updates.reject_partial_batches)
        : store.config.reject_partial_batches,
    block_release_on_p0_failure:
      updates.block_release_on_p0_failure !== undefined
        ? Boolean(updates.block_release_on_p0_failure)
        : store.config.block_release_on_p0_failure,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getImpTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passingCases = store.cases.filter((c) => c.case_status === 'PASS').length;
  const failingCases = store.cases.filter((c) => c.case_status === 'FAIL').length;
  const quarantinedTotal = store.cases.reduce(
    (acc, c) => acc + (Number(c.quarantined_rows) || 0),
    0
  );
  const conservedProofs = store.proofs.filter((p) => p.proof_status === 'CONSERVED').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    cases_passing: passingCases,
    cases_total: store.cases.length,
    cases_failed: failingCases,
    quarantined_rows_total: quarantinedTotal,
    proofs_conserved: conservedProofs,
    proofs_total: store.proofs.length,
    max_row_error_pct: store.config.max_row_error_pct,
    health_status: store.config.health_status,
    gate_result:
      failingCases > 0 || conservedProofs < store.proofs.length ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getImpSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map((s) => ({ ...s }));
}

export async function getImpCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter((c) => !suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode)
    .filter((c) => !status || status === 'ALL' || c.case_status === status)
    .map((c) => ({ ...c }));
}

export async function getImpProofs(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.proofs.map((p) => ({ ...p }));
}

export async function getImpRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getImpSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Execution, Error Probe & Data QA -> Data Engineering Sign-Off
// ==============================================================================
export async function executeImpSuiteRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  let quarantinedTotal = 0;

  store.cases = store.cases.map((c) => {
    const status = c.actual_outcome === c.expected_outcome ? 'PASS' : 'FAIL';
    if (status === 'PASS') passed += 1;
    else failed += 1;
    quarantinedTotal += Number(c.quarantined_rows) || 0;
    return {
      ...c,
      case_status: status,
      sha256_case_seal: computeImpProvenanceSeal({
        code: c.case_code,
        actual: c.actual_outcome,
        status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeSuiteStatuses(store);
  const driftProofs = store.proofs.filter((p) => p.proof_status !== 'CONSERVED').length;
  const gateResult = failed > 0 || driftProofs > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `IMP-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'data_qa@naplessurgery.com';

  const newRun = {
    id: `imp-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    quarantined_rows_total: quarantinedTotal,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeImpProvenanceSeal({
      runCode,
      passed,
      failed,
      quarantinedTotal,
      now,
    }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectImpErrorProbe(facilityInput, caseId, actualOutcome) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex((c) => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_IMP_CASE_NOT_FOUND: Import test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const outcome = String(actualOutcome || '').trim() || 'ERR_IMP_SIMULATED_FAILURE';
  const status = outcome === target.expected_outcome ? 'PASS' : 'FAIL';
  const now = new Date().toISOString();

  const updated = {
    ...target,
    actual_outcome: outcome,
    case_status: status,
    sha256_case_seal: computeImpProvenanceSeal({
      code: target.case_code,
      outcome,
      status,
      now,
    }),
    last_verified_at: now,
  };
  store.cases[idx] = updated;
  recomputeSuiteStatuses(store);
  return { ...updated };
}

export async function approveImpSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_IMP_RUN_NOT_FOUND: No execution run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_IMP_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_IMP_INVALID_TRANSITION: Cannot transition import sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_IMP_NOTE_REQUIRED: Import sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFailures = store.cases.some((c) => c.case_status === 'FAIL');
  const hasDrift = store.proofs.some((p) => p.proof_status !== 'CONSERVED');
  if (hasFailures || hasDrift) {
    throw new Error(
      'ERR_IMP_BLOCKED_BY_FAILURE: Cannot certify import QA while test failures or row drift exist.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'DATA_ENG_APPROVED'
      ? 'data_eng@naplessurgery.com'
      : 'data_qa@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'DATA_ENG_APPROVED' ? 'Data Engineering Lead' : 'Data QA Lead');

  const signoff = {
    id: `impsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeImpProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_IMP_SUITES,
  CANONICAL_CASE_SEVERITIES,
  VALID_IMP_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeImpProvenanceSeal,
  maskImpSecret,
  evaluateCsvSchemaAndTypes,
  evaluateEntityFuzzyMatch,
  evaluateBatchIdempotency,
  evaluateErrorPathQuarantine,
  evaluatePartialBatchRollback,
  getImpConfig,
  updateImpConfig,
  getImpTelemetry,
  getImpSuites,
  getImpCases,
  getImpProofs,
  getImpRuns,
  getImpSignoffs,
  executeImpSuiteRun,
  injectImpErrorProbe,
  approveImpSignoff,
};

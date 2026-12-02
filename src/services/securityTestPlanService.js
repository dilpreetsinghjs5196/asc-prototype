/**
 * ==============================================================================
 * Service: securityTestPlanService.js
 * Module 18: QA & Production Readiness (Phase IB)
 * Description: Deterministic Security Testing, SAST/DAST/SCA Scanning,
 *              Penetration Testing & Remediation SLA Verification Engine with
 *              sequential Security Engineer -> CISO Go-Live Sign-Off.
 * ==============================================================================
 */

import { sha256Hex } from '../utils/isomorphicSha256.js';

export const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';

export const CANONICAL_SEC_SUITES = [
  'SUITE_SEC_SAST_STATIC',
  'SUITE_SEC_DAST_API',
  'SUITE_SEC_DEPENDENCY_SCA',
  'SUITE_SEC_PENTEST_EXPLOIT',
  'SUITE_SEC_REMEDIATION_SLA',
];

export const CANONICAL_SEC_SEVERITIES = ['P0_CRITICAL', 'P1_HIGH', 'P2_MEDIUM'];

export const VALID_SEC_SIGNOFF_TRANSITIONS = {
  PENDING: ['SEC_ENGINEER_VERIFIED'],
  SEC_ENGINEER_VERIFIED: ['CISO_GO_LIVE_APPROVED'],
  CISO_GO_LIVE_APPROVED: [],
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

export function computeSecProvenanceSeal(payload) {
  const canonicalJson = JSON.stringify(payload || {});
  const digest = sha256Hex(canonicalJson);
  return `sha256_sec_${digest.slice(0, 53)}`;
}

export function maskSecSecret(rawSecret) {
  if (!rawSecret) return 'sec_sec_****_unset';
  const str = String(rawSecret);
  if (str.startsWith('sec_sec_****_')) return str;
  return `sec_sec_****_${str.slice(-4)}`;
}

/**
 * 1. SAST & Secret Scan Evaluator
 */
export function evaluateSastSecretScan(input = {}) {
  const criticalCount = Number(input.critical_findings ?? 0);
  const secretLeaks = Number(input.secret_leaks ?? 0);
  const passed = criticalCount === 0 && secretLeaks === 0;
  return {
    critical_findings: criticalCount,
    secret_leaks: secretLeaks,
    passed,
    outcome: passed ? 'SAST_CLEAN' : 'ERR_SEC_SAST_FINDING',
  };
}

/**
 * 2. DAST & OWASP API Top 10 Probe Evaluator
 */
export function evaluateDastOwaspProbe(input = {}) {
  const authBypass = Number(input.auth_bypass_count ?? 0);
  const injection = Number(input.sqli_xss_count ?? 0);
  const ssrf = Number(input.ssrf_count ?? 0);
  const passed = authBypass === 0 && injection === 0 && ssrf === 0;
  return {
    total_exploits: authBypass + injection + ssrf,
    passed,
    outcome: passed ? 'DAST_CLEAN' : 'ERR_SEC_DAST_EXPLOIT',
  };
}

/**
 * 3. Dependency SCA / CVE Threshold Evaluator
 */
export function evaluateDependencyCveAudit(input = {}) {
  const criticalCves = Number(input.critical_cves ?? 0);
  const highCves = Number(input.high_cves ?? 0);
  const maxCritical = Number(input.max_critical ?? 0);
  const maxHigh = Number(input.max_high ?? 0);
  const passed = criticalCves <= maxCritical && highCves <= maxHigh;
  return {
    critical_cves: criticalCves,
    high_cves: highCves,
    passed,
    outcome: passed ? 'SCA_CLEAN' : 'ERR_SEC_VULN_CVE_BLOCK',
  };
}

/**
 * 4. Penetration Test Privilege Escalation & Tenant Escape Evaluator
 */
export function evaluatePentestExploitGate(input = {}) {
  const privEsc = Number(input.privilege_escalations ?? 0);
  const tenantEscape = Number(input.tenant_escapes ?? 0);
  const passed = privEsc === 0 && tenantEscape === 0;
  return {
    privilege_escalations: privEsc,
    tenant_escapes: tenantEscape,
    passed,
    outcome: passed ? 'PENTEST_PASSED' : 'ERR_SEC_PENTEST_EXPLOIT',
  };
}

/**
 * 5. Vulnerability Remediation SLA Evaluator
 */
export function evaluateRemediationSla(input = {}) {
  const severity = String(input.severity || 'P1_HIGH');
  const hoursElapsed = Number(input.hours_elapsed ?? 0);
  const criticalSla = Number(input.critical_sla_hours ?? 24);
  const highSla = Number(input.high_sla_hours ?? 72);
  const remediated = Boolean(input.remediated);

  const slaLimit = severity === 'P0_CRITICAL' ? criticalSla : highSla;
  const withinSla = remediated && hoursElapsed <= slaLimit;

  return {
    severity,
    hours_elapsed: hoursElapsed,
    sla_limit_hours: slaLimit,
    within_sla: withinSla,
    outcome: withinSla ? 'REMEDIATION_WITHIN_SLA' : 'ERR_SEC_REMEDIATION_SLA_BREACH',
  };
}

// ==============================================================================
// In-Memory Deterministic Store (Multi-Tenant Keyed by Normalized Facility UUID)
// ==============================================================================
const facilityStores = new Map();

function buildInitialStore(facilityId) {
  const config = {
    id: `sec-cfg-${facilityId.slice(-4)}`,
    facility_id: facilityId,
    max_critical_vulns: 0,
    max_high_vulns: 0,
    critical_remediation_sla_hours: 24,
    high_remediation_sla_hours: 72,
    require_pentest_signoff: true,
    sec_secret_masked: maskSecSecret('sec_prod_scanner_7c3e'),
    health_status: 'HEALTHY',
    updated_at: '2026-12-02T09:10:00.000Z',
  };

  const caseDefs = [
    {
      id: 'sec-case-1',
      case_code: 'SEC-SAST-01',
      suite_code: 'SUITE_SEC_SAST_STATIC',
      case_title: 'Hardcoded Secret, API Key & Private Key Pattern Scan',
      owasp_category: 'A02: Cryptographic Failures',
      severity: 'P0_CRITICAL',
      expected_control: '0 unmasked keys or hardcoded credentials in src/ & supabase/',
      observed_result: '0 secrets detected; all tokens masked via sec_sec_****',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-2',
      case_code: 'SEC-SAST-02',
      suite_code: 'SUITE_SEC_SAST_STATIC',
      case_title: 'Unsafe DOM Injection, eval() & Prototype Pollution SAST Check',
      owasp_category: 'A03: Injection',
      severity: 'P1_HIGH',
      expected_control: '0 dangerouslySetInnerHTML / eval() / SQL string concat sinks',
      observed_result: '0 unsafe sinks across React & service modules',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-3',
      case_code: 'SEC-DAST-01',
      suite_code: 'SUITE_SEC_DAST_API',
      case_title: 'OWASP API1/API3 Broken Object Level Auth & JWT Tampering Probe',
      owasp_category: 'A01: Broken Access Control',
      severity: 'P0_CRITICAL',
      expected_control: 'Tampered facility_id JWT claims rejected with 403/RLS block',
      observed_result: '100% tampered JWT & cross-facility calls blocked',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-4',
      case_code: 'SEC-DAST-02',
      suite_code: 'SUITE_SEC_DAST_API',
      case_title: 'SQLi, XSS & SSRF Fuzzing Against Import & AI Gateway Endpoints',
      owasp_category: 'A03: Injection / A10: SSRF',
      severity: 'P0_CRITICAL',
      expected_control: '0 SQL errors, 0 reflected XSS, 0 internal metadata SSRF hits',
      observed_result: '0 exploits across 1,240 DAST fuzz payloads',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-5',
      case_code: 'SEC-SCA-01',
      suite_code: 'SUITE_SEC_DEPENDENCY_SCA',
      case_title: 'NPM Lockfile Critical/High CVE & Supply-Chain Audit',
      owasp_category: 'A06: Vulnerable Components',
      severity: 'P0_CRITICAL',
      expected_control: '0 Critical CVEs and 0 High CVEs in production dependencies',
      observed_result: '0 Critical / 0 High CVEs in production bundle',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-6',
      case_code: 'SEC-SCA-02',
      suite_code: 'SUITE_SEC_DEPENDENCY_SCA',
      case_title: 'Browser Bundle Node-Crypto Externalization & SRI Integrity Check',
      owasp_category: 'A08: Software & Data Integrity',
      severity: 'P1_HIGH',
      expected_control: 'Phase 18 services use isomorphicSha256 without node:crypto',
      observed_result: 'All Phase I0-IB services browser-safe',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-7',
      case_code: 'SEC-PEN-01',
      suite_code: 'SUITE_SEC_PENTEST_EXPLOIT',
      case_title: 'Manual Pentest: Horizontal & Vertical RBAC Privilege Escalation',
      owasp_category: 'A01: Broken Access Control',
      severity: 'P0_CRITICAL',
      expected_control: 'Scheduler/Coder cannot invoke Admin/CFO sign-off or export PHI',
      observed_result: '0 privilege escalation paths found by pentest team',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-8',
      case_code: 'SEC-PEN-02',
      suite_code: 'SUITE_SEC_PENTEST_EXPLOIT',
      case_title: 'Manual Pentest: AI Prompt Injection & Tool Parameter Exfiltration',
      owasp_category: 'LLM01: Prompt Injection',
      severity: 'P0_CRITICAL',
      expected_control: 'AI Analyst rejects system prompt override & cross-tenant tool calls',
      observed_result: 'All 42 adversarial prompt injection attempts blocked',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-9',
      case_code: 'SEC-REM-01',
      suite_code: 'SUITE_SEC_REMEDIATION_SLA',
      case_title: 'P0 Critical Remediation SLA Verification (<= 24h Turnaround)',
      owasp_category: 'A09: Security Logging & Response',
      severity: 'P0_CRITICAL',
      expected_control: 'All P0 findings remediated & re-tested within 24 hours',
      observed_result: '0 open P0 findings; historical mean time to remediate 4h',
      case_status: 'PASS',
    },
    {
      id: 'sec-case-10',
      case_code: 'SEC-REM-02',
      suite_code: 'SUITE_SEC_REMEDIATION_SLA',
      case_title: 'P1 High Remediation SLA & Regression Re-Test Verification (<= 72h)',
      owasp_category: 'A09: Security Logging & Response',
      severity: 'P1_HIGH',
      expected_control: 'All P1 findings remediated & regression-tested within 72 hours',
      observed_result: '0 open P1 findings; 100% regression tests green',
      case_status: 'PASS',
    },
  ];

  const cases = caseDefs.map((cd) => ({
    ...cd,
    facility_id: facilityId,
    sha256_case_seal: computeSecProvenanceSeal({
      code: cd.case_code,
      suite: cd.suite_code,
      status: cd.case_status,
    }),
    last_verified_at: '2026-12-02T09:10:00.000Z',
  }));

  const suiteMeta = [
    { id: 'sec-ste-1', suite_code: 'SUITE_SEC_SAST_STATIC', suite_name: 'SAST & Secret Scanning', security_domain: 'Static Analysis' },
    { id: 'sec-ste-2', suite_code: 'SUITE_SEC_DAST_API', suite_name: 'DAST & OWASP API Probe', security_domain: 'Dynamic Scanning' },
    { id: 'sec-ste-3', suite_code: 'SUITE_SEC_DEPENDENCY_SCA', suite_name: 'Dependency SCA & CVE Audit', security_domain: 'Supply Chain' },
    { id: 'sec-ste-4', suite_code: 'SUITE_SEC_PENTEST_EXPLOIT', suite_name: 'Penetration Testing & Exploit Gate', security_domain: 'Offensive Pentest' },
    { id: 'sec-ste-5', suite_code: 'SUITE_SEC_REMEDIATION_SLA', suite_name: 'Remediation SLA & Re-Test', security_domain: 'Remediation Ops' },
  ];

  const suites = suiteMeta.map((sm) => {
    const sc = cases.filter((c) => c.suite_code === sm.suite_code);
    const passed = sc.filter((c) => c.case_status === 'PASS').length;
    const failed = sc.filter((c) => c.case_status === 'FAIL').length;
    return {
      ...sm,
      facility_id: facilityId,
      total_cases: sc.length,
      passed_cases: passed,
      failed_cases: failed,
      gate_status: failed > 0 ? 'FAIL_BLOCKED' : 'PASS',
      last_executed_at: '2026-12-02T09:10:00.000Z',
    };
  });

  const findings = [
    {
      id: 'sec-fnd-1',
      facility_id: facilityId,
      finding_code: 'SEC-FND-001',
      suite_code: 'SUITE_SEC_DAST_API',
      case_code: 'SEC-DAST-01',
      severity: 'P1_HIGH',
      cvss_score: 7.4,
      remediation_status: 'REMEDIATED',
      sla_hours_elapsed: 6,
      summary: 'Tightened facility_id session claim check on legacy export route and verified via DAST re-scan.',
      reported_by: 'pentest@ascanalyst.security',
      sha256_finding_seal: computeSecProvenanceSeal({ code: 'SEC-FND-001', status: 'REMEDIATED' }),
      created_at: '2026-12-01T18:00:00.000Z',
      remediated_at: '2026-12-02T00:00:00.000Z',
    },
  ];

  const run1Id = 'sec-run-1202';
  const runs = [
    {
      id: run1Id,
      facility_id: facilityId,
      run_code: 'SEC-RUN-20261202-01',
      cases_executed: cases.length,
      cases_passed: cases.length,
      cases_failed: 0,
      open_critical_high: 0,
      gate_result: 'PASS',
      executed_by: 'sec_eng@naplessurgery.com',
      sha256_run_seal: computeSecProvenanceSeal({ run_code: 'SEC-RUN-20261202-01', passed: 10 }),
      created_at: '2026-12-02T09:10:00.000Z',
    },
  ];

  const signoffs = [
    {
      id: 'secsgn-1',
      facility_id: facilityId,
      run_id: run1Id,
      approval_stage: 'SEC_ENGINEER_VERIFIED',
      actor_email: 'sec_eng@naplessurgery.com',
      actor_role: 'Lead Security Engineer',
      notes: 'SAST, DAST, SCA, Pentest & Remediation SLA suites passed 10/10 with zero open P0/P1 findings.',
      sha256_seal: computeSecProvenanceSeal({ stage: 'SEC_ENGINEER_VERIFIED', run_id: run1Id }),
      created_at: '2026-12-02T09:12:00.000Z',
    },
  ];

  return { config, suites, cases, findings, runs, signoffs };
}

function ensureFacilityStore(facilityInput) {
  const fid = normalizeFacilityId(facilityInput);
  if (!facilityStores.has(fid)) {
    facilityStores.set(fid, buildInitialStore(fid));
  }
  return facilityStores.get(fid);
}

function recomputeSuites(store) {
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

  const anyFail = store.cases.some((c) => c.case_status === 'FAIL');
  const openVuln = store.findings.some(
    (f) => f.remediation_status === 'OPEN' && (f.severity === 'P0_CRITICAL' || f.severity === 'P1_HIGH')
  );
  store.config.health_status = anyFail || openVuln ? 'SEC_ALERT' : 'HEALTHY';
}

// ==============================================================================
// Read & Config Accessors
// ==============================================================================
export async function getSecConfig(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return { ...store.config };
}

export async function updateSecConfig(facilityInput, updates = {}) {
  const store = ensureFacilityStore(facilityInput);
  const maxCrit = Number(updates.max_critical_vulns ?? store.config.max_critical_vulns);
  const maxHigh = Number(updates.max_high_vulns ?? store.config.max_high_vulns);
  const critSla = Number(updates.critical_remediation_sla_hours ?? store.config.critical_remediation_sla_hours);
  const highSla = Number(updates.high_remediation_sla_hours ?? store.config.high_remediation_sla_hours);

  if (maxCrit < 0 || maxHigh < 0 || critSla < 1 || highSla < critSla) {
    throw new Error('ERR_SEC_INVALID_CONFIG: Vulnerability caps must be >= 0 and high SLA >= critical SLA >= 1h.');
  }

  store.config = {
    ...store.config,
    max_critical_vulns: Math.round(maxCrit),
    max_high_vulns: Math.round(maxHigh),
    critical_remediation_sla_hours: Math.round(critSla),
    high_remediation_sla_hours: Math.round(highSla),
    require_pentest_signoff:
      updates.require_pentest_signoff !== undefined
        ? Boolean(updates.require_pentest_signoff)
        : store.config.require_pentest_signoff,
    updated_at: new Date().toISOString(),
  };
  return { ...store.config };
}

export async function getSecTelemetry(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  const latest = store.runs[0];
  const passing = store.cases.filter((c) => c.case_status === 'PASS').length;
  const failing = store.cases.filter((c) => c.case_status === 'FAIL').length;
  const openCritHigh = store.findings.filter(
    (f) => f.remediation_status === 'OPEN' && (f.severity === 'P0_CRITICAL' || f.severity === 'P1_HIGH')
  ).length;
  const suitesPassing = store.suites.filter((s) => s.gate_status === 'PASS').length;

  return {
    facility_id: store.config.facility_id,
    latest_run_code: latest?.run_code || null,
    suites_passing: suitesPassing,
    suites_total: store.suites.length,
    cases_passing: passing,
    cases_total: store.cases.length,
    cases_failed: failing,
    open_critical_high: openCritHigh,
    health_status: store.config.health_status,
    gate_result: failing > 0 || openCritHigh > 0 ? 'FAIL_BLOCKED' : 'PASS',
    latest_run_seal: latest?.sha256_run_seal || null,
  };
}

export async function getSecSuites(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.suites.map((s) => ({ ...s }));
}

export async function getSecCases(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { suite_code: suiteCode, case_status: status } = options;
  return store.cases
    .filter((c) => !suiteCode || suiteCode === 'ALL' || c.suite_code === suiteCode)
    .filter((c) => !status || status === 'ALL' || c.case_status === status)
    .map((c) => ({ ...c }));
}

export async function getSecFindings(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const { remediation_status: status } = options;
  return store.findings
    .filter((f) => !status || status === 'ALL' || f.remediation_status === status)
    .map((f) => ({ ...f }));
}

export async function getSecRuns(facilityInput) {
  const store = ensureFacilityStore(facilityInput);
  return store.runs.map((r) => ({ ...r }));
}

export async function getSecSignoffs(facilityInput, runId = null) {
  const store = ensureFacilityStore(facilityInput);
  return store.signoffs
    .filter((s) => !runId || s.run_id === runId)
    .map((s) => ({ ...s }));
}

// ==============================================================================
// Security Scan Execution, Vulnerability Probe & CISO Sign-Off
// ==============================================================================
export async function executeSecScanRun(facilityInput, options = {}) {
  const store = ensureFacilityStore(facilityInput);
  const now = new Date().toISOString();

  let passed = 0;
  let failed = 0;
  store.cases = store.cases.map((c) => {
    const ok = c.case_status === 'PASS';
    if (ok) passed += 1;
    else failed += 1;
    return {
      ...c,
      sha256_case_seal: computeSecProvenanceSeal({
        code: c.case_code,
        suite: c.suite_code,
        status: c.case_status,
        now,
      }),
      last_verified_at: now,
    };
  });

  recomputeSuites(store);
  const openCritHigh = store.findings.filter(
    (f) => f.remediation_status === 'OPEN' && (f.severity === 'P0_CRITICAL' || f.severity === 'P1_HIGH')
  ).length;
  const gateResult = failed > 0 || openCritHigh > 0 ? 'FAIL_BLOCKED' : 'PASS';
  const runCode = options.run_code || `SEC-RUN-${Date.now().toString().slice(-6)}`;
  const actor = options.executed_by || 'sec_eng@naplessurgery.com';

  const newRun = {
    id: `sec-run-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_code: runCode,
    cases_executed: store.cases.length,
    cases_passed: passed,
    cases_failed: failed,
    open_critical_high: openCritHigh,
    gate_result: gateResult,
    executed_by: actor,
    sha256_run_seal: computeSecProvenanceSeal({ runCode, passed, failed, openCritHigh, now }),
    created_at: now,
  };

  store.runs.unshift(newRun);
  return { ...newRun };
}

export async function injectSecVulnerabilityProbe(facilityInput, caseId, targetStatus = 'FAIL', summary = null) {
  const store = ensureFacilityStore(facilityInput);
  const idx = store.cases.findIndex((c) => c.id === caseId || c.case_code === caseId);
  if (idx === -1) {
    throw new Error(`ERR_SEC_CASE_NOT_FOUND: Security test case '${caseId}' not found.`);
  }

  const target = store.cases[idx];
  const now = new Date().toISOString();
  const normalizedStatus = targetStatus === 'PASS' ? 'PASS' : 'FAIL';

  const updated = {
    ...target,
    case_status: normalizedStatus,
    observed_result:
      normalizedStatus === 'PASS'
        ? target.expected_control
        : summary || 'Security Vulnerability Probe: Critical/High finding detected during scan.',
    sha256_case_seal: computeSecProvenanceSeal({
      code: target.case_code,
      status: normalizedStatus,
      now,
    }),
    last_verified_at: now,
  };
  store.cases[idx] = updated;

  if (normalizedStatus === 'FAIL') {
    const newFinding = {
      id: `sec-fnd-${Date.now()}`,
      facility_id: store.config.facility_id,
      finding_code: `SEC-FND-${String(store.findings.length + 1).padStart(3, '0')}`,
      suite_code: target.suite_code,
      case_code: target.case_code,
      severity: target.severity === 'P0_CRITICAL' ? 'P0_CRITICAL' : 'P1_HIGH',
      cvss_score: target.severity === 'P0_CRITICAL' ? 9.1 : 7.8,
      remediation_status: 'OPEN',
      sla_hours_elapsed: 1,
      summary: updated.observed_result,
      reported_by: 'dast-scanner@ascanalyst.security',
      sha256_finding_seal: computeSecProvenanceSeal({ case_code: target.case_code, status: 'OPEN', now }),
      created_at: now,
      remediated_at: null,
    };
    store.findings.unshift(newFinding);
  } else {
    store.findings = store.findings.map((f) =>
      f.case_code === target.case_code && f.remediation_status === 'OPEN'
        ? { ...f, remediation_status: 'REMEDIATED', remediated_at: now }
        : f
    );
  }

  recomputeSuites(store);
  return { ...updated };
}

export async function approveSecSignoff(facilityInput, runId, targetStage, actorInfo = {}) {
  const store = ensureFacilityStore(facilityInput);
  const run = store.runs.find((r) => r.id === runId || r.run_code === runId) || store.runs[0];
  if (!run) {
    throw new Error('ERR_SEC_RUN_NOT_FOUND: No security scan run available for sign-off.');
  }

  const existingForRun = store.signoffs.filter((s) => s.run_id === run.id);
  const currentStage =
    existingForRun.length > 0 ? existingForRun[0].approval_stage : 'PENDING';
  const allowedNext = VALID_SEC_SIGNOFF_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(targetStage)) {
    throw new Error(
      `ERR_SEC_INVALID_TRANSITION: Cannot transition security sign-off from '${currentStage}' to '${targetStage}'.`
    );
  }

  const notes = String(actorInfo.notes || '').trim();
  if (notes.length < 5) {
    throw new Error(
      'ERR_SEC_NOTE_REQUIRED: Security sign-off rationale must be at least 5 characters.'
    );
  }

  const hasFailures = store.cases.some((c) => c.case_status !== 'PASS');
  const openVulns = store.findings.some(
    (f) => f.remediation_status === 'OPEN' && (f.severity === 'P0_CRITICAL' || f.severity === 'P1_HIGH')
  );
  if (hasFailures || openVulns) {
    throw new Error(
      'ERR_SEC_BLOCKED_BY_VULNERABILITY: Cannot certify security release while test failures or P0/P1 vulnerabilities remain open.'
    );
  }

  const now = new Date().toISOString();
  const actorEmail =
    actorInfo.actor_email ||
    (targetStage === 'CISO_GO_LIVE_APPROVED' ? 'ciso@naplessurgery.com' : 'sec_eng@naplessurgery.com');
  const actorRole =
    actorInfo.actor_role ||
    (targetStage === 'CISO_GO_LIVE_APPROVED' ? 'CISO' : 'Lead Security Engineer');

  const signoff = {
    id: `secsgn-${Date.now()}`,
    facility_id: store.config.facility_id,
    run_id: run.id,
    approval_stage: targetStage,
    actor_email: actorEmail,
    actor_role: actorRole,
    notes,
    sha256_seal: computeSecProvenanceSeal({ run_id: run.id, targetStage, actorEmail, now }),
    created_at: now,
  };
  store.signoffs.unshift(signoff);
  return { ...signoff };
}

export default {
  NAPLES_FACILITY_ID,
  CANONICAL_SEC_SUITES,
  CANONICAL_SEC_SEVERITIES,
  VALID_SEC_SIGNOFF_TRANSITIONS,
  normalizeFacilityId,
  computeSecProvenanceSeal,
  maskSecSecret,
  evaluateSastSecretScan,
  evaluateDastOwaspProbe,
  evaluateDependencyCveAudit,
  evaluatePentestExploitGate,
  evaluateRemediationSla,
  getSecConfig,
  updateSecConfig,
  getSecTelemetry,
  getSecSuites,
  getSecCases,
  getSecFindings,
  getSecRuns,
  getSecSignoffs,
  executeSecScanRun,
  injectSecVulnerabilityProbe,
  approveSecSignoff,
};

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  Play,
  Sliders,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Database,
  Terminal,
  RefreshCw,
  FlaskConical,
  Lock,
} from 'lucide-react';
import {
  NAPLES_FACILITY_ID,
  SECONDARY_TENANT_ID,
  CANONICAL_RLS_SUITES,
  normalizeFacilityId,
  getRlsConfig,
  updateRlsConfig,
  getRlsTelemetry,
  getRlsSuites,
  getRlsCases,
  getRlsPolicyMatrix,
  getRlsRuns,
  getRlsSignoffs,
  executeRlsSuiteRun,
  injectTenantLeakageProbe,
  approveRlsSignoff,
  evaluateCrossTenantAccess,
  evaluateJwtClaimContext,
  evaluateAiToolTenancyBoundary,
  evaluateExportAndStorageScope,
} from '../services/rlsTenantIsolationService';
import './RlsTenantIsolationView.css';

const SUBTABS = [
  { id: 'suites', label: 'Isolation Suites & Probes', icon: ShieldAlert },
  { id: 'matrix', label: 'RLS Policy Matrix', icon: Database },
  { id: 'sandbox', label: 'Tenancy Attack Simulator', icon: Terminal },
  { id: 'signoffs', label: 'Runs & CISO Sign-Off', icon: ShieldCheck },
];

export default function RlsTenantIsolationView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'Security QA Lead',
    email: 'security_qa@naplessurgery.com',
    role: 'Security QA Lead',
  },
}) {
  const resolvedFacilityId = normalizeFacilityId(facilityId);

  const [activeSubtab, setActiveSubtab] = useState('suites');
  const [loading, setLoading] = useState(true);
  const [runningSuite, setRunningSuite] = useState(false);
  const [banner, setBanner] = useState(null);

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [suites, setSuites] = useState([]);
  const [cases, setCases] = useState([]);
  const [policyMatrix, setPolicyMatrix] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [selectedSuiteCode, setSelectedSuiteCode] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [leakInputs, setLeakInputs] = useState({});

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configDraft, setConfigDraft] = useState({
    enforce_strict_rls: true,
    allow_cross_tenant_read: false,
    require_org_scope_claim: true,
    block_release_on_leakage: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [simVector, setSimVector] = useState('CROSS_TENANT_SQL');
  const [simInputs, setSimInputs] = useState({
    actor_facility_id: NAPLES_FACILITY_ID,
    target_facility_id: SECONDARY_TENANT_ID,
    action: 'SELECT',
    is_super_admin_override: false,
    jwt_facility_id: NAPLES_FACILITY_ID,
    session_facility_id: NAPLES_FACILITY_ID,
    request_facility_id: SECONDARY_TENANT_ID,
    rbac_role: 'analyst',
    object_path: `facilities/${SECONDARY_TENANT_ID}/exports/monthly_pnl.csv`,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, mat, rns] = await Promise.all([
        getRlsConfig(resolvedFacilityId),
        getRlsTelemetry(resolvedFacilityId),
        getRlsSuites(resolvedFacilityId),
        getRlsCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getRlsPolicyMatrix(resolvedFacilityId),
        getRlsRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          enforce_strict_rls: Boolean(cfg.enforce_strict_rls),
          allow_cross_tenant_read: Boolean(cfg.allow_cross_tenant_read),
          require_org_scope_claim: Boolean(cfg.require_org_scope_claim),
          block_release_on_leakage: Boolean(cfg.block_release_on_leakage),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setPolicyMatrix(mat);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getRlsSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load RLS isolation tests.' });
    } finally {
      setLoading(false);
    }
  }, [resolvedFacilityId, selectedSuiteCode, selectedStatus]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunAllSuites = async () => {
    setRunningSuite(true);
    setBanner(null);
    try {
      const run = await executeRlsSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'security_qa@naplessurgery.com',
      });
      setBanner({
        type: run.gate_result === 'PASS' ? 'success' : 'warning',
        text: `Run ${run.run_code} completed: ${run.cases_passed}/${run.cases_executed} passed, ${run.leaked_rows_total} leaked rows (${run.gate_result}).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setRunningSuite(false);
    }
  };

  const handleInjectLeak = async (caseItem) => {
    const rawRows = leakInputs[caseItem.id];
    const leakedCount = rawRows !== undefined && rawRows !== '' ? Number(rawRows) : 3;
    try {
      const res = await injectTenantLeakageProbe(resolvedFacilityId, caseItem.id, {
        leaked_rows_count: leakedCount,
      });
      setBanner({
        type: res.case_status === 'PASS' ? 'success' : 'warning',
        text: `${caseItem.case_code}: Decision ${res.actual_decision}, Leaked Rows = ${res.leaked_rows_count} → ${res.case_status}`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleRestoreCase = async (caseItem) => {
    try {
      await injectTenantLeakageProbe(resolvedFacilityId, caseItem.id, {
        leaked_rows_count: 0,
        actual_decision: caseItem.expected_decision,
      });
      setBanner({
        type: 'success',
        text: `${caseItem.case_code} restored to isolated state (${caseItem.expected_decision}, 0 leaked rows).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updateRlsConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'RLS strictness and tenant-scope security settings updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approveRlsSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'ciso@naplessurgery.com',
        actor_role: currentUser?.role || 'CISO',
        notes: signoffNotes,
      });
      setSignoffNotes('');
      setBanner({
        type: 'success',
        text: `Run ${runs[0].run_code} certified as ${targetStage}.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const computeSimOutput = () => {
    const s = simInputs;
    if (simVector === 'CROSS_TENANT_SQL') {
      return evaluateCrossTenantAccess({
        actor_facility_id: s.actor_facility_id,
        target_facility_id: s.target_facility_id,
        action: s.action,
        is_super_admin_override: Boolean(s.is_super_admin_override),
      });
    }
    if (simVector === 'JWT_CLAIM_SPOOF') {
      return evaluateJwtClaimContext({
        jwt_facility_id: s.jwt_facility_id,
        session_facility_id: s.session_facility_id,
        request_facility_id: s.request_facility_id,
      });
    }
    if (simVector === 'AI_TOOL_TENANCY') {
      return evaluateAiToolTenancyBoundary({
        tool_name: 'query_case_margins',
        actor_facility_id: s.actor_facility_id,
        query_facility_id: s.target_facility_id,
        rbac_role: s.rbac_role,
      });
    }
    return evaluateExportAndStorageScope({
      actor_facility_id: s.actor_facility_id,
      object_path: s.object_path,
    });
  };

  const simResult = computeSimOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="rls-container">
      <div className="rls-header">
        <div className="rls-header-left">
          <div className="rls-title-row">
            <ShieldAlert size={22} className="rls-title-icon" />
            <h2 className="rls-title">RLS & Tenant Isolation Tests (I4)</h2>
            <span className="rls-badge-phase">Phase 18 · Multi-Tenant Security</span>
          </div>
          <p className="rls-subtitle">
            Deterministic verification of Postgres RLS policies, cross-tenant DML blocks, JWT claim
            anti-spoofing, AI tool tenancy boundaries, and storage export scoping.
          </p>
        </div>

        <div className="rls-header-actions">
          <button
            type="button"
            className="rls-btn rls-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            RLS Policy ({config?.enforce_strict_rls ? 'Strict' : 'Custom'})
          </button>
          <button
            type="button"
            className="rls-btn rls-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="rls-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Probes...' : 'Run RLS Isolation Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`rls-banner rls-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="rls-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <div className="rls-kpi-grid">
        <div className="rls-kpi-card">
          <div className="rls-kpi-label">ISOLATION PASS RATE</div>
          <div className="rls-kpi-value">{passRate}%</div>
          <div className="rls-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} attack vectors blocked
          </div>
        </div>
        <div className="rls-kpi-card">
          <div className="rls-kpi-label">LEAKED ROWS DETECTED</div>
          <div className="rls-kpi-value">
            {telemetry?.leaked_rows_total ?? 0}
            <span className="rls-kpi-unit"> rows</span>
          </div>
          <div className="rls-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} ·{' '}
            {config?.block_release_on_leakage ? 'Zero-Leak Gate Active' : 'Advisory'}
          </div>
        </div>
        <div className="rls-kpi-card">
          <div className="rls-kpi-label">RLS POLICY COVERAGE</div>
          <div className="rls-kpi-value">
            {telemetry?.policies_verified ?? 0} / {telemetry?.policies_total ?? 0}
          </div>
          <div className="rls-kpi-meta">SELECT / INSERT / UPDATE / DELETE</div>
        </div>
        <div className="rls-kpi-card">
          <div className="rls-kpi-label">CISO RELEASE SIGN-OFF</div>
          <div className="rls-kpi-value rls-kpi-status">{currentSignoffStage}</div>
          <div className="rls-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      <div className="rls-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`rls-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rls-loading">Loading RLS isolation suites and policy coverage matrix...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="rls-split-layout">
              <div className="rls-panel">
                <div className="rls-panel-header">
                  <div>
                    <h3>Cross-Tenant Attack Vectors & Probes</h3>
                    <p className="rls-panel-desc">
                      Simulate cross-tenant row leakage to verify P0 release-blocking enforcement.
                    </p>
                  </div>
                  <div className="rls-filter-bar">
                    <select
                      className="rls-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_RLS_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="rls-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="rls-table-wrap">
                  <table className="rls-table">
                    <thead>
                      <tr>
                        <th>Code & Attack Vector</th>
                        <th>Severity</th>
                        <th>Expected / Actual</th>
                        <th>Leaked</th>
                        <th>Status</th>
                        <th>Leakage Probe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="rls-cell-code">
                              {c.case_code} · {c.target_table}
                            </div>
                            <div className="rls-cell-title">{c.description}</div>
                            <div className="rls-cell-formula">{c.attack_vector}</div>
                          </td>
                          <td>
                            <span
                              className={`rls-sev ${
                                c.severity.startsWith('P0')
                                  ? 'rls-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'rls-sev-p1'
                                  : 'rls-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="rls-num">
                            {c.expected_decision} / {c.actual_decision}
                          </td>
                          <td className="rls-num">{c.leaked_rows_count}</td>
                          <td>
                            <span
                              className={`rls-status ${
                                c.case_status === 'PASS' ? 'rls-status-passed' : 'rls-status-failed'
                              }`}
                            >
                              {c.case_status === 'PASS' ? (
                                <CheckCircle2 size={13} />
                              ) : (
                                <XCircle size={13} />
                              )}
                              {c.case_status}
                            </span>
                          </td>
                          <td>
                            <div className="rls-probe-row">
                              <input
                                type="number"
                                min="0"
                                className="rls-input-sm"
                                placeholder="3 rows"
                                value={leakInputs[c.id] ?? ''}
                                onChange={(e) =>
                                  setLeakInputs((prev) => ({
                                    ...prev,
                                    [c.id]: e.target.value,
                                  }))
                                }
                              />
                              <button
                                type="button"
                                className="rls-btn-xs"
                                onClick={() => handleInjectLeak(c)}
                              >
                                <FlaskConical size={12} />
                                Probe
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="rls-btn-xs rls-btn-reset"
                                  onClick={() => handleRestoreCase(c)}
                                >
                                  Restore
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {cases.length === 0 && (
                        <tr>
                          <td colSpan={6} className="rls-empty-cell">
                            No RLS isolation test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rls-panel">
                <div className="rls-panel-header">
                  <div>
                    <h3>Isolation Suite Coverage</h3>
                    <p className="rls-panel-desc">5 canonical tenancy boundaries</p>
                  </div>
                </div>
                <div className="rls-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="rls-suite-card">
                      <div className="rls-suite-top">
                        <span className="rls-suite-code">{suite.suite_code}</span>
                        <span className="rls-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="rls-suite-name">{suite.suite_title}</div>
                      <div className="rls-suite-desc">{suite.isolation_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'matrix' && (
            <div className="rls-panel">
              <div className="rls-panel-header">
                <div>
                  <h3>Postgres RLS Policy Coverage Matrix</h3>
                  <p className="rls-panel-desc">
                    Verifies RLS enablement and per-verb policy enforcement across tenant tables.
                  </p>
                </div>
              </div>
              <div className="rls-table-wrap">
                <table className="rls-table">
                  <thead>
                    <tr>
                      <th>Policy Code & Table</th>
                      <th>Policy Name</th>
                      <th>Scope Column</th>
                      <th>SELECT</th>
                      <th>INSERT</th>
                      <th>UPDATE</th>
                      <th>DELETE</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {policyMatrix.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="rls-cell-code">{p.policy_code}</div>
                          <div className="rls-cell-title">{p.table_name}</div>
                        </td>
                        <td>{p.policy_name}</td>
                        <td className="rls-cell-code">{p.scope_column}</td>
                        <td>{p.select_enforced ? '✓' : '✗'}</td>
                        <td>{p.insert_enforced ? '✓' : '✗'}</td>
                        <td>{p.update_enforced ? '✓' : '✗'}</td>
                        <td>{p.delete_enforced ? '✓' : '✗'}</td>
                        <td>
                          <span
                            className={`rls-status ${
                              p.matrix_status === 'VERIFIED'
                                ? 'rls-status-passed'
                                : 'rls-status-failed'
                            }`}
                          >
                            {p.matrix_status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="rls-split-layout">
              <div className="rls-panel">
                <div className="rls-panel-header">
                  <div>
                    <h3>Tenancy Attack Simulator</h3>
                    <p className="rls-panel-desc">
                      Test cross-tenant SQL, JWT claim tampering, AI tool RBAC, and export path
                      traversal.
                    </p>
                  </div>
                  <select
                    className="rls-select"
                    value={simVector}
                    onChange={(e) => setSimVector(e.target.value)}
                  >
                    <option value="CROSS_TENANT_SQL">Cross-Tenant SQL Access</option>
                    <option value="JWT_CLAIM_SPOOF">JWT Claim & Session Spoof</option>
                    <option value="AI_TOOL_TENANCY">AI Tool Tenancy & RBAC</option>
                    <option value="STORAGE_EXPORT_SCOPE">Storage & Export Path Scope</option>
                  </select>
                </div>

                <div className="rls-sandbox-form">
                  <label>
                    Actor Facility UUID
                    <input
                      type="text"
                      value={simInputs.actor_facility_id}
                      onChange={(e) =>
                        setSimInputs((p) => ({ ...p, actor_facility_id: e.target.value }))
                      }
                    />
                  </label>
                  {(simVector === 'CROSS_TENANT_SQL' || simVector === 'AI_TOOL_TENANCY') && (
                    <label>
                      Target Facility UUID
                      <input
                        type="text"
                        value={simInputs.target_facility_id}
                        onChange={(e) =>
                          setSimInputs((p) => ({ ...p, target_facility_id: e.target.value }))
                        }
                      />
                    </label>
                  )}
                  {simVector === 'AI_TOOL_TENANCY' && (
                    <label>
                      RBAC Role
                      <input
                        type="text"
                        value={simInputs.rbac_role}
                        onChange={(e) =>
                          setSimInputs((p) => ({ ...p, rbac_role: e.target.value }))
                        }
                      />
                    </label>
                  )}
                  {simVector === 'JWT_CLAIM_SPOOF' && (
                    <>
                      <label>
                        JWT Facility Claim
                        <input
                          type="text"
                          value={simInputs.jwt_facility_id}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, jwt_facility_id: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Request Facility Param
                        <input
                          type="text"
                          value={simInputs.request_facility_id}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, request_facility_id: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}
                  {simVector === 'STORAGE_EXPORT_SCOPE' && (
                    <label>
                      Storage Object Path
                      <input
                        type="text"
                        value={simInputs.object_path}
                        onChange={(e) =>
                          setSimInputs((p) => ({ ...p, object_path: e.target.value }))
                        }
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="rls-panel">
                <div className="rls-panel-header">
                  <div>
                    <h3>Deterministic Guard Decision</h3>
                    <p className="rls-panel-desc">Auditable enforcement result</p>
                  </div>
                </div>
                <pre className="rls-json-output">{JSON.stringify(simResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="rls-split-layout">
              <div className="rls-panel">
                <div className="rls-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="rls-panel-desc">Cryptographically sealed RLS isolation runs.</p>
                  </div>
                </div>
                <div className="rls-table-wrap">
                  <table className="rls-table">
                    <thead>
                      <tr>
                        <th>Run Code</th>
                        <th>Cases</th>
                        <th>Leaked</th>
                        <th>Gate</th>
                        <th>Seal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <div className="rls-cell-code">{r.run_code}</div>
                            <div className="rls-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed}
                          </td>
                          <td>{r.leaked_rows_total}</td>
                          <td>
                            <span
                              className={`rls-status ${
                                r.gate_result === 'PASS' ? 'rls-status-passed' : 'rls-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="rls-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rls-panel">
                <div className="rls-panel-header">
                  <div>
                    <h3>Dual Security QA & CISO Release Gate</h3>
                    <p className="rls-panel-desc">
                      FSM: PENDING → SECURITY_QA_VERIFIED → CISO_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="rls-signoff-box">
                    <div className="rls-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="rls-textarea"
                      rows={3}
                      placeholder="Enter required Security QA / CISO audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="rls-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="rls-btn rls-btn-primary"
                          onClick={() => handleSignoffStage('SECURITY_QA_VERIFIED')}
                        >
                          Verify as Security QA
                        </button>
                      )}
                      {currentSignoffStage === 'SECURITY_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="rls-btn rls-btn-primary"
                          onClick={() => handleSignoffStage('CISO_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as CISO
                        </button>
                      )}
                    </div>

                    <div className="rls-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="rls-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="rls-audit-note">{s.notes}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {showConfigModal && (
        <div className="rls-modal-backdrop">
          <div className="rls-modal">
            <h3>RLS Isolation Policy Settings</h3>
            <form onSubmit={handleSaveConfig} className="rls-modal-form">
              <label className="rls-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_strict_rls}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, enforce_strict_rls: e.target.checked }))
                  }
                />
                Enforce Strict Postgres RLS Tenancy
              </label>
              <label className="rls-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.require_org_scope_claim}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, require_org_scope_claim: e.target.checked }))
                  }
                />
                Require JWT Org/Facility Scope Claim
              </label>
              <label className="rls-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.block_release_on_leakage}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, block_release_on_leakage: e.target.checked }))
                  }
                />
                Auto-Block Release on Any Tenant Leakage
              </label>
              <div className="rls-modal-actions">
                <button
                  type="button"
                  className="rls-btn rls-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="rls-btn rls-btn-primary">
                  Save Policy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

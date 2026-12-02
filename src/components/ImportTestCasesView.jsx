import React, { useState, useEffect, useCallback } from 'react';
import {
  Upload,
  Play,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Calculator,
  Scale,
  RefreshCw,
  FlaskConical,
  Lock,
} from 'lucide-react';
import {
  NAPLES_FACILITY_ID,
  CANONICAL_IMP_SUITES,
  normalizeFacilityId,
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
  evaluateCsvSchemaAndTypes,
  evaluateEntityFuzzyMatch,
  evaluateBatchIdempotency,
  evaluateErrorPathQuarantine,
  evaluatePartialBatchRollback,
} from '../services/importTestCasesService';
import './ImportTestCasesView.css';

const SUBTABS = [
  { id: 'suites', label: 'Import Suites & Cases', icon: Upload },
  { id: 'proofs', label: 'Row Conservation Proofs', icon: Scale },
  { id: 'sandbox', label: 'Ingestion Rule Sandbox', icon: Calculator },
  { id: 'signoffs', label: 'Runs & Data Eng Sign-Off', icon: ShieldCheck },
];

export default function ImportTestCasesView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'Data QA Lead',
    email: 'data_qa@naplessurgery.com',
    role: 'Data QA Lead',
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
  const [proofs, setProofs] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [selectedSuiteCode, setSelectedSuiteCode] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [probeInputs, setProbeInputs] = useState({});

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configDraft, setConfigDraft] = useState({
    max_row_error_pct: 5.0,
    enforce_idempotency_hash: true,
    reject_partial_batches: true,
    block_release_on_p0_failure: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [sandboxModel, setSandboxModel] = useState('QUARANTINE_CONSERVATION');
  const [sandboxInputs, setSandboxInputs] = useState({
    headers_csv: 'mrn,dos,cpt_code,charge_usd',
    incoming_mrn: 'MRN-1001',
    incoming_name: 'Patient Alpha',
    file_sha256: 'hash_batch_20261201_new',
    total_rows: 100,
    committed_rows: 97,
    quarantined_rows: 3,
    max_error_pct: 5.0,
    error_count: 4,
    batch_atomic: true,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getImpConfig(resolvedFacilityId),
        getImpTelemetry(resolvedFacilityId),
        getImpSuites(resolvedFacilityId),
        getImpCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getImpProofs(resolvedFacilityId),
        getImpRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          max_row_error_pct: cfg.max_row_error_pct,
          enforce_idempotency_hash: Boolean(cfg.enforce_idempotency_hash),
          reject_partial_batches: Boolean(cfg.reject_partial_batches),
          block_release_on_p0_failure: Boolean(cfg.block_release_on_p0_failure),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getImpSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load import test cases.' });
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
      const run = await executeImpSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'data_qa@naplessurgery.com',
      });
      setBanner({
        type: run.gate_result === 'PASS' ? 'success' : 'warning',
        text: `Run ${run.run_code} completed: ${run.cases_passed}/${run.cases_executed} passed (${run.gate_result}).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setRunningSuite(false);
    }
  };

  const handleInjectProbe = async (caseItem) => {
    const customOutcome = probeInputs[caseItem.id] || 'ERR_IMP_SIMULATED_MISMATCH';
    try {
      const res = await injectImpErrorProbe(resolvedFacilityId, caseItem.id, customOutcome);
      setBanner({
        type: res.case_status === 'PASS' ? 'success' : 'warning',
        text: `${caseItem.case_code}: Actual '${res.actual_outcome}' vs Expected '${res.expected_outcome}' → ${res.case_status}`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleResetCase = async (caseItem) => {
    try {
      await injectImpErrorProbe(resolvedFacilityId, caseItem.id, caseItem.expected_outcome);
      setBanner({
        type: 'success',
        text: `${caseItem.case_code} restored to expected outcome (${caseItem.expected_outcome}).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updateImpConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'Import QA error threshold and atomicity settings updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approveImpSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'data_eng@naplessurgery.com',
        actor_role: currentUser?.role || 'Data Engineering Lead',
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

  const computeSandboxOutput = () => {
    const s = sandboxInputs;
    if (sandboxModel === 'SCHEMA_VALIDATION') {
      return evaluateCsvSchemaAndTypes({
        headers: String(s.headers_csv || '')
          .split(',')
          .map((h) => h.trim())
          .filter(Boolean),
        rows: [{ mrn: s.incoming_mrn, dos: '2026-11-10', cpt_code: '29881', charge_usd: 4200 }],
      });
    }
    if (sandboxModel === 'ENTITY_MATCH') {
      return evaluateEntityFuzzyMatch({
        incoming_mrn: s.incoming_mrn,
        incoming_name: s.incoming_name,
        existing_patients: [{ id: 'pat-1', mrn: 'MRN-1001', name: 'Patient Alpha' }],
      });
    }
    if (sandboxModel === 'IDEMPOTENCY_CHECK') {
      return evaluateBatchIdempotency({
        file_sha256: s.file_sha256,
        existing_hashes: ['hash_batch_20261130_old'],
      });
    }
    if (sandboxModel === 'ATOMIC_ROLLBACK') {
      return evaluatePartialBatchRollback({
        batch_atomic: Boolean(s.batch_atomic),
        error_count: Number(s.error_count),
        committed_rows: Number(s.committed_rows),
      });
    }
    return evaluateErrorPathQuarantine({
      total_rows: Number(s.total_rows),
      committed_rows: Number(s.committed_rows),
      quarantined_rows: Number(s.quarantined_rows),
      max_error_pct: Number(s.max_error_pct),
    });
  };

  const sandboxResult = computeSandboxOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="imp-container">
      <div className="imp-header">
        <div className="imp-header-left">
          <div className="imp-title-row">
            <Upload size={22} className="imp-title-icon" />
            <h2 className="imp-title">Import Test Cases & Ingestion QA (I6)</h2>
            <span className="imp-badge-phase">Phase 18 · Pipeline Verification</span>
          </div>
          <p className="imp-subtitle">
            Deterministic verification of CSV/Excel schema validation, MRN/name entity matching,
            SHA-256 batch idempotency, error quarantine, and atomic rollback integrity.
          </p>
        </div>

        <div className="imp-header-actions">
          <button
            type="button"
            className="imp-btn imp-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            Max Error ({config ? `${config.max_row_error_pct}%` : '5.0%'})
          </button>
          <button
            type="button"
            className="imp-btn imp-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="imp-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Suite...' : 'Run Import QA Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`imp-banner imp-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="imp-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <div className="imp-kpi-grid">
        <div className="imp-kpi-card">
          <div className="imp-kpi-label">IMPORT PASS RATE</div>
          <div className="imp-kpi-value">{passRate}%</div>
          <div className="imp-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} assertions passed
          </div>
        </div>
        <div className="imp-kpi-card">
          <div className="imp-kpi-label">QUARANTINED ROWS</div>
          <div className="imp-kpi-value">
            {telemetry?.quarantined_rows_total ?? 0}
            <span className="imp-kpi-unit"> rows</span>
          </div>
          <div className="imp-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} · Failed: {telemetry?.cases_failed ?? 0}
          </div>
        </div>
        <div className="imp-kpi-card">
          <div className="imp-kpi-label">CONSERVED PROOFS</div>
          <div className="imp-kpi-value">
            {telemetry?.proofs_conserved ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="imp-kpi-meta">Committed + Quarantined = Total</div>
        </div>
        <div className="imp-kpi-card">
          <div className="imp-kpi-label">DATA ENG SIGN-OFF</div>
          <div className="imp-kpi-value imp-kpi-status">{currentSignoffStage}</div>
          <div className="imp-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      <div className="imp-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`imp-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="imp-loading">Loading import test suites and row conservation proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="imp-split-layout">
              <div className="imp-panel">
                <div className="imp-panel-header">
                  <div>
                    <h3>Import Test Cases</h3>
                    <p className="imp-panel-desc">
                      Filter by ingestion stage or inject simulated outcome drift to test P0/P1
                      release blocks.
                    </p>
                  </div>
                  <div className="imp-filter-bar">
                    <select
                      className="imp-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_IMP_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="imp-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="imp-table-wrap">
                  <table className="imp-table">
                    <thead>
                      <tr>
                        <th>Code & Connector</th>
                        <th>Severity</th>
                        <th>Expected / Actual</th>
                        <th>Status</th>
                        <th>Error Probe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="imp-cell-code">
                              {c.case_code} · {c.source_connector}
                            </div>
                            <div className="imp-cell-title">{c.description}</div>
                            <div className="imp-cell-formula">{c.validation_rule}</div>
                          </td>
                          <td>
                            <span
                              className={`imp-sev ${
                                c.severity.startsWith('P0')
                                  ? 'imp-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'imp-sev-p1'
                                  : 'imp-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="imp-num">
                            <div>{c.expected_outcome}</div>
                            <div className="imp-cell-formula">{c.actual_outcome}</div>
                          </td>
                          <td>
                            <span
                              className={`imp-status ${
                                c.case_status === 'PASS' ? 'imp-status-passed' : 'imp-status-failed'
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
                            <div className="imp-probe-row">
                              <input
                                type="text"
                                className="imp-input-sm"
                                placeholder="ERR_SIMULATED"
                                value={probeInputs[c.id] ?? ''}
                                onChange={(e) =>
                                  setProbeInputs((prev) => ({
                                    ...prev,
                                    [c.id]: e.target.value,
                                  }))
                                }
                              />
                              <button
                                type="button"
                                className="imp-btn-xs"
                                onClick={() => handleInjectProbe(c)}
                              >
                                <FlaskConical size={12} />
                                Probe
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="imp-btn-xs imp-btn-reset"
                                  onClick={() => handleResetCase(c)}
                                >
                                  Reset
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {cases.length === 0 && (
                        <tr>
                          <td colSpan={5} className="imp-empty-cell">
                            No import test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="imp-panel">
                <div className="imp-panel-header">
                  <div>
                    <h3>Ingestion Suite Coverage</h3>
                    <p className="imp-panel-desc">5 canonical data-import domains</p>
                  </div>
                </div>
                <div className="imp-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="imp-suite-card">
                      <div className="imp-suite-top">
                        <span className="imp-suite-code">{suite.suite_code}</span>
                        <span className="imp-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="imp-suite-name">{suite.suite_title}</div>
                      <div className="imp-suite-desc">{suite.import_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="imp-panel">
              <div className="imp-panel-header">
                <div>
                  <h3>Batch Row Conservation Proofs</h3>
                  <p className="imp-panel-desc">
                    Verifies zero silent row drops and atomic rollback invariants.
                  </p>
                </div>
              </div>
              <div className="imp-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="imp-proof-card">
                    <div className="imp-proof-top">
                      <span className="imp-cell-code">
                        {p.proof_code} · {p.source_connector}
                      </span>
                      <span
                        className={`imp-status ${
                          p.proof_status === 'CONSERVED' ? 'imp-status-passed' : 'imp-status-failed'
                        }`}
                      >
                        {p.proof_status === 'CONSERVED' ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <AlertTriangle size={13} />
                        )}
                        {p.proof_status}
                      </span>
                    </div>
                    <h4 className="imp-proof-title">{p.proof_name}</h4>
                    <div className="imp-proof-eq">{p.equation_expr}</div>
                    <div className="imp-proof-metrics">
                      <div>
                        <span>Expected Rows</span>
                        <strong>{p.expected_rows_count}</strong>
                      </div>
                      <div>
                        <span>Actual Rows</span>
                        <strong>{p.actual_rows_count}</strong>
                      </div>
                      <div>
                        <span>Drift</span>
                        <strong>{p.drift_rows}</strong>
                      </div>
                    </div>
                    <div className="imp-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="imp-split-layout">
              <div className="imp-panel">
                <div className="imp-panel-header">
                  <div>
                    <h3>Ingestion Rule Sandbox</h3>
                    <p className="imp-panel-desc">
                      Simulate schema checks, entity matching, idempotency, quarantine, and atomic
                      rollback.
                    </p>
                  </div>
                  <select
                    className="imp-select"
                    value={sandboxModel}
                    onChange={(e) => setSandboxModel(e.target.value)}
                  >
                    <option value="QUARANTINE_CONSERVATION">Error Quarantine & Threshold</option>
                    <option value="SCHEMA_VALIDATION">CSV Schema Validation</option>
                    <option value="ENTITY_MATCH">MRN / Name Entity Match</option>
                    <option value="IDEMPOTENCY_CHECK">SHA-256 Batch Idempotency</option>
                    <option value="ATOMIC_ROLLBACK">Atomic Rollback Guard</option>
                  </select>
                </div>

                <div className="imp-sandbox-form">
                  {sandboxModel === 'SCHEMA_VALIDATION' && (
                    <>
                      <label>
                        CSV Headers (comma-separated)
                        <input
                          type="text"
                          value={sandboxInputs.headers_csv}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, headers_csv: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Sample MRN
                        <input
                          type="text"
                          value={sandboxInputs.incoming_mrn}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, incoming_mrn: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'ENTITY_MATCH' && (
                    <>
                      <label>
                        Incoming MRN
                        <input
                          type="text"
                          value={sandboxInputs.incoming_mrn}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, incoming_mrn: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Incoming Patient Name
                        <input
                          type="text"
                          value={sandboxInputs.incoming_name}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, incoming_name: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'IDEMPOTENCY_CHECK' && (
                    <label>
                      File SHA-256 Digest
                      <input
                        type="text"
                        value={sandboxInputs.file_sha256}
                        onChange={(e) =>
                          setSandboxInputs((p) => ({ ...p, file_sha256: e.target.value }))
                        }
                      />
                    </label>
                  )}

                  {sandboxModel === 'QUARANTINE_CONSERVATION' && (
                    <>
                      <label>
                        Total Rows
                        <input
                          type="number"
                          value={sandboxInputs.total_rows}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, total_rows: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Committed Rows
                        <input
                          type="number"
                          value={sandboxInputs.committed_rows}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, committed_rows: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Quarantined Rows
                        <input
                          type="number"
                          value={sandboxInputs.quarantined_rows}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, quarantined_rows: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Max Error %
                        <input
                          type="number"
                          step="0.5"
                          value={sandboxInputs.max_error_pct}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, max_error_pct: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'ATOMIC_ROLLBACK' && (
                    <>
                      <label>
                        Error Count
                        <input
                          type="number"
                          value={sandboxInputs.error_count}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, error_count: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Committed Rows
                        <input
                          type="number"
                          value={sandboxInputs.committed_rows}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, committed_rows: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="imp-panel">
                <div className="imp-panel-header">
                  <div>
                    <h3>Deterministic Output</h3>
                    <p className="imp-panel-desc">Auditable ingestion evaluation result</p>
                  </div>
                </div>
                <pre className="imp-json-output">{JSON.stringify(sandboxResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="imp-split-layout">
              <div className="imp-panel">
                <div className="imp-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="imp-panel-desc">Cryptographically sealed import QA runs.</p>
                  </div>
                </div>
                <div className="imp-table-wrap">
                  <table className="imp-table">
                    <thead>
                      <tr>
                        <th>Run Code</th>
                        <th>Cases</th>
                        <th>Gate</th>
                        <th>Seal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <div className="imp-cell-code">{r.run_code}</div>
                            <div className="imp-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed}
                          </td>
                          <td>
                            <span
                              className={`imp-status ${
                                r.gate_result === 'PASS' ? 'imp-status-passed' : 'imp-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="imp-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="imp-panel">
                <div className="imp-panel-header">
                  <div>
                    <h3>Dual Data QA & Data Engineering Gate</h3>
                    <p className="imp-panel-desc">
                      FSM: PENDING → DATA_QA_VERIFIED → DATA_ENG_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="imp-signoff-box">
                    <div className="imp-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="imp-textarea"
                      rows={3}
                      placeholder="Enter required Data QA / Data Engineering audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="imp-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="imp-btn imp-btn-primary"
                          onClick={() => handleSignoffStage('DATA_QA_VERIFIED')}
                        >
                          Verify as Data QA
                        </button>
                      )}
                      {currentSignoffStage === 'DATA_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="imp-btn imp-btn-primary"
                          onClick={() => handleSignoffStage('DATA_ENG_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as Data Eng
                        </button>
                      )}
                    </div>

                    <div className="imp-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="imp-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="imp-audit-note">{s.notes}</div>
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
        <div className="imp-modal-backdrop">
          <div className="imp-modal">
            <h3>Import QA Tolerance Settings</h3>
            <form onSubmit={handleSaveConfig} className="imp-modal-form">
              <label>
                Max Row Error %
                <input
                  type="number"
                  step="0.5"
                  value={configDraft.max_row_error_pct}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      max_row_error_pct: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label className="imp-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_idempotency_hash}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, enforce_idempotency_hash: e.target.checked }))
                  }
                />
                Enforce SHA-256 Batch Idempotency
              </label>
              <label className="imp-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.reject_partial_batches}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, reject_partial_batches: e.target.checked }))
                  }
                />
                Reject Non-Atomic Partial Batches
              </label>
              <label className="imp-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.block_release_on_p0_failure}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, block_release_on_p0_failure: e.target.checked }))
                  }
                />
                Auto-Block Release on P0 Import Failure
              </label>
              <div className="imp-modal-actions">
                <button
                  type="button"
                  className="imp-btn imp-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="imp-btn imp-btn-primary">
                  Save Configuration
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

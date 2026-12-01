import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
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
  CANONICAL_PERF_SUITES,
  normalizeFacilityId,
  getPerfConfig,
  updatePerfConfig,
  getPerfTelemetry,
  getPerfSuites,
  getPerfCases,
  getPerfProofs,
  getPerfRuns,
  getPerfSignoffs,
  executePerfSuiteRun,
  injectPerfRegressionProbe,
  approvePerfSignoff,
  evaluateLatencyPercentiles,
  evaluateThroughputAndErrorRate,
  evaluateDataVolumeScaling,
  evaluateSolverConvergenceLatency,
  evaluateSoakMemoryStability,
} from '../services/performanceTestPlanService';
import './PerformanceTestPlanView.css';

const SUBTABS = [
  { id: 'suites', label: 'Load Suites & SLAs', icon: Activity },
  { id: 'proofs', label: 'SLA Headroom Proofs', icon: Scale },
  { id: 'sandbox', label: 'Capacity & SLA Calculator', icon: Calculator },
  { id: 'signoffs', label: 'Runs & SRE Sign-Off', icon: ShieldCheck },
];

export default function PerformanceTestPlanView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'Performance QA Lead',
    email: 'perf_qa@naplessurgery.com',
    role: 'Performance QA Lead',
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
    p95_api_sla_ms: 250,
    p99_api_sla_ms: 500,
    max_error_rate_pct: 0.5,
    max_solver_latency_ms: 2500,
    block_release_on_p0_regression: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [sandboxMode, setSandboxMode] = useState('LATENCY_PERCENTILES');
  const [sandboxInputs, setSandboxInputs] = useState({
    samples_csv: '42,55,68,74,88,95,110,125,140,165',
    total_requests: 12000,
    failed_requests: 12,
    duration_sec: 60,
    min_rps: 100,
    row_count: 50000,
    query_ms: 1450,
    max_ms_per_10k_rows: 400,
    case_count: 500,
    solve_ms: 1420,
    start_heap_mb: 140,
    end_heap_mb: 152,
    max_growth_pct: 15,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getPerfConfig(resolvedFacilityId),
        getPerfTelemetry(resolvedFacilityId),
        getPerfSuites(resolvedFacilityId),
        getPerfCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getPerfProofs(resolvedFacilityId),
        getPerfRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          p95_api_sla_ms: cfg.p95_api_sla_ms,
          p99_api_sla_ms: cfg.p99_api_sla_ms,
          max_error_rate_pct: cfg.max_error_rate_pct,
          max_solver_latency_ms: cfg.max_solver_latency_ms,
          block_release_on_p0_regression: Boolean(cfg.block_release_on_p0_regression),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getPerfSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load performance test plan.' });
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
      const run = await executePerfSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'perf_qa@naplessurgery.com',
      });
      setBanner({
        type: run.gate_result === 'PASS' ? 'success' : 'warning',
        text: `Run ${run.run_code} completed: ${run.cases_passed}/${run.cases_executed} passed, P95=${run.p95_latency_ms}ms (${run.gate_result}).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setRunningSuite(false);
    }
  };

  const handleInjectProbe = async (caseItem) => {
    const rawVal = probeInputs[caseItem.id];
    const numericVal =
      rawVal !== undefined && rawVal !== ''
        ? Number(rawVal)
        : Number(caseItem.threshold_value) * 1.5;
    try {
      const res = await injectPerfRegressionProbe(resolvedFacilityId, caseItem.id, numericVal);
      setBanner({
        type: res.case_status === 'PASS' ? 'success' : 'warning',
        text: `${caseItem.case_code}: Measured ${res.measured_value} vs SLA ${res.threshold_value} → ${res.case_status}`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleResetCase = async (caseItem) => {
    try {
      await injectPerfRegressionProbe(
        resolvedFacilityId,
        caseItem.id,
        Number(caseItem.threshold_value) * 0.65
      );
      setBanner({
        type: 'success',
        text: `${caseItem.case_code} restored within SLA threshold.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updatePerfConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'Performance SLA thresholds updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approvePerfSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'sre_lead@naplessurgery.com',
        actor_role: currentUser?.role || 'SRE Lead',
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
    if (sandboxMode === 'LATENCY_PERCENTILES') {
      const samples = String(s.samples_csv || '')
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((v) => Number.isFinite(v));
      return evaluateLatencyPercentiles({
        samples_ms: samples,
        p95_sla_ms: config?.p95_api_sla_ms ?? 250,
        p99_sla_ms: config?.p99_api_sla_ms ?? 500,
      });
    }
    if (sandboxMode === 'THROUGHPUT_ERROR') {
      return evaluateThroughputAndErrorRate({
        total_requests: Number(s.total_requests),
        failed_requests: Number(s.failed_requests),
        duration_sec: Number(s.duration_sec),
        min_rps: Number(s.min_rps),
        max_error_rate_pct: config?.max_error_rate_pct ?? 0.5,
      });
    }
    if (sandboxMode === 'VOLUME_SCALING') {
      return evaluateDataVolumeScaling({
        row_count: Number(s.row_count),
        query_ms: Number(s.query_ms),
        max_ms_per_10k_rows: Number(s.max_ms_per_10k_rows),
      });
    }
    if (sandboxMode === 'SOLVER_SCALING') {
      return evaluateSolverConvergenceLatency({
        case_count: Number(s.case_count),
        solve_ms: Number(s.solve_ms),
        max_solver_latency_ms: config?.max_solver_latency_ms ?? 2500,
      });
    }
    return evaluateSoakMemoryStability({
      start_heap_mb: Number(s.start_heap_mb),
      end_heap_mb: Number(s.end_heap_mb),
      max_growth_pct: Number(s.max_growth_pct),
    });
  };

  const sandboxResult = computeSandboxOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="prf-container">
      <div className="prf-header">
        <div className="prf-header-left">
          <div className="prf-title-row">
            <Activity size={22} className="prf-title-icon" />
            <h2 className="prf-title">Performance Test Plan & Load SLA QA (I9)</h2>
            <span className="prf-badge-phase">Phase 18 · Load & Scalability</span>
          </div>
          <p className="prf-subtitle">
            Deterministic verification of P95/P99 API latency, burst throughput, 50k-row volume
            scaling, CP-SAT solver convergence, and soak memory stability.
          </p>
        </div>

        <div className="prf-header-actions">
          <button
            type="button"
            className="prf-btn prf-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            P95 SLA ({config ? `${config.p95_api_sla_ms}ms` : '250ms'})
          </button>
          <button
            type="button"
            className="prf-btn prf-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="prf-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Benchmarks...' : 'Run Performance Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`prf-banner prf-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="prf-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <div className="prf-kpi-grid">
        <div className="prf-kpi-card">
          <div className="prf-kpi-label">SLA PASS RATE</div>
          <div className="prf-kpi-value">{passRate}%</div>
          <div className="prf-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} benchmarks passed
          </div>
        </div>
        <div className="prf-kpi-card">
          <div className="prf-kpi-label">MEASURED P95 LATENCY</div>
          <div className="prf-kpi-value">
            {telemetry?.p95_latency_ms ?? 165}
            <span className="prf-kpi-unit"> ms</span>
          </div>
          <div className="prf-kpi-meta">
            Target SLA: {config?.p95_api_sla_ms ?? 250}ms · Failed: {telemetry?.cases_failed ?? 0}
          </div>
        </div>
        <div className="prf-kpi-card">
          <div className="prf-kpi-label">SLA HEADROOM PROOFS</div>
          <div className="prf-kpi-value">
            {telemetry?.proofs_within_sla ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="prf-kpi-meta">API P95 & CP-SAT convergence</div>
        </div>
        <div className="prf-kpi-card">
          <div className="prf-kpi-label">SRE RELEASE SIGN-OFF</div>
          <div className="prf-kpi-value prf-kpi-status">{currentSignoffStage}</div>
          <div className="prf-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      <div className="prf-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`prf-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="prf-loading">Loading performance benchmarks and SLA proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="prf-split-layout">
              <div className="prf-panel">
                <div className="prf-panel-header">
                  <div>
                    <h3>Performance Benchmarks & SLA Cases</h3>
                    <p className="prf-panel-desc">
                      Filter by workload domain or inject latency regression to test P0 release
                      blocks.
                    </p>
                  </div>
                  <div className="prf-filter-bar">
                    <select
                      className="prf-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_PERF_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="prf-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="prf-table-wrap">
                  <table className="prf-table">
                    <thead>
                      <tr>
                        <th>Code & Workload</th>
                        <th>Severity</th>
                        <th>Threshold</th>
                        <th>Measured</th>
                        <th>Status</th>
                        <th>Regression Probe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="prf-cell-code">
                              {c.case_code} · {c.workload_profile}
                            </div>
                            <div className="prf-cell-title">{c.description}</div>
                            <div className="prf-cell-formula">{c.sla_metric}</div>
                          </td>
                          <td>
                            <span
                              className={`prf-sev ${
                                c.severity.startsWith('P0')
                                  ? 'prf-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'prf-sev-p1'
                                  : 'prf-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="prf-num">{c.threshold_value}</td>
                          <td className="prf-num">{c.measured_value}</td>
                          <td>
                            <span
                              className={`prf-status ${
                                c.case_status === 'PASS' ? 'prf-status-passed' : 'prf-status-failed'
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
                            <div className="prf-probe-row">
                              <input
                                type="number"
                                step="1"
                                className="prf-input-sm"
                                placeholder={String(c.threshold_value)}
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
                                className="prf-btn-xs"
                                onClick={() => handleInjectProbe(c)}
                              >
                                <FlaskConical size={12} />
                                Test
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="prf-btn-xs prf-btn-reset"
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
                          <td colSpan={6} className="prf-empty-cell">
                            No performance cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="prf-panel">
                <div className="prf-panel-header">
                  <div>
                    <h3>Workload Suite Coverage</h3>
                    <p className="prf-panel-desc">5 canonical scalability domains</p>
                  </div>
                </div>
                <div className="prf-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="prf-suite-card">
                      <div className="prf-suite-top">
                        <span className="prf-suite-code">{suite.suite_code}</span>
                        <span className="prf-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="prf-suite-name">{suite.suite_title}</div>
                      <div className="prf-suite-desc">{suite.perf_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="prf-panel">
              <div className="prf-panel-header">
                <div>
                  <h3>SLA Headroom Proofs</h3>
                  <p className="prf-panel-desc">
                    Verified latency headroom across REST/RPC and CP-SAT solver benchmarks.
                  </p>
                </div>
              </div>
              <div className="prf-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="prf-proof-card">
                    <div className="prf-proof-top">
                      <span className="prf-cell-code">
                        {p.proof_code} · {p.perf_domain}
                      </span>
                      <span
                        className={`prf-status ${
                          p.proof_status === 'WITHIN_SLA'
                            ? 'prf-status-passed'
                            : 'prf-status-failed'
                        }`}
                      >
                        {p.proof_status === 'WITHIN_SLA' ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <AlertTriangle size={13} />
                        )}
                        {p.proof_status}
                      </span>
                    </div>
                    <h4 className="prf-proof-title">{p.proof_name}</h4>
                    <div className="prf-proof-eq">{p.sla_expr}</div>
                    <div className="prf-proof-metrics">
                      <div>
                        <span>Target SLA</span>
                        <strong>{p.target_sla_ms} ms</strong>
                      </div>
                      <div>
                        <span>Measured</span>
                        <strong>{p.measured_p95_ms} ms</strong>
                      </div>
                      <div>
                        <span>Headroom</span>
                        <strong>+{p.headroom_ms} ms</strong>
                      </div>
                    </div>
                    <div className="prf-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="prf-split-layout">
              <div className="prf-panel">
                <div className="prf-panel-header">
                  <div>
                    <h3>Capacity & SLA Calculator</h3>
                    <p className="prf-panel-desc">
                      Evaluate latency percentiles, RPS error rate, volume scaling, solver speed, and
                      soak memory.
                    </p>
                  </div>
                  <select
                    className="prf-select"
                    value={sandboxMode}
                    onChange={(e) => setSandboxMode(e.target.value)}
                  >
                    <option value="LATENCY_PERCENTILES">P50 / P95 / P99 Percentiles</option>
                    <option value="THROUGHPUT_ERROR">Throughput & Error Rate</option>
                    <option value="VOLUME_SCALING">Data Volume Scaling</option>
                    <option value="SOLVER_SCALING">CP-SAT Solver Convergence</option>
                    <option value="SOAK_MEMORY">Soak Heap Memory Stability</option>
                  </select>
                </div>

                <div className="prf-sandbox-form">
                  {sandboxMode === 'LATENCY_PERCENTILES' && (
                    <label>
                      Latency Samples (ms, comma-separated)
                      <input
                        type="text"
                        value={sandboxInputs.samples_csv}
                        onChange={(e) =>
                          setSandboxInputs((p) => ({ ...p, samples_csv: e.target.value }))
                        }
                      />
                    </label>
                  )}

                  {sandboxMode === 'THROUGHPUT_ERROR' && (
                    <>
                      <label>
                        Total Requests
                        <input
                          type="number"
                          value={sandboxInputs.total_requests}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, total_requests: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Failed Requests
                        <input
                          type="number"
                          value={sandboxInputs.failed_requests}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, failed_requests: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Duration (sec)
                        <input
                          type="number"
                          value={sandboxInputs.duration_sec}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, duration_sec: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Min RPS Target
                        <input
                          type="number"
                          value={sandboxInputs.min_rps}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, min_rps: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxMode === 'VOLUME_SCALING' && (
                    <>
                      <label>
                        Row Count
                        <input
                          type="number"
                          value={sandboxInputs.row_count}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, row_count: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Query Duration (ms)
                        <input
                          type="number"
                          value={sandboxInputs.query_ms}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, query_ms: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Budget per 10k Rows (ms)
                        <input
                          type="number"
                          value={sandboxInputs.max_ms_per_10k_rows}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              max_ms_per_10k_rows: e.target.value,
                            }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxMode === 'SOLVER_SCALING' && (
                    <>
                      <label>
                        Surgical Case Count
                        <input
                          type="number"
                          value={sandboxInputs.case_count}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, case_count: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Solve Time (ms)
                        <input
                          type="number"
                          value={sandboxInputs.solve_ms}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, solve_ms: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxMode === 'SOAK_MEMORY' && (
                    <>
                      <label>
                        Start Heap (MB)
                        <input
                          type="number"
                          value={sandboxInputs.start_heap_mb}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, start_heap_mb: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        End Heap (MB)
                        <input
                          type="number"
                          value={sandboxInputs.end_heap_mb}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, end_heap_mb: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Max Growth (%)
                        <input
                          type="number"
                          value={sandboxInputs.max_growth_pct}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, max_growth_pct: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="prf-panel">
                <div className="prf-panel-header">
                  <div>
                    <h3>Deterministic SLA Output</h3>
                    <p className="prf-panel-desc">Auditable performance evaluation result</p>
                  </div>
                </div>
                <pre className="prf-json-output">{JSON.stringify(sandboxResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="prf-split-layout">
              <div className="prf-panel">
                <div className="prf-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="prf-panel-desc">Cryptographically sealed performance runs.</p>
                  </div>
                </div>
                <div className="prf-table-wrap">
                  <table className="prf-table">
                    <thead>
                      <tr>
                        <th>Run Code</th>
                        <th>Cases</th>
                        <th>P95</th>
                        <th>Gate</th>
                        <th>Seal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <div className="prf-cell-code">{r.run_code}</div>
                            <div className="prf-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed}
                          </td>
                          <td>{r.p95_latency_ms} ms</td>
                          <td>
                            <span
                              className={`prf-status ${
                                r.gate_result === 'PASS' ? 'prf-status-passed' : 'prf-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="prf-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="prf-panel">
                <div className="prf-panel-header">
                  <div>
                    <h3>Dual Performance QA & SRE Lead Gate</h3>
                    <p className="prf-panel-desc">
                      FSM: PENDING → PERF_QA_VERIFIED → SRE_LEAD_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="prf-signoff-box">
                    <div className="prf-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="prf-textarea"
                      rows={3}
                      placeholder="Enter required Performance QA / SRE Lead audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="prf-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="prf-btn prf-btn-primary"
                          onClick={() => handleSignoffStage('PERF_QA_VERIFIED')}
                        >
                          Verify as Perf QA
                        </button>
                      )}
                      {currentSignoffStage === 'PERF_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="prf-btn prf-btn-primary"
                          onClick={() => handleSignoffStage('SRE_LEAD_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as SRE Lead
                        </button>
                      )}
                    </div>

                    <div className="prf-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="prf-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="prf-audit-note">{s.notes}</div>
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
        <div className="prf-modal-backdrop">
          <div className="prf-modal">
            <h3>Performance SLA Thresholds</h3>
            <form onSubmit={handleSaveConfig} className="prf-modal-form">
              <label>
                P95 API Latency SLA (ms)
                <input
                  type="number"
                  value={configDraft.p95_api_sla_ms}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      p95_api_sla_ms: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label>
                P99 API Latency SLA (ms)
                <input
                  type="number"
                  value={configDraft.p99_api_sla_ms}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      p99_api_sla_ms: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label>
                Max Solver Latency (ms)
                <input
                  type="number"
                  value={configDraft.max_solver_latency_ms}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      max_solver_latency_ms: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label className="prf-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.block_release_on_p0_regression}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      block_release_on_p0_regression: e.target.checked,
                    }))
                  }
                />
                Auto-Block Release on P0 Performance Regression
              </label>
              <div className="prf-modal-actions">
                <button
                  type="button"
                  className="prf-btn prf-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="prf-btn prf-btn-primary">
                  Save SLAs
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useCallback } from 'react';
import {
  Cpu,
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
  CANONICAL_OPT_SUITES,
  normalizeFacilityId,
  getOptConfig,
  updateOptConfig,
  getOptTelemetry,
  getOptSuites,
  getOptCases,
  getOptProofs,
  getOptRuns,
  getOptSignoffs,
  executeOptSuiteRun,
  injectOptConstraintProbe,
  approveOptSignoff,
  evaluateRoomNoOverlapAndTurnover,
  evaluateSurgeonDoubleBooking,
  evaluateBlockCapacityAndOvertime,
  evaluateEquipmentAndAnesthesiaConstraint,
  evaluateObjectiveUpliftQuality,
} from '../services/schedulingOptimizerTestsService';
import './SchedulingOptimizerTestsView.css';

const SUBTABS = [
  { id: 'suites', label: 'Constraint Suites & Cases', icon: Cpu },
  { id: 'proofs', label: 'Hard Constraint Proofs', icon: Scale },
  { id: 'sandbox', label: 'CP-SAT Feasibility Sandbox', icon: Calculator },
  { id: 'signoffs', label: 'Runs & Medical Dir Sign-Off', icon: ShieldCheck },
];

export default function SchedulingOptimizerTestsView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'OR Operations QA',
    email: 'or_qa@naplessurgery.com',
    role: 'OR Operations QA',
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
    min_turnover_minutes: 25,
    max_overtime_minutes: 30,
    min_objective_uplift_pct: 5.0,
    enforce_surgeon_no_overlap: true,
    block_release_on_p0_failure: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [sandboxMode, setSandboxMode] = useState('OBJECTIVE_UPLIFT');
  const [sandboxInputs, setSandboxInputs] = useState({
    c1_end_min: 540,
    c2_start_min: 570,
    min_turnover_minutes: 25,
    block_end_min: 960,
    last_case_end_min: 975,
    max_overtime_minutes: 30,
    anesthesia_slots_needed: 2,
    anesthesia_slots_available: 3,
    baseline_noi_usd: 42000,
    optimized_noi_usd: 48300,
    baseline_util_pct: 74.0,
    optimized_util_pct: 84.5,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getOptConfig(resolvedFacilityId),
        getOptTelemetry(resolvedFacilityId),
        getOptSuites(resolvedFacilityId),
        getOptCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getOptProofs(resolvedFacilityId),
        getOptRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          min_turnover_minutes: cfg.min_turnover_minutes,
          max_overtime_minutes: cfg.max_overtime_minutes,
          min_objective_uplift_pct: cfg.min_objective_uplift_pct,
          enforce_surgeon_no_overlap: Boolean(cfg.enforce_surgeon_no_overlap),
          block_release_on_p0_failure: Boolean(cfg.block_release_on_p0_failure),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getOptSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load optimizer tests.' });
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
      const run = await executeOptSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'or_qa@naplessurgery.com',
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
    const customOutcome = probeInputs[caseItem.id] || 'ERR_OPT_SIMULATED_VIOLATION';
    try {
      const res = await injectOptConstraintProbe(resolvedFacilityId, caseItem.id, customOutcome);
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
      await injectOptConstraintProbe(resolvedFacilityId, caseItem.id, caseItem.expected_outcome);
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
      await updateOptConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'Optimizer turnover, overtime, and uplift thresholds updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approveOptSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'medical_dir@naplessurgery.com',
        actor_role: currentUser?.role || 'Medical Director',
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
    if (sandboxMode === 'ROOM_TURNOVER') {
      return evaluateRoomNoOverlapAndTurnover({
        cases: [
          { case_id: 'C1', or_room: 'OR-1', start_min: 450, end_min: Number(s.c1_end_min) },
          {
            case_id: 'C2',
            or_room: 'OR-1',
            start_min: Number(s.c2_start_min),
            end_min: Number(s.c2_start_min) + 90,
          },
        ],
        min_turnover_minutes: Number(s.min_turnover_minutes),
      });
    }
    if (sandboxMode === 'SURGEON_CONFLICT') {
      return evaluateSurgeonDoubleBooking({
        assignments: [
          {
            surgeon_id: 'DR-PRYSI',
            or_room: 'OR-1',
            start_min: 450,
            end_min: Number(s.c1_end_min),
          },
          {
            surgeon_id: 'DR-PRYSI',
            or_room: 'OR-2',
            start_min: Number(s.c2_start_min),
            end_min: Number(s.c2_start_min) + 90,
          },
        ],
      });
    }
    if (sandboxMode === 'BLOCK_OVERTIME') {
      return evaluateBlockCapacityAndOvertime({
        block_end_min: Number(s.block_end_min),
        last_case_end_min: Number(s.last_case_end_min),
        max_overtime_minutes: Number(s.max_overtime_minutes),
      });
    }
    if (sandboxMode === 'RESOURCE_FEASIBILITY') {
      return evaluateEquipmentAndAnesthesiaConstraint({
        required_equipment: ['C_ARM', 'ARTHROSCOPY_TOWER'],
        available_equipment: ['C_ARM', 'ARTHROSCOPY_TOWER'],
        anesthesia_slots_needed: Number(s.anesthesia_slots_needed),
        anesthesia_slots_available: Number(s.anesthesia_slots_available),
      });
    }
    return evaluateObjectiveUpliftQuality({
      baseline_noi_usd: Number(s.baseline_noi_usd),
      optimized_noi_usd: Number(s.optimized_noi_usd),
      baseline_util_pct: Number(s.baseline_util_pct),
      optimized_util_pct: Number(s.optimized_util_pct),
      min_uplift_pct: config?.min_objective_uplift_pct ?? 5.0,
    });
  };

  const sandboxResult = computeSandboxOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="opt-container">
      <div className="opt-header">
        <div className="opt-header-left">
          <div className="opt-title-row">
            <Cpu size={22} className="opt-title-icon" />
            <h2 className="opt-title">Scheduling Optimizer Tests & CP-SAT QA (I8)</h2>
            <span className="opt-badge-phase">Phase 18 · Constraint & Objective QA</span>
          </div>
          <p className="opt-subtitle">
            Deterministic verification of OR room disjointness, surgeon no-overlap, turnover
            buffers, overtime horizon limits, resource feasibility, and NOI objective uplift.
          </p>
        </div>

        <div className="opt-header-actions">
          <button
            type="button"
            className="opt-btn opt-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            Turnover ({config ? `${config.min_turnover_minutes}m` : '25m'})
          </button>
          <button
            type="button"
            className="opt-btn opt-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="opt-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Suite...' : 'Run Optimizer QA Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`opt-banner opt-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="opt-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <div className="opt-kpi-grid">
        <div className="opt-kpi-card">
          <div className="opt-kpi-label">CONSTRAINT PASS RATE</div>
          <div className="opt-kpi-value">{passRate}%</div>
          <div className="opt-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} checks passed
          </div>
        </div>
        <div className="opt-kpi-card">
          <div className="opt-kpi-label">AVG NOI UPLIFT</div>
          <div className="opt-kpi-value">
            +{telemetry?.avg_objective_uplift_pct ?? 15.0}
            <span className="opt-kpi-unit">%</span>
          </div>
          <div className="opt-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} · Failed: {telemetry?.cases_failed ?? 0}
          </div>
        </div>
        <div className="opt-kpi-card">
          <div className="opt-kpi-label">INVARIANT PROOFS</div>
          <div className="opt-kpi-value">
            {telemetry?.proofs_verified ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="opt-kpi-meta">Zero overlap & monotonic uplift</div>
        </div>
        <div className="opt-kpi-card">
          <div className="opt-kpi-label">MEDICAL DIR SIGN-OFF</div>
          <div className="opt-kpi-value opt-kpi-status">{currentSignoffStage}</div>
          <div className="opt-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      <div className="opt-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`opt-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="opt-loading">Loading optimizer constraint suites and proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="opt-split-layout">
              <div className="opt-panel">
                <div className="opt-panel-header">
                  <div>
                    <h3>Optimizer Constraint & Objective Cases</h3>
                    <p className="opt-panel-desc">
                      Filter by solver domain or inject constraint violation to test P0 release
                      blocks.
                    </p>
                  </div>
                  <div className="opt-filter-bar">
                    <select
                      className="opt-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_OPT_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="opt-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="opt-table-wrap">
                  <table className="opt-table">
                    <thead>
                      <tr>
                        <th>Code & Solver Rule</th>
                        <th>Severity</th>
                        <th>Expected / Actual</th>
                        <th>Status</th>
                        <th>Constraint Probe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="opt-cell-code">
                              {c.case_code} · {c.solver_component}
                            </div>
                            <div className="opt-cell-title">{c.description}</div>
                            <div className="opt-cell-formula">{c.constraint_rule}</div>
                          </td>
                          <td>
                            <span
                              className={`opt-sev ${
                                c.severity.startsWith('P0')
                                  ? 'opt-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'opt-sev-p1'
                                  : 'opt-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="opt-num">
                            <div>{c.expected_outcome}</div>
                            <div className="opt-cell-formula">{c.actual_outcome}</div>
                          </td>
                          <td>
                            <span
                              className={`opt-status ${
                                c.case_status === 'PASS' ? 'opt-status-passed' : 'opt-status-failed'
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
                            <div className="opt-probe-row">
                              <input
                                type="text"
                                className="opt-input-sm"
                                placeholder="ERR_VIOLATION"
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
                                className="opt-btn-xs"
                                onClick={() => handleInjectProbe(c)}
                              >
                                <FlaskConical size={12} />
                                Probe
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="opt-btn-xs opt-btn-reset"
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
                          <td colSpan={5} className="opt-empty-cell">
                            No optimizer test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="opt-panel">
                <div className="opt-panel-header">
                  <div>
                    <h3>Optimizer Suite Coverage</h3>
                    <p className="opt-panel-desc">5 canonical CP-SAT domains</p>
                  </div>
                </div>
                <div className="opt-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="opt-suite-card">
                      <div className="opt-suite-top">
                        <span className="opt-suite-code">{suite.suite_code}</span>
                        <span className="opt-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="opt-suite-name">{suite.suite_title}</div>
                      <div className="opt-suite-desc">{suite.optimizer_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="opt-panel">
              <div className="opt-panel-header">
                <div>
                  <h3>Hard Constraint Invariant Proofs</h3>
                  <p className="opt-panel-desc">
                    Zero room/surgeon double-booking and monotonic NOI objective uplift proofs.
                  </p>
                </div>
              </div>
              <div className="opt-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="opt-proof-card">
                    <div className="opt-proof-top">
                      <span className="opt-cell-code">
                        {p.proof_code} · {p.optimizer_domain}
                      </span>
                      <span
                        className={`opt-status ${
                          p.proof_status === 'VERIFIED' ? 'opt-status-passed' : 'opt-status-failed'
                        }`}
                      >
                        {p.proof_status === 'VERIFIED' ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <AlertTriangle size={13} />
                        )}
                        {p.proof_status}
                      </span>
                    </div>
                    <h4 className="opt-proof-title">{p.proof_name}</h4>
                    <div className="opt-proof-eq">{p.invariant_expr}</div>
                    <div className="opt-proof-metrics">
                      <div>
                        <span>Expected Viol.</span>
                        <strong>{p.expected_violations}</strong>
                      </div>
                      <div>
                        <span>Actual Viol.</span>
                        <strong>{p.actual_violations}</strong>
                      </div>
                      <div>
                        <span>Drift</span>
                        <strong>{p.drift_count}</strong>
                      </div>
                    </div>
                    <div className="opt-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="opt-split-layout">
              <div className="opt-panel">
                <div className="opt-panel-header">
                  <div>
                    <h3>CP-SAT Feasibility Sandbox</h3>
                    <p className="opt-panel-desc">
                      Simulate room turnover, surgeon overlap, overtime, resources, and NOI uplift.
                    </p>
                  </div>
                  <select
                    className="opt-select"
                    value={sandboxMode}
                    onChange={(e) => setSandboxMode(e.target.value)}
                  >
                    <option value="OBJECTIVE_UPLIFT">NOI & Utilization Uplift</option>
                    <option value="ROOM_TURNOVER">Room No-Overlap & Turnover</option>
                    <option value="SURGEON_CONFLICT">Surgeon Double-Booking</option>
                    <option value="BLOCK_OVERTIME">Block Capacity & Overtime</option>
                    <option value="RESOURCE_FEASIBILITY">Equipment & Anesthesia Slots</option>
                  </select>
                </div>

                <div className="opt-sandbox-form">
                  {(sandboxMode === 'ROOM_TURNOVER' || sandboxMode === 'SURGEON_CONFLICT') && (
                    <>
                      <label>
                        Case 1 End Minute (from midnight)
                        <input
                          type="number"
                          value={sandboxInputs.c1_end_min}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, c1_end_min: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Case 2 Start Minute (from midnight)
                        <input
                          type="number"
                          value={sandboxInputs.c2_start_min}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, c2_start_min: e.target.value }))
                          }
                        />
                      </label>
                      {sandboxMode === 'ROOM_TURNOVER' && (
                        <label>
                          Min Turnover Buffer (min)
                          <input
                            type="number"
                            value={sandboxInputs.min_turnover_minutes}
                            onChange={(e) =>
                              setSandboxInputs((p) => ({
                                ...p,
                                min_turnover_minutes: e.target.value,
                              }))
                            }
                          />
                        </label>
                      )}
                    </>
                  )}

                  {sandboxMode === 'BLOCK_OVERTIME' && (
                    <>
                      <label>
                        Block End Minute (960 = 16:00)
                        <input
                          type="number"
                          value={sandboxInputs.block_end_min}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, block_end_min: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Last Case End Minute
                        <input
                          type="number"
                          value={sandboxInputs.last_case_end_min}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, last_case_end_min: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Max Overtime Allowed (min)
                        <input
                          type="number"
                          value={sandboxInputs.max_overtime_minutes}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              max_overtime_minutes: e.target.value,
                            }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxMode === 'RESOURCE_FEASIBILITY' && (
                    <>
                      <label>
                        Anesthesia Slots Needed
                        <input
                          type="number"
                          value={sandboxInputs.anesthesia_slots_needed}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              anesthesia_slots_needed: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Anesthesia Slots Available
                        <input
                          type="number"
                          value={sandboxInputs.anesthesia_slots_available}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              anesthesia_slots_available: e.target.value,
                            }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxMode === 'OBJECTIVE_UPLIFT' && (
                    <>
                      <label>
                        Baseline NOI ($)
                        <input
                          type="number"
                          value={sandboxInputs.baseline_noi_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, baseline_noi_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Optimized NOI ($)
                        <input
                          type="number"
                          value={sandboxInputs.optimized_noi_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, optimized_noi_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Baseline Utilization (%)
                        <input
                          type="number"
                          step="0.5"
                          value={sandboxInputs.baseline_util_pct}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, baseline_util_pct: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Optimized Utilization (%)
                        <input
                          type="number"
                          step="0.5"
                          value={sandboxInputs.optimized_util_pct}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, optimized_util_pct: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="opt-panel">
                <div className="opt-panel-header">
                  <div>
                    <h3>Deterministic Feasibility Output</h3>
                    <p className="opt-panel-desc">Auditable solver verification result</p>
                  </div>
                </div>
                <pre className="opt-json-output">{JSON.stringify(sandboxResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="opt-split-layout">
              <div className="opt-panel">
                <div className="opt-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="opt-panel-desc">Cryptographically sealed optimizer QA runs.</p>
                  </div>
                </div>
                <div className="opt-table-wrap">
                  <table className="opt-table">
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
                            <div className="opt-cell-code">{r.run_code}</div>
                            <div className="opt-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed}
                          </td>
                          <td>
                            <span
                              className={`opt-status ${
                                r.gate_result === 'PASS' ? 'opt-status-passed' : 'opt-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="opt-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="opt-panel">
                <div className="opt-panel-header">
                  <div>
                    <h3>Dual OR QA & Medical Director Gate</h3>
                    <p className="opt-panel-desc">
                      FSM: PENDING → OR_QA_VERIFIED → MEDICAL_DIR_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="opt-signoff-box">
                    <div className="opt-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="opt-textarea"
                      rows={3}
                      placeholder="Enter required OR QA / Medical Director audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="opt-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="opt-btn opt-btn-primary"
                          onClick={() => handleSignoffStage('OR_QA_VERIFIED')}
                        >
                          Verify as OR QA
                        </button>
                      )}
                      {currentSignoffStage === 'OR_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="opt-btn opt-btn-primary"
                          onClick={() => handleSignoffStage('MEDICAL_DIR_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as Medical Dir
                        </button>
                      )}
                    </div>

                    <div className="opt-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="opt-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="opt-audit-note">{s.notes}</div>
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
        <div className="opt-modal-backdrop">
          <div className="opt-modal">
            <h3>Optimizer Constraint Thresholds</h3>
            <form onSubmit={handleSaveConfig} className="opt-modal-form">
              <label>
                Min Turnover Buffer (Minutes)
                <input
                  type="number"
                  value={configDraft.min_turnover_minutes}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      min_turnover_minutes: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label>
                Max Overtime Horizon (Minutes)
                <input
                  type="number"
                  value={configDraft.max_overtime_minutes}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      max_overtime_minutes: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label>
                Min NOI Uplift (%)
                <input
                  type="number"
                  step="0.5"
                  value={configDraft.min_objective_uplift_pct}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      min_objective_uplift_pct: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label className="opt-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_surgeon_no_overlap}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      enforce_surgeon_no_overlap: e.target.checked,
                    }))
                  }
                />
                Enforce Surgeon No-Overlap Hard Constraint
              </label>
              <label className="opt-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.block_release_on_p0_failure}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      block_release_on_p0_failure: e.target.checked,
                    }))
                  }
                />
                Auto-Block Release on P0 Constraint Failure
              </label>
              <div className="opt-modal-actions">
                <button
                  type="button"
                  className="opt-btn opt-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="opt-btn opt-btn-primary">
                  Save Thresholds
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

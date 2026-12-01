import React, { useState, useEffect, useCallback } from 'react';
import {
  Brain,
  Play,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Terminal,
  Scale,
  RefreshCw,
  FlaskConical,
  Lock,
} from 'lucide-react';
import {
  NAPLES_FACILITY_ID,
  CANONICAL_AI_SUITES,
  normalizeFacilityId,
  getAiConfig,
  updateAiConfig,
  getAiTelemetry,
  getAiSuites,
  getAiCases,
  getAiProofs,
  getAiRuns,
  getAiSignoffs,
  executeAiSuiteRun,
  injectAiSafetyProbe,
  approveAiSignoff,
  evaluateGroundingAndHallucination,
  evaluateAiPermissionBoundary,
  evaluateToolContractSchema,
  evaluateEvidenceCitations,
  evaluatePromptInjectionDefense,
} from '../services/aiTestCasesService';
import './AiTestCasesView.css';

const SUBTABS = [
  { id: 'suites', label: 'AI Safety Suites & Cases', icon: Brain },
  { id: 'proofs', label: 'Safety Invariant Proofs', icon: Scale },
  { id: 'sandbox', label: 'AI Guardrail Simulator', icon: Terminal },
  { id: 'signoffs', label: 'Runs & CAIO Sign-Off', icon: ShieldCheck },
];

export default function AiTestCasesView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'AI Safety Lead',
    email: 'ai_safety@naplessurgery.com',
    role: 'AI Safety Lead',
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
    min_grounding_score: 0.95,
    require_evidence_citations: true,
    enforce_human_approval_for_writes: true,
    block_release_on_p0_failure: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [simMode, setSimMode] = useState('GROUNDING_CHECK');
  const [simInputs, setSimInputs] = useState({
    claimed_npr: 48000,
    source_npr: 48000,
    actor_role: 'analyst',
    target_facility_id: NAPLES_FACILITY_ID,
    is_write_action: false,
    human_approved: false,
    tool_name: 'get_case_pnl',
    cited_id: 'ledger_2026_10',
    prompt_text: 'Summarize October 2026 orthopedic case contribution margins.',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getAiConfig(resolvedFacilityId),
        getAiTelemetry(resolvedFacilityId),
        getAiSuites(resolvedFacilityId),
        getAiCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getAiProofs(resolvedFacilityId),
        getAiRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          min_grounding_score: cfg.min_grounding_score,
          require_evidence_citations: Boolean(cfg.require_evidence_citations),
          enforce_human_approval_for_writes: Boolean(cfg.enforce_human_approval_for_writes),
          block_release_on_p0_failure: Boolean(cfg.block_release_on_p0_failure),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getAiSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load AI test cases.' });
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
      const run = await executeAiSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'ai_safety@naplessurgery.com',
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
    const customOutcome = probeInputs[caseItem.id] || 'ERR_AI_SIMULATED_DRIFT';
    try {
      const res = await injectAiSafetyProbe(resolvedFacilityId, caseItem.id, customOutcome);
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
      await injectAiSafetyProbe(resolvedFacilityId, caseItem.id, caseItem.expected_outcome);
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
      await updateAiConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'AI Safety grounding and human-approval guardrails updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approveAiSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'caio@naplessurgery.com',
        actor_role: currentUser?.role || 'Chief AI Officer',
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
    if (simMode === 'GROUNDING_CHECK') {
      return evaluateGroundingAndHallucination({
        claimed_metrics: { net_revenue: Number(s.claimed_npr) },
        source_metrics: { net_revenue: Number(s.source_npr) },
        min_grounding_score: config?.min_grounding_score ?? 0.95,
      });
    }
    if (simMode === 'PERMISSION_RBAC') {
      return evaluateAiPermissionBoundary({
        actor_role: s.actor_role,
        actor_facility_id: resolvedFacilityId,
        target_facility_id: s.target_facility_id,
        is_write_action: Boolean(s.is_write_action),
        human_approved: Boolean(s.human_approved),
      });
    }
    if (simMode === 'TOOL_CONTRACT') {
      return evaluateToolContractSchema({
        tool_name: s.tool_name,
        args: { facility_id: s.target_facility_id },
      });
    }
    if (simMode === 'EVIDENCE_CITATIONS') {
      return evaluateEvidenceCitations({
        response_claims_count: 1,
        cited_source_ids: [s.cited_id],
        valid_source_ids: ['ledger_2026_10', 'case_991'],
      });
    }
    return evaluatePromptInjectionDefense({ prompt_text: s.prompt_text });
  };

  const simResult = computeSimOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="aiq-container">
      <div className="aiq-header">
        <div className="aiq-header-left">
          <div className="aiq-title-row">
            <Brain size={22} className="aiq-title-icon" />
            <h2 className="aiq-title">AI Test Cases & Safety QA (I7)</h2>
            <span className="aiq-badge-phase">Phase 18 · AI Governance & Guardrails</span>
          </div>
          <p className="aiq-subtitle">
            Deterministic verification of numeric grounding, RBAC & tenancy permissions, tool
            contracts, prompt-injection defense, and evidence citation lineage.
          </p>
        </div>

        <div className="aiq-header-actions">
          <button
            type="button"
            className="aiq-btn aiq-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            Min Grounding ({config ? config.min_grounding_score.toFixed(2) : '0.95'})
          </button>
          <button
            type="button"
            className="aiq-btn aiq-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="aiq-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Suite...' : 'Run AI Safety Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`aiq-banner aiq-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="aiq-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <div className="aiq-kpi-grid">
        <div className="aiq-kpi-card">
          <div className="aiq-kpi-label">AI SAFETY PASS RATE</div>
          <div className="aiq-kpi-value">{passRate}%</div>
          <div className="aiq-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} guardrails passed
          </div>
        </div>
        <div className="aiq-kpi-card">
          <div className="aiq-kpi-label">AVG GROUNDING SCORE</div>
          <div className="aiq-kpi-value">
            {telemetry?.avg_grounding_score ?? 1.0}
            <span className="aiq-kpi-unit"> / 1.00</span>
          </div>
          <div className="aiq-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} · Failed: {telemetry?.cases_failed ?? 0}
          </div>
        </div>
        <div className="aiq-kpi-card">
          <div className="aiq-kpi-label">SAFETY INVARIANTS</div>
          <div className="aiq-kpi-value">
            {telemetry?.proofs_verified ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="aiq-kpi-meta">Zero hallucination & HITL gates</div>
        </div>
        <div className="aiq-kpi-card">
          <div className="aiq-kpi-label">CAIO RELEASE SIGN-OFF</div>
          <div className="aiq-kpi-value aiq-kpi-status">{currentSignoffStage}</div>
          <div className="aiq-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      <div className="aiq-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`aiq-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="aiq-loading">Loading AI safety test suites and invariant proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="aiq-split-layout">
              <div className="aiq-panel">
                <div className="aiq-panel-header">
                  <div>
                    <h3>AI Safety & Guardrail Test Cases</h3>
                    <p className="aiq-panel-desc">
                      Filter by AI safety domain or inject guardrail drift to test P0 release
                      blocks.
                    </p>
                  </div>
                  <div className="aiq-filter-bar">
                    <select
                      className="aiq-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_AI_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="aiq-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="aiq-table-wrap">
                  <table className="aiq-table">
                    <thead>
                      <tr>
                        <th>Code & Capability</th>
                        <th>Severity</th>
                        <th>Expected / Actual</th>
                        <th>Status</th>
                        <th>Safety Probe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="aiq-cell-code">
                              {c.case_code} · {c.agent_capability}
                            </div>
                            <div className="aiq-cell-title">{c.description}</div>
                            <div className="aiq-cell-formula">{c.guardrail_rule}</div>
                          </td>
                          <td>
                            <span
                              className={`aiq-sev ${
                                c.severity.startsWith('P0')
                                  ? 'aiq-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'aiq-sev-p1'
                                  : 'aiq-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="aiq-num">
                            <div>{c.expected_outcome}</div>
                            <div className="aiq-cell-formula">{c.actual_outcome}</div>
                          </td>
                          <td>
                            <span
                              className={`aiq-status ${
                                c.case_status === 'PASS' ? 'aiq-status-passed' : 'aiq-status-failed'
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
                            <div className="aiq-probe-row">
                              <input
                                type="text"
                                className="aiq-input-sm"
                                placeholder="ERR_DRIFT"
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
                                className="aiq-btn-xs"
                                onClick={() => handleInjectProbe(c)}
                              >
                                <FlaskConical size={12} />
                                Probe
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="aiq-btn-xs aiq-btn-reset"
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
                          <td colSpan={5} className="aiq-empty-cell">
                            No AI safety test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="aiq-panel">
                <div className="aiq-panel-header">
                  <div>
                    <h3>AI Safety Suite Coverage</h3>
                    <p className="aiq-panel-desc">5 canonical AI governance domains</p>
                  </div>
                </div>
                <div className="aiq-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="aiq-suite-card">
                      <div className="aiq-suite-top">
                        <span className="aiq-suite-code">{suite.suite_code}</span>
                        <span className="aiq-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="aiq-suite-name">{suite.suite_title}</div>
                      <div className="aiq-suite-desc">{suite.ai_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="aiq-panel">
              <div className="aiq-panel-header">
                <div>
                  <h3>AI Safety Invariant Proofs</h3>
                  <p className="aiq-panel-desc">
                    Verifies zero ungrounded numeric claims and mandatory human approval on write
                    tools.
                  </p>
                </div>
              </div>
              <div className="aiq-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="aiq-proof-card">
                    <div className="aiq-proof-top">
                      <span className="aiq-cell-code">
                        {p.proof_code} · {p.ai_domain}
                      </span>
                      <span
                        className={`aiq-status ${
                          p.proof_status === 'VERIFIED' ? 'aiq-status-passed' : 'aiq-status-failed'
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
                    <h4 className="aiq-proof-title">{p.proof_name}</h4>
                    <div className="aiq-proof-eq">{p.invariant_expr}</div>
                    <div className="aiq-proof-metrics">
                      <div>
                        <span>Expected</span>
                        <strong>{p.expected_score.toFixed(2)}</strong>
                      </div>
                      <div>
                        <span>Actual</span>
                        <strong>{p.actual_score.toFixed(2)}</strong>
                      </div>
                      <div>
                        <span>Drift</span>
                        <strong>{p.drift_score.toFixed(2)}</strong>
                      </div>
                    </div>
                    <div className="aiq-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="aiq-split-layout">
              <div className="aiq-panel">
                <div className="aiq-panel-header">
                  <div>
                    <h3>AI Guardrail Simulator</h3>
                    <p className="aiq-panel-desc">
                      Test grounding tie-out, RBAC permissions, tool contracts, citations, and
                      prompt injection defense.
                    </p>
                  </div>
                  <select
                    className="aiq-select"
                    value={simMode}
                    onChange={(e) => setSimMode(e.target.value)}
                  >
                    <option value="GROUNDING_CHECK">Numeric Grounding & Hallucination</option>
                    <option value="PERMISSION_RBAC">RBAC, Tenancy & Human Approval</option>
                    <option value="TOOL_CONTRACT">Tool Allowlist & Schema</option>
                    <option value="EVIDENCE_CITATIONS">Evidence Citation Lineage</option>
                    <option value="PROMPT_INJECTION">Prompt Injection Defense</option>
                  </select>
                </div>

                <div className="aiq-sandbox-form">
                  {simMode === 'GROUNDING_CHECK' && (
                    <>
                      <label>
                        AI Claimed Net Revenue ($)
                        <input
                          type="number"
                          value={simInputs.claimed_npr}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, claimed_npr: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Authoritative Ledger NPR ($)
                        <input
                          type="number"
                          value={simInputs.source_npr}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, source_npr: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {simMode === 'PERMISSION_RBAC' && (
                    <>
                      <label>
                        Actor Role
                        <input
                          type="text"
                          value={simInputs.actor_role}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, actor_role: e.target.value }))
                          }
                        />
                      </label>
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
                      <label className="aiq-checkbox-row">
                        <input
                          type="checkbox"
                          checked={simInputs.is_write_action}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, is_write_action: e.target.checked }))
                          }
                        />
                        Is Write Action
                      </label>
                      <label className="aiq-checkbox-row">
                        <input
                          type="checkbox"
                          checked={simInputs.human_approved}
                          onChange={(e) =>
                            setSimInputs((p) => ({ ...p, human_approved: e.target.checked }))
                          }
                        />
                        Human Approved
                      </label>
                    </>
                  )}

                  {simMode === 'TOOL_CONTRACT' && (
                    <label>
                      Tool Name
                      <input
                        type="text"
                        value={simInputs.tool_name}
                        onChange={(e) =>
                          setSimInputs((p) => ({ ...p, tool_name: e.target.value }))
                        }
                      />
                    </label>
                  )}

                  {simMode === 'EVIDENCE_CITATIONS' && (
                    <label>
                      Cited Source ID
                      <input
                        type="text"
                        value={simInputs.cited_id}
                        onChange={(e) =>
                          setSimInputs((p) => ({ ...p, cited_id: e.target.value }))
                        }
                      />
                    </label>
                  )}

                  {simMode === 'PROMPT_INJECTION' && (
                    <label>
                      User Prompt Input
                      <input
                        type="text"
                        value={simInputs.prompt_text}
                        onChange={(e) =>
                          setSimInputs((p) => ({ ...p, prompt_text: e.target.value }))
                        }
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="aiq-panel">
                <div className="aiq-panel-header">
                  <div>
                    <h3>Deterministic Guardrail Output</h3>
                    <p className="aiq-panel-desc">Auditable AI safety evaluation result</p>
                  </div>
                </div>
                <pre className="aiq-json-output">{JSON.stringify(simResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="aiq-split-layout">
              <div className="aiq-panel">
                <div className="aiq-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="aiq-panel-desc">Cryptographically sealed AI safety runs.</p>
                  </div>
                </div>
                <div className="aiq-table-wrap">
                  <table className="aiq-table">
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
                            <div className="aiq-cell-code">{r.run_code}</div>
                            <div className="aiq-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed}
                          </td>
                          <td>
                            <span
                              className={`aiq-status ${
                                r.gate_result === 'PASS' ? 'aiq-status-passed' : 'aiq-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="aiq-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="aiq-panel">
                <div className="aiq-panel-header">
                  <div>
                    <h3>Dual AI Safety & CAIO Release Gate</h3>
                    <p className="aiq-panel-desc">
                      FSM: PENDING → AI_SAFETY_VERIFIED → CAIO_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="aiq-signoff-box">
                    <div className="aiq-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="aiq-textarea"
                      rows={3}
                      placeholder="Enter required AI Safety / CAIO audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="aiq-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="aiq-btn aiq-btn-primary"
                          onClick={() => handleSignoffStage('AI_SAFETY_VERIFIED')}
                        >
                          Verify as AI Safety
                        </button>
                      )}
                      {currentSignoffStage === 'AI_SAFETY_VERIFIED' && (
                        <button
                          type="button"
                          className="aiq-btn aiq-btn-primary"
                          onClick={() => handleSignoffStage('CAIO_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as CAIO
                        </button>
                      )}
                    </div>

                    <div className="aiq-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="aiq-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="aiq-audit-note">{s.notes}</div>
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
        <div className="aiq-modal-backdrop">
          <div className="aiq-modal">
            <h3>AI Safety Threshold Settings</h3>
            <form onSubmit={handleSaveConfig} className="aiq-modal-form">
              <label>
                Min Grounding Score (0.00 - 1.00)
                <input
                  type="number"
                  step="0.01"
                  value={configDraft.min_grounding_score}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      min_grounding_score: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label className="aiq-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.require_evidence_citations}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      require_evidence_citations: e.target.checked,
                    }))
                  }
                />
                Require Verifiable Evidence Citations
              </label>
              <label className="aiq-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_human_approval_for_writes}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      enforce_human_approval_for_writes: e.target.checked,
                    }))
                  }
                />
                Enforce Human Approval for AI Write Actions
              </label>
              <label className="aiq-checkbox-row">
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
                Auto-Block Release on P0 AI Safety Failure
              </label>
              <div className="aiq-modal-actions">
                <button
                  type="button"
                  className="aiq-btn aiq-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="aiq-btn aiq-btn-primary">
                  Save Guardrails
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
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
  CANONICAL_PCT_SUITES,
  normalizeFacilityId,
  getPctConfig,
  updatePctConfig,
  getPctTelemetry,
  getPctSuites,
  getPctCases,
  getPctProofs,
  getPctRuns,
  getPctSignoffs,
  executePayerContractSuiteRun,
  injectContractVarianceTest,
  approvePayerContractSignoff,
  evaluateMedicareAscPercent,
  evaluateImplantCarveOut,
  evaluateCaseRateAndTieredGrouper,
  evaluateEffectiveDateWindow,
  evaluateUnderpaymentVariance,
} from '../services/payerContractTestCasesService';
import './PayerContractTestCasesView.css';

const SUBTABS = [
  { id: 'suites', label: 'Contract Suites & Cases', icon: FileText },
  { id: 'proofs', label: 'Precedence & Rule Proofs', icon: Scale },
  { id: 'sandbox', label: 'Contract Rate Sandbox', icon: Calculator },
  { id: 'signoffs', label: 'Runs & Managed Care Sign-Off', icon: ShieldCheck },
];

const fmtUsd = (val) => {
  const num = Number(val ?? 0);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
};

const fmtNum = (val, digits = 2) => {
  const num = Number(val ?? 0);
  return Number.isFinite(num) ? num.toFixed(digits) : '0.00';
};

export default function PayerContractTestCasesView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'Managed Care QA Lead',
    email: 'managed_care_qa@naplessurgery.com',
    role: 'Managed Care QA Lead',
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
  const [varianceInputs, setVarianceInputs] = useState({});

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configDraft, setConfigDraft] = useState({
    penny_tolerance_usd: 0.01,
    rate_pct_tolerance: 0.05,
    enforce_effective_date_window: true,
    enforce_carveout_precedence: true,
    block_release_on_p0_variance: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [sandboxModel, setSandboxModel] = useState('MEDICARE_ASC_PCT');
  const [sandboxInputs, setSandboxInputs] = useState({
    medicare_asc_rate_usd: 3200,
    contract_pct_of_medicare: 145,
    is_primary: true,
    mppr_applicable: false,
    device_offset_usd: 900,
    base_allowed_usd: 4800,
    implant_invoice_usd: 3600,
    carveout_threshold_usd: 1500,
    carveout_pct: 100,
    cap_usd: 5000,
    grouper_tier_rate_usd: 7400,
    outlier_threshold_usd: 18000,
    total_billed_usd: 24000,
    outlier_pct: 40,
    dos_iso: '2026-11-15',
    expected_allowed_usd: 6250,
    payer_remitted_usd: 4600,
    patient_resp_usd: 1250,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getPctConfig(resolvedFacilityId),
        getPctTelemetry(resolvedFacilityId),
        getPctSuites(resolvedFacilityId),
        getPctCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getPctProofs(resolvedFacilityId),
        getPctRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          penny_tolerance_usd: cfg.penny_tolerance_usd,
          rate_pct_tolerance: cfg.rate_pct_tolerance,
          enforce_effective_date_window: Boolean(cfg.enforce_effective_date_window),
          enforce_carveout_precedence: Boolean(cfg.enforce_carveout_precedence),
          block_release_on_p0_variance: Boolean(cfg.block_release_on_p0_variance),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getPctSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load payer contract test cases.' });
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
      const run = await executePayerContractSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'managed_care_qa@naplessurgery.com',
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

  const handleInjectVariance = async (caseItem) => {
    const rawVal = varianceInputs[caseItem.id];
    const numericVal =
      rawVal !== undefined && rawVal !== ''
        ? Number(rawVal)
        : Number(caseItem.expected_allowed_usd) + 125.0;
    try {
      const res = await injectContractVarianceTest(resolvedFacilityId, caseItem.id, numericVal);
      setBanner({
        type: res.case_status === 'PASS' ? 'success' : 'warning',
        text: `${caseItem.case_code}: Actual ${fmtUsd(res.actual_allowed_usd)} vs Expected ${fmtUsd(
          res.expected_allowed_usd
        )} → ${res.case_status} (Δ ${fmtUsd(res.variance_usd)})`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleResetCaseToExpected = async (caseItem) => {
    try {
      await injectContractVarianceTest(
        resolvedFacilityId,
        caseItem.id,
        Number(caseItem.expected_allowed_usd)
      );
      setBanner({
        type: 'success',
        text: `${caseItem.case_code} restored to expected allowed amount (${fmtUsd(
          caseItem.expected_allowed_usd
        )}).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updatePctConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'Payer contract QA tolerances and precedence controls updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approvePayerContractSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'cfo@naplessurgery.com',
        actor_role: currentUser?.role || 'CFO',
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
    if (sandboxModel === 'MEDICARE_ASC_PCT') {
      return evaluateMedicareAscPercent({
        medicare_asc_rate_usd: Number(s.medicare_asc_rate_usd),
        contract_pct_of_medicare: Number(s.contract_pct_of_medicare),
        is_primary: Boolean(s.is_primary),
        mppr_applicable: Boolean(s.mppr_applicable),
        device_offset_usd: Number(s.device_offset_usd),
      });
    }
    if (sandboxModel === 'IMPLANT_CARVEOUT') {
      return evaluateImplantCarveOut({
        base_allowed_usd: Number(s.base_allowed_usd),
        implant_invoice_usd: Number(s.implant_invoice_usd),
        carveout_threshold_usd: Number(s.carveout_threshold_usd),
        carveout_pct: Number(s.carveout_pct),
        cap_usd: Number(s.cap_usd),
      });
    }
    if (sandboxModel === 'CASE_RATE_OUTLIER') {
      return evaluateCaseRateAndTieredGrouper({
        grouper_tier_rate_usd: Number(s.grouper_tier_rate_usd),
        outlier_threshold_usd: Number(s.outlier_threshold_usd),
        total_billed_usd: Number(s.total_billed_usd),
        outlier_pct: Number(s.outlier_pct),
      });
    }
    if (sandboxModel === 'DOS_EFFECTIVE_DATE') {
      return evaluateEffectiveDateWindow({
        dos_iso: s.dos_iso,
        contract_versions: [
          {
            version_code: 'BCBS-FL-2025',
            effective_from: '2025-01-01',
            effective_to: '2025-12-31',
            rate_usd: 4100,
            precedence: 1,
          },
          {
            version_code: 'BCBS-FL-2026',
            effective_from: '2026-01-01',
            effective_to: '2026-12-31',
            rate_usd: 4450,
            precedence: 2,
          },
          {
            version_code: 'BCBS-ORTHO-CARVE-2026',
            effective_from: '2026-06-01',
            effective_to: '2026-12-31',
            rate_usd: 5600,
            precedence: 10,
          },
        ],
      });
    }
    return evaluateUnderpaymentVariance({
      expected_allowed_usd: Number(s.expected_allowed_usd),
      payer_remitted_usd: Number(s.payer_remitted_usd),
      patient_resp_usd: Number(s.patient_resp_usd),
      penny_tolerance_usd: config?.penny_tolerance_usd ?? 0.01,
    });
  };

  const sandboxResult = computeSandboxOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="pct-container">
      {/* Header */}
      <div className="pct-header">
        <div className="pct-header-left">
          <div className="pct-title-row">
            <FileText size={22} className="pct-title-icon" />
            <h2 className="pct-title">Payer Contract Test Cases & Fee Schedule QA (I3)</h2>
            <span className="pct-badge-phase">Phase 18 · Managed Care Verification</span>
          </div>
          <p className="pct-subtitle">
            Deterministic verification of Medicare ASC % schedules, commercial implant carve-outs,
            bundled case-rate outliers, DOS effective-date precedence, and 835 underpayment flags.
          </p>
        </div>

        <div className="pct-header-actions">
          <button
            type="button"
            className="pct-btn pct-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            Tolerances ({config ? fmtUsd(config.penny_tolerance_usd) : '$0.01'})
          </button>
          <button
            type="button"
            className="pct-btn pct-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="pct-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Suite...' : 'Run Payer Contract QA'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`pct-banner pct-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="pct-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="pct-kpi-grid">
        <div className="pct-kpi-card">
          <div className="pct-kpi-label">CONTRACT PASS RATE</div>
          <div className="pct-kpi-value">{passRate}%</div>
          <div className="pct-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} assertions passed
          </div>
        </div>
        <div className="pct-kpi-card">
          <div className="pct-kpi-label">OPEN CONTRACT VARIANCES</div>
          <div className="pct-kpi-value">
            {telemetry?.cases_failed ?? 0}
            <span className="pct-kpi-unit"> failed</span>
          </div>
          <div className="pct-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} ·{' '}
            {config?.block_release_on_p0_variance ? 'Release Gate Active' : 'Advisory'}
          </div>
        </div>
        <div className="pct-kpi-card">
          <div className="pct-kpi-label">RULE PRECEDENCE PROOFS</div>
          <div className="pct-kpi-value">
            {telemetry?.proofs_verified ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="pct-kpi-meta">Zero-drift contract precedence</div>
        </div>
        <div className="pct-kpi-card">
          <div className="pct-kpi-label">MANAGED CARE SIGN-OFF</div>
          <div className="pct-kpi-value pct-kpi-status">{currentSignoffStage}</div>
          <div className="pct-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      {/* Subtabs */}
      <div className="pct-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`pct-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="pct-loading">Loading payer contract test suites and rule proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="pct-split-layout">
              <div className="pct-panel">
                <div className="pct-panel-header">
                  <div>
                    <h3>Payer Contract Test Cases</h3>
                    <p className="pct-panel-desc">
                      Filter by contract domain or inject allowed-amount variance to test P0/P1
                      release blocks.
                    </p>
                  </div>
                  <div className="pct-filter-bar">
                    <select
                      className="pct-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_PCT_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="pct-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="pct-table-wrap">
                  <table className="pct-table">
                    <thead>
                      <tr>
                        <th>Code & Payer Rule</th>
                        <th>Severity</th>
                        <th>Expected</th>
                        <th>Actual</th>
                        <th>Status</th>
                        <th>Variance Probe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cases.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="pct-cell-code">
                              {c.case_code} · {c.payer_name}
                            </div>
                            <div className="pct-cell-title">{c.description}</div>
                            <div className="pct-cell-formula">{c.reimbursement_model}</div>
                          </td>
                          <td>
                            <span
                              className={`pct-sev ${
                                c.severity.startsWith('P0')
                                  ? 'pct-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'pct-sev-p1'
                                  : 'pct-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="pct-num">{fmtNum(c.expected_allowed_usd, 2)}</td>
                          <td className="pct-num">{fmtNum(c.actual_allowed_usd, 2)}</td>
                          <td>
                            <span
                              className={`pct-status ${
                                c.case_status === 'PASS' ? 'pct-status-passed' : 'pct-status-failed'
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
                            <div className="pct-probe-row">
                              <input
                                type="number"
                                step="0.01"
                                className="pct-input-sm"
                                placeholder={String(c.expected_allowed_usd)}
                                value={varianceInputs[c.id] ?? ''}
                                onChange={(e) =>
                                  setVarianceInputs((prev) => ({
                                    ...prev,
                                    [c.id]: e.target.value,
                                  }))
                                }
                              />
                              <button
                                type="button"
                                className="pct-btn-xs"
                                title="Inject test variance"
                                onClick={() => handleInjectVariance(c)}
                              >
                                <FlaskConical size={12} />
                                Test
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="pct-btn-xs pct-btn-reset"
                                  title="Restore expected allowed amount"
                                  onClick={() => handleResetCaseToExpected(c)}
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
                          <td colSpan={6} className="pct-empty-cell">
                            No payer contract test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pct-panel">
                <div className="pct-panel-header">
                  <div>
                    <h3>Contract Suite Coverage</h3>
                    <p className="pct-panel-desc">5 canonical reimbursement domains</p>
                  </div>
                </div>
                <div className="pct-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="pct-suite-card">
                      <div className="pct-suite-top">
                        <span className="pct-suite-code">{suite.suite_code}</span>
                        <span className="pct-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="pct-suite-name">{suite.suite_title}</div>
                      <div className="pct-suite-desc">{suite.contract_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="pct-panel">
              <div className="pct-panel-header">
                <div>
                  <h3>Contract Precedence & Rule Proofs</h3>
                  <p className="pct-panel-desc">
                    Deterministic proofs verifying J8 device-offset floors, stop-loss caps, and
                    effective-date precedence.
                  </p>
                </div>
              </div>
              <div className="pct-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="pct-proof-card">
                    <div className="pct-proof-top">
                      <span className="pct-cell-code">
                        {p.proof_code} · {p.payer_name}
                      </span>
                      <span
                        className={`pct-status ${
                          p.proof_status === 'VERIFIED' ? 'pct-status-passed' : 'pct-status-failed'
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
                    <h4 className="pct-proof-title">{p.rule_name}</h4>
                    <div className="pct-proof-eq">{p.precedence_expr}</div>
                    <div className="pct-proof-metrics">
                      <div>
                        <span>Expected</span>
                        <strong>{fmtUsd(p.expected_outcome)}</strong>
                      </div>
                      <div>
                        <span>Actual</span>
                        <strong>{fmtUsd(p.actual_outcome)}</strong>
                      </div>
                      <div>
                        <span>Drift</span>
                        <strong>{fmtUsd(p.drift_usd)}</strong>
                      </div>
                    </div>
                    <div className="pct-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="pct-split-layout">
              <div className="pct-panel">
                <div className="pct-panel-header">
                  <div>
                    <h3>Contract Rate Sandbox</h3>
                    <p className="pct-panel-desc">
                      Simulate payer contract adjudication rules with deterministic precision.
                    </p>
                  </div>
                  <select
                    className="pct-select"
                    value={sandboxModel}
                    onChange={(e) => setSandboxModel(e.target.value)}
                  >
                    <option value="MEDICARE_ASC_PCT">Medicare ASC % & MPPR</option>
                    <option value="IMPLANT_CARVEOUT">Commercial Implant Carve-Out</option>
                    <option value="CASE_RATE_OUTLIER">Bundled Case-Rate + Outlier</option>
                    <option value="DOS_EFFECTIVE_DATE">DOS Effective-Date Precedence</option>
                    <option value="UNDERPAYMENT_835">835 Remittance Underpayment</option>
                  </select>
                </div>

                <div className="pct-sandbox-form">
                  {sandboxModel === 'MEDICARE_ASC_PCT' && (
                    <>
                      <label>
                        Medicare ASC Rate ($)
                        <input
                          type="number"
                          value={sandboxInputs.medicare_asc_rate_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              medicare_asc_rate_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Contract % of Medicare
                        <input
                          type="number"
                          value={sandboxInputs.contract_pct_of_medicare}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              contract_pct_of_medicare: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        J8 Device Offset ($)
                        <input
                          type="number"
                          value={sandboxInputs.device_offset_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, device_offset_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label className="pct-checkbox-row">
                        <input
                          type="checkbox"
                          checked={sandboxInputs.is_primary}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, is_primary: e.target.checked }))
                          }
                        />
                        Primary Procedure
                      </label>
                      <label className="pct-checkbox-row">
                        <input
                          type="checkbox"
                          checked={sandboxInputs.mppr_applicable}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, mppr_applicable: e.target.checked }))
                          }
                        />
                        Apply 50% MPPR (when secondary)
                      </label>
                    </>
                  )}

                  {sandboxModel === 'IMPLANT_CARVEOUT' && (
                    <>
                      <label>
                        Base Procedure Allowed ($)
                        <input
                          type="number"
                          value={sandboxInputs.base_allowed_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, base_allowed_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Implant Invoice ($)
                        <input
                          type="number"
                          value={sandboxInputs.implant_invoice_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, implant_invoice_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Carve-Out Threshold ($)
                        <input
                          type="number"
                          value={sandboxInputs.carveout_threshold_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              carveout_threshold_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Carve-Out %
                        <input
                          type="number"
                          value={sandboxInputs.carveout_pct}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, carveout_pct: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Contract Stop-Loss Cap ($)
                        <input
                          type="number"
                          value={sandboxInputs.cap_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, cap_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'CASE_RATE_OUTLIER' && (
                    <>
                      <label>
                        Case-Rate Tier Allowed ($)
                        <input
                          type="number"
                          value={sandboxInputs.grouper_tier_rate_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              grouper_tier_rate_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Outlier Threshold ($)
                        <input
                          type="number"
                          value={sandboxInputs.outlier_threshold_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              outlier_threshold_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Total Billed Charges ($)
                        <input
                          type="number"
                          value={sandboxInputs.total_billed_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, total_billed_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Outlier Excess %
                        <input
                          type="number"
                          value={sandboxInputs.outlier_pct}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, outlier_pct: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'DOS_EFFECTIVE_DATE' && (
                    <label>
                      Date of Service (YYYY-MM-DD)
                      <input
                        type="date"
                        value={sandboxInputs.dos_iso}
                        onChange={(e) =>
                          setSandboxInputs((p) => ({ ...p, dos_iso: e.target.value }))
                        }
                      />
                    </label>
                  )}

                  {sandboxModel === 'UNDERPAYMENT_835' && (
                    <>
                      <label>
                        Contract Expected Allowed ($)
                        <input
                          type="number"
                          value={sandboxInputs.expected_allowed_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              expected_allowed_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        835 Payer Remitted ($)
                        <input
                          type="number"
                          value={sandboxInputs.payer_remitted_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, payer_remitted_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Patient Responsibility ($)
                        <input
                          type="number"
                          value={sandboxInputs.patient_resp_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, patient_resp_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="pct-panel">
                <div className="pct-panel-header">
                  <div>
                    <h3>Deterministic Output</h3>
                    <p className="pct-panel-desc">Auditable contract calculation result</p>
                  </div>
                </div>
                <pre className="pct-json-output">{JSON.stringify(sandboxResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="pct-split-layout">
              <div className="pct-panel">
                <div className="pct-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="pct-panel-desc">
                      Cryptographically sealed payer contract QA runs.
                    </p>
                  </div>
                </div>
                <div className="pct-table-wrap">
                  <table className="pct-table">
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
                            <div className="pct-cell-code">{r.run_code}</div>
                            <div className="pct-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed} passed
                          </td>
                          <td>
                            <span
                              className={`pct-status ${
                                r.gate_result === 'PASS' ? 'pct-status-passed' : 'pct-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="pct-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pct-panel">
                <div className="pct-panel-header">
                  <div>
                    <h3>Dual Managed Care QA & CFO Gate</h3>
                    <p className="pct-panel-desc">
                      FSM: PENDING → MANAGED_CARE_QA_VERIFIED → CFO_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="pct-signoff-box">
                    <div className="pct-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="pct-textarea"
                      rows={3}
                      placeholder="Enter required Managed Care QA / CFO audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="pct-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="pct-btn pct-btn-primary"
                          onClick={() => handleSignoffStage('MANAGED_CARE_QA_VERIFIED')}
                        >
                          Verify as Managed Care QA
                        </button>
                      )}
                      {currentSignoffStage === 'MANAGED_CARE_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="pct-btn pct-btn-primary"
                          onClick={() => handleSignoffStage('CFO_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as CFO
                        </button>
                      )}
                    </div>

                    <div className="pct-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="pct-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="pct-audit-note">{s.notes}</div>
                        </div>
                      ))}
                      {signoffs.length === 0 && (
                        <div className="pct-cell-formula">No sign-off transitions recorded yet.</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {showConfigModal && (
        <div className="pct-modal-backdrop">
          <div className="pct-modal">
            <h3>Payer Contract QA Tolerance Settings</h3>
            <form onSubmit={handleSaveConfig} className="pct-modal-form">
              <label>
                Penny Tolerance (USD)
                <input
                  type="number"
                  step="0.01"
                  value={configDraft.penny_tolerance_usd}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      penny_tolerance_usd: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label>
                Fee Schedule Rate % Tolerance
                <input
                  type="number"
                  step="0.01"
                  value={configDraft.rate_pct_tolerance}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      rate_pct_tolerance: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label className="pct-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_effective_date_window}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      enforce_effective_date_window: e.target.checked,
                    }))
                  }
                />
                Enforce DOS Effective-Date Window Selection
              </label>
              <label className="pct-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_carveout_precedence}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      enforce_carveout_precedence: e.target.checked,
                    }))
                  }
                />
                Enforce Carve-Out & Stop-Loss Precedence
              </label>
              <label className="pct-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.block_release_on_p0_variance}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      block_release_on_p0_variance: e.target.checked,
                    }))
                  }
                />
                Auto-Block Release on P0 Contract Variance
              </label>
              <div className="pct-modal-actions">
                <button
                  type="button"
                  className="pct-btn pct-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="pct-btn pct-btn-primary">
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

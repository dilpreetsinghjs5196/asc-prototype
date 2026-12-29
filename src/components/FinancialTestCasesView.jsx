import React, { useState, useEffect, useCallback } from 'react';
import {
  Scale,
  Play,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Calculator,
  FileSpreadsheet,
  RefreshCw,
  FlaskConical,
  Lock,
} from 'lucide-react';
import {
  NAPLES_FACILITY_ID,
  CANONICAL_SUITE_CODES,
  normalizeFacilityId,
  getFtcConfig,
  updateFtcConfig,
  getFtcTelemetry,
  getFtcSuites,
  getFtcCases,
  getFtcProofs,
  getFtcRuns,
  getFtcSignoffs,
  executeFinancialSuiteRun,
  injectFormulaVarianceTest,
  approveFinancialQaSignoff,
  verifyGrossToNetWaterfall,
  verifyCaseContributionAndNoi,
  verifyMpprAndDeviceOffset,
  verifyBreakEvenCvp,
  verifyArAgingConservation,
} from '../services/financialTestCasesService';
import './FinancialTestCasesView.css';

const SUBTABS = [
  { id: 'suites', label: 'Test Suites & Cases', icon: FileSpreadsheet },
  { id: 'proofs', label: 'Conserved Accounting Proofs', icon: Scale },
  { id: 'sandbox', label: 'Formula Sandbox Calculator', icon: Calculator },
  { id: 'signoffs', label: 'Runs & CFO Sign-Off', icon: ShieldCheck },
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

export default function FinancialTestCasesView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = { name: 'Facility Administrator', email: 'cfo@naplessurgery.com', role: 'CFO' },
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
    pct_tolerance_bps: 0.01,
    overhead_rate_per_or_hour_usd: 450,
    require_zero_unbalanced_ledger: true,
    block_release_on_p0_variance: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [sandboxFormula, setSandboxFormula] = useState('GROSS_TO_NET');
  const [sandboxInputs, setSandboxInputs] = useState({
    gross_charges_usd: 145000,
    contractual_allowances_usd: 92400,
    charity_writeoffs_usd: 3200,
    bad_debt_usd: 1400,
    net_reimbursement_usd: 6850,
    implant_cost_usd: 1420,
    supply_cost_usd: 410,
    labor_cost_usd: 525,
    or_minutes: 84,
    overhead_rate_per_or_hour_usd: 450,
    fixed_costs_usd: 120000,
    avg_net_revenue_per_case: 4200,
    avg_variable_cost_per_case: 1800,
    target_profit_usd: 48000,
    total_ar_usd: 274000,
    trailing_90d_net_rev: 770625,
    b0_30: 142000,
    b31_60: 68500,
    b61_90: 31200,
    b91_120: 18400,
    b121_180: 9100,
    b180_plus: 4800,
    mppr_primary_allowed: 11200,
    mppr_secondary_allowed: 3000,
    mppr_device_offset: 1200,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getFtcConfig(resolvedFacilityId),
        getFtcTelemetry(resolvedFacilityId),
        getFtcSuites(resolvedFacilityId),
        getFtcCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getFtcProofs(resolvedFacilityId),
        getFtcRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          penny_tolerance_usd: cfg.penny_tolerance_usd,
          pct_tolerance_bps: cfg.pct_tolerance_bps,
          overhead_rate_per_or_hour_usd: cfg.overhead_rate_per_or_hour_usd,
          require_zero_unbalanced_ledger: Boolean(cfg.require_zero_unbalanced_ledger),
          block_release_on_p0_variance: Boolean(cfg.block_release_on_p0_variance),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getFtcSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load financial test cases.' });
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
      const run = await executeFinancialSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'finance_qa@naplessurgery.com',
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
        : Number(caseItem.expected_value) + 25.5;
    try {
      const res = await injectFormulaVarianceTest(resolvedFacilityId, caseItem.id, numericVal);
      setBanner({
        type: res.case_status === 'PASS' ? 'success' : 'warning',
        text: `${caseItem.case_code}: Actual ${fmtNum(res.actual_value)} vs Expected ${fmtNum(
          res.expected_value
        )} → ${res.case_status} (Δ ${fmtNum(res.variance_usd, 2)})`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleResetCaseToExpected = async (caseItem) => {
    try {
      await injectFormulaVarianceTest(
        resolvedFacilityId,
        caseItem.id,
        Number(caseItem.expected_value)
      );
      setBanner({
        type: 'success',
        text: `${caseItem.case_code} restored to deterministic expected value (${fmtNum(
          caseItem.expected_value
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
      await updateFtcConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'Financial QA tolerances and overhead configuration updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approveFinancialQaSignoff(resolvedFacilityId, runs[0].id, targetStage, {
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
    if (sandboxFormula === 'GROSS_TO_NET') {
      return verifyGrossToNetWaterfall({
        gross_charges_usd: Number(s.gross_charges_usd),
        contractual_allowances_usd: Number(s.contractual_allowances_usd),
        charity_writeoffs_usd: Number(s.charity_writeoffs_usd),
        bad_debt_usd: Number(s.bad_debt_usd),
      });
    }
    if (sandboxFormula === 'CASE_CONTRIBUTION') {
      return verifyCaseContributionAndNoi({
        net_reimbursement_usd: Number(s.net_reimbursement_usd),
        implant_cost_usd: Number(s.implant_cost_usd),
        supply_cost_usd: Number(s.supply_cost_usd),
        labor_cost_usd: Number(s.labor_cost_usd),
        or_minutes: Number(s.or_minutes),
        overhead_rate_per_or_hour_usd: Number(s.overhead_rate_per_or_hour_usd),
      });
    }
    if (sandboxFormula === 'MPPR_OFFSET') {
      return verifyMpprAndDeviceOffset(
        [
          {
            cpt_code: '27447',
            allowed_usd: Number(s.mppr_primary_allowed),
            units: 1,
          },
          {
            cpt_code: '29881',
            allowed_usd: Number(s.mppr_secondary_allowed),
            units: 1,
            payment_indicator: 'J8',
            is_device_intensive: true,
            device_offset_usd: Number(s.mppr_device_offset),
          },
        ],
        true
      );
    }
    if (sandboxFormula === 'BREAKEVEN_CVP') {
      return verifyBreakEvenCvp({
        fixed_costs_usd: Number(s.fixed_costs_usd),
        avg_net_revenue_per_case: Number(s.avg_net_revenue_per_case),
        avg_variable_cost_per_case: Number(s.avg_variable_cost_per_case),
        target_profit_usd: Number(s.target_profit_usd),
      });
    }
    return verifyArAgingConservation({
      buckets: {
        b0_30: Number(s.b0_30),
        b31_60: Number(s.b31_60),
        b61_90: Number(s.b61_90),
        b91_120: Number(s.b91_120),
        b121_180: Number(s.b121_180),
        b180_plus: Number(s.b180_plus),
      },
      total_ar_usd: Number(s.total_ar_usd),
      trailing_90d_net_rev: Number(s.trailing_90d_net_rev),
    });
  };

  const sandboxResult = computeSandboxOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="ftc-container">
      {/* Header */}
      <div className="ftc-header">
        <div className="ftc-header-left">
          <div className="ftc-title-row">
            <Scale size={22} className="ftc-title-icon" />
            <h2 className="ftc-title">Financial Test Cases & Formula QA (I2)</h2>
            <span className="ftc-badge-phase">Phase 18 · Deterministic Economics</span>
          </div>
          <p className="ftc-subtitle">
            Deterministic verification of Gross-to-Net waterfalls, Case NOI, MPPR/device offsets,
            CVP break-even, and 6-bucket A/R conservation proofs.
          </p>
        </div>

        <div className="ftc-header-actions">
          <button
            type="button"
            className="ftc-btn ftc-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            Tolerances ({config ? fmtUsd(config.penny_tolerance_usd) : '$0.01'})
          </button>
          <button
            type="button"
            className="ftc-btn ftc-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="ftc-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Suite...' : 'Run Financial QA Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`ftc-banner ftc-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="ftc-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="ftc-kpi-grid">
        <div className="ftc-kpi-card">
          <div className="ftc-kpi-label">FORMULA PASS RATE</div>
          <div className="ftc-kpi-value">{passRate}%</div>
          <div className="ftc-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} assertions passed
          </div>
        </div>
        <div className="ftc-kpi-card">
          <div className="ftc-kpi-label">OPEN VARIANCES</div>
          <div className="ftc-kpi-value">
            {telemetry?.cases_failed ?? 0}
            <span className="ftc-kpi-unit"> failed</span>
          </div>
          <div className="ftc-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} ·{' '}
            {config?.block_release_on_p0_variance ? 'Release Gate Active' : 'Advisory'}
          </div>
        </div>
        <div className="ftc-kpi-card">
          <div className="ftc-kpi-label">CONSERVED PROOFS</div>
          <div className="ftc-kpi-value">
            {telemetry?.proofs_balanced ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="ftc-kpi-meta">Zero-variance ledger conservation</div>
        </div>
        <div className="ftc-kpi-card">
          <div className="ftc-kpi-label">CFO RELEASE SIGN-OFF</div>
          <div className="ftc-kpi-value ftc-kpi-status">{currentSignoffStage}</div>
          <div className="ftc-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      {/* Subtabs */}
      <div className="ftc-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`ftc-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Subtab Content */}
      {loading ? (
        <div className="ftc-loading">Loading financial test suites and deterministic proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="ftc-split-layout">
              <div className="ftc-panel">
                <div className="ftc-panel-header">
                  <div>
                    <h3>Financial Formula Test Cases</h3>
                    <p className="ftc-panel-desc">
                      Filter by suite or inject simulated variance to test P0/P1 release gates.
                    </p>
                  </div>
                  <div className="ftc-filter-bar">
                    <select
                      className="ftc-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_SUITE_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="ftc-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="ftc-table-wrap">
                  <table className="ftc-table">
                    <thead>
                      <tr>
                        <th>Code & Formula</th>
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
                            <div className="ftc-cell-code">{c.case_code}</div>
                            <div className="ftc-cell-title">{c.description}</div>
                            <div className="ftc-cell-formula">{c.formula_domain}</div>
                          </td>
                          <td>
                            <span
                              className={`ftc-sev ${
                                c.severity.startsWith('P0')
                                  ? 'ftc-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'ftc-sev-p1'
                                  : 'ftc-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="ftc-num">{fmtNum(c.expected_value, 2)}</td>
                          <td className="ftc-num">{fmtNum(c.actual_value, 2)}</td>
                          <td>
                            <span
                              className={`ftc-status ${
                                c.case_status === 'PASS' ? 'ftc-status-passed' : 'ftc-status-failed'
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
                            <div className="ftc-probe-row">
                              <input
                                type="number"
                                step="0.01"
                                className="ftc-input-sm"
                                placeholder={String(c.expected_value)}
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
                                className="ftc-btn-xs"
                                title="Inject test variance"
                                onClick={() => handleInjectVariance(c)}
                              >
                                <FlaskConical size={12} />
                                Test
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="ftc-btn-xs ftc-btn-reset"
                                  title="Restore expected value"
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
                          <td colSpan={6} className="ftc-empty-cell">
                            No financial test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="ftc-panel">
                <div className="ftc-panel-header">
                  <div>
                    <h3>Suite Coverage</h3>
                    <p className="ftc-panel-desc">6 canonical domains for ASC economics</p>
                  </div>
                </div>
                <div className="ftc-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="ftc-suite-card">
                      <div className="ftc-suite-top">
                        <span className="ftc-suite-code">{suite.suite_code}</span>
                        <span className="ftc-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="ftc-suite-name">{suite.suite_title}</div>
                      <div className="ftc-suite-desc">{suite.formula_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="ftc-panel">
              <div className="ftc-panel-header">
                <div>
                  <h3>Conserved Accounting Proofs</h3>
                  <p className="ftc-panel-desc">
                    Double-entry conservation equations verifying zero rounding drift or leaked
                    adjustments.
                  </p>
                </div>
              </div>
              <div className="ftc-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="ftc-proof-card">
                    <div className="ftc-proof-top">
                      <span className="ftc-cell-code">{p.proof_code}</span>
                      <span
                        className={`ftc-status ${
                          p.proof_status === 'BALANCED' ? 'ftc-status-passed' : 'ftc-status-failed'
                        }`}
                      >
                        {p.proof_status === 'BALANCED' ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <AlertTriangle size={13} />
                        )}
                        {p.proof_status}
                      </span>
                    </div>
                    <h4 className="ftc-proof-title">{p.identity_name}</h4>
                    <div className="ftc-proof-eq">
                      {p.lhs_formula} = {p.rhs_formula}
                    </div>
                    <div className="ftc-proof-metrics">
                      <div>
                        <span>Left-Hand Total</span>
                        <strong>{fmtUsd(p.lhs_value)}</strong>
                      </div>
                      <div>
                        <span>Right-Hand Total</span>
                        <strong>{fmtUsd(p.rhs_value)}</strong>
                      </div>
                      <div>
                        <span>Imbalance</span>
                        <strong>{fmtUsd(p.imbalance_usd)}</strong>
                      </div>
                    </div>
                    <div className="ftc-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="ftc-split-layout">
              <div className="ftc-panel">
                <div className="ftc-panel-header">
                  <div>
                    <h3>Deterministic Formula Sandbox</h3>
                    <p className="ftc-panel-desc">
                      Evaluate live ASC formulas with exact service-layer arithmetic.
                    </p>
                  </div>
                  <select
                    className="ftc-select"
                    value={sandboxFormula}
                    onChange={(e) => setSandboxFormula(e.target.value)}
                  >
                    <option value="GROSS_TO_NET">Gross-to-Net Revenue Waterfall</option>
                    <option value="CASE_CONTRIBUTION">Case Contribution & NOI</option>
                    <option value="MPPR_OFFSET">MPPR 50% & J8 Device Offset</option>
                    <option value="BREAKEVEN_CVP">Break-Even & Target NOI (CVP)</option>
                    <option value="AR_AGING">6-Bucket A/R Aging Conservation & DSO</option>
                  </select>
                </div>

                <div className="ftc-sandbox-form">
                  {sandboxFormula === 'GROSS_TO_NET' && (
                    <>
                      <label>
                        Gross Charges ($)
                        <input
                          type="number"
                          value={sandboxInputs.gross_charges_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, gross_charges_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Contractual Allowances ($)
                        <input
                          type="number"
                          value={sandboxInputs.contractual_allowances_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              contractual_allowances_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Charity Write-Offs ($)
                        <input
                          type="number"
                          value={sandboxInputs.charity_writeoffs_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              charity_writeoffs_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Bad Debt ($)
                        <input
                          type="number"
                          value={sandboxInputs.bad_debt_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, bad_debt_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxFormula === 'CASE_CONTRIBUTION' && (
                    <>
                      <label>
                        Net Reimbursement ($)
                        <input
                          type="number"
                          value={sandboxInputs.net_reimbursement_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              net_reimbursement_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Implant Cost ($)
                        <input
                          type="number"
                          value={sandboxInputs.implant_cost_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, implant_cost_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Supply Cost ($)
                        <input
                          type="number"
                          value={sandboxInputs.supply_cost_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, supply_cost_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Labor Cost ($)
                        <input
                          type="number"
                          value={sandboxInputs.labor_cost_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, labor_cost_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        OR Minutes
                        <input
                          type="number"
                          value={sandboxInputs.or_minutes}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, or_minutes: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Overhead Rate ($/hr)
                        <input
                          type="number"
                          value={sandboxInputs.overhead_rate_per_or_hour_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              overhead_rate_per_or_hour_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxFormula === 'MPPR_OFFSET' && (
                    <>
                      <label>
                        Primary CPT Allowed ($)
                        <input
                          type="number"
                          value={sandboxInputs.mppr_primary_allowed}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              mppr_primary_allowed: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Secondary CPT Allowed ($)
                        <input
                          type="number"
                          value={sandboxInputs.mppr_secondary_allowed}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              mppr_secondary_allowed: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        J8 Device-Intensive Offset ($)
                        <input
                          type="number"
                          value={sandboxInputs.mppr_device_offset}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, mppr_device_offset: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxFormula === 'BREAKEVEN_CVP' && (
                    <>
                      <label>
                        Monthly Fixed Costs ($)
                        <input
                          type="number"
                          value={sandboxInputs.fixed_costs_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, fixed_costs_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Avg Net Revenue / Case ($)
                        <input
                          type="number"
                          value={sandboxInputs.avg_net_revenue_per_case}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              avg_net_revenue_per_case: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Avg Variable Cost / Case ($)
                        <input
                          type="number"
                          value={sandboxInputs.avg_variable_cost_per_case}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              avg_variable_cost_per_case: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Target Profit ($)
                        <input
                          type="number"
                          value={sandboxInputs.target_profit_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, target_profit_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxFormula === 'AR_AGING' && (
                    <>
                      <label>
                        Total A/R Ledger ($)
                        <input
                          type="number"
                          value={sandboxInputs.total_ar_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, total_ar_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Trailing 90-Day Net Rev ($)
                        <input
                          type="number"
                          value={sandboxInputs.trailing_90d_net_rev}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              trailing_90d_net_rev: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        0–30 Days ($)
                        <input
                          type="number"
                          value={sandboxInputs.b0_30}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, b0_30: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        31–60 Days ($)
                        <input
                          type="number"
                          value={sandboxInputs.b31_60}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, b31_60: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        61–90 Days ($)
                        <input
                          type="number"
                          value={sandboxInputs.b61_90}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, b61_90: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        91–120 Days ($)
                        <input
                          type="number"
                          value={sandboxInputs.b91_120}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, b91_120: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        121–180 Days ($)
                        <input
                          type="number"
                          value={sandboxInputs.b121_180}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, b121_180: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        180+ Days ($)
                        <input
                          type="number"
                          value={sandboxInputs.b180_plus}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, b180_plus: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="ftc-panel">
                <div className="ftc-panel-header">
                  <div>
                    <h3>Deterministic Output</h3>
                    <p className="ftc-panel-desc">Auditable JSON calculation result</p>
                  </div>
                </div>
                <pre className="ftc-json-output">{JSON.stringify(sandboxResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="ftc-split-layout">
              <div className="ftc-panel">
                <div className="ftc-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="ftc-panel-desc">
                      Cryptographically sealed test runs and release gate status.
                    </p>
                  </div>
                </div>
                <div className="ftc-table-wrap">
                  <table className="ftc-table">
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
                            <div className="ftc-cell-code">{r.run_code}</div>
                            <div className="ftc-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed} passed
                          </td>
                          <td>
                            <span
                              className={`ftc-status ${
                                r.gate_result === 'PASS' ? 'ftc-status-passed' : 'ftc-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="ftc-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="ftc-panel">
                <div className="ftc-panel-header">
                  <div>
                    <h3>Dual Finance QA & CFO Release Gate</h3>
                    <p className="ftc-panel-desc">
                      FSM: PENDING → FINANCE_QA_VERIFIED → CFO_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="ftc-signoff-box">
                    <div className="ftc-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="ftc-textarea"
                      rows={3}
                      placeholder="Enter required Finance QA / CFO audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="ftc-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="ftc-btn ftc-btn-primary"
                          onClick={() => handleSignoffStage('FINANCE_QA_VERIFIED')}
                        >
                          Verify as Finance QA
                        </button>
                      )}
                      {currentSignoffStage === 'FINANCE_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="ftc-btn ftc-btn-primary"
                          onClick={() => handleSignoffStage('CFO_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as CFO
                        </button>
                      )}
                    </div>

                    <div className="ftc-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="ftc-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="ftc-audit-note">{s.notes}</div>
                        </div>
                      ))}
                      {signoffs.length === 0 && (
                        <div className="ftc-cell-formula">No sign-off transitions recorded yet.</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Config Modal */}
      {showConfigModal && (
        <div className="ftc-modal-backdrop">
          <div className="ftc-modal">
            <h3>Financial QA Tolerance Settings</h3>
            <form onSubmit={handleSaveConfig} className="ftc-modal-form">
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
                Overhead Rate per OR Hour (USD)
                <input
                  type="number"
                  step="0.01"
                  value={configDraft.overhead_rate_per_or_hour_usd}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      overhead_rate_per_or_hour_usd: Number(e.target.value),
                    }))
                  }
                />
              </label>
              <label className="ftc-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.require_zero_unbalanced_ledger}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      require_zero_unbalanced_ledger: e.target.checked,
                    }))
                  }
                />
                Require Zero Unbalanced Ledger Proofs
              </label>
              <label className="ftc-checkbox-row">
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
                Auto-Block Release on P0 Financial Variance
              </label>
              <div className="ftc-modal-actions">
                <button
                  type="button"
                  className="ftc-btn ftc-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ftc-btn ftc-btn-primary">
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

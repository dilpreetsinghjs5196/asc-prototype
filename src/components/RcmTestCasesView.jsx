import React, { useState, useEffect, useCallback } from 'react';
import {
  Receipt,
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
  CANONICAL_RCM_SUITES,
  normalizeFacilityId,
  getRcmConfig,
  updateRcmConfig,
  getRcmTelemetry,
  getRcmSuites,
  getRcmCases,
  getRcmProofs,
  getRcmRuns,
  getRcmSignoffs,
  executeRcmSuiteRun,
  injectRcmVarianceProbe,
  approveRcmSignoff,
  evaluateClaimScrubAnd837,
  evaluateEra835CarcBalance,
  evaluateCashPostingAndSuspense,
  evaluateDenialAndAppealRecovery,
  evaluateArRollForward,
} from '../services/rcmTestCasesService';
import './RcmTestCasesView.css';

const SUBTABS = [
  { id: 'suites', label: 'RCM Suites & Cases', icon: Receipt },
  { id: 'proofs', label: 'RCM Ledger Proofs', icon: Scale },
  { id: 'sandbox', label: 'RCM Adjudication Sandbox', icon: Calculator },
  { id: 'signoffs', label: 'Runs & Rev Cycle Sign-Off', icon: ShieldCheck },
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

export default function RcmTestCasesView({
  facilityId = NAPLES_FACILITY_ID,
  currentUser = {
    name: 'RCM QA Lead',
    email: 'rcm_qa@naplessurgery.com',
    role: 'RCM QA Lead',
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
    require_835_carc_balance: true,
    enforce_timely_filing_guard: true,
    block_release_on_p0_failure: true,
  });

  const [signoffNotes, setSignoffNotes] = useState('');

  const [sandboxModel, setSandboxModel] = useState('ERA_835_BALANCE');
  const [sandboxInputs, setSandboxInputs] = useState({
    billed_usd: 12450,
    line_items_sum_usd: 12450,
    has_npi: true,
    has_icd10: true,
    timely_filing_days: 14,
    payer_limit_days: 90,
    paid_usd: 4950,
    contractual_adj_usd: 6800,
    patient_resp_usd: 700,
    denial_adj_usd: 0,
    batch_deposit_usd: 15000,
    posted_claims_usd: 14250,
    refund_usd: 500,
    suspense_usd: 1250,
    denied_usd: 4600,
    appeal_submitted_days: 22,
    appeal_limit_days: 60,
    recovered_usd: 4140,
    beginning_ar_usd: 260000,
    new_charges_usd: 410000,
    cash_collections_usd: 165000,
    adjustments_usd: 231000,
    ending_ar_reported_usd: 274000,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tel, sts, css, prfs, rns] = await Promise.all([
        getRcmConfig(resolvedFacilityId),
        getRcmTelemetry(resolvedFacilityId),
        getRcmSuites(resolvedFacilityId),
        getRcmCases(resolvedFacilityId, {
          suite_code: selectedSuiteCode,
          case_status: selectedStatus,
        }),
        getRcmProofs(resolvedFacilityId),
        getRcmRuns(resolvedFacilityId),
      ]);
      setConfig(cfg);
      if (cfg) {
        setConfigDraft({
          penny_tolerance_usd: cfg.penny_tolerance_usd,
          require_835_carc_balance: Boolean(cfg.require_835_carc_balance),
          enforce_timely_filing_guard: Boolean(cfg.enforce_timely_filing_guard),
          block_release_on_p0_failure: Boolean(cfg.block_release_on_p0_failure),
        });
      }
      setTelemetry(tel);
      setSuites(sts);
      setCases(css);
      setProofs(prfs);
      setRuns(rns);
      if (rns.length > 0) {
        const sgn = await getRcmSignoffs(resolvedFacilityId, rns[0].id);
        setSignoffs(sgn);
      } else {
        setSignoffs([]);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load RCM test cases.' });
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
      const run = await executeRcmSuiteRun(resolvedFacilityId, {
        executed_by: currentUser?.email || 'rcm_qa@naplessurgery.com',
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
        : Number(caseItem.expected_amount_usd) + 125.0;
    try {
      const res = await injectRcmVarianceProbe(resolvedFacilityId, caseItem.id, numericVal);
      setBanner({
        type: res.case_status === 'PASS' ? 'success' : 'warning',
        text: `${caseItem.case_code}: Actual ${fmtUsd(res.actual_amount_usd)} vs Expected ${fmtUsd(
          res.expected_amount_usd
        )} → ${res.case_status} (Δ ${fmtUsd(res.variance_usd)})`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleResetCase = async (caseItem) => {
    try {
      await injectRcmVarianceProbe(
        resolvedFacilityId,
        caseItem.id,
        Number(caseItem.expected_amount_usd)
      );
      setBanner({
        type: 'success',
        text: `${caseItem.case_code} restored to expected balance (${fmtUsd(
          caseItem.expected_amount_usd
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
      await updateRcmConfig(resolvedFacilityId, configDraft);
      setShowConfigModal(false);
      setBanner({
        type: 'success',
        text: 'RCM QA tolerances and CARC balancing controls updated.',
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSignoffStage = async (targetStage) => {
    if (!runs[0]) return;
    try {
      await approveRcmSignoff(resolvedFacilityId, runs[0].id, targetStage, {
        actor_email: currentUser?.email || 'rev_cycle_vp@naplessurgery.com',
        actor_role: currentUser?.role || 'VP Revenue Cycle',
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
    if (sandboxModel === 'CLAIM_837_SCRUB') {
      return evaluateClaimScrubAnd837({
        billed_usd: Number(s.billed_usd),
        line_items_sum_usd: Number(s.line_items_sum_usd),
        has_npi: Boolean(s.has_npi),
        has_icd10: Boolean(s.has_icd10),
        timely_filing_days: Number(s.timely_filing_days),
        payer_limit_days: Number(s.payer_limit_days),
      });
    }
    if (sandboxModel === 'ERA_835_BALANCE') {
      return evaluateEra835CarcBalance({
        billed_usd: Number(s.billed_usd),
        paid_usd: Number(s.paid_usd),
        contractual_adj_usd: Number(s.contractual_adj_usd),
        patient_resp_usd: Number(s.patient_resp_usd),
        denial_adj_usd: Number(s.denial_adj_usd),
        penny_tolerance_usd: config?.penny_tolerance_usd ?? 0.01,
      });
    }
    if (sandboxModel === 'CASH_POSTING') {
      return evaluateCashPostingAndSuspense({
        batch_deposit_usd: Number(s.batch_deposit_usd),
        posted_claims_usd: Number(s.posted_claims_usd),
        refund_usd: Number(s.refund_usd),
        suspense_usd: Number(s.suspense_usd),
      });
    }
    if (sandboxModel === 'DENIAL_APPEAL') {
      return evaluateDenialAndAppealRecovery({
        denied_usd: Number(s.denied_usd),
        appeal_submitted_days: Number(s.appeal_submitted_days),
        appeal_limit_days: Number(s.appeal_limit_days),
        recovered_usd: Number(s.recovered_usd),
      });
    }
    return evaluateArRollForward({
      beginning_ar_usd: Number(s.beginning_ar_usd),
      new_charges_usd: Number(s.new_charges_usd),
      cash_collections_usd: Number(s.cash_collections_usd),
      adjustments_usd: Number(s.adjustments_usd),
      ending_ar_reported_usd: Number(s.ending_ar_reported_usd),
    });
  };

  const sandboxResult = computeSandboxOutput();
  const latestRun = runs[0] || null;
  const currentSignoffStage = signoffs.length > 0 ? signoffs[0].approval_stage : 'PENDING';
  const passRate = telemetry?.cases_total
    ? Math.round((telemetry.cases_passing / telemetry.cases_total) * 1000) / 10
    : 100;

  return (
    <div className="rcm-container">
      <div className="rcm-header">
        <div className="rcm-header-left">
          <div className="rcm-title-row">
            <Receipt size={22} className="rcm-title-icon" />
            <h2 className="rcm-title">RCM Test Cases & Ledger QA (I5)</h2>
            <span className="rcm-badge-phase">Phase 18 · Revenue Cycle Verification</span>
          </div>
          <p className="rcm-subtitle">
            Deterministic verification of 837 claim scrubbing, 835 ERA/CARC balancing, cash posting
            & suspense conservation, denial/appeal recovery, and AR roll-forward proofs.
          </p>
        </div>

        <div className="rcm-header-actions">
          <button
            type="button"
            className="rcm-btn rcm-btn-secondary"
            onClick={() => setShowConfigModal(true)}
          >
            <Sliders size={15} />
            Tolerances ({config ? fmtUsd(config.penny_tolerance_usd) : '$0.01'})
          </button>
          <button
            type="button"
            className="rcm-btn rcm-btn-primary"
            onClick={handleRunAllSuites}
            disabled={runningSuite}
          >
            {runningSuite ? <RefreshCw size={15} className="rcm-spin" /> : <Play size={15} />}
            {runningSuite ? 'Running Suite...' : 'Run RCM QA Suite'}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`rcm-banner rcm-banner-${banner.type}`}>
          <span>{banner.text}</span>
          <button type="button" className="rcm-banner-close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}

      <div className="rcm-kpi-grid">
        <div className="rcm-kpi-card">
          <div className="rcm-kpi-label">RCM PASS RATE</div>
          <div className="rcm-kpi-value">{passRate}%</div>
          <div className="rcm-kpi-meta">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 0} assertions passed
          </div>
        </div>
        <div className="rcm-kpi-card">
          <div className="rcm-kpi-label">OPEN RCM VARIANCES</div>
          <div className="rcm-kpi-value">
            {telemetry?.cases_failed ?? 0}
            <span className="rcm-kpi-unit"> failed</span>
          </div>
          <div className="rcm-kpi-meta">
            Gate: {telemetry?.gate_result || 'PASS'} ·{' '}
            {config?.block_release_on_p0_failure ? 'Release Gate Active' : 'Advisory'}
          </div>
        </div>
        <div className="rcm-kpi-card">
          <div className="rcm-kpi-label">LEDGER PROOFS</div>
          <div className="rcm-kpi-value">
            {telemetry?.proofs_balanced ?? 0} / {telemetry?.proofs_total ?? 0}
          </div>
          <div className="rcm-kpi-meta">835, Cash & AR Roll-Forward</div>
        </div>
        <div className="rcm-kpi-card">
          <div className="rcm-kpi-label">REV CYCLE SIGN-OFF</div>
          <div className="rcm-kpi-value rcm-kpi-status">{currentSignoffStage}</div>
          <div className="rcm-kpi-meta">
            Latest run: {latestRun?.run_code || 'Pending execution'}
          </div>
        </div>
      </div>

      <div className="rcm-subtabs">
        {SUBTABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`rcm-subtab ${activeSubtab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveSubtab(tab.id)}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rcm-loading">Loading RCM test suites and ledger proofs...</div>
      ) : (
        <>
          {activeSubtab === 'suites' && (
            <div className="rcm-split-layout">
              <div className="rcm-panel">
                <div className="rcm-panel-header">
                  <div>
                    <h3>RCM Test Cases</h3>
                    <p className="rcm-panel-desc">
                      Filter by RCM domain or inject variance to test P0/P1 release blocks.
                    </p>
                  </div>
                  <div className="rcm-filter-bar">
                    <select
                      className="rcm-select"
                      value={selectedSuiteCode}
                      onChange={(e) => setSelectedSuiteCode(e.target.value)}
                    >
                      <option value="ALL">All Suites ({suites.length})</option>
                      {CANONICAL_RCM_SUITES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <select
                      className="rcm-select"
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PASS">PASS</option>
                      <option value="FAIL">FAIL</option>
                    </select>
                  </div>
                </div>

                <div className="rcm-table-wrap">
                  <table className="rcm-table">
                    <thead>
                      <tr>
                        <th>Code & Rule</th>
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
                            <div className="rcm-cell-code">
                              {c.case_code} · {c.rcm_stage}
                            </div>
                            <div className="rcm-cell-title">{c.description}</div>
                            <div className="rcm-cell-formula">{c.carc_or_rule}</div>
                          </td>
                          <td>
                            <span
                              className={`rcm-sev ${
                                c.severity.startsWith('P0')
                                  ? 'rcm-sev-p0'
                                  : c.severity.startsWith('P1')
                                  ? 'rcm-sev-p1'
                                  : 'rcm-sev-p2'
                              }`}
                            >
                              {c.severity}
                            </span>
                          </td>
                          <td className="rcm-num">{fmtNum(c.expected_amount_usd, 2)}</td>
                          <td className="rcm-num">{fmtNum(c.actual_amount_usd, 2)}</td>
                          <td>
                            <span
                              className={`rcm-status ${
                                c.case_status === 'PASS' ? 'rcm-status-passed' : 'rcm-status-failed'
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
                            <div className="rcm-probe-row">
                              <input
                                type="number"
                                step="0.01"
                                className="rcm-input-sm"
                                placeholder={String(c.expected_amount_usd)}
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
                                className="rcm-btn-xs"
                                onClick={() => handleInjectVariance(c)}
                              >
                                <FlaskConical size={12} />
                                Test
                              </button>
                              {c.case_status === 'FAIL' && (
                                <button
                                  type="button"
                                  className="rcm-btn-xs rcm-btn-reset"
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
                          <td colSpan={6} className="rcm-empty-cell">
                            No RCM test cases match the active filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rcm-panel">
                <div className="rcm-panel-header">
                  <div>
                    <h3>RCM Suite Coverage</h3>
                    <p className="rcm-panel-desc">5 canonical revenue cycle domains</p>
                  </div>
                </div>
                <div className="rcm-suite-list">
                  {suites.map((suite) => (
                    <div key={suite.id} className="rcm-suite-card">
                      <div className="rcm-suite-top">
                        <span className="rcm-suite-code">{suite.suite_code}</span>
                        <span className="rcm-suite-domain">
                          {suite.passed_cases}/{suite.total_cases} · {suite.gate_status}
                        </span>
                      </div>
                      <div className="rcm-suite-name">{suite.suite_title}</div>
                      <div className="rcm-suite-desc">{suite.rcm_domain}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSubtab === 'proofs' && (
            <div className="rcm-panel">
              <div className="rcm-panel-header">
                <div>
                  <h3>RCM Ledger Conservation Proofs</h3>
                  <p className="rcm-panel-desc">
                    Zero-drift equations across 835 CARC adjudication, lockbox cash batches, and
                    AR roll-forward ledgers.
                  </p>
                </div>
              </div>
              <div className="rcm-proof-grid">
                {proofs.map((p) => (
                  <div key={p.id} className="rcm-proof-card">
                    <div className="rcm-proof-top">
                      <span className="rcm-cell-code">
                        {p.proof_code} · {p.rcm_stage}
                      </span>
                      <span
                        className={`rcm-status ${
                          p.proof_status === 'BALANCED' ? 'rcm-status-passed' : 'rcm-status-failed'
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
                    <h4 className="rcm-proof-title">{p.proof_name}</h4>
                    <div className="rcm-proof-eq">{p.equation_expr}</div>
                    <div className="rcm-proof-metrics">
                      <div>
                        <span>Expected</span>
                        <strong>{fmtUsd(p.expected_balance_usd)}</strong>
                      </div>
                      <div>
                        <span>Actual</span>
                        <strong>{fmtUsd(p.actual_balance_usd)}</strong>
                      </div>
                      <div>
                        <span>Drift</span>
                        <strong>{fmtUsd(p.drift_usd)}</strong>
                      </div>
                    </div>
                    <div className="rcm-proof-seal">Seal: {p.sha256_proof_seal}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubtab === 'sandbox' && (
            <div className="rcm-split-layout">
              <div className="rcm-panel">
                <div className="rcm-panel-header">
                  <div>
                    <h3>RCM Adjudication Sandbox</h3>
                    <p className="rcm-panel-desc">
                      Evaluate 837 scrubbing, 835 CARC balance, cash posting, appeals, and AR
                      roll-forward.
                    </p>
                  </div>
                  <select
                    className="rcm-select"
                    value={sandboxModel}
                    onChange={(e) => setSandboxModel(e.target.value)}
                  >
                    <option value="ERA_835_BALANCE">835 ERA & CARC Balance</option>
                    <option value="CLAIM_837_SCRUB">837 Claim Scrubbing</option>
                    <option value="CASH_POSTING">Cash Posting & Suspense</option>
                    <option value="DENIAL_APPEAL">Denial & Appeal Recovery</option>
                    <option value="AR_ROLL_FORWARD">AR Roll-Forward Conservation</option>
                  </select>
                </div>

                <div className="rcm-sandbox-form">
                  {sandboxModel === 'CLAIM_837_SCRUB' && (
                    <>
                      <label>
                        Total Billed ($)
                        <input
                          type="number"
                          value={sandboxInputs.billed_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, billed_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Line Items Sum ($)
                        <input
                          type="number"
                          value={sandboxInputs.line_items_sum_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              line_items_sum_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Days Since DOS
                        <input
                          type="number"
                          value={sandboxInputs.timely_filing_days}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              timely_filing_days: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Payer Timely Limit (Days)
                        <input
                          type="number"
                          value={sandboxInputs.payer_limit_days}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, payer_limit_days: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'ERA_835_BALANCE' && (
                    <>
                      <label>
                        Billed Charges ($)
                        <input
                          type="number"
                          value={sandboxInputs.billed_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, billed_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Paid Amount ($)
                        <input
                          type="number"
                          value={sandboxInputs.paid_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, paid_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Contractual Adj (CO-45) ($)
                        <input
                          type="number"
                          value={sandboxInputs.contractual_adj_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              contractual_adj_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Patient Resp (PR) ($)
                        <input
                          type="number"
                          value={sandboxInputs.patient_resp_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, patient_resp_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Denial Adj ($)
                        <input
                          type="number"
                          value={sandboxInputs.denial_adj_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, denial_adj_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'CASH_POSTING' && (
                    <>
                      <label>
                        Bank Deposit ($)
                        <input
                          type="number"
                          value={sandboxInputs.batch_deposit_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, batch_deposit_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Posted Claims ($)
                        <input
                          type="number"
                          value={sandboxInputs.posted_claims_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, posted_claims_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Suspense ($)
                        <input
                          type="number"
                          value={sandboxInputs.suspense_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, suspense_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Refunds ($)
                        <input
                          type="number"
                          value={sandboxInputs.refund_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, refund_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'DENIAL_APPEAL' && (
                    <>
                      <label>
                        Denied Amount ($)
                        <input
                          type="number"
                          value={sandboxInputs.denied_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, denied_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Appeal Submitted (Days)
                        <input
                          type="number"
                          value={sandboxInputs.appeal_submitted_days}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              appeal_submitted_days: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Appeal Limit (Days)
                        <input
                          type="number"
                          value={sandboxInputs.appeal_limit_days}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, appeal_limit_days: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Recovered Amount ($)
                        <input
                          type="number"
                          value={sandboxInputs.recovered_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, recovered_usd: e.target.value }))
                          }
                        />
                      </label>
                    </>
                  )}

                  {sandboxModel === 'AR_ROLL_FORWARD' && (
                    <>
                      <label>
                        Beginning AR ($)
                        <input
                          type="number"
                          value={sandboxInputs.beginning_ar_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, beginning_ar_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        New Charges ($)
                        <input
                          type="number"
                          value={sandboxInputs.new_charges_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, new_charges_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Cash Collections ($)
                        <input
                          type="number"
                          value={sandboxInputs.cash_collections_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              cash_collections_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Adjustments ($)
                        <input
                          type="number"
                          value={sandboxInputs.adjustments_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({ ...p, adjustments_usd: e.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Reported Ending AR ($)
                        <input
                          type="number"
                          value={sandboxInputs.ending_ar_reported_usd}
                          onChange={(e) =>
                            setSandboxInputs((p) => ({
                              ...p,
                              ending_ar_reported_usd: e.target.value,
                            }))
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="rcm-panel">
                <div className="rcm-panel-header">
                  <div>
                    <h3>Deterministic Output</h3>
                    <p className="rcm-panel-desc">Auditable RCM calculation result</p>
                  </div>
                </div>
                <pre className="rcm-json-output">{JSON.stringify(sandboxResult, null, 2)}</pre>
              </div>
            </div>
          )}

          {activeSubtab === 'signoffs' && (
            <div className="rcm-split-layout">
              <div className="rcm-panel">
                <div className="rcm-panel-header">
                  <div>
                    <h3>Execution Run History</h3>
                    <p className="rcm-panel-desc">Cryptographically sealed RCM QA runs.</p>
                  </div>
                </div>
                <div className="rcm-table-wrap">
                  <table className="rcm-table">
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
                            <div className="rcm-cell-code">{r.run_code}</div>
                            <div className="rcm-cell-formula">By {r.executed_by}</div>
                          </td>
                          <td>
                            {r.cases_passed}/{r.cases_executed}
                          </td>
                          <td>
                            <span
                              className={`rcm-status ${
                                r.gate_result === 'PASS' ? 'rcm-status-passed' : 'rcm-status-failed'
                              }`}
                            >
                              {r.gate_result}
                            </span>
                          </td>
                          <td className="rcm-cell-seal">{r.sha256_run_seal?.slice(0, 22)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rcm-panel">
                <div className="rcm-panel-header">
                  <div>
                    <h3>Dual RCM QA & Rev Cycle VP Gate</h3>
                    <p className="rcm-panel-desc">
                      FSM: PENDING → RCM_QA_VERIFIED → REV_CYCLE_VP_APPROVED
                    </p>
                  </div>
                </div>

                {latestRun && (
                  <div className="rcm-signoff-box">
                    <div className="rcm-signoff-current">
                      <span>Current Stage:</span>
                      <strong>{currentSignoffStage}</strong>
                    </div>

                    <textarea
                      className="rcm-textarea"
                      rows={3}
                      placeholder="Enter required RCM QA / Rev Cycle VP audit justification..."
                      value={signoffNotes}
                      onChange={(e) => setSignoffNotes(e.target.value)}
                    />

                    <div className="rcm-signoff-actions">
                      {currentSignoffStage === 'PENDING' && (
                        <button
                          type="button"
                          className="rcm-btn rcm-btn-primary"
                          onClick={() => handleSignoffStage('RCM_QA_VERIFIED')}
                        >
                          Verify as RCM QA
                        </button>
                      )}
                      {currentSignoffStage === 'RCM_QA_VERIFIED' && (
                        <button
                          type="button"
                          className="rcm-btn rcm-btn-primary"
                          onClick={() => handleSignoffStage('REV_CYCLE_VP_APPROVED')}
                        >
                          <Lock size={14} />
                          Approve as Rev Cycle VP
                        </button>
                      )}
                    </div>

                    <div className="rcm-audit-list">
                      <h4>Approval Audit Trail</h4>
                      {signoffs.map((s) => (
                        <div key={s.id} className="rcm-audit-item">
                          <div>
                            <strong>{s.approval_stage}</strong> · {s.actor_email} ({s.actor_role})
                          </div>
                          <div className="rcm-audit-note">{s.notes}</div>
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
        <div className="rcm-modal-backdrop">
          <div className="rcm-modal">
            <h3>RCM QA Tolerance Settings</h3>
            <form onSubmit={handleSaveConfig} className="rcm-modal-form">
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
              <label className="rcm-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.require_835_carc_balance}
                  onChange={(e) =>
                    setConfigDraft((d) => ({ ...d, require_835_carc_balance: e.target.checked }))
                  }
                />
                Require Strict 835 CARC Conservation
              </label>
              <label className="rcm-checkbox-row">
                <input
                  type="checkbox"
                  checked={configDraft.enforce_timely_filing_guard}
                  onChange={(e) =>
                    setConfigDraft((d) => ({
                      ...d,
                      enforce_timely_filing_guard: e.target.checked,
                    }))
                  }
                />
                Enforce Timely Filing Window Guard
              </label>
              <label className="rcm-checkbox-row">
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
                Auto-Block Release on P0 RCM Failure
              </label>
              <div className="rcm-modal-actions">
                <button
                  type="button"
                  className="rcm-btn rcm-btn-secondary"
                  onClick={() => setShowConfigModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="rcm-btn rcm-btn-primary">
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

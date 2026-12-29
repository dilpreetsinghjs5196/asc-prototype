import React, { useCallback, useEffect, useState } from 'react';
import {
  TrendingUp,
  Play,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Award,
  RefreshCw,
  Bug,
} from 'lucide-react';
import {
  CANONICAL_CSR_DOMAINS,
  getCsrConfig,
  updateCsrConfig,
  getCsrTelemetry,
  getCsrDomains,
  getCsrControls,
  getCsrRoiSnapshots,
  getCsrRuns,
  getCsrSignoffs,
  executeCsrAuditRun,
  injectCsrValueProbe,
  approveCsrSignoff,
} from '../lib/customerSuccessRoiService';
import './CustomerSuccessRoiView.css';

function formatUsd(val) {
  return `$${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function CustomerSuccessRoiView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [controls, setControls] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [domainFilter, setDomainFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeControlId, setProbeControlId] = useState('CSR-ADP-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified 88% seat adoption, $240K realized savings (5.00x ROI, 2.4m payback) & GL attribution.'
  );
  const [adoptionInput, setAdoptionInput] = useState('80');
  const [roiInput, setRoiInput] = useState('3');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, ctl, snp, rns, sgn] = await Promise.all([
        getCsrConfig(facilityId),
        getCsrTelemetry(facilityId),
        getCsrDomains(facilityId),
        getCsrControls(facilityId, { domain_code: domainFilter, control_status: statusFilter }),
        getCsrRoiSnapshots(facilityId),
        getCsrRuns(facilityId),
        getCsrSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setControls(ctl);
      setSnapshots(snp);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setAdoptionInput(String(cfg.min_adoption_pct));
        setRoiInput(String(cfg.min_roi_multiple));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Customer Success & ROI telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, domainFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunAudit = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeCsrAuditRun(facilityId, {
        executed_by: 'csm_lead@ascanalyst.com',
      });
      setBannerMsg(
        `ROI Audit ${run.run_code}: ${run.controls_passed}/${run.controls_checked} PASS (Adoption ${run.observed_adoption_pct}%, ROI ${run.observed_roi_multiple}x, ${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute Customer Success & ROI audit.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const updated = await updateCsrConfig(facilityId, {
        min_adoption_pct: Number(adoptionInput),
        min_roi_multiple: Number(roiInput),
      });
      setBannerMsg(
        `Thresholds updated: Min Adoption ${updated.min_adoption_pct}%, Min ROI ${updated.min_roi_multiple}x.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update Customer Success thresholds.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (mode) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectCsrValueProbe(facilityId, probeControlId, mode);
      setBannerMsg(
        `${mode === 'BREACH' ? 'Breach Probe' : 'Restore'} applied to ${res.control_code} -> ${res.control_status} (Health: ${res.health_status}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Probe action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignoff = async (stageCode) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const email =
        stageCode === 'CSM_VALUE_VERIFIED'
          ? 'csm_lead@ascanalyst.com'
          : 'cfo@naplesasc.com';
      const res = await approveCsrSignoff(facilityId, {
        stage_code: stageCode,
        signer_email: email,
        notes: signoffNotes,
      });
      setBannerMsg(`Sign-off ${res.stage_code} approved (Seal: ${res.provenance_seal.slice(0, 22)}...).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Sign-off transition rejected.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="csr-container">
        <div className="csr-loading">Loading Customer Success &amp; ROI Console...</div>
      </div>
    );
  }

  return (
    <div className="csr-container">
      {/* Header */}
      <div className="csr-header">
        <div>
          <h2 className="csr-title">
            <TrendingUp size={20} /> Customer Success &amp; ROI Tracking (Phase J7)
          </h2>
          <p className="csr-subtitle">
            Realized financial value attribution, seat adoption, payback period &amp; QBR health governance
          </p>
        </div>
        <div className="csr-header-actions">
          <button
            type="button"
            className="csr-btn csr-btn-secondary"
            onClick={loadAll}
            disabled={busy}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            className="csr-btn csr-btn-primary"
            onClick={handleRunAudit}
            disabled={busy}
          >
            <Play size={15} /> Run ROI Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="csr-alert csr-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="csr-alert csr-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      {telemetry && (
        <div className="csr-kpi-grid">
          <div className="csr-kpi-card">
            <span className="csr-kpi-label">QBR VALUE GATE</span>
            <span className={`csr-kpi-value ${telemetry.overall_gate === 'PASS' ? 'pass' : 'fail'}`}>
              {telemetry.overall_gate}
            </span>
            <span className="csr-kpi-sub">Health: {telemetry.health_status} ({telemetry.health_score}/100)</span>
          </div>
          <div className="csr-kpi-card">
            <span className="csr-kpi-label">REALIZED SAVINGS</span>
            <span className="csr-kpi-value">{formatUsd(telemetry.realized_savings_usd)}</span>
            <span className="csr-kpi-sub">Net Benefit: {formatUsd(telemetry.net_benefit_usd)}</span>
          </div>
          <div className="csr-kpi-card">
            <span className="csr-kpi-label">ROI MULTIPLE</span>
            <span className="csr-kpi-value pass">{telemetry.roi_multiple}x</span>
            <span className="csr-kpi-sub">Payback: {telemetry.payback_months} mo (Target &gt;= {config?.min_roi_multiple ?? 3}x)</span>
          </div>
          <div className="csr-kpi-card">
            <span className="csr-kpi-label">SEAT ADOPTION</span>
            <span className="csr-kpi-value">{telemetry.observed_adoption_pct}%</span>
            <span className="csr-kpi-sub">Target &gt;= {config?.min_adoption_pct ?? 80}%</span>
          </div>
          <div className="csr-kpi-card">
            <span className="csr-kpi-label">SIGNOFF STAGE</span>
            <span className="csr-kpi-value csr-stage-text">{telemetry.current_signoff_stage}</span>
            <span className="csr-kpi-sub">{telemetry.passing_controls}/{telemetry.total_controls} controls pass</span>
          </div>
        </div>
      )}

      {/* Domain Tracks */}
      <div className="csr-section">
        <h3 className="csr-section-title">5 Customer Value &amp; ROI Domains</h3>
        <div className="csr-domain-grid">
          {domains.map((dom) => (
            <div key={dom.domain_code} className="csr-domain-card">
              <div className="csr-domain-top">
                <span className="csr-domain-code">{dom.domain_code}</span>
                <span className={`csr-badge ${dom.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="csr-domain-name">{dom.domain_name}</div>
              <div className="csr-domain-meta">
                <span>Owner: {dom.owner_role}</span>
                <span>
                  {dom.passing_controls}/{dom.total_controls} Pass
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Controls Matrix */}
      <div className="csr-section">
        <div className="csr-section-header">
          <h3 className="csr-section-title">Value Validation &amp; Adoption Controls</h3>
          <div className="csr-filters">
            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              aria-label="Filter by domain"
            >
              <option value="ALL">All Domains</option>
              {CANONICAL_CSR_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="ALL">All Statuses</option>
              <option value="PASS">PASS</option>
              <option value="FAIL">FAIL</option>
            </select>
          </div>
        </div>

        <div className="csr-table-wrap">
          <table className="csr-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Domain</th>
                <th>Control</th>
                <th>Adoption</th>
                <th>Confidence</th>
                <th>Status</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {controls.map((ctl) => (
                <tr key={ctl.control_code}>
                  <td className="csr-mono">{ctl.control_code}</td>
                  <td>{ctl.domain_code}</td>
                  <td>{ctl.title}</td>
                  <td>{ctl.adoption_pct}%</td>
                  <td>{ctl.attribution_confidence_pct}%</td>
                  <td>
                    <span className={`csr-badge ${ctl.control_status === 'PASS' ? 'pass' : 'fail'}`}>
                      {ctl.control_status === 'PASS' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                      {ctl.control_status}
                    </span>
                  </td>
                  <td>{ctl.evidence_summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quarterly ROI Ledger */}
      <div className="csr-section">
        <h3 className="csr-section-title">Quarterly Realized ROI &amp; Health Ledger</h3>
        <div className="csr-table-wrap">
          <table className="csr-table">
            <thead>
              <tr>
                <th>Quarter</th>
                <th>Realized Savings</th>
                <th>Net Benefit</th>
                <th>ROI Multiple</th>
                <th>Payback</th>
                <th>Adoption</th>
                <th>Health Score</th>
                <th>Provenance Seal</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <tr key={s.quarter_code}>
                  <td className="csr-mono">{s.quarter_code}</td>
                  <td>{formatUsd(s.realized_savings_usd)}</td>
                  <td>{formatUsd(s.net_benefit_usd)}</td>
                  <td>
                    <span className="csr-badge pass">{s.roi_multiple}x</span>
                  </td>
                  <td>{s.payback_months} mo</td>
                  <td>{s.adoption_pct}%</td>
                  <td>{s.health_score}/100</td>
                  <td className="csr-mono">{s.provenance_seal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Policy, Probe & Signoff Grid */}
      <div className="csr-bottom-grid">
        <form className="csr-card" onSubmit={handleSaveConfig}>
          <h3 className="csr-section-title">Customer Success Thresholds</h3>
          <div className="csr-form-row">
            <label>
              Min Seat Adoption (%)
              <input
                type="number"
                min="20"
                max="100"
                value={adoptionInput}
                onChange={(e) => setAdoptionInput(e.target.value)}
              />
            </label>
            <label>
              Min ROI Multiple (x)
              <input
                type="number"
                min="1"
                max="50"
                step="0.5"
                value={roiInput}
                onChange={(e) => setRoiInput(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="csr-btn csr-btn-primary" disabled={busy}>
            Save ROI Thresholds
          </button>
        </form>

        <div className="csr-card">
          <h3 className="csr-section-title">
            <Bug size={16} /> Value &amp; Adoption Probe Simulator
          </h3>
          <div className="csr-form-row">
            <label>
              Target Control
              <select value={probeControlId} onChange={(e) => setProbeControlId(e.target.value)}>
                {controls.map((c) => (
                  <option key={c.control_code} value={c.control_code}>
                    {c.control_code} — {c.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="csr-probe-actions">
            <button
              type="button"
              className="csr-btn csr-btn-danger"
              onClick={() => handleProbe('BREACH')}
              disabled={busy}
            >
              Simulate Adoption/Value Drop
            </button>
            <button
              type="button"
              className="csr-btn csr-btn-secondary"
              onClick={() => handleProbe('RESTORE')}
              disabled={busy}
            >
              Restore Compliance
            </button>
          </div>
        </div>

        <div className="csr-card csr-signoff-card">
          <h3 className="csr-section-title">
            <Award size={16} /> Sequential QBR Value Certification
          </h3>
          <label className="csr-notes-label">
            Certification Notes
            <input
              type="text"
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
          </label>
          <div className="csr-signoff-list">
            {signoffs.map((s) => (
              <div key={s.stage_code} className="csr-signoff-row">
                <div>
                  <strong>{s.stage_code}</strong> ({s.signer_role})
                  <div className="csr-signoff-meta">{s.notes || 'Awaiting approval'}</div>
                </div>
                <span className={`csr-badge ${s.status === 'PENDING' ? 'warn' : 'pass'}`}>
                  {s.status}
                </span>
              </div>
            ))}
          </div>
          <div className="csr-probe-actions">
            <button
              type="button"
              className="csr-btn csr-btn-primary"
              onClick={() => handleSignoff('CSM_VALUE_VERIFIED')}
              disabled={busy || telemetry?.current_signoff_stage !== 'PENDING'}
            >
              1. Verify as CSM Lead
            </button>
            <button
              type="button"
              className="csr-btn csr-btn-primary"
              onClick={() => handleSignoff('EXECUTIVE_ROI_CERTIFIED')}
              disabled={busy || telemetry?.current_signoff_stage !== 'CSM_VALUE_VERIFIED'}
            >
              2. Certify Executive ROI
            </button>
          </div>
        </div>
      </div>

      {/* Audit Runs */}
      <div className="csr-section">
        <h3 className="csr-section-title">Immutable ROI Audit Runs</h3>
        <div className="csr-table-wrap">
          <table className="csr-table">
            <thead>
              <tr>
                <th>Run Code</th>
                <th>Executed By</th>
                <th>Passed / Checked</th>
                <th>Observed ROI</th>
                <th>Gate</th>
                <th>Provenance Seal</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.run_code}>
                  <td className="csr-mono">{r.run_code}</td>
                  <td>{r.executed_by}</td>
                  <td>
                    {r.controls_passed}/{r.controls_checked}
                  </td>
                  <td>{r.observed_roi_multiple}x</td>
                  <td>
                    <span className={`csr-badge ${r.gate_result === 'PASS' ? 'pass' : 'fail'}`}>
                      {r.gate_result}
                    </span>
                  </td>
                  <td className="csr-mono">{r.provenance_seal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

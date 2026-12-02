import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardCheck,
  Play,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Award,
  RefreshCw,
  Bug,
} from 'lucide-react';
import {
  CANONICAL_CHM_DOMAINS,
  getChmConfig,
  updateChmConfig,
  getChmTelemetry,
  getChmDomains,
  getChmControls,
  getChmChangeRequests,
  getChmRuns,
  getChmSignoffs,
  executeChmAuditRun,
  injectChmChangeProbe,
  approveChmSignoff,
} from '../lib/changeManagementService';
import './ChangeManagementView.css';

export default function ChangeManagementView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [controls, setControls] = useState([]);
  const [changeRequests, setChangeRequests] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [domainFilter, setDomainFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeControlId, setProbeControlId] = useState('CHM-COM-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified CAB governance, >=48h communication notice, >=95% training completion & release notes.'
  );
  const [noticeInput, setNoticeInput] = useState('48');
  const [trainingInput, setTrainingInput] = useState('95');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, ctl, reqs, rns, sgn] = await Promise.all([
        getChmConfig(facilityId),
        getChmTelemetry(facilityId),
        getChmDomains(facilityId),
        getChmControls(facilityId, { domain_code: domainFilter, control_status: statusFilter }),
        getChmChangeRequests(facilityId),
        getChmRuns(facilityId),
        getChmSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setControls(ctl);
      setChangeRequests(reqs);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setNoticeInput(String(cfg.min_notice_hours));
        setTrainingInput(String(cfg.min_training_pct));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Change Management telemetry.');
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
      const run = await executeChmAuditRun(facilityId, {
        executed_by: 'change_manager@ascanalyst.com',
      });
      setBannerMsg(
        `Change Audit ${run.run_code}: ${run.controls_passed}/${run.controls_checked} PASS (Min Notice ${run.min_notice_hours_observed}h, Min Training ${run.min_training_pct_observed}%, ${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute Change Management audit.');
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
      const updated = await updateChmConfig(facilityId, {
        min_notice_hours: Number(noticeInput),
        min_training_pct: Number(trainingInput),
      });
      setBannerMsg(
        `Policy updated: Notice >= ${updated.min_notice_hours}h, Training >= ${updated.min_training_pct}%.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update Change Management policy.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (mode) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectChmChangeProbe(facilityId, probeControlId, mode);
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
        stageCode === 'CHANGE_MANAGER_APPROVED'
          ? 'change_manager@ascanalyst.com'
          : 'cab_chair@ascanalyst.com';
      const res = await approveChmSignoff(facilityId, {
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
      <div className="chm-container">
        <div className="chm-loading">Loading Change Management Governance Console...</div>
      </div>
    );
  }

  return (
    <div className="chm-container">
      {/* Header */}
      <div className="chm-header">
        <div>
          <h2 className="chm-title">
            <ClipboardCheck size={20} /> Change Management &amp; Release Governance (Phase J6)
          </h2>
          <p className="chm-subtitle">
            CAB risk classification, 48h stakeholder notice, role-based training readiness &amp; release notes
          </p>
        </div>
        <div className="chm-header-actions">
          <button
            type="button"
            className="chm-btn chm-btn-secondary"
            onClick={loadAll}
            disabled={busy}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            className="chm-btn chm-btn-primary"
            onClick={handleRunAudit}
            disabled={busy}
          >
            <Play size={15} /> Run Change Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="chm-alert chm-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="chm-alert chm-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      {telemetry && (
        <div className="chm-kpi-grid">
          <div className="chm-kpi-card">
            <span className="chm-kpi-label">OVERALL RELEASE GATE</span>
            <span className={`chm-kpi-value ${telemetry.overall_gate === 'PASS' ? 'pass' : 'fail'}`}>
              {telemetry.overall_gate}
            </span>
            <span className="chm-kpi-sub">Health: {telemetry.health_status}</span>
          </div>
          <div className="chm-kpi-card">
            <span className="chm-kpi-label">CONTROLS PASSING</span>
            <span className="chm-kpi-value">
              {telemetry.passing_controls}/{telemetry.total_controls}
            </span>
            <span className="chm-kpi-sub">{telemetry.failing_controls} failing</span>
          </div>
          <div className="chm-kpi-card">
            <span className="chm-kpi-label">MIN NOTICE LEAD TIME</span>
            <span className="chm-kpi-value">{telemetry.min_notice_hours_observed}h</span>
            <span className="chm-kpi-sub">Target &gt;= {config?.min_notice_hours ?? 48}h</span>
          </div>
          <div className="chm-kpi-card">
            <span className="chm-kpi-label">TRAINING COMPLETION</span>
            <span className="chm-kpi-value">{telemetry.min_training_pct_observed}%</span>
            <span className="chm-kpi-sub">Gate &gt;= {config?.min_training_pct ?? 95}%</span>
          </div>
          <div className="chm-kpi-card">
            <span className="chm-kpi-label">SIGNOFF STAGE</span>
            <span className="chm-kpi-value chm-stage-text">{telemetry.current_signoff_stage}</span>
            <span className="chm-kpi-sub">{telemetry.total_change_requests} tracked releases</span>
          </div>
        </div>
      )}

      {/* Domain Tracks */}
      <div className="chm-section">
        <h3 className="chm-section-title">5 Change Governance Domains</h3>
        <div className="chm-domain-grid">
          {domains.map((dom) => (
            <div key={dom.domain_code} className="chm-domain-card">
              <div className="chm-domain-top">
                <span className="chm-domain-code">{dom.domain_code}</span>
                <span className={`chm-badge ${dom.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="chm-domain-name">{dom.domain_name}</div>
              <div className="chm-domain-meta">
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
      <div className="chm-section">
        <div className="chm-section-header">
          <h3 className="chm-section-title">Change Control Verification Matrix</h3>
          <div className="chm-filters">
            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              aria-label="Filter by domain"
            >
              <option value="ALL">All Domains</option>
              {CANONICAL_CHM_DOMAINS.map((d) => (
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

        <div className="chm-table-wrap">
          <table className="chm-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Domain</th>
                <th>Control</th>
                <th>Notice</th>
                <th>Training</th>
                <th>Status</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {controls.map((ctl) => (
                <tr key={ctl.control_code}>
                  <td className="chm-mono">{ctl.control_code}</td>
                  <td>{ctl.domain_code}</td>
                  <td>{ctl.title}</td>
                  <td>{ctl.notice_hours}h</td>
                  <td>{ctl.training_pct}%</td>
                  <td>
                    <span className={`chm-badge ${ctl.control_status === 'PASS' ? 'pass' : 'fail'}`}>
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

      {/* Change Requests & Release Notes Log */}
      <div className="chm-section">
        <h3 className="chm-section-title">Change Request &amp; Release Notes Registry</h3>
        <div className="chm-table-wrap">
          <table className="chm-table">
            <thead>
              <tr>
                <th>Change ID</th>
                <th>Title</th>
                <th>Type / Risk</th>
                <th>Release</th>
                <th>Notice / Training</th>
                <th>PIR</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {changeRequests.map((req) => (
                <tr key={req.change_code}>
                  <td className="chm-mono">{req.change_code}</td>
                  <td>{req.title}</td>
                  <td>
                    {req.change_type} / {req.risk_tier}
                  </td>
                  <td className="chm-mono">{req.release_version}</td>
                  <td>
                    {req.notice_hours}h / {req.training_completion_pct}%
                  </td>
                  <td>{req.pir_status}</td>
                  <td>
                    <span className="chm-badge pass">{req.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Policy, Probe & Signoff Grid */}
      <div className="chm-bottom-grid">
        <form className="chm-card" onSubmit={handleSaveConfig}>
          <h3 className="chm-section-title">Policy Thresholds</h3>
          <div className="chm-form-row">
            <label>
              Min Stakeholder Notice (hours)
              <input
                type="number"
                min="1"
                max="720"
                value={noticeInput}
                onChange={(e) => setNoticeInput(e.target.value)}
              />
            </label>
            <label>
              Min Training Completion (%)
              <input
                type="number"
                min="50"
                max="100"
                value={trainingInput}
                onChange={(e) => setTrainingInput(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="chm-btn chm-btn-primary" disabled={busy}>
            Save Policy Thresholds
          </button>
        </form>

        <div className="chm-card">
          <h3 className="chm-section-title">
            <Bug size={16} /> Change Gate Probe Simulator
          </h3>
          <div className="chm-form-row">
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
          <div className="chm-probe-actions">
            <button
              type="button"
              className="chm-btn chm-btn-danger"
              onClick={() => handleProbe('BREACH')}
              disabled={busy}
            >
              Simulate Notice/Training Breach
            </button>
            <button
              type="button"
              className="chm-btn chm-btn-secondary"
              onClick={() => handleProbe('RESTORE')}
              disabled={busy}
            >
              Restore Compliance
            </button>
          </div>
        </div>

        <div className="chm-card chm-signoff-card">
          <h3 className="chm-section-title">
            <Award size={16} /> Sequential CAB Release Certification
          </h3>
          <label className="chm-notes-label">
            Certification Notes
            <input
              type="text"
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
          </label>
          <div className="chm-signoff-list">
            {signoffs.map((s) => (
              <div key={s.stage_code} className="chm-signoff-row">
                <div>
                  <strong>{s.stage_code}</strong> ({s.signer_role})
                  <div className="chm-signoff-meta">{s.notes || 'Awaiting approval'}</div>
                </div>
                <span className={`chm-badge ${s.status === 'PENDING' ? 'warn' : 'pass'}`}>
                  {s.status}
                </span>
              </div>
            ))}
          </div>
          <div className="chm-probe-actions">
            <button
              type="button"
              className="chm-btn chm-btn-primary"
              onClick={() => handleSignoff('CHANGE_MANAGER_APPROVED')}
              disabled={busy || telemetry?.current_signoff_stage !== 'PENDING'}
            >
              1. Approve as Change Manager
            </button>
            <button
              type="button"
              className="chm-btn chm-btn-primary"
              onClick={() => handleSignoff('CAB_RELEASE_CERTIFIED')}
              disabled={busy || telemetry?.current_signoff_stage !== 'CHANGE_MANAGER_APPROVED'}
            >
              2. Certify CAB Release
            </button>
          </div>
        </div>
      </div>

      {/* Audit Runs */}
      <div className="chm-section">
        <h3 className="chm-section-title">Immutable Audit Runs</h3>
        <div className="chm-table-wrap">
          <table className="chm-table">
            <thead>
              <tr>
                <th>Run Code</th>
                <th>Executed By</th>
                <th>Passed / Checked</th>
                <th>Gate</th>
                <th>Provenance Seal</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.run_code}>
                  <td className="chm-mono">{r.run_code}</td>
                  <td>{r.executed_by}</td>
                  <td>
                    {r.controls_passed}/{r.controls_checked}
                  </td>
                  <td>
                    <span className={`chm-badge ${r.gate_result === 'PASS' ? 'pass' : 'fail'}`}>
                      {r.gate_result}
                    </span>
                  </td>
                  <td className="chm-mono">{r.provenance_seal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Play,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Award,
  RefreshCw,
  Bug,
} from 'lucide-react';
import {
  CANONICAL_BDR_DOMAINS,
  getBdrConfig,
  updateBdrConfig,
  getBdrTelemetry,
  getBdrDomains,
  getBdrControls,
  getBdrDrills,
  getBdrRuns,
  getBdrSignoffs,
  executeBdrAuditRun,
  injectBdrDrillProbe,
  approveBdrSignoff,
} from '../lib/backupAndDisasterRecoveryService';
import './BackupDisasterRecoveryView.css';

export default function BackupDisasterRecoveryView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [controls, setControls] = useState([]);
  const [drills, setDrills] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [domainFilter, setDomainFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeControlId, setProbeControlId] = useState('BDR-SLA-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified encrypted PITR backups, cross-region replication, RPO <= 15m, RTO <= 60m & quarterly restore drill.'
  );
  const [rpoInput, setRpoInput] = useState('15');
  const [rtoInput, setRtoInput] = useState('60');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, ctl, drl, rns, sgn] = await Promise.all([
        getBdrConfig(facilityId),
        getBdrTelemetry(facilityId),
        getBdrDomains(facilityId),
        getBdrControls(facilityId, { domain_code: domainFilter, control_status: statusFilter }),
        getBdrDrills(facilityId),
        getBdrRuns(facilityId),
        getBdrSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setControls(ctl);
      setDrills(drl);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setRpoInput(String(cfg.rpo_target_minutes));
        setRtoInput(String(cfg.rto_target_minutes));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Backup & DR telemetry.');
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
      const run = await executeBdrAuditRun(facilityId, {
        executed_by: 'sre_lead@ascanalyst.com',
      });
      setBannerMsg(
        `DR Audit ${run.run_code}: ${run.controls_passed}/${run.controls_checked} PASS (Max RPO ${run.max_rpo_min}m, Max RTO ${run.max_rto_min}m, ${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute DR audit.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectBdrDrillProbe(
        facilityId,
        probeControlId,
        targetStatus,
        targetStatus === 'FAIL' ? 45 : 5,
        targetStatus === 'FAIL' ? 110 : 22
      );
      setBannerMsg(
        targetStatus === 'FAIL'
          ? `Injected RPO/RTO breach on ${res.control_code} (RPO ${res.rpo_measured_min}m, RTO ${res.rto_measured_min}m); CISO DR certification is blocked.`
          : `Restored ${res.control_code} within SLA (RPO ${res.rpo_measured_min}m, RTO ${res.rto_measured_min}m).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update DR drill probe.');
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
      await updateBdrConfig(facilityId, {
        rpo_target_minutes: Number(rpoInput),
        rto_target_minutes: Number(rtoInput),
      });
      setBannerMsg('Updated RPO / RTO Disaster Recovery SLA targets.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update BDR policy.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignoff = async (stage) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const latestRunId = runs[0]?.id;
      const res = await approveBdrSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded DR certification stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'DR certification blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="bdr-container">
        <div className="bdr-loading">Loading Phase J5 Backup &amp; Disaster Recovery Console...</div>
      </div>
    );
  }

  return (
    <div className="bdr-container">
      <div className="bdr-header-bar">
        <div>
          <h2 className="bdr-title">
            <ShieldCheck size={20} /> Phase J5: Backup, Recovery, RPO/RTO &amp; DR Testing
          </h2>
          <p className="bdr-subtitle">
            Encrypted PITR backups, cross-region replication, RPO/RTO SLA compliance &amp; quarterly isolated restore drills.
          </p>
        </div>
        <div className="bdr-header-actions">
          <button type="button" className="bdr-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="bdr-btn-primary" onClick={handleRunAudit} disabled={busy}>
            <Play size={15} /> Run DR Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bdr-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="bdr-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="bdr-kpi-strip">
        <div className="bdr-kpi-card">
          <div className="bdr-kpi-label">BDR Domains</div>
          <div className="bdr-kpi-value">
            {telemetry?.domains_passing ?? 0} / {telemetry?.domains_total ?? 5}
          </div>
        </div>
        <div className="bdr-kpi-card">
          <div className="bdr-kpi-label">Controls Passing</div>
          <div className="bdr-kpi-value">
            {telemetry?.controls_passing ?? 0} / {telemetry?.controls_total ?? 10}
          </div>
        </div>
        <div className="bdr-kpi-card">
          <div className="bdr-kpi-label">Max Measured RPO</div>
          <div className="bdr-kpi-value">{telemetry?.max_rpo_min ?? 5} min</div>
        </div>
        <div className="bdr-kpi-card">
          <div className="bdr-kpi-label">Max Measured RTO</div>
          <div className="bdr-kpi-value">{telemetry?.max_rto_min ?? 28} min</div>
        </div>
        <div className="bdr-kpi-card">
          <div className="bdr-kpi-label">DR Health</div>
          <div className={`bdr-kpi-value ${telemetry?.health_status === 'RESILIENT' ? 'bdr-ok' : 'bdr-fail'}`}>
            {telemetry?.health_status || 'RESILIENT'}
          </div>
        </div>
      </div>

      <div className="bdr-panel">
        <h3 className="bdr-section-title">5-Domain Backup &amp; Recovery Posture</h3>
        <div className="bdr-domain-grid">
          {domains.map((dom) => (
            <div key={dom.id} className={`bdr-domain-card ${dom.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
              <div className="bdr-domain-top">
                <span className="bdr-domain-name">{dom.domain_name}</span>
                <span className={`bdr-badge ${dom.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="bdr-domain-meta">Owner: {dom.owner_role}</div>
              <div className="bdr-domain-meta">
                Controls: {dom.passing_controls}/{dom.total_controls} PASS
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bdr-split-grid">
        <div className="bdr-panel">
          <div className="bdr-panel-header">
            <h3 className="bdr-section-title">Backup &amp; DR Controls ({controls.length})</h3>
            <div className="bdr-filters">
              <select
                className="bdr-select"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
              >
                <option value="ALL">All 5 Domains</option>
                {CANONICAL_BDR_DOMAINS.map((d) => (
                  <option key={d} value={d}>{d.replace('BDR_', '')}</option>
                ))}
              </select>
              <select
                className="bdr-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
          </div>

          <div className="bdr-table-wrap">
            <table className="bdr-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Tier</th>
                  <th>Control &amp; Evidence</th>
                  <th>RPO / RTO</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {controls.map((c) => (
                  <tr key={c.id}>
                    <td className="bdr-mono">{c.control_code}</td>
                    <td>{c.recovery_tier}</td>
                    <td>
                      <div className="bdr-item-title">{c.control_title}</div>
                      <div className="bdr-item-sub">{c.evidence_note}</div>
                    </td>
                    <td className="bdr-mono">{c.rpo_measured_min}m / {c.rto_measured_min}m</td>
                    <td>
                      <span className={`bdr-badge ${c.control_status === 'PASS' ? 'pass' : 'fail'}`}>
                        {c.control_status === 'PASS' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {c.control_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bdr-side-col">
          <div className="bdr-panel">
            <h3 className="bdr-section-title">
              <Bug size={16} /> DR Breach &amp; Restore Probe
            </h3>
            <p className="bdr-helper">
              Simulate an RPO/RTO SLA breach to verify fail-closed CISO certification, or re-test within SLA.
            </p>
            <div className="bdr-probe-row">
              <select
                className="bdr-select"
                value={probeControlId}
                onChange={(e) => setProbeControlId(e.target.value)}
              >
                {controls.map((c) => (
                  <option key={c.id} value={c.control_code}>
                    {c.control_code} ({c.recovery_tier})
                  </option>
                ))}
              </select>
            </div>
            <div className="bdr-btn-row">
              <button type="button" className="bdr-btn-danger" onClick={() => handleProbe('FAIL')} disabled={busy}>
                Inject RPO/RTO Breach
              </button>
              <button type="button" className="bdr-btn-secondary" onClick={() => handleProbe('PASS')} disabled={busy}>
                Re-Test Restore
              </button>
            </div>
          </div>

          <div className="bdr-panel">
            <h3 className="bdr-section-title">
              <ShieldCheck size={16} /> RPO / RTO SLA Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="bdr-form">
              <div className="bdr-form-row">
                <label className="bdr-field">
                  <span>RPO Target (min)</span>
                  <input
                    type="number"
                    className="bdr-input"
                    value={rpoInput}
                    onChange={(e) => setRpoInput(e.target.value)}
                  />
                </label>
                <label className="bdr-field">
                  <span>RTO Target (min)</span>
                  <input
                    type="number"
                    className="bdr-input"
                    value={rtoInput}
                    onChange={(e) => setRtoInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="bdr-meta-line">
                KMS Token: <span className="bdr-mono">{config?.bdr_secret_masked}</span> · Retention: {config?.backup_retention_days}d
              </div>
              <button type="submit" className="bdr-btn-secondary" disabled={busy}>
                Save RPO/RTO Policy
              </button>
            </form>
          </div>

          <div className="bdr-panel">
            <h3 className="bdr-section-title">
              <Award size={16} /> 2-Stage DR Certification
            </h3>
            <textarea
              className="bdr-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="bdr-btn-row">
              <button
                type="button"
                className="bdr-btn-secondary"
                onClick={() => handleSignoff('SRE_DR_VERIFIED')}
                disabled={busy}
              >
                1. SRE Verify DR
              </button>
              <button
                type="button"
                className="bdr-btn-primary"
                onClick={() => handleSignoff('CISO_DR_CERTIFIED')}
                disabled={busy}
              >
                2. CISO Certify DR
              </button>
            </div>
            <div className="bdr-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="bdr-signoff-item">
                  <div className="bdr-signoff-stage">{sg.approval_stage}</div>
                  <div className="bdr-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="bdr-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bdr-panel">
            <h3 className="bdr-section-title">DR Drill History ({drills.length})</h3>
            <div className="bdr-drl-list">
              {drills.slice(0, 4).map((d) => (
                <div key={d.id} className="bdr-drl-item">
                  <div className="bdr-drl-top">
                    <span className="bdr-mono">{d.drill_code}</span>
                    <span className={`bdr-badge ${d.drill_status === 'PASSED' ? 'pass' : 'fail'}`}>
                      {d.drill_status}
                    </span>
                  </div>
                  <div className="bdr-item-sub">
                    {d.control_code} (RPO {d.rpo_achieved_min}m / RTO {d.rto_achieved_min}m) — {d.summary}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

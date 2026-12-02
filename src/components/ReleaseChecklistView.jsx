import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Play,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Bug,
} from 'lucide-react';
import {
  CANONICAL_REL_DOMAINS,
  getRelConfig,
  updateRelConfig,
  getRelTelemetry,
  getRelGateDomains,
  getRelChecklistItems,
  getRelBlockers,
  getRelRuns,
  getRelSignoffs,
  executeRelChecklistRun,
  injectRelBlockerProbe,
  approveRelSignoff,
} from '../lib/releaseChecklistService';
import './ReleaseChecklistView.css';

export default function ReleaseChecklistView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [items, setItems] = useState([]);
  const [blockers, setBlockers] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [domainFilter, setDomainFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeItemId, setProbeItemId] = useState('REL-BLD-01');
  const [releaseVersion, setReleaseVersion] = useState('v1.18.0-rc1');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified all 5 release gates (Build/Lint/Tests, Migrations/RLS, Financial/RCM/AI, Perf/UAT/Security, Rollback Runbook) for production go-live.'
  );
  const [rollbackWindowInput, setRollbackWindowInput] = useState('15');
  const [minPassRateInput, setMinPassRateInput] = useState('100');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, itm, blk, rns, sgn] = await Promise.all([
        getRelConfig(facilityId),
        getRelTelemetry(facilityId),
        getRelGateDomains(facilityId),
        getRelChecklistItems(facilityId, { domain_code: domainFilter, item_status: statusFilter }),
        getRelBlockers(facilityId),
        getRelRuns(facilityId),
        getRelSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setItems(itm);
      setBlockers(blk);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setRollbackWindowInput(String(cfg.rollback_window_minutes));
        setMinPassRateInput(String(cfg.min_test_pass_rate_pct));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Release Checklist telemetry.');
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
      const run = await executeRelChecklistRun(facilityId, {
        release_version: releaseVersion,
        executed_by: 'release_mgr@naplessurgery.com',
      });
      setBannerMsg(
        `Release Audit ${run.run_code} (${run.release_version}): ${run.items_passed}/${run.items_checked} gates PASS (${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute release audit.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectRelBlockerProbe(
        facilityId,
        probeItemId,
        targetStatus,
        targetStatus === 'FAIL'
          ? `Release Blocker Probe on ${probeItemId}: Pre-flight gate failed.`
          : null
      );
      setBannerMsg(
        targetStatus === 'FAIL'
          ? `Injected open P0/P1 release blocker on ${res.item_code}; Production Go-Live is now HOLD.`
          : `Resolved blocker on ${res.item_code} and restored PASS status.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update release blocker probe.');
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
      await updateRelConfig(facilityId, {
        rollback_window_minutes: Number(rollbackWindowInput),
        min_test_pass_rate_pct: Number(minPassRateInput),
      });
      setBannerMsg('Updated Release Gate Policy thresholds.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update release policy.');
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
      const res = await approveRelSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded release sign-off stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Release sign-off blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="rel-container">
        <div className="rel-loading">Loading Phase IC Release Checklist Console...</div>
      </div>
    );
  }

  return (
    <div className="rel-container">
      <div className="rel-header-bar">
        <div>
          <h2 className="rel-title">
            <Award size={20} /> Phase IC: Production Release Checklist &amp; Go-Live Gate
          </h2>
          <p className="rel-subtitle">
            Final release readiness across Build/Lint/Tests, Migrations/RLS, Financial/RCM/AI, Perf/UAT/Security &amp; Rollback Runbook.
          </p>
        </div>
        <div className="rel-header-actions">
          <input
            type="text"
            className="rel-input rel-version-input"
            value={releaseVersion}
            onChange={(e) => setReleaseVersion(e.target.value)}
            aria-label="Release Version"
          />
          <button type="button" className="rel-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="rel-btn-primary" onClick={handleRunAudit} disabled={busy}>
            <Play size={15} /> Run Release Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rel-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="rel-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="rel-kpi-strip">
        <div className="rel-kpi-card">
          <div className="rel-kpi-label">Gate Domains</div>
          <div className="rel-kpi-value">
            {telemetry?.domains_passing ?? 0} / {telemetry?.domains_total ?? 5}
          </div>
        </div>
        <div className="rel-kpi-card">
          <div className="rel-kpi-label">Checklist Items</div>
          <div className="rel-kpi-value">
            {telemetry?.items_passing ?? 0} / {telemetry?.items_total ?? 10}
          </div>
        </div>
        <div className="rel-kpi-card">
          <div className="rel-kpi-label">Open P0 / P1 Blockers</div>
          <div className="rel-kpi-value">{telemetry?.open_p0_p1_blockers ?? 0}</div>
        </div>
        <div className="rel-kpi-card">
          <div className="rel-kpi-label">Gate Result</div>
          <div className={`rel-kpi-value ${telemetry?.gate_result === 'PASS' ? 'rel-ok' : 'rel-fail'}`}>
            {telemetry?.gate_result || 'PASS'}
          </div>
        </div>
        <div className="rel-kpi-card">
          <div className="rel-kpi-label">Release Status</div>
          <div className={`rel-kpi-value ${telemetry?.health_status === 'READY' ? 'rel-ok' : 'rel-fail'}`}>
            {telemetry?.health_status || 'READY'}
          </div>
        </div>
      </div>

      <div className="rel-panel">
        <h3 className="rel-section-title">5-Domain Release Readiness Gates</h3>
        <div className="rel-domain-grid">
          {domains.map((dom) => (
            <div key={dom.id} className={`rel-domain-card ${dom.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
              <div className="rel-domain-top">
                <span className="rel-domain-name">{dom.domain_name}</span>
                <span className={`rel-badge ${dom.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="rel-domain-meta">Owner: {dom.owner_role}</div>
              <div className="rel-domain-meta">
                Items: {dom.passed_items}/{dom.total_items} PASS
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rel-split-grid">
        <div className="rel-panel">
          <div className="rel-panel-header">
            <h3 className="rel-section-title">Release Checklist Items ({items.length})</h3>
            <div className="rel-filters">
              <select
                className="rel-select"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
              >
                <option value="ALL">All 5 Gate Domains</option>
                {CANONICAL_REL_DOMAINS.map((d) => (
                  <option key={d} value={d}>{d.replace('GATE_', '')}</option>
                ))}
              </select>
              <select
                className="rel-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
          </div>

          <div className="rel-table-wrap">
            <table className="rel-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Phase</th>
                  <th>Checklist Item &amp; Evidence</th>
                  <th>Severity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="rel-mono">{item.item_code}</td>
                    <td>{item.upstream_phase}</td>
                    <td>
                      <div className="rel-item-title">{item.item_title}</div>
                      <div className="rel-item-sub">{item.verification_evidence}</div>
                    </td>
                    <td>{item.severity}</td>
                    <td>
                      <span className={`rel-badge ${item.item_status === 'PASS' ? 'pass' : 'fail'}`}>
                        {item.item_status === 'PASS' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {item.item_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rel-side-col">
          <div className="rel-panel">
            <h3 className="rel-section-title">
              <Bug size={16} /> Release Blocker Probe
            </h3>
            <p className="rel-helper">
              Simulate a failed release gate to verify fail-closed go-live blocking, or resolve back to PASS.
            </p>
            <div className="rel-probe-row">
              <select
                className="rel-select"
                value={probeItemId}
                onChange={(e) => setProbeItemId(e.target.value)}
              >
                {items.map((i) => (
                  <option key={i.id} value={i.item_code}>
                    {i.item_code} ({i.severity})
                  </option>
                ))}
              </select>
            </div>
            <div className="rel-btn-row">
              <button type="button" className="rel-btn-danger" onClick={() => handleProbe('FAIL')} disabled={busy}>
                Inject Release Blocker
              </button>
              <button type="button" className="rel-btn-secondary" onClick={() => handleProbe('PASS')} disabled={busy}>
                Resolve to PASS
              </button>
            </div>
          </div>

          <div className="rel-panel">
            <h3 className="rel-section-title">
              <ShieldCheck size={16} /> Release Gate Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="rel-form">
              <div className="rel-form-row">
                <label className="rel-field">
                  <span>Rollback SLA (min)</span>
                  <input
                    type="number"
                    className="rel-input"
                    value={rollbackWindowInput}
                    onChange={(e) => setRollbackWindowInput(e.target.value)}
                  />
                </label>
                <label className="rel-field">
                  <span>Min Pass Rate (%)</span>
                  <input
                    type="number"
                    className="rel-input"
                    value={minPassRateInput}
                    onChange={(e) => setMinPassRateInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="rel-meta-line">
                Deploy Seal Token: <span className="rel-mono">{config?.rel_secret_masked}</span>
              </div>
              <button type="submit" className="rel-btn-secondary" disabled={busy}>
                Save Release Policy
              </button>
            </form>
          </div>

          <div className="rel-panel">
            <h3 className="rel-section-title">
              <Award size={16} /> 2-Stage Production Go-Live Sign-Off
            </h3>
            <textarea
              className="rel-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="rel-btn-row">
              <button
                type="button"
                className="rel-btn-secondary"
                onClick={() => handleSignoff('RELEASE_MANAGER_VERIFIED')}
                disabled={busy}
              >
                1. Release Mgr Verify
              </button>
              <button
                type="button"
                className="rel-btn-primary"
                onClick={() => handleSignoff('PRODUCTION_GO_LIVE_APPROVED')}
                disabled={busy}
              >
                2. Approve Production Go-Live
              </button>
            </div>
            <div className="rel-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="rel-signoff-item">
                  <div className="rel-signoff-stage">{sg.approval_stage}</div>
                  <div className="rel-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="rel-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rel-panel">
            <h3 className="rel-section-title">Release Blocker Log ({blockers.length})</h3>
            <div className="rel-blocker-list">
              {blockers.map((b) => (
                <div key={b.id} className="rel-blocker-item">
                  <div className="rel-blocker-top">
                    <span className="rel-mono">{b.blocker_code}</span>
                    <span className={`rel-badge ${b.blocker_status === 'RESOLVED' ? 'pass' : 'fail'}`}>
                      {b.blocker_status}
                    </span>
                  </div>
                  <div className="rel-item-sub">
                    {b.item_code} ({b.severity}) — {b.summary}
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

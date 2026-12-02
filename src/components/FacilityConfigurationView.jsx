import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Play,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Award,
  RefreshCw,
  Bug,
} from 'lucide-react';
import {
  CANONICAL_FCFG_DOMAINS,
  getFcfgProfile,
  updateFcfgProfile,
  getFcfgTelemetry,
  getFcfgDomains,
  getFcfgItems,
  getFcfgChangeLogs,
  getFcfgRuns,
  getFcfgSignoffs,
  executeFcfgValidationRun,
  injectFcfgDriftProbe,
  approveFcfgSignoff,
} from '../lib/facilityConfigurationService';
import './FacilityConfigurationView.css';

export default function FacilityConfigurationView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [profile, setProfile] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [items, setItems] = useState([]);
  const [changeLogs, setChangeLogs] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [domainFilter, setDomainFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeItemId, setProbeItemId] = useState('FCFG-FIN-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified facility NPI/CCN, financial assumptions ($28.50/min OR overhead), 4 ORs, RBAC MFA, 12 payers & 14 vendors.'
  );
  const [overheadInput, setOverheadInput] = useState('28.5');
  const [burdenInput, setBurdenInput] = useState('24');
  const [turnoverInput, setTurnoverInput] = useState('15');
  const [orCountInput, setOrCountInput] = useState('4');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [prof, tel, dom, itm, chg, rns, sgn] = await Promise.all([
        getFcfgProfile(facilityId),
        getFcfgTelemetry(facilityId),
        getFcfgDomains(facilityId),
        getFcfgItems(facilityId, { domain_code: domainFilter, item_status: statusFilter }),
        getFcfgChangeLogs(facilityId),
        getFcfgRuns(facilityId),
        getFcfgSignoffs(facilityId),
      ]);
      setProfile(prof);
      setTelemetry(tel);
      setDomains(dom);
      setItems(itm);
      setChangeLogs(chg);
      setRuns(rns);
      setSignoffs(sgn);
      if (prof) {
        setOverheadInput(String(prof.or_overhead_per_min_usd));
        setBurdenInput(String(prof.labor_burden_pct));
        setTurnoverInput(String(prof.default_turnover_min));
        setOrCountInput(String(prof.active_or_count));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Facility Configuration telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, domainFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunValidation = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeFcfgValidationRun(facilityId, {
        executed_by: 'admin@naplessurgery.com',
      });
      setBannerMsg(
        `Config Validation ${run.run_code}: ${run.items_valid}/${run.items_checked} items VALID (${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute configuration validation.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectFcfgDriftProbe(
        facilityId,
        probeItemId,
        targetStatus,
        targetStatus === 'INVALID'
          ? `Config Drift Probe on ${probeItemId}: Unmapped payer or invalid assumption detected.`
          : null
      );
      setBannerMsg(
        targetStatus === 'INVALID'
          ? `Injected config drift on ${res.item_code}; CFO configuration approval is now blocked.`
          : `Restored ${res.item_code} to VALID status.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update config drift probe.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      await updateFcfgProfile(facilityId, {
        or_overhead_per_min_usd: Number(overheadInput),
        labor_burden_pct: Number(burdenInput),
        default_turnover_min: Number(turnoverInput),
        active_or_count: Number(orCountInput),
      });
      setBannerMsg('Updated Facility Financial Assumptions & OR Parameters (audit entry sealed).');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update facility configuration.');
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
      const res = await approveFcfgSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded configuration sign-off stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Configuration sign-off blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="fcfg-container">
        <div className="fcfg-loading">Loading Phase J1 Facility Configuration Console...</div>
      </div>
    );
  }

  return (
    <div className="fcfg-container">
      <div className="fcfg-header-bar">
        <div>
          <h2 className="fcfg-title">
            <Building2 size={20} /> Phase J1: Facility Configuration &amp; Financial Assumptions
          </h2>
          <p className="fcfg-subtitle">
            Centralized governance for Facility Settings, Financial Assumptions, Operating Rooms, Users/RBAC, Payers &amp; Vendors.
          </p>
        </div>
        <div className="fcfg-header-actions">
          <button type="button" className="fcfg-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="fcfg-btn-primary" onClick={handleRunValidation} disabled={busy}>
            <Play size={15} /> Validate Configuration
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="fcfg-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="fcfg-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="fcfg-kpi-strip">
        <div className="fcfg-kpi-card">
          <div className="fcfg-kpi-label">Domains Valid</div>
          <div className="fcfg-kpi-value">
            {telemetry?.domains_valid ?? 0} / {telemetry?.domains_total ?? 5}
          </div>
        </div>
        <div className="fcfg-kpi-card">
          <div className="fcfg-kpi-label">Items Valid</div>
          <div className="fcfg-kpi-value">
            {telemetry?.items_valid ?? 0} / {telemetry?.items_total ?? 10}
          </div>
        </div>
        <div className="fcfg-kpi-card">
          <div className="fcfg-kpi-label">OR Overhead / Min</div>
          <div className="fcfg-kpi-value">${telemetry?.or_overhead_per_min_usd ?? 28.5}</div>
        </div>
        <div className="fcfg-kpi-card">
          <div className="fcfg-kpi-label">Active ORs</div>
          <div className="fcfg-kpi-value">{telemetry?.active_or_count ?? 4}</div>
        </div>
        <div className="fcfg-kpi-card">
          <div className="fcfg-kpi-label">Config Health</div>
          <div className={`fcfg-kpi-value ${telemetry?.health_status === 'VALIDATED' ? 'fcfg-ok' : 'fcfg-fail'}`}>
            {telemetry?.health_status || 'VALIDATED'}
          </div>
        </div>
      </div>

      <div className="fcfg-panel">
        <h3 className="fcfg-section-title">5-Domain Facility Configuration Audit</h3>
        <div className="fcfg-domain-grid">
          {domains.map((dom) => (
            <div key={dom.id} className={`fcfg-domain-card ${dom.gate_status === 'VALID' ? 'pass' : 'fail'}`}>
              <div className="fcfg-domain-top">
                <span className="fcfg-domain-name">{dom.domain_name}</span>
                <span className={`fcfg-badge ${dom.gate_status === 'VALID' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="fcfg-domain-meta">Owner: {dom.owner_role}</div>
              <div className="fcfg-domain-meta">
                Controls: {dom.valid_items}/{dom.total_items} VALID
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="fcfg-split-grid">
        <div className="fcfg-panel">
          <div className="fcfg-panel-header">
            <h3 className="fcfg-section-title">Configuration Baseline Items ({items.length})</h3>
            <div className="fcfg-filters">
              <select
                className="fcfg-select"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
              >
                <option value="ALL">All 5 Domains</option>
                {CANONICAL_FCFG_DOMAINS.map((d) => (
                  <option key={d} value={d}>{d.replace('DOMAIN_', '')}</option>
                ))}
              </select>
              <select
                className="fcfg-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="VALID">VALID</option>
                <option value="INVALID">INVALID</option>
              </select>
            </div>
          </div>

          <div className="fcfg-table-wrap">
            <table className="fcfg-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Scope</th>
                  <th>Setting &amp; Value</th>
                  <th>Severity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="fcfg-mono">{item.item_code}</td>
                    <td>{item.config_scope}</td>
                    <td>
                      <div className="fcfg-item-title">{item.item_title}</div>
                      <div className="fcfg-item-sub">{item.configured_value}</div>
                    </td>
                    <td>{item.severity}</td>
                    <td>
                      <span className={`fcfg-badge ${item.item_status === 'VALID' ? 'pass' : 'fail'}`}>
                        {item.item_status === 'VALID' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {item.item_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="fcfg-side-col">
          <div className="fcfg-panel">
            <h3 className="fcfg-section-title">
              <ShieldCheck size={16} /> Financial &amp; OR Assumptions
            </h3>
            <form onSubmit={handleSaveProfile} className="fcfg-form">
              <div className="fcfg-form-row">
                <label className="fcfg-field">
                  <span>OR Overhead ($/min)</span>
                  <input
                    type="number"
                    step="0.5"
                    className="fcfg-input"
                    value={overheadInput}
                    onChange={(e) => setOverheadInput(e.target.value)}
                  />
                </label>
                <label className="fcfg-field">
                  <span>Labor Burden (%)</span>
                  <input
                    type="number"
                    className="fcfg-input"
                    value={burdenInput}
                    onChange={(e) => setBurdenInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="fcfg-form-row">
                <label className="fcfg-field">
                  <span>Turnover Buffer (min)</span>
                  <input
                    type="number"
                    className="fcfg-input"
                    value={turnoverInput}
                    onChange={(e) => setTurnoverInput(e.target.value)}
                  />
                </label>
                <label className="fcfg-field">
                  <span>Active ORs</span>
                  <input
                    type="number"
                    className="fcfg-input"
                    value={orCountInput}
                    onChange={(e) => setOrCountInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="fcfg-meta-line">
                NPI: <span className="fcfg-mono">{profile?.npi_number}</span> · Secret:{' '}
                <span className="fcfg-mono">{profile?.fcfg_secret_masked}</span>
              </div>
              <button type="submit" className="fcfg-btn-secondary" disabled={busy}>
                Save Assumptions
              </button>
            </form>
          </div>

          <div className="fcfg-panel">
            <h3 className="fcfg-section-title">
              <Bug size={16} /> Config Drift Probe
            </h3>
            <p className="fcfg-helper">
              Simulate configuration drift to verify fail-closed CFO gating, or restore back to VALID.
            </p>
            <div className="fcfg-probe-row">
              <select
                className="fcfg-select"
                value={probeItemId}
                onChange={(e) => setProbeItemId(e.target.value)}
              >
                {items.map((i) => (
                  <option key={i.id} value={i.item_code}>
                    {i.item_code} ({i.config_scope})
                  </option>
                ))}
              </select>
            </div>
            <div className="fcfg-btn-row">
              <button type="button" className="fcfg-btn-danger" onClick={() => handleProbe('INVALID')} disabled={busy}>
                Inject Drift
              </button>
              <button type="button" className="fcfg-btn-secondary" onClick={() => handleProbe('VALID')} disabled={busy}>
                Restore Valid
              </button>
            </div>
          </div>

          <div className="fcfg-panel">
            <h3 className="fcfg-section-title">
              <Award size={16} /> 2-Stage Config Sign-Off
            </h3>
            <textarea
              className="fcfg-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="fcfg-btn-row">
              <button
                type="button"
                className="fcfg-btn-secondary"
                onClick={() => handleSignoff('FACILITY_ADMIN_VERIFIED')}
                disabled={busy}
              >
                1. Admin Verify
              </button>
              <button
                type="button"
                className="fcfg-btn-primary"
                onClick={() => handleSignoff('CFO_CONFIG_APPROVED')}
                disabled={busy}
              >
                2. CFO Approve
              </button>
            </div>
            <div className="fcfg-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="fcfg-signoff-item">
                  <div className="fcfg-signoff-stage">{sg.approval_stage}</div>
                  <div className="fcfg-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="fcfg-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="fcfg-panel">
            <h3 className="fcfg-section-title">Audit Change Log ({changeLogs.length})</h3>
            <div className="fcfg-chg-list">
              {changeLogs.slice(0, 4).map((c) => (
                <div key={c.id} className="fcfg-chg-item">
                  <div className="fcfg-chg-top">
                    <span className="fcfg-mono">{c.change_code}</span>
                    <span className={`fcfg-badge ${c.change_status === 'DRIFT_DETECTED' ? 'fail' : 'pass'}`}>
                      {c.change_status}
                    </span>
                  </div>
                  <div className="fcfg-item-sub">
                    {c.item_code}: {c.before_value} -&gt; {c.after_value}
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

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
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
  CANONICAL_DMIG_DOMAINS,
  getDmigConfig,
  updateDmigConfig,
  getDmigTelemetry,
  getDmigDomains,
  getDmigItems,
  getDmigExceptions,
  getDmigRuns,
  getDmigSignoffs,
  executeDmigReconciliationRun,
  injectDmigVarianceProbe,
  approveDmigSignoff,
} from '../lib/dataMigrationChecklistService';
import './DataMigrationChecklistView.css';

export default function DataMigrationChecklistView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [items, setItems] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [domainFilter, setDomainFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeItemId, setProbeItemId] = useState('DMIG-RCM-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified 100% source-to-target row-count parity (20,781 rows) and $0.00 financial ledger variance across all 5 migration domains.'
  );
  const [maxUsdInput, setMaxUsdInput] = useState('0.01');
  const [minMatchInput, setMinMatchInput] = useState('99.5');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, itm, exc, rns, sgn] = await Promise.all([
        getDmigConfig(facilityId),
        getDmigTelemetry(facilityId),
        getDmigDomains(facilityId),
        getDmigItems(facilityId, { domain_code: domainFilter, item_status: statusFilter }),
        getDmigExceptions(facilityId),
        getDmigRuns(facilityId),
        getDmigSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setItems(itm);
      setExceptions(exc);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setMaxUsdInput(String(cfg.max_financial_variance_usd));
        setMinMatchInput(String(cfg.min_match_rate_pct));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Data Migration telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, domainFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunReconciliation = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeDmigReconciliationRun(facilityId, {
        executed_by: 'data_eng@ascanalyst.com',
      });
      setBannerMsg(
        `Reconciliation ${run.run_code}: ${run.total_target_rows}/${run.total_source_rows} rows matched, $${run.net_variance_usd.toFixed(2)} variance (${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute reconciliation run.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectDmigVarianceProbe(
        facilityId,
        probeItemId,
        targetStatus,
        targetStatus === 'FAIL' ? 125.5 : 0
      );
      setBannerMsg(
        targetStatus === 'FAIL'
          ? `Injected variance on ${res.item_code} ($${res.financial_variance_usd.toFixed(2)}); CFO migration approval is now blocked.`
          : `Reconciled ${res.item_code} back to $0.00 variance and PASS status.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update migration variance probe.');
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
      await updateDmigConfig(facilityId, {
        max_financial_variance_usd: Number(maxUsdInput),
        min_match_rate_pct: Number(minMatchInput),
      });
      setBannerMsg('Updated Data Migration Reconciliation thresholds.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update reconciliation thresholds.');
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
      const res = await approveDmigSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded migration sign-off stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Migration sign-off blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="dmig-container">
        <div className="dmig-loading">Loading Phase J2 Data Migration Checklist Console...</div>
      </div>
    );
  }

  return (
    <div className="dmig-container">
      <div className="dmig-header-bar">
        <div>
          <h2 className="dmig-title">
            <ArrowRightLeft size={20} /> Phase J2: Data Migration &amp; Reconciliation Checklist
          </h2>
          <p className="dmig-subtitle">
            Source-to-target row parity, 837/835 &amp; A/R financial tie-out (&lt;= $0.01), FK integrity &amp; cutover sign-off.
          </p>
        </div>
        <div className="dmig-header-actions">
          <button type="button" className="dmig-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="dmig-btn-primary" onClick={handleRunReconciliation} disabled={busy}>
            <Play size={15} /> Run Reconciliation Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="dmig-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="dmig-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="dmig-kpi-strip">
        <div className="dmig-kpi-card">
          <div className="dmig-kpi-label">Domains Reconciled</div>
          <div className="dmig-kpi-value">
            {telemetry?.domains_reconciled ?? 0} / {telemetry?.domains_total ?? 5}
          </div>
        </div>
        <div className="dmig-kpi-card">
          <div className="dmig-kpi-label">Checks Passing</div>
          <div className="dmig-kpi-value">
            {telemetry?.items_passed ?? 0} / {telemetry?.items_total ?? 10}
          </div>
        </div>
        <div className="dmig-kpi-card">
          <div className="dmig-kpi-label">Target / Source Rows</div>
          <div className="dmig-kpi-value">
            {telemetry?.total_target_rows ?? 0} / {telemetry?.total_source_rows ?? 0}
          </div>
        </div>
        <div className="dmig-kpi-card">
          <div className="dmig-kpi-label">Net Variance</div>
          <div className="dmig-kpi-value">${(telemetry?.net_variance_usd ?? 0).toFixed(2)}</div>
        </div>
        <div className="dmig-kpi-card">
          <div className="dmig-kpi-label">Migration Health</div>
          <div className={`dmig-kpi-value ${telemetry?.health_status === 'RECONCILED' ? 'dmig-ok' : 'dmig-fail'}`}>
            {telemetry?.health_status || 'RECONCILED'}
          </div>
        </div>
      </div>

      <div className="dmig-panel">
        <h3 className="dmig-section-title">5-Domain Data Migration &amp; Tie-Out Status</h3>
        <div className="dmig-domain-grid">
          {domains.map((dom) => (
            <div key={dom.id} className={`dmig-domain-card ${dom.gate_status === 'RECONCILED' ? 'pass' : 'fail'}`}>
              <div className="dmig-domain-top">
                <span className="dmig-domain-name">{dom.domain_name}</span>
                <span className={`dmig-badge ${dom.gate_status === 'RECONCILED' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="dmig-domain-meta">Source: {dom.source_system}</div>
              <div className="dmig-domain-meta">
                Checks: {dom.reconciled_items}/{dom.total_items} PASS
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="dmig-split-grid">
        <div className="dmig-panel">
          <div className="dmig-panel-header">
            <h3 className="dmig-section-title">Reconciliation Checklist ({items.length})</h3>
            <div className="dmig-filters">
              <select
                className="dmig-select"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
              >
                <option value="ALL">All 5 Domains</option>
                {CANONICAL_DMIG_DOMAINS.map((d) => (
                  <option key={d} value={d}>{d.replace('MIG_', '')}</option>
                ))}
              </select>
              <select
                className="dmig-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
          </div>

          <div className="dmig-table-wrap">
            <table className="dmig-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Entity</th>
                  <th>Check &amp; Parity</th>
                  <th>Variance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="dmig-mono">{item.item_code}</td>
                    <td>{item.entity_scope}</td>
                    <td>
                      <div className="dmig-item-title">{item.item_title}</div>
                      <div className="dmig-item-sub">
                        Rows: {item.target_count}/{item.source_count} · {item.reconciliation_rule}
                      </div>
                    </td>
                    <td className="dmig-mono">${Number(item.financial_variance_usd).toFixed(2)}</td>
                    <td>
                      <span className={`dmig-badge ${item.item_status === 'PASS' ? 'pass' : 'fail'}`}>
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

        <div className="dmig-side-col">
          <div className="dmig-panel">
            <h3 className="dmig-section-title">
              <Bug size={16} /> Reconciliation Variance Probe
            </h3>
            <p className="dmig-helper">
              Inject a row-count or dollar tie-out variance to verify fail-closed CFO gating, or reconcile back to $0.00.
            </p>
            <div className="dmig-probe-row">
              <select
                className="dmig-select"
                value={probeItemId}
                onChange={(e) => setProbeItemId(e.target.value)}
              >
                {items.map((i) => (
                  <option key={i.id} value={i.item_code}>
                    {i.item_code} ({i.entity_scope})
                  </option>
                ))}
              </select>
            </div>
            <div className="dmig-btn-row">
              <button type="button" className="dmig-btn-danger" onClick={() => handleProbe('FAIL')} disabled={busy}>
                Inject Variance
              </button>
              <button type="button" className="dmig-btn-secondary" onClick={() => handleProbe('PASS')} disabled={busy}>
                Reconcile to $0.00
              </button>
            </div>
          </div>

          <div className="dmig-panel">
            <h3 className="dmig-section-title">
              <ShieldCheck size={16} /> Reconciliation Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="dmig-form">
              <div className="dmig-form-row">
                <label className="dmig-field">
                  <span>Max Variance ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    className="dmig-input"
                    value={maxUsdInput}
                    onChange={(e) => setMaxUsdInput(e.target.value)}
                  />
                </label>
                <label className="dmig-field">
                  <span>Min Match Rate (%)</span>
                  <input
                    type="number"
                    step="0.1"
                    className="dmig-input"
                    value={minMatchInput}
                    onChange={(e) => setMinMatchInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="dmig-meta-line">
                ETL Token: <span className="dmig-mono">{config?.dmig_secret_masked}</span>
              </div>
              <button type="submit" className="dmig-btn-secondary" disabled={busy}>
                Save Tolerance Policy
              </button>
            </form>
          </div>

          <div className="dmig-panel">
            <h3 className="dmig-section-title">
              <Award size={16} /> 2-Stage Cutover Sign-Off
            </h3>
            <textarea
              className="dmig-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="dmig-btn-row">
              <button
                type="button"
                className="dmig-btn-secondary"
                onClick={() => handleSignoff('DATA_ENG_RECONCILED')}
                disabled={busy}
              >
                1. Data Eng Reconcile
              </button>
              <button
                type="button"
                className="dmig-btn-primary"
                onClick={() => handleSignoff('CFO_MIGRATION_APPROVED')}
                disabled={busy}
              >
                2. CFO Cutover Approve
              </button>
            </div>
            <div className="dmig-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="dmig-signoff-item">
                  <div className="dmig-signoff-stage">{sg.approval_stage}</div>
                  <div className="dmig-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="dmig-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="dmig-panel">
            <h3 className="dmig-section-title">Exception Log ({exceptions.length})</h3>
            <div className="dmig-exc-list">
              {exceptions.map((ex) => (
                <div key={ex.id} className="dmig-exc-item">
                  <div className="dmig-exc-top">
                    <span className="dmig-mono">{ex.exception_code}</span>
                    <span className={`dmig-badge ${ex.exception_status === 'RESOLVED' ? 'pass' : 'fail'}`}>
                      {ex.exception_status}
                    </span>
                  </div>
                  <div className="dmig-item-sub">
                    {ex.item_code} (${Number(ex.variance_usd).toFixed(2)}) — {ex.summary}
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

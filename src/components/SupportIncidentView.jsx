import React, { useCallback, useEffect, useState } from 'react';
import {
  History,
  Play,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Award,
  RefreshCw,
  Bug,
  PlusCircle,
} from 'lucide-react';
import {
  CANONICAL_SUP_SEVERITIES,
  getSupConfig,
  updateSupConfig,
  getSupTelemetry,
  getSupDomains,
  getSupTickets,
  getSupLogs,
  getSupRuns,
  getSupSignoffs,
  createSupTicket,
  executeSupSlaRun,
  injectSupIncidentProbe,
  approveSupSignoff,
} from '../lib/supportAndIncidentService';
import './SupportIncidentView.css';

export default function SupportIncidentView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [logs, setLogs] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [sevFilter, setSevFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [newTitle, setNewTitle] = useState('');
  const [newSeverity, setNewSeverity] = useState('SEV2_HIGH');
  const [probeTicketId, setProbeTicketId] = useState('INC-1003');
  const [signoffNotes, setSignoffNotes] = useState(
    'All SEV1/SEV2 incidents mitigated and closed within SLA with blameless RCA published.'
  );
  const [sev1SlaInput, setSev1SlaInput] = useState('15');
  const [sev2SlaInput, setSev2SlaInput] = useState('60');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, tkt, lgs, rns, sgn] = await Promise.all([
        getSupConfig(facilityId),
        getSupTelemetry(facilityId),
        getSupDomains(facilityId),
        getSupTickets(facilityId, { severity: sevFilter, ticket_status: statusFilter }),
        getSupLogs(facilityId),
        getSupRuns(facilityId),
        getSupSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setTickets(tkt);
      setLogs(lgs);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setSev1SlaInput(String(cfg.sev1_response_sla_min));
        setSev2SlaInput(String(cfg.sev2_response_sla_min));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Support & Incident telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, sevFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunAudit = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeSupSlaRun(facilityId, {
        executed_by: 'inc_cmdr@ascanalyst.com',
      });
      setBannerMsg(
        `SLA Audit ${run.run_code}: ${run.tickets_within_sla}/${run.tickets_audited} within SLA (${run.sla_compliance_pct}%, ${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute SLA audit.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await createSupTicket(facilityId, {
        ticket_title: newTitle,
        severity: newSeverity,
        reporter_email: 'admin@naplessurgery.com',
      });
      setBannerMsg(`Opened ${res.ticket_code} (${res.severity}) routed to ${res.escalation_tier}.`);
      setNewTitle('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to open support ticket.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectSupIncidentProbe(facilityId, probeTicketId, targetStatus);
      setBannerMsg(
        targetStatus === 'OPEN'
          ? `Escalated active ${res.severity} incident on ${res.ticket_code}; VP Ops closure is now blocked.`
          : `Closed ${res.ticket_code} with postmortem RCA completed.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update incident probe.');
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
      await updateSupConfig(facilityId, {
        sev1_response_sla_min: Number(sev1SlaInput),
        sev2_response_sla_min: Number(sev2SlaInput),
      });
      setBannerMsg('Updated Support & Incident Response SLA Policy.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update SLA policy.');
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
      const res = await approveSupSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded incident closure stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Incident closure blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="sup-container">
        <div className="sup-loading">Loading Phase J4 Support &amp; Incident Console...</div>
      </div>
    );
  }

  return (
    <div className="sup-container">
      <div className="sup-header-bar">
        <div>
          <h2 className="sup-title">
            <History size={20} /> Phase J4: Support Triage, Escalation &amp; Incident Process
          </h2>
          <p className="sup-subtitle">
            SEV1-SEV4 intake triage, L1-&gt;L3 on-call escalation routing, response SLAs &amp; postmortem RCA closure.
          </p>
        </div>
        <div className="sup-header-actions">
          <button type="button" className="sup-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="sup-btn-primary" onClick={handleRunAudit} disabled={busy}>
            <Play size={15} /> Run SLA Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="sup-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="sup-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="sup-kpi-strip">
        <div className="sup-kpi-card">
          <div className="sup-kpi-label">Domains Nominal</div>
          <div className="sup-kpi-value">
            {telemetry?.domains_nominal ?? 0} / {telemetry?.domains_total ?? 5}
          </div>
        </div>
        <div className="sup-kpi-card">
          <div className="sup-kpi-label">Tickets Closed</div>
          <div className="sup-kpi-value">
            {telemetry?.tickets_closed ?? 0} / {telemetry?.tickets_total ?? 10}
          </div>
        </div>
        <div className="sup-kpi-card">
          <div className="sup-kpi-label">SLA Compliance</div>
          <div className="sup-kpi-value">{telemetry?.sla_compliance_pct ?? 100}%</div>
        </div>
        <div className="sup-kpi-card">
          <div className="sup-kpi-label">Open SEV1 / SEV2</div>
          <div className="sup-kpi-value">{telemetry?.open_sev1_sev2 ?? 0}</div>
        </div>
        <div className="sup-kpi-card">
          <div className="sup-kpi-label">Ops Health</div>
          <div className={`sup-kpi-value ${telemetry?.health_status === 'NOMINAL' ? 'sup-ok' : 'sup-fail'}`}>
            {telemetry?.health_status || 'NOMINAL'}
          </div>
        </div>
      </div>

      <div className="sup-panel">
        <h3 className="sup-section-title">5-Stage Support &amp; Incident Lifecycle</h3>
        <div className="sup-domain-grid">
          {domains.map((dom) => (
            <div key={dom.id} className={`sup-domain-card ${dom.gate_status === 'NOMINAL' ? 'pass' : 'fail'}`}>
              <div className="sup-domain-top">
                <span className="sup-domain-name">{dom.domain_name}</span>
                <span className={`sup-badge ${dom.gate_status === 'NOMINAL' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="sup-domain-meta">Owner: {dom.owner_role}</div>
              <div className="sup-domain-meta">
                Closed: {dom.closed_tickets}/{dom.total_tickets} · Open SEV1/2: {dom.open_sev1_sev2}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="sup-split-grid">
        <div className="sup-panel">
          <div className="sup-panel-header">
            <h3 className="sup-section-title">Support &amp; Incident Queue ({tickets.length})</h3>
            <div className="sup-filters">
              <select
                className="sup-select"
                value={sevFilter}
                onChange={(e) => setSevFilter(e.target.value)}
              >
                <option value="ALL">All Severities</option>
                {CANONICAL_SUP_SEVERITIES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                className="sup-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="CLOSED">CLOSED</option>
                <option value="OPEN">OPEN</option>
              </select>
            </div>
          </div>

          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Severity / Tier</th>
                  <th>Incident &amp; RCA</th>
                  <th>Resp</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="sup-mono">{t.ticket_code}</td>
                    <td>
                      <div className="sup-mono">{t.severity}</div>
                      <div className="sup-item-sub">{t.escalation_tier}</div>
                    </td>
                    <td>
                      <div className="sup-item-title">{t.ticket_title}</div>
                      <div className="sup-item-sub">
                        RCA: {t.rca_completed ? 'Complete' : 'Pending'} · {t.reporter_email}
                      </div>
                    </td>
                    <td className="sup-mono">{t.response_min}m</td>
                    <td>
                      <span className={`sup-badge ${t.ticket_status === 'CLOSED' ? 'pass' : 'fail'}`}>
                        {t.ticket_status === 'CLOSED' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {t.ticket_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="sup-side-col">
          <div className="sup-panel">
            <h3 className="sup-section-title">
              <PlusCircle size={16} /> Triage New Incident / Ticket
            </h3>
            <form onSubmit={handleCreateTicket} className="sup-form">
              <label className="sup-field">
                <span>Incident Summary</span>
                <input
                  type="text"
                  className="sup-input"
                  placeholder="e.g. Clearinghouse 835 SFTP timeout"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </label>
              <label className="sup-field">
                <span>Severity</span>
                <select
                  className="sup-select"
                  value={newSeverity}
                  onChange={(e) => setNewSeverity(e.target.value)}
                >
                  {CANONICAL_SUP_SEVERITIES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <button type="submit" className="sup-btn-primary" disabled={busy}>
                <PlusCircle size={14} /> Open &amp; Route Ticket
              </button>
            </form>
          </div>

          <div className="sup-panel">
            <h3 className="sup-section-title">
              <Bug size={16} /> Incident Escalation Probe
            </h3>
            <p className="sup-helper">
              Simulate an active SEV1/SEV2 outage to verify fail-closed VP Ops closure, or close with RCA.
            </p>
            <div className="sup-probe-row">
              <select
                className="sup-select"
                value={probeTicketId}
                onChange={(e) => setProbeTicketId(e.target.value)}
              >
                {tickets.map((t) => (
                  <option key={t.id} value={t.ticket_code}>
                    {t.ticket_code} ({t.severity})
                  </option>
                ))}
              </select>
            </div>
            <div className="sup-btn-row">
              <button type="button" className="sup-btn-danger" onClick={() => handleProbe('OPEN')} disabled={busy}>
                Escalate Active
              </button>
              <button type="button" className="sup-btn-secondary" onClick={() => handleProbe('CLOSED')} disabled={busy}>
                Close with RCA
              </button>
            </div>
          </div>

          <div className="sup-panel">
            <h3 className="sup-section-title">
              <ShieldCheck size={16} /> Response SLA Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="sup-form">
              <div className="sup-form-row">
                <label className="sup-field">
                  <span>SEV1 SLA (min)</span>
                  <input
                    type="number"
                    className="sup-input"
                    value={sev1SlaInput}
                    onChange={(e) => setSev1SlaInput(e.target.value)}
                  />
                </label>
                <label className="sup-field">
                  <span>SEV2 SLA (min)</span>
                  <input
                    type="number"
                    className="sup-input"
                    value={sev2SlaInput}
                    onChange={(e) => setSev2SlaInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="sup-meta-line">
                On-Call Token: <span className="sup-mono">{config?.sup_secret_masked}</span>
              </div>
              <button type="submit" className="sup-btn-secondary" disabled={busy}>
                Save SLA Policy
              </button>
            </form>
          </div>

          <div className="sup-panel">
            <h3 className="sup-section-title">
              <Award size={16} /> 2-Stage Incident Closure
            </h3>
            <textarea
              className="sup-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="sup-btn-row">
              <button
                type="button"
                className="sup-btn-secondary"
                onClick={() => handleSignoff('INCIDENT_CMDR_VERIFIED')}
                disabled={busy}
              >
                1. Incident Cmdr Verify
              </button>
              <button
                type="button"
                className="sup-btn-primary"
                onClick={() => handleSignoff('VP_OPS_CLOSED')}
                disabled={busy}
              >
                2. VP Ops Close Cycle
              </button>
            </div>
            <div className="sup-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="sup-signoff-item">
                  <div className="sup-signoff-stage">{sg.approval_stage}</div>
                  <div className="sup-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="sup-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="sup-panel">
            <h3 className="sup-section-title">Escalation Audit Log ({logs.length})</h3>
            <div className="sup-log-list">
              {logs.slice(0, 4).map((l) => (
                <div key={l.id} className="sup-log-item">
                  <div className="sup-log-top">
                    <span className="sup-mono">{l.event_code}</span>
                    <span className={`sup-badge ${l.event_status === 'RESOLVED' ? 'pass' : 'fail'}`}>
                      {l.event_status}
                    </span>
                  </div>
                  <div className="sup-item-sub">
                    {l.action_type} — {l.summary}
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

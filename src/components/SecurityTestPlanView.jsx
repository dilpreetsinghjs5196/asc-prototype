import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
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
  CANONICAL_SEC_SUITES,
  getSecConfig,
  updateSecConfig,
  getSecTelemetry,
  getSecSuites,
  getSecCases,
  getSecFindings,
  getSecRuns,
  getSecSignoffs,
  executeSecScanRun,
  injectSecVulnerabilityProbe,
  approveSecSignoff,
} from '../lib/securityTestPlanService';
import './SecurityTestPlanView.css';

export default function SecurityTestPlanView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [suites, setSuites] = useState([]);
  const [cases, setCases] = useState([]);
  const [findings, setFindings] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [suiteFilter, setSuiteFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeCaseId, setProbeCaseId] = useState('SEC-DAST-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified SAST, DAST, SCA, Pentest & Remediation SLA suites with zero open Critical/High vulnerabilities.'
  );
  const [critSlaInput, setCritSlaInput] = useState('24');
  const [highSlaInput, setHighSlaInput] = useState('72');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, ste, tcs, fnd, rns, sgn] = await Promise.all([
        getSecConfig(facilityId),
        getSecTelemetry(facilityId),
        getSecSuites(facilityId),
        getSecCases(facilityId, { suite_code: suiteFilter, case_status: statusFilter }),
        getSecFindings(facilityId),
        getSecRuns(facilityId),
        getSecSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setSuites(ste);
      setCases(tcs);
      setFindings(fnd);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setCritSlaInput(String(cfg.critical_remediation_sla_hours));
        setHighSlaInput(String(cfg.high_remediation_sla_hours));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Security Test Plan telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, suiteFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunScan = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeSecScanRun(facilityId, { executed_by: 'sec_eng@naplessurgery.com' });
      setBannerMsg(
        `Security Scan ${run.run_code} completed: ${run.cases_passed}/${run.cases_executed} controls PASS (${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute security scan.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectSecVulnerabilityProbe(
        facilityId,
        probeCaseId,
        targetStatus,
        targetStatus === 'FAIL'
          ? `Vulnerability Probe on ${probeCaseId}: Exploitable P0/P1 finding flagged.`
          : null
      );
      setBannerMsg(
        targetStatus === 'FAIL'
          ? `Injected open P0/P1 vulnerability on ${res.case_code}; CISO sign-off is now blocked.`
          : `Remediated finding on ${res.case_code} and restored PASS status.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update security probe.');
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
      await updateSecConfig(facilityId, {
        critical_remediation_sla_hours: Number(critSlaInput),
        high_remediation_sla_hours: Number(highSlaInput),
      });
      setBannerMsg('Updated Security Remediation SLA thresholds.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update security SLA thresholds.');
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
      const res = await approveSecSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded security sign-off stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Security sign-off blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="sec-container">
        <div className="sec-loading">Loading Phase IB Security Test Plan Console...</div>
      </div>
    );
  }

  return (
    <div className="sec-container">
      <div className="sec-header-bar">
        <div>
          <h2 className="sec-title">
            <ShieldAlert size={20} /> Phase IB: Security Test Plan, Pentest &amp; Remediation SLA
          </h2>
          <p className="sec-subtitle">
            SAST secret scanning, DAST OWASP probes, dependency CVE audits, penetration testing &amp; remediation SLA gating.
          </p>
        </div>
        <div className="sec-header-actions">
          <button type="button" className="sec-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="sec-btn-primary" onClick={handleRunScan} disabled={busy}>
            <Play size={15} /> Run Security Scan Suite
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="sec-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="sec-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="sec-kpi-strip">
        <div className="sec-kpi-card">
          <div className="sec-kpi-label">Suites Passing</div>
          <div className="sec-kpi-value">
            {telemetry?.suites_passing ?? 0} / {telemetry?.suites_total ?? 5}
          </div>
        </div>
        <div className="sec-kpi-card">
          <div className="sec-kpi-label">Controls Passing</div>
          <div className="sec-kpi-value">
            {telemetry?.cases_passing ?? 0} / {telemetry?.cases_total ?? 10}
          </div>
        </div>
        <div className="sec-kpi-card">
          <div className="sec-kpi-label">Open Crit / High</div>
          <div className="sec-kpi-value">{telemetry?.open_critical_high ?? 0}</div>
        </div>
        <div className="sec-kpi-card">
          <div className="sec-kpi-label">Gate Status</div>
          <div className={`sec-kpi-value ${telemetry?.gate_result === 'PASS' ? 'sec-ok' : 'sec-fail'}`}>
            {telemetry?.gate_result || 'PASS'}
          </div>
        </div>
        <div className="sec-kpi-card">
          <div className="sec-kpi-label">Security Health</div>
          <div className="sec-kpi-value">{telemetry?.health_status || 'HEALTHY'}</div>
        </div>
      </div>

      <div className="sec-panel">
        <h3 className="sec-section-title">5-Domain Security &amp; Pentest Coverage</h3>
        <div className="sec-suite-grid">
          {suites.map((st) => (
            <div key={st.id} className={`sec-suite-card ${st.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
              <div className="sec-suite-top">
                <span className="sec-suite-name">{st.suite_name}</span>
                <span className={`sec-badge ${st.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
                  {st.gate_status}
                </span>
              </div>
              <div className="sec-suite-meta">Domain: {st.security_domain}</div>
              <div className="sec-suite-meta">
                Controls: {st.passed_cases}/{st.total_cases} PASS
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="sec-split-grid">
        <div className="sec-panel">
          <div className="sec-panel-header">
            <h3 className="sec-section-title">Security Test Cases ({cases.length})</h3>
            <div className="sec-filters">
              <select
                className="sec-select"
                value={suiteFilter}
                onChange={(e) => setSuiteFilter(e.target.value)}
              >
                <option value="ALL">All 5 Suites</option>
                {CANONICAL_SEC_SUITES.map((s) => (
                  <option key={s} value={s}>{s.replace('SUITE_SEC_', '')}</option>
                ))}
              </select>
              <select
                className="sec-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
          </div>

          <div className="sec-table-wrap">
            <table className="sec-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>OWASP / Ref</th>
                  <th>Control</th>
                  <th>Severity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <td className="sec-mono">{c.case_code}</td>
                    <td>{c.owasp_category}</td>
                    <td>
                      <div className="sec-case-title">{c.case_title}</div>
                      <div className="sec-case-sub">{c.observed_result}</div>
                    </td>
                    <td>{c.severity}</td>
                    <td>
                      <span className={`sec-badge ${c.case_status === 'PASS' ? 'pass' : 'fail'}`}>
                        {c.case_status === 'PASS' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {c.case_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="sec-side-col">
          <div className="sec-panel">
            <h3 className="sec-section-title">
              <Bug size={16} /> Vulnerability &amp; Pentest Probe
            </h3>
            <p className="sec-helper">
              Simulate an open P0/P1 vulnerability to verify fail-closed CISO gating, or remediate back to PASS.
            </p>
            <div className="sec-probe-row">
              <select
                className="sec-select"
                value={probeCaseId}
                onChange={(e) => setProbeCaseId(e.target.value)}
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.case_code}>
                    {c.case_code} ({c.severity})
                  </option>
                ))}
              </select>
            </div>
            <div className="sec-btn-row">
              <button type="button" className="sec-btn-danger" onClick={() => handleProbe('FAIL')} disabled={busy}>
                Inject Vulnerability
              </button>
              <button type="button" className="sec-btn-secondary" onClick={() => handleProbe('PASS')} disabled={busy}>
                Remediate &amp; Re-Test
              </button>
            </div>
          </div>

          <div className="sec-panel">
            <h3 className="sec-section-title">
              <ShieldCheck size={16} /> Remediation SLA Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="sec-form">
              <div className="sec-form-row">
                <label className="sec-field">
                  <span>Critical SLA (hrs)</span>
                  <input
                    type="number"
                    className="sec-input"
                    value={critSlaInput}
                    onChange={(e) => setCritSlaInput(e.target.value)}
                  />
                </label>
                <label className="sec-field">
                  <span>High SLA (hrs)</span>
                  <input
                    type="number"
                    className="sec-input"
                    value={highSlaInput}
                    onChange={(e) => setHighSlaInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="sec-meta-line">
                Scanner Token: <span className="sec-mono">{config?.sec_secret_masked}</span>
              </div>
              <button type="submit" className="sec-btn-secondary" disabled={busy}>
                Save Remediation SLA
              </button>
            </form>
          </div>

          <div className="sec-panel">
            <h3 className="sec-section-title">
              <Award size={16} /> 2-Stage CISO Sign-Off
            </h3>
            <textarea
              className="sec-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="sec-btn-row">
              <button
                type="button"
                className="sec-btn-secondary"
                onClick={() => handleSignoff('SEC_ENGINEER_VERIFIED')}
                disabled={busy}
              >
                1. Sec Engineer Verify
              </button>
              <button
                type="button"
                className="sec-btn-primary"
                onClick={() => handleSignoff('CISO_GO_LIVE_APPROVED')}
                disabled={busy}
              >
                2. CISO Go-Live
              </button>
            </div>
            <div className="sec-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="sec-signoff-item">
                  <div className="sec-signoff-stage">{sg.approval_stage}</div>
                  <div className="sec-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="sec-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="sec-panel">
            <h3 className="sec-section-title">Findings &amp; Remediation Log ({findings.length})</h3>
            <div className="sec-finding-list">
              {findings.map((f) => (
                <div key={f.id} className="sec-finding-item">
                  <div className="sec-finding-top">
                    <span className="sec-mono">{f.finding_code} · CVSS {f.cvss_score}</span>
                    <span className={`sec-badge ${f.remediation_status === 'REMEDIATED' ? 'pass' : 'fail'}`}>
                      {f.remediation_status}
                    </span>
                  </div>
                  <div className="sec-case-sub">
                    {f.case_code} ({f.severity}) — {f.summary}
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

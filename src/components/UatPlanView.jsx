import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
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
  CANONICAL_UAT_PERSONAS,
  getUatConfig,
  updateUatConfig,
  getUatTelemetry,
  getUatPersonaTracks,
  getUatScenarios,
  getUatDefects,
  getUatRuns,
  getUatSignoffs,
  executeUatCycleRun,
  injectUatDefectProbe,
  approveUatSignoff,
} from '../lib/uatPlanService';
import './UatPlanView.css';

export default function UatPlanView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [defects, setDefects] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [personaFilter, setPersonaFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [probeScenarioId, setProbeScenarioId] = useState('UAT-SCH-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified all 7 ASC persona tracks (Admin, Scheduler, Billing, Coder, Finance, Clinical, Surgeon) with zero P0/P1 defects.'
  );
  const [minCovInput, setMinCovInput] = useState('100');
  const [maxP0Input, setMaxP0Input] = useState('0');
  const [maxP1Input, setMaxP1Input] = useState('0');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, trk, scn, def, rns, sgn] = await Promise.all([
        getUatConfig(facilityId),
        getUatTelemetry(facilityId),
        getUatPersonaTracks(facilityId),
        getUatScenarios(facilityId, { persona_code: personaFilter, scenario_status: statusFilter }),
        getUatDefects(facilityId),
        getUatRuns(facilityId),
        getUatSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setTracks(trk);
      setScenarios(scn);
      setDefects(def);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setMinCovInput(String(cfg.min_persona_coverage_pct));
        setMaxP0Input(String(cfg.max_open_p0_defects));
        setMaxP1Input(String(cfg.max_open_p1_defects));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load UAT Plan telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, personaFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunCycle = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeUatCycleRun(facilityId, { executed_by: 'uat_lead@naplessurgery.com' });
      setBannerMsg(
        `UAT Cycle ${run.run_code} completed: ${run.scenarios_passed}/${run.scenarios_executed} scenarios PASS across ${run.personas_covered}/7 personas (${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute UAT cycle.');
    } finally {
      setBusy(false);
    }
  };

  const handleInjectProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectUatDefectProbe(
        facilityId,
        probeScenarioId,
        targetStatus,
        targetStatus === 'FAIL'
          ? `UAT Blocker Probe on ${probeScenarioId}: Persona workflow assertion failed.`
          : null
      );
      setBannerMsg(
        targetStatus === 'FAIL'
          ? `Injected P0/P1 UAT blocker on ${res.scenario_code}; Executive Go-Live sign-off is now blocked.`
          : `Resolved UAT blocker on ${res.scenario_code} and restored PASS status.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update UAT defect probe.');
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
      await updateUatConfig(facilityId, {
        min_persona_coverage_pct: Number(minCovInput),
        max_open_p0_defects: Number(maxP0Input),
        max_open_p1_defects: Number(maxP1Input),
      });
      setBannerMsg('Updated UAT Go-Live gate thresholds.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update UAT thresholds.');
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
      const res = await approveUatSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded UAT sign-off stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'UAT sign-off blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="uat-container">
        <div className="uat-loading">Loading Phase IA UAT Plan Console...</div>
      </div>
    );
  }

  return (
    <div className="uat-container">
      <div className="uat-header-bar">
        <div>
          <h2 className="uat-title">
            <Users size={20} /> Phase IA: Multi-Persona UAT Plan &amp; Go-Live Sign-Off
          </h2>
          <p className="uat-subtitle">
            End-to-end User Acceptance Testing across Admin, Scheduler, Billing, Coder, Finance, Clinical &amp; Surgeon roles.
          </p>
        </div>
        <div className="uat-header-actions">
          <button type="button" className="uat-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="uat-btn-primary" onClick={handleRunCycle} disabled={busy}>
            <Play size={15} /> Run Full UAT Cycle
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="uat-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="uat-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="uat-kpi-strip">
        <div className="uat-kpi-card">
          <div className="uat-kpi-label">Personas Passing</div>
          <div className="uat-kpi-value">
            {telemetry?.personas_passing ?? 0} / {telemetry?.personas_total ?? 7}
          </div>
        </div>
        <div className="uat-kpi-card">
          <div className="uat-kpi-label">Scenarios Passing</div>
          <div className="uat-kpi-value">
            {telemetry?.scenarios_passing ?? 0} / {telemetry?.scenarios_total ?? 14}
          </div>
        </div>
        <div className="uat-kpi-card">
          <div className="uat-kpi-label">Open P0 / P1 Defects</div>
          <div className="uat-kpi-value">{telemetry?.open_p0_p1_defects ?? 0}</div>
        </div>
        <div className="uat-kpi-card">
          <div className="uat-kpi-label">Gate Status</div>
          <div className={`uat-kpi-value ${telemetry?.gate_result === 'PASS' ? 'uat-ok' : 'uat-fail'}`}>
            {telemetry?.gate_result || 'PASS'}
          </div>
        </div>
        <div className="uat-kpi-card">
          <div className="uat-kpi-label">Health</div>
          <div className="uat-kpi-value">{telemetry?.health_status || 'HEALTHY'}</div>
        </div>
      </div>

      <div className="uat-panel">
        <h3 className="uat-section-title">7-Persona UAT Track Coverage</h3>
        <div className="uat-persona-grid">
          {tracks.map((trk) => (
            <div key={trk.id} className={`uat-persona-card ${trk.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
              <div className="uat-persona-top">
                <span className="uat-persona-name">{trk.persona_label}</span>
                <span className={`uat-badge ${trk.gate_status === 'PASS' ? 'pass' : 'fail'}`}>
                  {trk.gate_status}
                </span>
              </div>
              <div className="uat-persona-meta">Role: {trk.role_owner}</div>
              <div className="uat-persona-meta">
                Scenarios: {trk.passed_scenarios}/{trk.total_scenarios} PASS
              </div>
              <div className="uat-persona-meta">Owner: {trk.reviewer_email}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="uat-split-grid">
        <div className="uat-panel">
          <div className="uat-panel-header">
            <h3 className="uat-section-title">UAT Scenarios ({scenarios.length})</h3>
            <div className="uat-filters">
              <select
                className="uat-select"
                value={personaFilter}
                onChange={(e) => setPersonaFilter(e.target.value)}
              >
                <option value="ALL">All 7 Personas</option>
                {CANONICAL_UAT_PERSONAS.map((p) => (
                  <option key={p} value={p}>{p.replace('PERSONA_', '')}</option>
                ))}
              </select>
              <select
                className="uat-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
          </div>

          <div className="uat-table-wrap">
            <table className="uat-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Persona</th>
                  <th>Scenario</th>
                  <th>Severity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.id}>
                    <td className="uat-mono">{s.scenario_code}</td>
                    <td>{s.persona_code.replace('PERSONA_', '')}</td>
                    <td>
                      <div className="uat-scn-title">{s.scenario_title}</div>
                      <div className="uat-scn-sub">{s.actual_outcome}</div>
                    </td>
                    <td>{s.severity}</td>
                    <td>
                      <span className={`uat-badge ${s.scenario_status === 'PASS' ? 'pass' : 'fail'}`}>
                        {s.scenario_status === 'PASS' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {s.scenario_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="uat-side-col">
          <div className="uat-panel">
            <h3 className="uat-section-title">
              <Bug size={16} /> UAT Blocker Probe
            </h3>
            <p className="uat-helper">
              Simulate a persona UAT failure to verify fail-closed go-live gating, or resolve back to PASS.
            </p>
            <div className="uat-probe-row">
              <select
                className="uat-select"
                value={probeScenarioId}
                onChange={(e) => setProbeScenarioId(e.target.value)}
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.scenario_code}>
                    {s.scenario_code} ({s.persona_code.replace('PERSONA_', '')})
                  </option>
                ))}
              </select>
            </div>
            <div className="uat-btn-row">
              <button type="button" className="uat-btn-danger" onClick={() => handleInjectProbe('FAIL')} disabled={busy}>
                Inject UAT Blocker
              </button>
              <button type="button" className="uat-btn-secondary" onClick={() => handleInjectProbe('PASS')} disabled={busy}>
                Resolve to PASS
              </button>
            </div>
          </div>

          <div className="uat-panel">
            <h3 className="uat-section-title">
              <ShieldCheck size={16} /> UAT Gate Thresholds
            </h3>
            <form onSubmit={handleSaveConfig} className="uat-form">
              <label className="uat-field">
                <span>Min Persona Coverage (%)</span>
                <input
                  type="number"
                  className="uat-input"
                  value={minCovInput}
                  onChange={(e) => setMinCovInput(e.target.value)}
                />
              </label>
              <div className="uat-form-row">
                <label className="uat-field">
                  <span>Max Open P0</span>
                  <input
                    type="number"
                    className="uat-input"
                    value={maxP0Input}
                    onChange={(e) => setMaxP0Input(e.target.value)}
                  />
                </label>
                <label className="uat-field">
                  <span>Max Open P1</span>
                  <input
                    type="number"
                    className="uat-input"
                    value={maxP1Input}
                    onChange={(e) => setMaxP1Input(e.target.value)}
                  />
                </label>
              </div>
              <div className="uat-meta-line">
                Secret: <span className="uat-mono">{config?.uat_secret_masked}</span>
              </div>
              <button type="submit" className="uat-btn-secondary" disabled={busy}>
                Save Gate Policy
              </button>
            </form>
          </div>

          <div className="uat-panel">
            <h3 className="uat-section-title">
              <Award size={16} /> 2-Stage Go-Live Sign-Off
            </h3>
            <textarea
              className="uat-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="uat-btn-row">
              <button
                type="button"
                className="uat-btn-secondary"
                onClick={() => handleSignoff('UAT_LEAD_VERIFIED')}
                disabled={busy}
              >
                1. UAT Lead Verify
              </button>
              <button
                type="button"
                className="uat-btn-primary"
                onClick={() => handleSignoff('EXECUTIVE_GO_LIVE_APPROVED')}
                disabled={busy}
              >
                2. Executive Go-Live
              </button>
            </div>
            <div className="uat-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="uat-signoff-item">
                  <div className="uat-signoff-stage">{sg.approval_stage}</div>
                  <div className="uat-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="uat-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="uat-panel">
            <h3 className="uat-section-title">Defect Log ({defects.length})</h3>
            <div className="uat-defect-list">
              {defects.map((d) => (
                <div key={d.id} className="uat-defect-item">
                  <div className="uat-defect-top">
                    <span className="uat-mono">{d.defect_code}</span>
                    <span className={`uat-badge ${d.defect_status === 'RESOLVED' ? 'pass' : 'fail'}`}>
                      {d.defect_status}
                    </span>
                  </div>
                  <div className="uat-scn-sub">
                    {d.scenario_code} ({d.severity}) — {d.summary}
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

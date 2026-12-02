import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardList,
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
  CANONICAL_ONB_MILESTONES,
  CANONICAL_RESPONSIBILITY_PARTIES,
  getOnbConfig,
  updateOnbConfig,
  getOnbTelemetry,
  getOnbMilestones,
  getOnbTasks,
  getOnbBlockers,
  getOnbRuns,
  getOnbSignoffs,
  executeOnbReadinessRun,
  injectOnbBlockerProbe,
  approveOnbSignoff,
} from '../lib/customerOnboardingService';
import './CustomerOnboardingView.css';

export default function CustomerOnboardingView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [milestones, setMilestones] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [blockers, setBlockers] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [milestoneFilter, setMilestoneFilter] = useState('ALL');
  const [partyFilter, setPartyFilter] = useState('ALL');
  const [probeTaskId, setProbeTaskId] = useState('ONB-CON-01');
  const [signoffNotes, setSignoffNotes] = useState(
    'Verified all 5 onboarding milestones (10/10 tasks) across ASC Customer and Implementation teams with $0.00 parallel run variance.'
  );
  const [targetDaysInput, setTargetDaysInput] = useState('30');
  const [maxP0Input, setMaxP0Input] = useState('0');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, ms, tsk, blk, rns, sgn] = await Promise.all([
        getOnbConfig(facilityId),
        getOnbTelemetry(facilityId),
        getOnbMilestones(facilityId),
        getOnbTasks(facilityId, { milestone_code: milestoneFilter, responsibility_party: partyFilter }),
        getOnbBlockers(facilityId),
        getOnbRuns(facilityId),
        getOnbSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setMilestones(ms);
      setTasks(tsk);
      setBlockers(blk);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setTargetDaysInput(String(cfg.target_go_live_days));
        setMaxP0Input(String(cfg.max_open_p0_blockers));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load Customer Onboarding telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, milestoneFilter, partyFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunAudit = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeOnbReadinessRun(facilityId, {
        executed_by: 'impl_lead@ascanalyst.com',
      });
      setBannerMsg(
        `Onboarding Readiness ${run.run_code}: ${run.tasks_completed}/${run.tasks_evaluated} tasks COMPLETE (${run.completion_pct}%, ${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute onboarding readiness audit.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectOnbBlockerProbe(
        facilityId,
        probeTaskId,
        targetStatus,
        targetStatus === 'BLOCKED'
          ? `Onboarding Blocker Probe on ${probeTaskId}: Required customer/connector deliverable pending.`
          : null
      );
      setBannerMsg(
        targetStatus === 'BLOCKED'
          ? `Injected onboarding blocker on ${res.task_code}; Customer Go-Live acceptance is now blocked.`
          : `Resolved blocker on ${res.task_code} and restored COMPLETE status.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update onboarding blocker probe.');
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
      await updateOnbConfig(facilityId, {
        target_go_live_days: Number(targetDaysInput),
        max_open_p0_blockers: Number(maxP0Input),
      });
      setBannerMsg('Updated Customer Onboarding SLA policy.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update onboarding SLA policy.');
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
      const res = await approveOnbSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded onboarding sign-off stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Onboarding sign-off blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="onb-container">
        <div className="onb-loading">Loading Phase J0 Customer Onboarding Console...</div>
      </div>
    );
  }

  return (
    <div className="onb-container">
      <div className="onb-header-bar">
        <div>
          <h2 className="onb-title">
            <ClipboardList size={20} /> Phase J0: Customer Onboarding Workflow &amp; Milestones
          </h2>
          <p className="onb-subtitle">
            30-day ASC go-live playbook across Contract/BAA, Connectors, Master Data, Parallel Run &amp; CSM Handoff.
          </p>
        </div>
        <div className="onb-header-actions">
          <button type="button" className="onb-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="onb-btn-primary" onClick={handleRunAudit} disabled={busy}>
            <Play size={15} /> Run Readiness Audit
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="onb-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="onb-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="onb-kpi-strip">
        <div className="onb-kpi-card">
          <div className="onb-kpi-label">Milestones Complete</div>
          <div className="onb-kpi-value">
            {telemetry?.milestones_complete ?? 0} / {telemetry?.milestones_total ?? 5}
          </div>
        </div>
        <div className="onb-kpi-card">
          <div className="onb-kpi-label">Tasks Completed</div>
          <div className="onb-kpi-value">
            {telemetry?.tasks_completed ?? 0} / {telemetry?.tasks_total ?? 10}
          </div>
        </div>
        <div className="onb-kpi-card">
          <div className="onb-kpi-label">Completion</div>
          <div className="onb-kpi-value">{telemetry?.completion_pct ?? 100}%</div>
        </div>
        <div className="onb-kpi-card">
          <div className="onb-kpi-label">Open P0 Blockers</div>
          <div className="onb-kpi-value">{telemetry?.open_p0_blockers ?? 0}</div>
        </div>
        <div className="onb-kpi-card">
          <div className="onb-kpi-label">Track Health</div>
          <div className={`onb-kpi-value ${telemetry?.health_status === 'ON_TRACK' ? 'onb-ok' : 'onb-fail'}`}>
            {telemetry?.health_status || 'ON_TRACK'}
          </div>
        </div>
      </div>

      <div className="onb-panel">
        <h3 className="onb-section-title">5-Stage 30-Day Onboarding Milestones</h3>
        <div className="onb-milestone-grid">
          {milestones.map((ms) => (
            <div key={ms.id} className={`onb-milestone-card ${ms.gate_status === 'COMPLETE' ? 'pass' : 'fail'}`}>
              <div className="onb-milestone-top">
                <span className="onb-milestone-name">{ms.milestone_name}</span>
                <span className={`onb-badge ${ms.gate_status === 'COMPLETE' ? 'pass' : 'fail'}`}>
                  {ms.gate_status}
                </span>
              </div>
              <div className="onb-milestone-meta">Owner: {ms.owner_party} · Day {ms.target_day}</div>
              <div className="onb-milestone-meta">
                Tasks: {ms.completed_tasks}/{ms.total_tasks} COMPLETE
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="onb-split-grid">
        <div className="onb-panel">
          <div className="onb-panel-header">
            <h3 className="onb-section-title">Onboarding Tasks &amp; RACI ({tasks.length})</h3>
            <div className="onb-filters">
              <select
                className="onb-select"
                value={milestoneFilter}
                onChange={(e) => setMilestoneFilter(e.target.value)}
              >
                <option value="ALL">All 5 Milestones</option>
                {CANONICAL_ONB_MILESTONES.map((m) => (
                  <option key={m} value={m}>{m.replace('MILESTONE_', '')}</option>
                ))}
              </select>
              <select
                className="onb-select"
                value={partyFilter}
                onChange={(e) => setPartyFilter(e.target.value)}
              >
                <option value="ALL">All RACI Parties</option>
                {CANONICAL_RESPONSIBILITY_PARTIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="onb-table-wrap">
            <table className="onb-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>RACI / Day</th>
                  <th>Task &amp; Evidence</th>
                  <th>Severity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="onb-mono">{t.task_code}</td>
                    <td>
                      <div>{t.responsibility_party}</div>
                      <div className="onb-task-sub">Day {t.due_day} · {t.owner_role}</div>
                    </td>
                    <td>
                      <div className="onb-task-title">{t.task_title}</div>
                      <div className="onb-task-sub">{t.evidence_note}</div>
                    </td>
                    <td>{t.severity}</td>
                    <td>
                      <span className={`onb-badge ${t.task_status === 'COMPLETE' ? 'pass' : 'fail'}`}>
                        {t.task_status === 'COMPLETE' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {t.task_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="onb-side-col">
          <div className="onb-panel">
            <h3 className="onb-section-title">
              <Bug size={16} /> Onboarding Blocker Probe
            </h3>
            <p className="onb-helper">
              Simulate a stalled onboarding task to verify fail-closed go-live blocking, or resolve back to COMPLETE.
            </p>
            <div className="onb-probe-row">
              <select
                className="onb-select"
                value={probeTaskId}
                onChange={(e) => setProbeTaskId(e.target.value)}
              >
                {tasks.map((t) => (
                  <option key={t.id} value={t.task_code}>
                    {t.task_code} ({t.responsibility_party})
                  </option>
                ))}
              </select>
            </div>
            <div className="onb-btn-row">
              <button type="button" className="onb-btn-danger" onClick={() => handleProbe('BLOCKED')} disabled={busy}>
                Inject Blocker
              </button>
              <button type="button" className="onb-btn-secondary" onClick={() => handleProbe('COMPLETE')} disabled={busy}>
                Mark Complete
              </button>
            </div>
          </div>

          <div className="onb-panel">
            <h3 className="onb-section-title">
              <ShieldCheck size={16} /> Onboarding SLA Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="onb-form">
              <div className="onb-form-row">
                <label className="onb-field">
                  <span>Target Go-Live (days)</span>
                  <input
                    type="number"
                    className="onb-input"
                    value={targetDaysInput}
                    onChange={(e) => setTargetDaysInput(e.target.value)}
                  />
                </label>
                <label className="onb-field">
                  <span>Max Open P0</span>
                  <input
                    type="number"
                    className="onb-input"
                    value={maxP0Input}
                    onChange={(e) => setMaxP0Input(e.target.value)}
                  />
                </label>
              </div>
              <div className="onb-meta-line">
                Workspace Token: <span className="onb-mono">{config?.onb_secret_masked}</span>
              </div>
              <button type="submit" className="onb-btn-secondary" disabled={busy}>
                Save Onboarding Policy
              </button>
            </form>
          </div>

          <div className="onb-panel">
            <h3 className="onb-section-title">
              <Award size={16} /> 2-Stage Go-Live Handoff Sign-Off
            </h3>
            <textarea
              className="onb-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="onb-btn-row">
              <button
                type="button"
                className="onb-btn-secondary"
                onClick={() => handleSignoff('IMPL_LEAD_VERIFIED')}
                disabled={busy}
              >
                1. Impl Lead Verify
              </button>
              <button
                type="button"
                className="onb-btn-primary"
                onClick={() => handleSignoff('CUSTOMER_GO_LIVE_ACCEPTED')}
                disabled={busy}
              >
                2. Customer Accept Go-Live
              </button>
            </div>
            <div className="onb-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="onb-signoff-item">
                  <div className="onb-signoff-stage">{sg.approval_stage}</div>
                  <div className="onb-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="onb-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="onb-panel">
            <h3 className="onb-section-title">Blocker Log ({blockers.length})</h3>
            <div className="onb-blocker-list">
              {blockers.map((b) => (
                <div key={b.id} className="onb-blocker-item">
                  <div className="onb-blocker-top">
                    <span className="onb-mono">{b.blocker_code}</span>
                    <span className={`onb-badge ${b.blocker_status === 'RESOLVED' ? 'pass' : 'fail'}`}>
                      {b.blocker_status}
                    </span>
                  </div>
                  <div className="onb-task-sub">
                    {b.task_code} ({b.severity}) — {b.summary}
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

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
  UserPlus,
} from 'lucide-react';
import {
  CANONICAL_URS_ROLES,
  getUrsConfig,
  updateUrsConfig,
  getUrsTelemetry,
  getUrsDomains,
  getUrsAssignments,
  getUrsLogs,
  getUrsRuns,
  getUrsSignoffs,
  inviteUrsUser,
  executeUrsAccessReviewRun,
  injectUrsViolationProbe,
  approveUrsSignoff,
} from '../lib/userAndRoleSetupService';
import './UserRoleSetupView.css';

export default function UserRoleSetupView({ facilityId }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [logs, setLogs] = useState([]);
  const [runs, setRuns] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('scheduler');
  const [probeId, setProbeId] = useState('URS-IAM-08');
  const [signoffNotes, setSignoffNotes] = useState(
    'Certified all facility user assignments with 100% MFA enforcement and zero Segregation of Duties conflicts.'
  );
  const [expiryInput, setExpiryInput] = useState('48');
  const [cadenceInput, setCadenceInput] = useState('90');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [cfg, tel, dom, asg, lgs, rns, sgn] = await Promise.all([
        getUrsConfig(facilityId),
        getUrsTelemetry(facilityId),
        getUrsDomains(facilityId),
        getUrsAssignments(facilityId, { assigned_role: roleFilter, review_status: statusFilter }),
        getUrsLogs(facilityId),
        getUrsRuns(facilityId),
        getUrsSignoffs(facilityId),
      ]);
      setConfig(cfg);
      setTelemetry(tel);
      setDomains(dom);
      setAssignments(asg);
      setLogs(lgs);
      setRuns(rns);
      setSignoffs(sgn);
      if (cfg) {
        setExpiryInput(String(cfg.invite_expiry_hours));
        setCadenceInput(String(cfg.access_review_cadence_days));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load User & Role Setup telemetry.');
    } finally {
      setLoading(false);
    }
  }, [facilityId, roleFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunReview = async () => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const run = await executeUrsAccessReviewRun(facilityId, {
        executed_by: 'admin@naplessurgery.com',
      });
      setBannerMsg(
        `Access Review ${run.run_code}: ${run.users_certified}/${run.users_reviewed} users CERTIFIED (${run.mfa_compliance_pct}% MFA, ${run.gate_result}).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to execute access review.');
    } finally {
      setBusy(false);
    }
  };

  const handleInviteUser = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await inviteUrsUser(facilityId, {
        user_email: inviteEmail,
        assigned_role: inviteRole,
        actor_email: 'admin@naplessurgery.com',
      });
      setBannerMsg(`Invited ${res.user_email} with role '${res.assigned_role}' (MFA enforced).`);
      setInviteEmail('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to invite user.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (targetStatus) => {
    setBusy(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await injectUrsViolationProbe(facilityId, probeId, targetStatus);
      setBannerMsg(
        targetStatus === 'FLAGGED'
          ? `Flagged MFA/access violation on ${res.user_email}; CISO certification is now blocked.`
          : `Recertified ${res.user_email} with MFA enabled.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update access probe.');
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
      await updateUrsConfig(facilityId, {
        invite_expiry_hours: Number(expiryInput),
        access_review_cadence_days: Number(cadenceInput),
      });
      setBannerMsg('Updated IAM & Access-Review Governance Policy.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update IAM policy.');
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
      const res = await approveUrsSignoff(facilityId, latestRunId, stage, {
        notes: signoffNotes,
      });
      setBannerMsg(`Recorded IAM certification stage: ${res.approval_stage} by ${res.actor_email}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || 'IAM certification blocked.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !telemetry) {
    return (
      <div className="urs-container">
        <div className="urs-loading">Loading Phase J3 User &amp; Role Setup Console...</div>
      </div>
    );
  }

  return (
    <div className="urs-container">
      <div className="urs-header-bar">
        <div>
          <h2 className="urs-title">
            <Users size={20} /> Phase J3: User Invitation, Role Assignment &amp; Access Review
          </h2>
          <p className="urs-subtitle">
            Least-privilege RBAC provisioning, Segregation of Duties (SoD), MFA enforcement &amp; quarterly recertification.
          </p>
        </div>
        <div className="urs-header-actions">
          <button type="button" className="urs-btn-secondary" onClick={loadAll} disabled={busy}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="urs-btn-primary" onClick={handleRunReview} disabled={busy}>
            <Play size={15} /> Run Access Review
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="urs-alert-error">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="urs-alert-success">
          <CheckCircle2 size={16} /> <span>{bannerMsg}</span>
        </div>
      )}

      <div className="urs-kpi-strip">
        <div className="urs-kpi-card">
          <div className="urs-kpi-label">IAM Domains</div>
          <div className="urs-kpi-value">
            {telemetry?.domains_compliant ?? 0} / {telemetry?.domains_total ?? 5}
          </div>
        </div>
        <div className="urs-kpi-card">
          <div className="urs-kpi-label">Users Certified</div>
          <div className="urs-kpi-value">
            {telemetry?.users_certified ?? 0} / {telemetry?.users_total ?? 10}
          </div>
        </div>
        <div className="urs-kpi-card">
          <div className="urs-kpi-label">MFA Compliance</div>
          <div className="urs-kpi-value">{telemetry?.mfa_compliance_pct ?? 100}%</div>
        </div>
        <div className="urs-kpi-card">
          <div className="urs-kpi-label">Flagged Users</div>
          <div className="urs-kpi-value">{telemetry?.users_flagged ?? 0}</div>
        </div>
        <div className="urs-kpi-card">
          <div className="urs-kpi-label">IAM Health</div>
          <div className={`urs-kpi-value ${telemetry?.health_status === 'COMPLIANT' ? 'urs-ok' : 'urs-fail'}`}>
            {telemetry?.health_status || 'COMPLIANT'}
          </div>
        </div>
      </div>

      <div className="urs-panel">
        <h3 className="urs-section-title">5-Domain Access Governance &amp; SoD Status</h3>
        <div className="urs-domain-grid">
          {domains.map((dom) => (
            <div key={dom.id} className={`urs-domain-card ${dom.gate_status === 'COMPLIANT' ? 'pass' : 'fail'}`}>
              <div className="urs-domain-top">
                <span className="urs-domain-name">{dom.domain_name}</span>
                <span className={`urs-badge ${dom.gate_status === 'COMPLIANT' ? 'pass' : 'fail'}`}>
                  {dom.gate_status}
                </span>
              </div>
              <div className="urs-domain-meta">Owner: {dom.owner_role}</div>
              <div className="urs-domain-meta">
                Controls: {dom.compliant_controls}/{dom.total_controls} COMPLIANT
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="urs-split-grid">
        <div className="urs-panel">
          <div className="urs-panel-header">
            <h3 className="urs-section-title">User &amp; Role Assignments ({assignments.length})</h3>
            <div className="urs-filters">
              <select
                className="urs-select"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="ALL">All Roles</option>
                {CANONICAL_URS_ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <select
                className="urs-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="CERTIFIED">CERTIFIED</option>
                <option value="FLAGGED">FLAGGED</option>
              </select>
            </div>
          </div>

          <div className="urs-table-wrap">
            <table className="urs-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>User &amp; Invite</th>
                  <th>Role</th>
                  <th>MFA / Login</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td className="urs-mono">{a.assignment_code}</td>
                    <td>
                      <div className="urs-item-title">{a.user_email}</div>
                      <div className="urs-item-sub">Invite: {a.invite_status}</div>
                    </td>
                    <td className="urs-mono">{a.assigned_role}</td>
                    <td>
                      <div>{a.mfa_enabled ? 'MFA ON' : 'MFA OFF'}</div>
                      <div className="urs-item-sub">{a.last_login_days_ago}d ago</div>
                    </td>
                    <td>
                      <span className={`urs-badge ${a.review_status === 'CERTIFIED' ? 'pass' : 'fail'}`}>
                        {a.review_status === 'CERTIFIED' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {a.review_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="urs-side-col">
          <div className="urs-panel">
            <h3 className="urs-section-title">
              <UserPlus size={16} /> Invite User &amp; Assign Role
            </h3>
            <form onSubmit={handleInviteUser} className="urs-form">
              <label className="urs-field">
                <span>User Email</span>
                <input
                  type="email"
                  className="urs-input"
                  placeholder="new.staff@naplessurgery.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </label>
              <label className="urs-field">
                <span>RBAC Role</span>
                <select
                  className="urs-select"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                >
                  {CANONICAL_URS_ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </label>
              <button type="submit" className="urs-btn-primary" disabled={busy}>
                <UserPlus size={14} /> Send Invite
              </button>
            </form>
          </div>

          <div className="urs-panel">
            <h3 className="urs-section-title">
              <Bug size={16} /> Access Violation Probe
            </h3>
            <p className="urs-helper">
              Simulate an MFA/access violation to verify fail-closed CISO certification, or recertify cleanly.
            </p>
            <div className="urs-probe-row">
              <select
                className="urs-select"
                value={probeId}
                onChange={(e) => setProbeId(e.target.value)}
              >
                {assignments.map((a) => (
                  <option key={a.id} value={a.assignment_code}>
                    {a.assignment_code} ({a.assigned_role})
                  </option>
                ))}
              </select>
            </div>
            <div className="urs-btn-row">
              <button type="button" className="urs-btn-danger" onClick={() => handleProbe('FLAGGED')} disabled={busy}>
                Flag Violation
              </button>
              <button type="button" className="urs-btn-secondary" onClick={() => handleProbe('CERTIFIED')} disabled={busy}>
                Recertify User
              </button>
            </div>
          </div>

          <div className="urs-panel">
            <h3 className="urs-section-title">
              <ShieldCheck size={16} /> IAM Governance Policy
            </h3>
            <form onSubmit={handleSaveConfig} className="urs-form">
              <div className="urs-form-row">
                <label className="urs-field">
                  <span>Invite Expiry (hrs)</span>
                  <input
                    type="number"
                    className="urs-input"
                    value={expiryInput}
                    onChange={(e) => setExpiryInput(e.target.value)}
                  />
                </label>
                <label className="urs-field">
                  <span>Review Cadence (d)</span>
                  <input
                    type="number"
                    className="urs-input"
                    value={cadenceInput}
                    onChange={(e) => setCadenceInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="urs-meta-line">
                IAM Token: <span className="urs-mono">{config?.urs_secret_masked}</span>
              </div>
              <button type="submit" className="urs-btn-secondary" disabled={busy}>
                Save IAM Policy
              </button>
            </form>
          </div>

          <div className="urs-panel">
            <h3 className="urs-section-title">
              <Award size={16} /> 2-Stage Access Certification
            </h3>
            <textarea
              className="urs-textarea"
              rows={2}
              value={signoffNotes}
              onChange={(e) => setSignoffNotes(e.target.value)}
            />
            <div className="urs-btn-row">
              <button
                type="button"
                className="urs-btn-secondary"
                onClick={() => handleSignoff('IAM_ADMIN_REVIEWED')}
                disabled={busy}
              >
                1. IAM Admin Review
              </button>
              <button
                type="button"
                className="urs-btn-primary"
                onClick={() => handleSignoff('CISO_ACCESS_CERTIFIED')}
                disabled={busy}
              >
                2. CISO Certify Access
              </button>
            </div>
            <div className="urs-signoff-list">
              {signoffs.map((sg) => (
                <div key={sg.id} className="urs-signoff-item">
                  <div className="urs-signoff-stage">{sg.approval_stage}</div>
                  <div className="urs-signoff-meta">
                    {sg.actor_email} · {sg.actor_role}
                  </div>
                  <div className="urs-signoff-note">{sg.notes}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="urs-panel">
            <h3 className="urs-section-title">Access Review Audit Log ({logs.length})</h3>
            <div className="urs-log-list">
              {logs.slice(0, 4).map((l) => (
                <div key={l.id} className="urs-log-item">
                  <div className="urs-log-top">
                    <span className="urs-mono">{l.event_code}</span>
                    <span className={`urs-badge ${l.event_status === 'RESOLVED' ? 'pass' : 'fail'}`}>
                      {l.event_status}
                    </span>
                  </div>
                  <div className="urs-item-sub">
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

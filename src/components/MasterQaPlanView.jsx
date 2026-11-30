import React, { useState, useMemo, useEffect } from 'react';
import {
  FileCheck2,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Play,
  X,
  Server,
  ClipboardCheck,
  Lock
} from 'lucide-react';
import {
  CANONICAL_DEFECT_SEVERITIES,
  VALID_CERTIFICATION_TRANSITIONS,
  getMqaConfig,
  updateMqaConfig,
  getMqaTelemetry,
  getMqaDomains,
  getMqaTestRuns,
  getMqaReleaseBlockers,
  getMqaEnvironmentGates,
  getMqaSignoffs,
  executeMasterQaRun,
  logReleaseBlocker,
  resolveReleaseBlocker,
  authorizeProductionRelease,
  normalizeFacilityId
} from '../services/masterQaPlanService';
import './MasterQaPlanView.css';

const SEVERITY_BADGE_CLASS = {
  P0_CRITICAL: 'mqa-badge-rose',
  P1_HIGH: 'mqa-badge-amber',
  P2_MEDIUM: 'mqa-badge-sky',
  P3_LOW: 'mqa-badge-emerald'
};

export default function MasterQaPlanView({ activeFacility }) {
  const facilityId = useMemo(() => normalizeFacilityId(activeFacility), [activeFacility]);
  const facilityName = typeof activeFacility === 'object' && activeFacility?.name ? activeFacility.name : 'Naples Surgery Center';

  const [activeSubTab, setActiveSubTab] = useState('domains'); // 'domains' | 'blockers' | 'runs' | 'signoff'
  const [domainFilter, setDomainFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [newDefectSeverity, setNewDefectSeverity] = useState('P1_HIGH');
  const [newDefectDomain, setNewDefectDomain] = useState('FINANCIAL_RECON_I2');
  const [newDefectTitle, setNewDefectTitle] = useState('');
  const [certNote, setCertNote] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [banner, setBanner] = useState({ show: false, type: 'info', message: '' });
  const [refreshKey, setRefreshKey] = useState(0);

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [domains, setDomains] = useState([]);
  const [testRuns, setTestRuns] = useState([]);
  const [blockers, setBlockers] = useState([]);
  const [envGates, setEnvGates] = useState([]);
  const [signoffs, setSignoffs] = useState([]);

  const [draftConfig, setDraftConfig] = useState({
    block_release_on_p0: true,
    block_release_on_p1: true,
    min_domain_pass_rate_pct: 100,
    max_api_p95_ms: 400
  });

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const [cfg, tel, doms, runs, blks, envs] = await Promise.all([
          getMqaConfig(facilityId),
          getMqaTelemetry(facilityId),
          getMqaDomains(facilityId, { gate_status: domainFilter }),
          getMqaTestRuns(facilityId),
          getMqaReleaseBlockers(facilityId, { severity: severityFilter }),
          getMqaEnvironmentGates(facilityId)
        ]);
        const auds = runs[0] ? await getMqaSignoffs(facilityId, runs[0].id) : [];

        if (!isMounted) return;
        setConfig(cfg);
        setTelemetry(tel);
        setDomains(doms);
        setTestRuns(runs);
        setBlockers(blks);
        setEnvGates(envs);
        setSignoffs(auds);
        setDraftConfig({
          block_release_on_p0: cfg.block_release_on_p0,
          block_release_on_p1: cfg.block_release_on_p1,
          min_domain_pass_rate_pct: cfg.min_domain_pass_rate_pct,
          max_api_p95_ms: cfg.max_api_p95_ms
        });
      } catch (err) {
        if (isMounted) {
          setBanner({ show: true, type: 'error', message: `Failed to load Master QA Plan: ${err.message}` });
        }
      }
    }
    loadData();
    return () => { isMounted = false; };
  }, [facilityId, domainFilter, severityFilter, refreshKey]);

  const latestRun = testRuns[0] || null;
  const currentStage = signoffs[0]?.certification_stage || 'PENDING';
  const nextStages = VALID_CERTIFICATION_TRANSITIONS[currentStage] || [];

  const handleRunSuite = async () => {
    setIsRunning(true);
    try {
      const run = await executeMasterQaRun(facilityId, { git_branch: 'qa-works' });
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: 'success',
        message: `Executed verification run ${run.run_code}: ${run.tests_passed} passed · Status: ${run.release_readiness}`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    } finally {
      setIsRunning(false);
    }
  };

  const handleLogBlocker = async (e) => {
    e.preventDefault();
    try {
      const blk = await logReleaseBlocker(facilityId, {
        severity: newDefectSeverity,
        qa_domain_code: newDefectDomain,
        title: newDefectTitle
      });
      setNewDefectTitle('');
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: blk.blocks_release ? 'error' : 'success',
        message: `Logged ${blk.defect_code} (${blk.severity}). Release gate updated.`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleVerifyFixed = async (blockerId) => {
    try {
      const res = await resolveReleaseBlocker(facilityId, blockerId, { defect_status: 'VERIFIED_FIXED' });
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: 'success',
        message: `${res.defect_code} marked VERIFIED_FIXED cleanly.`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleAdvanceCert = async (targetStage) => {
    if (!latestRun) return;
    try {
      await authorizeProductionRelease(facilityId, latestRun.id, targetStage, {
        notes: certNote || `Certified ${targetStage} on ${latestRun.run_code}.`
      });
      setCertNote('');
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: 'success',
        message: `Release certification advanced to ${targetStage}.`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updateMqaConfig(facilityId, draftConfig);
      setIsConfigOpen(false);
      setRefreshKey(k => k + 1);
      setBanner({ show: true, type: 'success', message: 'Release gate policies & P0/P1 blocking rules updated.' });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  return (
    <div className="mqa-container">
      {/* Header Bar */}
      <div className="mqa-header-bar">
        <div className="mqa-header-title">
          <div className="mqa-title-icon"><FileCheck2 size={20} /></div>
          <div>
            <h2>Master QA Strategy & Production Release Readiness (I0)</h2>
            <p className="mqa-subtitle">
              {facilityName} · Cross-Domain Gate Matrix (I1–IC) · Deterministic P0/P1 Release Blockers & Dual Certification
            </p>
          </div>
        </div>
        <div className="mqa-header-actions">
          <button type="button" className="mqa-btn-secondary" onClick={() => setIsConfigOpen(true)}>
            <Sliders size={14} /> Gate Policies
          </button>
          <button type="button" className="mqa-btn-primary" onClick={handleRunSuite} disabled={isRunning}>
            <Play size={14} /> {isRunning ? 'Running Suite...' : 'Execute Verification Run'}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner.show && (
        <div className={`mqa-banner mqa-banner-${banner.type === 'error' ? 'error' : 'success'}`}>
          <div className="mqa-banner-content">
            {banner.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            <span>{banner.message}</span>
          </div>
          <button type="button" className="mqa-banner-close" onClick={() => setBanner({ ...banner, show: false })}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Telemetry Ribbon */}
      {telemetry && (
        <div className="mqa-telemetry-grid">
          <div className="mqa-kpi-card">
            <div className="mqa-kpi-label"><FileCheck2 size={14} /> Suite Pass Rate</div>
            <div className="mqa-kpi-value">{telemetry.tests_passed} Passed ({telemetry.pass_rate_pct}%)</div>
            <div className="mqa-kpi-meta">{telemetry.suites_executed} suites on `{telemetry.git_branch}`</div>
          </div>
          <div className="mqa-kpi-card">
            <div className="mqa-kpi-label"><ShieldCheck size={14} /> Domain Gates Passing</div>
            <div className="mqa-kpi-value">{telemetry.domains_passing} / {telemetry.domains_total}</div>
            <div className="mqa-kpi-meta">Target floor: {config?.min_domain_pass_rate_pct ?? 100}%</div>
          </div>
          <div className="mqa-kpi-card">
            <div className="mqa-kpi-label"><AlertTriangle size={14} /> Open P0/P1 Blockers</div>
            <div className="mqa-kpi-value">{telemetry.open_blocker_count} Blocking</div>
            <div className="mqa-kpi-meta">P0 & P1 strictly block production release</div>
          </div>
          <div className="mqa-kpi-card">
            <div className="mqa-kpi-label"><Lock size={14} /> Release Readiness</div>
            <div className="mqa-kpi-value-badge">
              <span className={`mqa-badge ${telemetry.release_readiness === 'GO_READY' ? 'mqa-badge-emerald' : 'mqa-badge-rose'}`}>
                {telemetry.release_readiness}
              </span>
            </div>
            <div className="mqa-kpi-meta mqa-mono-cell">
              {telemetry.latest_sync_seal ? `${telemetry.latest_sync_seal.slice(0, 22)}...` : 'No seal'}
            </div>
          </div>
        </div>
      )}

      {/* Subtabs & Filter Bar */}
      <div className="mqa-controls-bar">
        <div className="mqa-subtabs">
          <button
            type="button"
            className={`mqa-subtab ${activeSubTab === 'domains' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('domains')}
          >
            <ShieldCheck size={14} /> Domain Gates ({domains.length})
          </button>
          <button
            type="button"
            className={`mqa-subtab ${activeSubTab === 'blockers' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('blockers')}
          >
            <AlertTriangle size={14} /> Release Blockers ({blockers.length})
          </button>
          <button
            type="button"
            className={`mqa-subtab ${activeSubTab === 'runs' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('runs')}
          >
            <Server size={14} /> Runs & Env Gates ({testRuns.length + envGates.length})
          </button>
          <button
            type="button"
            className={`mqa-subtab ${activeSubTab === 'signoff' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('signoff')}
          >
            <ClipboardCheck size={14} /> Release Sign-Off ({signoffs.length})
          </button>
        </div>

        <div className="mqa-controls-right">
          {activeSubTab === 'domains' && (
            <select
              className="mqa-select"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              aria-label="Domain Gate Filter"
            >
              <option value="ALL">All Gate States</option>
              <option value="PASS">PASS</option>
              <option value="FAIL_BLOCKED">FAIL BLOCKED</option>
              <option value="PENDING">PENDING</option>
            </select>
          )}
          {activeSubTab === 'blockers' && (
            <select
              className="mqa-select"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              aria-label="Severity Filter"
            >
              <option value="ALL">All Severities</option>
              {CANONICAL_DEFECT_SEVERITIES.map(s => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Subtab 1: 11-Domain Matrix */}
      {activeSubTab === 'domains' && (
        <div className="mqa-card-panel">
          <h3>Phase 18 QA Coverage & Domain Gate Matrix (I0–IC)</h3>
          <div className="mqa-table-wrap">
            <table className="mqa-table">
              <thead>
                <tr>
                  <th>Phase</th>
                  <th>Domain Code</th>
                  <th>Scope & Invariants Covered</th>
                  <th>Owner</th>
                  <th>Passed / Total</th>
                  <th>Pass %</th>
                  <th>Open P0/P1</th>
                  <th>Gate</th>
                </tr>
              </thead>
              <tbody>
                {domains.map(d => (
                  <tr key={d.id}>
                    <td className="mqa-code">{d.phase_ref}</td>
                    <td className="mqa-code">{d.domain_code}</td>
                    <td className="mqa-item-title">{d.domain_title}</td>
                    <td>{d.owner_role}</td>
                    <td>{d.passed_cases} / {d.total_cases}</td>
                    <td className="mqa-code">{Number(d.pass_rate_pct).toFixed(1)}%</td>
                    <td className="mqa-code">{d.p0_open + d.p1_open}</td>
                    <td>
                      <span className={`mqa-badge ${d.gate_status === 'PASS' ? 'mqa-badge-emerald' : d.gate_status === 'PENDING' ? 'mqa-badge-amber' : 'mqa-badge-rose'}`}>
                        {d.gate_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 2: Release Blockers */}
      {activeSubTab === 'blockers' && (
        <div className="mqa-stack">
          <div className="mqa-card-panel">
            <h3>Release Blocker & Regression Defect Registry</h3>
            <div className="mqa-table-wrap">
              <table className="mqa-table">
                <thead>
                  <tr>
                    <th>Defect</th>
                    <th>Severity</th>
                    <th>Domain</th>
                    <th>Summary</th>
                    <th>Status</th>
                    <th>Blocks Release</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {blockers.map(b => (
                    <tr key={b.id}>
                      <td className="mqa-code">{b.defect_code}</td>
                      <td><span className={`mqa-badge ${SEVERITY_BADGE_CLASS[b.severity] || 'mqa-badge-sky'}`}>{b.severity}</span></td>
                      <td className="mqa-code">{b.qa_domain_code}</td>
                      <td>
                        <div className="mqa-item-title">{b.title}</div>
                        <div className="mqa-mono-cell">{b.reproduction_steps}</div>
                      </td>
                      <td>
                        <span className={`mqa-badge ${b.defect_status === 'VERIFIED_FIXED' ? 'mqa-badge-emerald' : 'mqa-badge-rose'}`}>
                          {b.defect_status}
                        </span>
                      </td>
                      <td className="mqa-code">{b.blocks_release ? 'YES — BLOCKED' : 'NO'}</td>
                      <td>
                        {b.defect_status === 'OPEN' && (
                          <button type="button" className="mqa-btn-secondary" onClick={() => handleVerifyFixed(b.id)}>
                            Verify Fixed
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form className="mqa-action-form" onSubmit={handleLogBlocker}>
              <h4>Log New QA Defect / Release Blocker</h4>
              <div className="mqa-action-row">
                <select
                  className="mqa-select"
                  value={newDefectSeverity}
                  onChange={(e) => setNewDefectSeverity(e.target.value)}
                >
                  {CANONICAL_DEFECT_SEVERITIES.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  className="mqa-select"
                  value={newDefectDomain}
                  onChange={(e) => setNewDefectDomain(e.target.value)}
                >
                  {domains.map(d => (
                    <option key={d.domain_code} value={d.domain_code}>{d.domain_code}</option>
                  ))}
                </select>
                <input
                  className="mqa-note-input"
                  type="text"
                  placeholder="Describe defect summary and failed invariant (>= 5 chars)..."
                  value={newDefectTitle}
                  onChange={(e) => setNewDefectTitle(e.target.value)}
                />
                <button type="submit" className="mqa-btn-primary">Log Blocker</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subtab 3: Runs & Environment Gates */}
      {activeSubTab === 'runs' && (
        <div className="mqa-stack">
          <div className="mqa-card-panel">
            <h3>Verification Suite Run Ledger</h3>
            <div className="mqa-table-wrap">
              <table className="mqa-table">
                <thead>
                  <tr>
                    <th>Run Code</th>
                    <th>Branch</th>
                    <th>Version</th>
                    <th>Suites / Passed / Failed</th>
                    <th>Build & Lint</th>
                    <th>Readiness</th>
                    <th>SHA-256 Seal</th>
                  </tr>
                </thead>
                <tbody>
                  {testRuns.map(r => (
                    <tr key={r.id}>
                      <td className="mqa-code">{r.run_code}</td>
                      <td className="mqa-code">{r.git_branch}</td>
                      <td>{r.release_version}</td>
                      <td>{r.suites_executed} / {r.tests_passed} / {r.tests_failed}</td>
                      <td>{r.build_passed ? 'BUILD OK' : 'FAIL'} · {r.lint_errors} err</td>
                      <td>
                        <span className={`mqa-badge ${r.release_readiness === 'GO_READY' ? 'mqa-badge-emerald' : 'mqa-badge-rose'}`}>
                          {r.release_readiness}
                        </span>
                      </td>
                      <td className="mqa-mono-cell">{r.sha256_run_seal.slice(0, 22)}...</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mqa-card-panel">
            <h3>Multi-Environment Readiness & RLS Gates</h3>
            <div className="mqa-table-wrap">
              <table className="mqa-table">
                <thead>
                  <tr>
                    <th>Environment</th>
                    <th>Migration High-Water Mark</th>
                    <th>RLS Enforced</th>
                    <th>Secrets Masked</th>
                    <th>Gate Status</th>
                  </tr>
                </thead>
                <tbody>
                  {envGates.map(e => (
                    <tr key={e.id}>
                      <td className="mqa-code">{e.env_code}</td>
                      <td className="mqa-code">{e.migration_version}</td>
                      <td>{e.rls_enforced ? 'YES' : 'NO'}</td>
                      <td>{e.secrets_masked ? 'YES' : 'NO'}</td>
                      <td>
                        <span className={`mqa-badge ${e.gate_result === 'PASS' ? 'mqa-badge-emerald' : e.gate_result === 'WARNING' ? 'mqa-badge-amber' : 'mqa-badge-rose'}`}>
                          {e.gate_result}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Subtab 4: Release Sign-Off */}
      {activeSubTab === 'signoff' && (
        <div className="mqa-split-layout">
          <div className="mqa-card-panel">
            <h3>Release Certification Audit Trail ({latestRun?.run_code})</h3>
            <div className="mqa-table-wrap">
              <table className="mqa-table">
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Actor</th>
                    <th>Notes</th>
                    <th>SHA-256 Seal</th>
                  </tr>
                </thead>
                <tbody>
                  {signoffs.map(s => (
                    <tr key={s.id}>
                      <td className="mqa-code">{s.certification_stage}</td>
                      <td>{s.actor_email} ({s.actor_role})</td>
                      <td>{s.notes}</td>
                      <td className="mqa-mono-cell">{s.sha256_seal.slice(0, 22)}...</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mqa-card-panel">
            <h3>Go / No-Go Authorization Stepper</h3>
            <div className="mqa-stepper">
              {['QA_LEAD_VERIFIED', 'ENG_LEAD_VERIFIED', 'PROD_RELEASE_AUTHORIZED'].map(st => (
                <div key={st} className={`mqa-step ${currentStage === st ? 'mqa-step-active' : ''}`}>
                  <span>{st.replace(/_/g, ' ')}</span>
                </div>
              ))}
            </div>

            {nextStages.length > 0 ? (
              <div className="mqa-signoff-box">
                <input
                  className="mqa-note-input"
                  type="text"
                  placeholder="Enter sign-off rationale (>= 5 chars)..."
                  value={certNote}
                  onChange={(e) => setCertNote(e.target.value)}
                />
                <div className="mqa-signoff-actions">
                  {nextStages.map(st => (
                    <button key={st} type="button" className="mqa-btn-primary" onClick={() => handleAdvanceCert(st)}>
                      <CheckCircle2 size={14} /> Certify &rarr; {st.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mqa-locked-notice">
                <Lock size={15} /> Release candidate is certified `PROD_RELEASE_AUTHORIZED`.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Gate Policies Modal */}
      {isConfigOpen && (
        <div className="mqa-modal-backdrop">
          <div className="mqa-modal">
            <div className="mqa-modal-header">
              <h3>Master QA Release Gate & SLA Policy</h3>
              <button type="button" className="mqa-banner-close" onClick={() => setIsConfigOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleSaveConfig} className="mqa-modal-body">
              <div className="mqa-form-row">
                <label>Minimum Domain Pass Rate (%) [50–100]</label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  step="0.5"
                  value={draftConfig.min_domain_pass_rate_pct}
                  onChange={(e) => setDraftConfig({ ...draftConfig, min_domain_pass_rate_pct: Number(e.target.value) })}
                />
              </div>
              <div className="mqa-form-row">
                <label>Maximum API P95 Latency Budget (ms &ge; 50)</label>
                <input
                  type="number"
                  min={50}
                  value={draftConfig.max_api_p95_ms}
                  onChange={(e) => setDraftConfig({ ...draftConfig, max_api_p95_ms: Number(e.target.value) })}
                />
              </div>
              <label className="mqa-checkbox-row">
                <input
                  type="checkbox"
                  checked={draftConfig.block_release_on_p0}
                  onChange={(e) => setDraftConfig({ ...draftConfig, block_release_on_p0: e.target.checked })}
                />
                Strictly Block Release on Open P0 Critical Defects
              </label>
              <label className="mqa-checkbox-row">
                <input
                  type="checkbox"
                  checked={draftConfig.block_release_on_p1}
                  onChange={(e) => setDraftConfig({ ...draftConfig, block_release_on_p1: e.target.checked })}
                />
                Strictly Block Release on Open P1 High Defects
              </label>
              <div className="mqa-modal-footer">
                <button type="button" className="mqa-btn-secondary" onClick={() => setIsConfigOpen(false)}>Cancel</button>
                <button type="submit" className="mqa-btn-primary">Save Policy</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

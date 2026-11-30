import React, { useState, useMemo, useEffect } from 'react';
import {
  Database,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Play,
  X,
  FileCode2,
  Lock,
  Download,
  Activity
} from 'lucide-react';
import {
  CANONICAL_ENTITY_TYPES,
  CANONICAL_SCENARIO_TAGS,
  VALID_MANIFEST_TRANSITIONS,
  normalizeFacilityId,
  getGdsConfig,
  updateGdsConfig,
  getGdsTelemetry,
  getGdsManifests,
  getGdsEntities,
  getGdsCases,
  getGdsAssertions,
  getGdsRuns,
  runGoldenVerification,
  verifyAssertionAgainstActual,
  promoteDatasetManifest,
  exportGoldenBundleJson
} from '../services/goldenDatasetService';
import './GoldenDatasetView.css';

function fmtUsd(val) {
  return `$${Number(val || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function GoldenDatasetView({ activeFacility }) {
  const facilityId = useMemo(() => normalizeFacilityId(activeFacility), [activeFacility]);
  const facilityName = typeof activeFacility === 'object' && activeFacility?.name ? activeFacility.name : 'Naples Surgery Center';

  const [activeSubTab, setActiveSubTab] = useState('cases'); // 'cases' | 'assertions' | 'entities' | 'manifests'
  const [scenarioFilter, setScenarioFilter] = useState('ALL');
  const [domainFilter, setDomainFilter] = useState('ALL');
  const [entityTypeFilter, setEntityTypeFilter] = useState('ALL');
  const [caseSearch, setCaseSearch] = useState('');
  const [selectedCaseCode, setSelectedCaseCode] = useState('GDS-CASE-01');
  const [promoNote, setPromoNote] = useState('');
  const [simActualMap, setSimActualMap] = useState({});
  const [exportPreview, setExportPreview] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [banner, setBanner] = useState({ show: false, type: 'info', message: '' });
  const [refreshKey, setRefreshKey] = useState(0);

  const [config, setConfig] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [manifests, setManifests] = useState([]);
  const [entities, setEntities] = useState([]);
  const [cases, setCases] = useState([]);
  const [assertions, setAssertions] = useState([]);
  const [runs, setRuns] = useState([]);

  const [draftConfig, setDraftConfig] = useState({
    require_hipaa_safe_harbor: true,
    tolerance_usd: 0.01,
    tolerance_pct: 0.01,
    deterministic_seed: 'NAPLES_ASC_SEED_2026Q4'
  });

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const [cfg, tel, mans, ents, cs, asts, rn] = await Promise.all([
          getGdsConfig(facilityId),
          getGdsTelemetry(facilityId),
          getGdsManifests(facilityId),
          getGdsEntities(facilityId, { entity_type: entityTypeFilter }),
          getGdsCases(facilityId, { scenario_tag: scenarioFilter, search: caseSearch }),
          getGdsAssertions(facilityId, { domain_ref: domainFilter }),
          getGdsRuns(facilityId)
        ]);
        if (!isMounted) return;
        setConfig(cfg);
        setTelemetry(tel);
        setManifests(mans);
        setEntities(ents);
        setCases(cs);
        setAssertions(asts);
        setRuns(rn);
        setDraftConfig({
          require_hipaa_safe_harbor: cfg.require_hipaa_safe_harbor,
          tolerance_usd: cfg.tolerance_usd,
          tolerance_pct: cfg.tolerance_pct,
          deterministic_seed: cfg.deterministic_seed
        });
      } catch (err) {
        if (isMounted) {
          setBanner({ show: true, type: 'error', message: `Failed to load Golden Dataset: ${err.message}` });
        }
      }
    }
    loadData();
    return () => { isMounted = false; };
  }, [facilityId, scenarioFilter, domainFilter, entityTypeFilter, caseSearch, refreshKey]);

  const selectedCase = useMemo(
    () => cases.find(c => c.case_code === selectedCaseCode) || cases[0] || null,
    [cases, selectedCaseCode]
  );

  const handleRunVerification = async () => {
    setIsRunning(true);
    try {
      const run = await runGoldenVerification(facilityId);
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: run.run_status === 'PASS' ? 'success' : 'error',
        message: `Verification ${run.run_code}: ${run.assertions_passed}/${run.cases_evaluated} cases & assertions (${run.run_status})`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    } finally {
      setIsRunning(false);
    }
  };

  const handleTestDrift = async (assertion) => {
    try {
      const rawInput = simActualMap[assertion.id];
      const testVal = rawInput !== undefined && rawInput !== '' ? Number(rawInput) : assertion.expected_value;
      const res = await verifyAssertionAgainstActual(facilityId, assertion.id, testVal);
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: res.assertion_status === 'PASS' ? 'success' : 'error',
        message: `${res.assertion_code}: drift ${res.drift_abs} -> ${res.assertion_status}`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handlePromoteManifest = async (manifestId, targetStatus) => {
    try {
      const res = await promoteDatasetManifest(facilityId, manifestId, targetStatus, {
        notes: promoNote || `Promoted manifest to ${targetStatus} after Safe Harbor & drift check.`
      });
      setPromoNote('');
      setRefreshKey(k => k + 1);
      setBanner({
        show: true,
        type: 'success',
        message: `${res.manifest_code} promoted to ${res.validation_status}.`
      });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handlePreviewExport = async () => {
    try {
      const bundle = await exportGoldenBundleJson(facilityId);
      setExportPreview({
        manifest_version: bundle.summary.manifest_version,
        seed_token: bundle.summary.seed_token,
        sha256_bundle_seal: bundle.sha256_bundle_seal,
        total_paid_usd: bundle.summary.total_paid_usd,
        total_underpayment_usd: bundle.summary.total_underpayment_usd,
        hipaa_safe_harbor_compliant: bundle.summary.hipaa_safe_harbor_compliant
      });
      setBanner({ show: true, type: 'success', message: `Deterministic JSON bundle generated (${bundle.sha256_bundle_seal.slice(0, 20)}...).` });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    try {
      await updateGdsConfig(facilityId, draftConfig);
      setIsConfigOpen(false);
      setRefreshKey(k => k + 1);
      setBanner({ show: true, type: 'success', message: 'Golden Dataset seed and tolerance bounds updated.' });
    } catch (err) {
      setBanner({ show: true, type: 'error', message: err.message });
    }
  };

  return (
    <div className="gds-container">
      {/* Header Bar */}
      <div className="gds-header-bar">
        <div className="gds-header-title">
          <div className="gds-title-icon"><Database size={20} /></div>
          <div>
            <h2>Golden Dataset Spec & Canonical Synthetic Fixture (I1)</h2>
            <p className="gds-subtitle">
              {facilityName} · HIPAA Safe Harbor De-Identified Fixtures · Penny-Exact Economics & Drift Proofs
            </p>
          </div>
        </div>
        <div className="gds-header-actions">
          <button type="button" className="gds-btn-secondary" onClick={handlePreviewExport}>
            <Download size={14} /> Export JSON Bundle
          </button>
          <button type="button" className="gds-btn-secondary" onClick={() => setIsConfigOpen(true)}>
            <Sliders size={14} /> Seed & Tolerances
          </button>
          <button type="button" className="gds-btn-primary" onClick={handleRunVerification} disabled={isRunning}>
            <Play size={14} /> {isRunning ? 'Verifying...' : 'Run Golden Replay'}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner.show && (
        <div className={`gds-banner gds-banner-${banner.type === 'error' ? 'error' : 'success'}`}>
          <div className="gds-banner-content">
            {banner.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            <span>{banner.message}</span>
          </div>
          <button type="button" className="gds-banner-close" onClick={() => setBanner({ ...banner, show: false })}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Telemetry Ribbon */}
      {telemetry && (
        <div className="gds-telemetry-grid">
          <div className="gds-kpi-card">
            <div className="gds-kpi-label"><Database size={14} /> Active Golden Manifest</div>
            <div className="gds-kpi-value">{telemetry.dataset_version}</div>
            <div className="gds-kpi-meta gds-mono-cell">Seed: {telemetry.deterministic_seed}</div>
          </div>
          <div className="gds-kpi-card">
            <div className="gds-kpi-label"><ShieldCheck size={14} /> HIPAA Safe Harbor Guard</div>
            <div className="gds-kpi-value">{telemetry.phi_violations_count} PHI Violations</div>
            <div className="gds-kpi-meta">{telemetry.entity_count} tokenized master entities scanned</div>
          </div>
          <div className="gds-kpi-card">
            <div className="gds-kpi-label"><FileCode2 size={14} /> Reconciled Edge Scenarios</div>
            <div className="gds-kpi-value">{telemetry.case_count} Cases ({telemetry.edge_case_count} Edge)</div>
            <div className="gds-kpi-meta">Tolerance ceiling: ±{fmtUsd(config?.tolerance_usd ?? 0.01)}</div>
          </div>
          <div className="gds-kpi-card">
            <div className="gds-kpi-label"><Lock size={14} /> Ground-Truth Assertions</div>
            <div className="gds-kpi-value-badge">
              <span className={`gds-badge ${telemetry.health_status === 'HEALTHY' ? 'gds-badge-emerald' : 'gds-badge-rose'}`}>
                {telemetry.assertions_passing} / {telemetry.assertions_total} PASS · {telemetry.health_status}
              </span>
            </div>
            <div className="gds-kpi-meta gds-mono-cell">
              {telemetry.latest_manifest_seal ? `${telemetry.latest_manifest_seal.slice(0, 22)}...` : 'No seal'}
            </div>
          </div>
        </div>
      )}

      {/* Subtabs & Filter Bar */}
      <div className="gds-controls-bar">
        <div className="gds-subtabs">
          <button
            type="button"
            className={`gds-subtab ${activeSubTab === 'cases' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('cases')}
          >
            <FileCode2 size={14} /> Case Fixtures ({cases.length})
          </button>
          <button
            type="button"
            className={`gds-subtab ${activeSubTab === 'assertions' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('assertions')}
          >
            <Activity size={14} /> Ground-Truth Assertions ({assertions.length})
          </button>
          <button
            type="button"
            className={`gds-subtab ${activeSubTab === 'entities' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('entities')}
          >
            <ShieldCheck size={14} /> De-Identified Entities ({entities.length})
          </button>
          <button
            type="button"
            className={`gds-subtab ${activeSubTab === 'manifests' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('manifests')}
          >
            <Lock size={14} /> Manifest Freeze ({manifests.length})
          </button>
        </div>

        <div className="gds-controls-right">
          {activeSubTab === 'cases' && (
            <>
              <input
                type="text"
                className="gds-input"
                placeholder="Search case or CPT..."
                value={caseSearch}
                onChange={(e) => setCaseSearch(e.target.value)}
              />
              <select
                className="gds-select"
                value={scenarioFilter}
                onChange={(e) => setScenarioFilter(e.target.value)}
                aria-label="Scenario Filter"
              >
                <option value="ALL">All Scenarios</option>
                {CANONICAL_SCENARIO_TAGS.map(tag => (
                  <option key={tag} value={tag}>{tag}</option>
                ))}
              </select>
            </>
          )}
          {activeSubTab === 'assertions' && (
            <select
              className="gds-select"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              aria-label="Domain Ref Filter"
            >
              <option value="ALL">All Domains</option>
              {['H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'G2', 'I1'].map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}
          {activeSubTab === 'entities' && (
            <select
              className="gds-select"
              value={entityTypeFilter}
              onChange={(e) => setEntityTypeFilter(e.target.value)}
              aria-label="Entity Type Filter"
            >
              <option value="ALL">All Entity Types</option>
              {CANONICAL_ENTITY_TYPES.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Subtab 1: Case Fixtures */}
      {activeSubTab === 'cases' && (
        <div className="gds-split-layout">
          <div className="gds-card-panel">
            <h3>Canonical Case Fixtures & Scenario Stress Matrix</h3>
            <div className="gds-table-wrap">
              <table className="gds-table">
                <thead>
                  <tr>
                    <th>Case Code</th>
                    <th>Scenario Tag</th>
                    <th>CPT</th>
                    <th>Allowed</th>
                    <th>Paid</th>
                    <th>Underpay</th>
                    <th>NOI</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map(c => (
                    <tr
                      key={c.id}
                      className={selectedCase?.case_code === c.case_code ? 'gds-row-selected' : ''}
                      onClick={() => setSelectedCaseCode(c.case_code)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td className="gds-code">{c.case_code}</td>
                      <td><span className="gds-badge gds-badge-sky">{c.scenario_tag}</span></td>
                      <td className="gds-mono-cell">{c.primary_cpt}{c.secondary_cpt ? ` + ${c.secondary_cpt}` : ''}</td>
                      <td>{fmtUsd(c.expected_allowed_usd)}</td>
                      <td>{fmtUsd(c.expected_paid_usd)}</td>
                      <td className={c.expected_underpayment_usd > 0 ? 'gds-text-amber' : ''}>{fmtUsd(c.expected_underpayment_usd)}</td>
                      <td className={c.expected_net_operating_income_usd >= 0 ? 'gds-text-emerald' : 'gds-text-rose'}>
                        {fmtUsd(c.expected_net_operating_income_usd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="gds-card-panel">
            <h3>Deterministic Reconciliation Inspector</h3>
            {selectedCase ? (
              <div className="gds-inspector-box">
                <div className="gds-inspector-head">
                  <span className="gds-code">{selectedCase.case_code}</span>
                  <span className="gds-badge gds-badge-emerald">{selectedCase.scenario_tag}</span>
                </div>
                <div className="gds-kv-grid">
                  <div><span>Date of Service:</span><strong>{selectedCase.dos}</strong></div>
                  <div><span>OR Suite / Duration:</span><strong>{selectedCase.or_suite_code} ({selectedCase.actual_or_minutes}m)</strong></div>
                  <div><span>Gross Charge:</span><strong>{fmtUsd(selectedCase.gross_charge_usd)}</strong></div>
                  <div><span>Contractual Allowance:</span><strong>{fmtUsd(selectedCase.expected_allowance_usd)}</strong></div>
                  <div><span>Expected Allowed:</span><strong>{fmtUsd(selectedCase.expected_allowed_usd)}</strong></div>
                  <div><span>Expected Paid:</span><strong>{fmtUsd(selectedCase.expected_paid_usd)}</strong></div>
                  <div><span>Direct Cost (Imp+Sup+Lab):</span><strong>{fmtUsd(selectedCase.direct_cost_usd)}</strong></div>
                  <div><span>Allocated Overhead ($450/hr):</span><strong>{fmtUsd(selectedCase.allocated_overhead_usd)}</strong></div>
                  <div><span>Contribution Margin:</span><strong>{fmtUsd(selectedCase.expected_contribution_margin_usd)}</strong></div>
                  <div><span>Net Operating Income:</span><strong>{fmtUsd(selectedCase.expected_net_operating_income_usd)}</strong></div>
                </div>
                <div className="gds-kpi-meta gds-mono-cell">
                  Case Seal: {selectedCase.sha256_case_seal}
                </div>
              </div>
            ) : (
              <p className="gds-subtitle">No matching case fixtures found.</p>
            )}
          </div>
        </div>
      )}

      {/* Subtab 2: Expected Ground-Truth Assertions */}
      {activeSubTab === 'assertions' && (
        <div className="gds-card-panel">
          <h3>Conserved Ground-Truth Assertions & Live Drift Tester</h3>
          <div className="gds-table-wrap">
            <table className="gds-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Domain</th>
                  <th>Formula / Conservation Rule</th>
                  <th>Expected</th>
                  <th>Actual</th>
                  <th>Drift</th>
                  <th>Status</th>
                  <th>Test Drift Input</th>
                </tr>
              </thead>
              <tbody>
                {assertions.map(a => (
                  <tr key={a.id}>
                    <td className="gds-code">{a.assertion_code}</td>
                    <td><span className="gds-badge gds-badge-sky">{a.domain_ref}</span></td>
                    <td>
                      <div className="gds-item-title">{a.metric_key}</div>
                      <div className="gds-subtitle">{a.formula_desc}</div>
                    </td>
                    <td className="gds-mono-cell">{a.expected_value}</td>
                    <td className="gds-mono-cell">{a.actual_value}</td>
                    <td className="gds-mono-cell">{a.drift_abs}</td>
                    <td>
                      <span className={`gds-badge ${a.assertion_status === 'PASS' ? 'gds-badge-emerald' : 'gds-badge-rose'}`}>
                        {a.assertion_status}
                      </span>
                    </td>
                    <td>
                      <div className="gds-inline-test">
                        <input
                          type="number"
                          step="0.01"
                          className="gds-small-input"
                          placeholder={String(a.expected_value)}
                          value={simActualMap[a.id] ?? ''}
                          onChange={(e) => setSimActualMap({ ...simActualMap, [a.id]: e.target.value })}
                        />
                        <button type="button" className="gds-btn-xs" onClick={() => handleTestDrift(a)}>
                          Check
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 3: De-Identified Entities & Safe Harbor */}
      {activeSubTab === 'entities' && (
        <div className="gds-card-panel">
          <h3>Tokenized Master Entities & HIPAA 45 CFR §164.514(b) Safe Harbor Audit</h3>
          <div className="gds-table-wrap">
            <table className="gds-table">
              <thead>
                <tr>
                  <th>Entity Code</th>
                  <th>Type</th>
                  <th>Display Label</th>
                  <th>Synthetic ID</th>
                  <th>Masked DOB / Contact</th>
                  <th>Safe Harbor</th>
                </tr>
              </thead>
              <tbody>
                {entities.map(ent => (
                  <tr key={ent.id}>
                    <td className="gds-code">{ent.entity_code}</td>
                    <td><span className="gds-badge gds-badge-sky">{ent.entity_type}</span></td>
                    <td className="gds-item-title">{ent.display_label}</td>
                    <td className="gds-mono-cell">{ent.synthetic_identifier}</td>
                    <td className="gds-mono-cell">{ent.masked_dob || '—'} · {ent.masked_contact || '—'}</td>
                    <td>
                      <span className={`gds-badge ${ent.safe_harbor_compliant ? 'gds-badge-emerald' : 'gds-badge-rose'}`}>
                        {ent.safe_harbor_compliant ? 'SAFE_HARBOR_OK' : 'PHI_VIOLATION'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 4: Manifest Freeze & Replay Ledger */}
      {activeSubTab === 'manifests' && (
        <div className="gds-split-layout">
          <div className="gds-card-panel">
            <h3>Dataset Manifests & Sequential Promotion (DRAFT → VALIDATED → FROZEN_GOLDEN)</h3>
            <div className="gds-action-row" style={{ marginBottom: '12px' }}>
              <input
                type="text"
                className="gds-input"
                style={{ flex: 1 }}
                placeholder="Promotion / Freeze verification rationale (min 5 chars)..."
                value={promoNote}
                onChange={(e) => setPromoNote(e.target.value)}
              />
            </div>
            <div className="gds-table-wrap">
              <table className="gds-table">
                <thead>
                  <tr>
                    <th>Manifest</th>
                    <th>Version</th>
                    <th>Status</th>
                    <th>Safe Harbor</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {manifests.map(m => {
                    const nextStates = VALID_MANIFEST_TRANSITIONS[m.validation_status] || [];
                    return (
                      <tr key={m.id}>
                        <td className="gds-code">{m.manifest_code}</td>
                        <td className="gds-mono-cell">{m.dataset_version}</td>
                        <td>
                          <span className={`gds-badge ${m.validation_status === 'FROZEN_GOLDEN' ? 'gds-badge-emerald' : 'gds-badge-amber'}`}>
                            {m.validation_status}
                          </span>
                        </td>
                        <td>
                          <span className={`gds-badge ${m.hipaa_safe_harbor_verified ? 'gds-badge-emerald' : 'gds-badge-rose'}`}>
                            {m.hipaa_safe_harbor_verified ? 'VERIFIED' : 'BLOCKED'}
                          </span>
                        </td>
                        <td>
                          {nextStates.length > 0 ? nextStates.map(ns => (
                            <button
                              key={ns}
                              type="button"
                              className="gds-btn-xs"
                              onClick={() => handlePromoteManifest(m.id, ns)}
                            >
                              Promote → {ns}
                            </button>
                          )) : <span className="gds-mono-cell">Frozen Baseline</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {exportPreview && (
              <div className="gds-export-preview">
                <strong>Latest Deterministic Bundle Export:</strong> {exportPreview.manifest_version} ·
                Seed: <code>{exportPreview.seed_token}</code> ·
                Paid: {fmtUsd(exportPreview.total_paid_usd)} ·
                Seal: <code>{exportPreview.sha256_bundle_seal}</code>
              </div>
            )}
          </div>

          <div className="gds-card-panel">
            <h3>Verification Replay Ledger ({runs.length})</h3>
            <div className="gds-table-wrap">
              <table className="gds-table">
                <thead>
                  <tr>
                    <th>Run Code</th>
                    <th>Passed</th>
                    <th>Max Drift</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map(r => (
                    <tr key={r.id}>
                      <td className="gds-code">{r.run_code}</td>
                      <td>{r.assertions_passed}/{r.assertions_passed + r.assertions_failed}</td>
                      <td className="gds-mono-cell">{r.max_drift_abs}</td>
                      <td>
                        <span className={`gds-badge ${r.run_status === 'PASS' ? 'gds-badge-emerald' : 'gds-badge-rose'}`}>
                          {r.run_status}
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

      {/* Config Modal */}
      {isConfigOpen && (
        <div className="gds-modal-backdrop">
          <div className="gds-modal">
            <div className="gds-modal-header">
              <h3>Golden Dataset Seed & Tolerance Policy</h3>
              <button type="button" className="gds-banner-close" onClick={() => setIsConfigOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleSaveConfig} className="gds-modal-body">
              <label className="gds-form-row">
                <span>Deterministic Seed Token</span>
                <input
                  type="text"
                  value={draftConfig.deterministic_seed}
                  onChange={(e) => setDraftConfig({ ...draftConfig, deterministic_seed: e.target.value })}
                />
              </label>
              <label className="gds-form-row">
                <span>USD Assertion Tolerance (0.00 – 5.00)</span>
                <input
                  type="number"
                  step="0.01"
                  value={draftConfig.tolerance_usd}
                  onChange={(e) => setDraftConfig({ ...draftConfig, tolerance_usd: Number(e.target.value) })}
                />
              </label>
              <label className="gds-form-row">
                <span>Percentage Assertion Tolerance (0.00 – 5.00)</span>
                <input
                  type="number"
                  step="0.01"
                  value={draftConfig.tolerance_pct}
                  onChange={(e) => setDraftConfig({ ...draftConfig, tolerance_pct: Number(e.target.value) })}
                />
              </label>
              <label className="gds-checkbox-row">
                <input
                  type="checkbox"
                  checked={draftConfig.require_hipaa_safe_harbor}
                  onChange={(e) => setDraftConfig({ ...draftConfig, require_hipaa_safe_harbor: e.target.checked })}
                />
                <span>Strictly block export & freeze on any HIPAA Safe Harbor violation</span>
              </label>
              <div className="gds-modal-footer">
                <button type="button" className="gds-btn-secondary" onClick={() => setIsConfigOpen(false)}>Cancel</button>
                <button type="submit" className="gds-btn-primary">Save Policy</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

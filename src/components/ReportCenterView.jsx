// Phase 2 Report Center: catalogue of the 188 inventory reports, the 25 priority report
// templates (generate / preview / PDF / Excel / CSV / print), favorites and run history.
// Authorization is enforced by the server (fn_authorize_report, migration 181) before any file
// is produced; the role filter here only hides reports the server would refuse anyway.
import { useEffect, useMemo, useState } from 'react';
import { REPORT_CATEGORIES } from '../reporting/registry/categories.js';
import { getReportRegistry, registrySummary } from '../reporting/registry/reportRegistry.js';
import { generateReport } from '../reporting/generateReport.js';
import { exportReport, listReportRuns, describeReportDenial } from '../reporting/reportService.js';
import { formatValue } from '../reporting/export/format.js';
import { canRoleAccess } from '../reporting/reportAccess.js';
import { todayIso } from '../utils/financialMetricEngine.js';
import { loadReportConfig, describeInputError } from '../reporting/inputs/financialInputService.js';
import { loadOperationalConfig } from '../reporting/inputs/operationalService.js';
import { loadFacilityReportingBundle } from '../reporting/dataset/datasetLoader.js';
import { filterReports } from '../reporting/center/reportCatalog.js';
import { buildDataReadinessSummary, computeEffectiveReportStatus } from '../reporting/center/dataReadiness.js';
import FinancialInputsCenter from './FinancialInputsCenter.jsx';

const FAV_KEY = 'ascanalyst.reportCenter.favorites';
const RECENT_KEY = 'ascanalyst.reportCenter.recent';
// Operational (non-financial) inputs only. Financial inputs come from the approved database store
// (migration 183); the legacy financial keys under this browser key are offered for review/import only.
const PAYMENT_STATES = ['FULLY_PAID', 'PARTIALLY_PAID', 'UNPAID', 'PAYMENT_INFO_UNAVAILABLE', 'NO_CHARGE'];
const STATUS_TONE = {
  AVAILABLE: '#0f7b3d', PARTIALLY_AVAILABLE: '#9a6700', REQUIRES_ADDITIONAL_DATA: '#b54708', UNDER_DEVELOPMENT: '#667085',
};

const readJson = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

function Badge({ text, color = '#344054' }) {
  return <span style={{ border: `1px solid ${color}`, color, borderRadius: 10, padding: '1px 8px', fontSize: 11, whiteSpace: 'nowrap' }}>{String(text).replace(/_/g, ' ')}</span>;
}

const distinct = (items, fn) => [...new Set(items.map(fn).filter(Boolean))].sort();

function FilterField({ name, value, onChange, options }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12, gap: 2 }}>
      {name}
      <select value={value || 'ALL'} onChange={(e) => onChange(e.target.value)}>
        <option value="ALL">All</option>
        {options.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
      </select>
    </label>
  );
}

function Preview({ doc }) {
  const tables = doc.sections.filter((s) => s.type === 'table');
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
        <Badge text={`Completeness: ${doc.completeness}`} color={doc.completeness === 'COMPLETE' ? '#0f7b3d' : '#b54708'} />
        <Badge text={`${doc.period.label} (${doc.period.start} to ${doc.period.end})`} />
        <Badge text={`As of ${doc.asOf}`} />
        <Badge text={`Calc ${doc.report.calculationVersion}`} />
      </div>
      {doc.executiveSummary.map((p) => <p key={p} style={{ margin: '4px 0' }}>{p}</p>)}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8, margin: '12px 0' }}>
        {doc.kpis.map((k) => (
          <div key={k.id} className="card" style={{ padding: 10 }}>
            <div style={{ fontSize: 11, color: '#667085' }}>{k.label}</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{formatValue(k.value, k.format)}</div>
            <div style={{ fontSize: 10, color: k.basis === 'UNAVAILABLE' ? '#b42318' : '#667085' }}>{k.basis}{k.note ? ` · ${k.note}` : ''}</div>
          </div>
        ))}
      </div>
      {tables.map((t) => {
        const cols = t.columns.filter((c) => !c.phi);
        return (
          <div key={t.id} style={{ marginBottom: 16 }}>
            <h4 style={{ margin: '8px 0 4px' }}>{t.title}</h4>
            {t.note && <div style={{ fontSize: 11, color: '#667085' }}>{t.note}</div>}
            <div style={{ overflowX: 'auto', maxHeight: 360 }}>
              <table className="data-table" style={{ fontSize: 12 }}>
                <thead><tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {t.rows.slice(0, 100).map((r, i) => (
                    <tr key={i}>{cols.map((c) => <td key={c.key}>{formatValue(r[c.key], c.format)}</td>)}</tr>
                  ))}
                  {!t.rows.length && <tr><td colSpan={cols.length || 1}>No records for the selected period and filters.</td></tr>}
                </tbody>
                {t.totals && t.rows.length > 0 && (
                  <tfoot><tr>{cols.map((c, i) => (
                    <td key={c.key} style={{ fontWeight: 600 }}>{i === 0 ? t.totalLabel : (c.total === 'sum' ? formatValue(t.totals[c.key], c.format) : '')}</td>
                  ))}</tr></tfoot>
                )}
              </table>
            </div>
            {t.rows.length > 100 && <div style={{ fontSize: 11 }}>Preview shows 100 of {t.rows.length} rows; totals cover all rows. Exports contain every row.</div>}
          </div>
        );
      })}
      {(doc.missingData.length > 0 || doc.dataQuality.length > 0) && (
        <div className="card" style={{ padding: 10, borderLeft: '3px solid #b54708' }}>
          <strong>Data limitations</strong>
          <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: 12 }}>
            {doc.dataQuality.map((d) => <li key={`${d.code}${d.message}`}>[{d.severity}] {d.message}{d.count !== undefined ? ` (${d.count})` : ''}</li>)}
            {doc.missingData.map((m) => <li key={m.metric}>{m.metric}: {m.reason}</li>)}
          </ul>
        </div>
      )}
      {doc.assumptions.length > 0 && (
        <div style={{ fontSize: 12, marginTop: 8 }}>
          <strong>Assumptions:</strong> {doc.assumptions.map((a) => `${a.name}: ${a.display ?? a.value} (${a.source})`).join('; ')}
        </div>
      )}
      <div style={{ fontSize: 11, color: '#667085', marginTop: 8 }}>{doc.report.methodology}</div>
    </div>
  );
}

export default function ReportCenterView({ activeFacility, surgeries = [], userRole = 'viewer', enabled = true, synthetic = false }) {
  const registry = useMemo(() => getReportRegistry(), []);
  const summary = useMemo(() => registrySummary(), []);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [period, setPeriod] = useState({ type: 'MONTHLY', anchorDate: todayIso(), start: '', end: '' });
  const [filters, setFilters] = useState({});
  const [requestPhi, setRequestPhi] = useState(false);
  const [paper, setPaper] = useState('letter');
  const [variant, setVariant] = useState('detailed');
  const [doc, setDoc] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [favorites, setFavorites] = useState(() => readJson(FAV_KEY, []));
  const [recentIds, setRecentIds] = useState(() => readJson(RECENT_KEY, []));
  const [history, setHistory] = useState({ loading: false, runs: [], error: null });
  const [opsSched, setOpsSched] = useState({ loading: false, ok: false, config: {}, reason: null });
  const [finInputs, setFinInputs] = useState({ loading: false, ok: false, config: {}, lineage: [], reason: null });
  const [sqlDataset, setSqlDataset] = useState({ loading: false, ok: false, rows: null, view: null, error: null });
  const [showInputs, setShowInputs] = useState(false);
  const [activeTab, setActiveTab] = useState('catalog');

  useEffect(() => {
    let active = true;
    if (synthetic || !activeFacility?.id) {
      setSqlDataset({ loading: false, ok: false, rows: null, view: null, error: null });
      return () => { active = false; };
    }
    setSqlDataset((s) => ({ ...s, loading: true }));
    import('../lib/supabase.js')
      .then(({ supabase }) => loadFacilityReportingBundle(supabase, { facilityId: activeFacility.id }))
      .then((res) => {
        if (!active) return;
        if (res.ok) setSqlDataset({ loading: false, ok: true, rows: res.views.cases, views: res.views, view: 'vw_case_financials_base (+4)', error: null });
        else setSqlDataset({ loading: false, ok: false, rows: null, views: null, view: res.view || 'vw_case_financials_base', error: res.error || res.reason });
      })
      .catch((err) => {
        if (active) setSqlDataset({ loading: false, ok: false, rows: null, view: 'vw_case_financials_base', error: String(err?.message || err) });
      });
    return () => { active = false; };
  }, [activeFacility?.id, synthetic]);

  useEffect(() => { localStorage.setItem(FAV_KEY, JSON.stringify(favorites)); }, [favorites]);
  useEffect(() => { localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds)); }, [recentIds]);
  const recordRecent = (reportId) => setRecentIds((prev) => [reportId, ...prev.filter((x) => x !== reportId)].slice(0, 6));
  // Operational schedule (rooms, staffing windows, closures, blocks) from the facility database only.
  // Window: 2 years back to 90 days ahead (fn_ops_schedule caps a request at 1100 days).
  const refreshOps = async () => {
    if (!activeFacility?.id) return;
    setOpsSched((o) => ({ ...o, loading: true }));
    const t = Date.parse(`${todayIso()}T00:00:00Z`);
    const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
    const r = await loadOperationalConfig(activeFacility.id, { start: iso(t - 730 * 864e5), end: iso(t + 90 * 864e5) })
      .catch(() => ({ ok: false, reason: 'BACKEND_UNAVAILABLE', config: {} }));
    setOpsSched({ loading: false, ok: r.ok, config: r.config || {}, reason: r.ok ? null : r.reason });
  };
  useEffect(() => { refreshOps(); }, [activeFacility?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshFinInputs = async () => {
    if (!activeFacility?.id) return;
    setFinInputs((f) => ({ ...f, loading: true }));
    const r = await loadReportConfig(activeFacility.id, { asOf: todayIso() }).catch(() => ({ ok: false, reason: 'BACKEND_UNAVAILABLE', config: {}, lineage: [] }));
    setFinInputs({ loading: false, ok: r.ok, config: r.config || {}, lineage: r.lineage || [], reason: r.ok ? null : r.reason });
  };
  useEffect(() => { refreshFinInputs(); }, [activeFacility?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshHistory = async () => {
    if (!activeFacility?.id) return;
    setHistory((h) => ({ ...h, loading: true }));
    const r = await listReportRuns(activeFacility.id, 50).catch(() => ({ ok: false, runs: [] }));
    setHistory({ loading: false, runs: r.runs || [], error: r.ok ? null : 'Report history is unavailable (secure backend not connected or migration 181 not applied).' });
  };
  useEffect(() => { refreshHistory(); }, [activeFacility?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!enabled) {
    return (
      <div className="card" style={{ padding: 16 }}>
        <h3>Report Center</h3>
        <p>The Report Center is disabled in this deployment until staging validation and deployment approval are complete.</p>
      </div>
    );
  }

  const effectiveRegistry = useMemo(() => registry.map((r) => ({
    ...r,
    implementationStatus: computeEffectiveReportStatus(r, { finConfig: finInputs.config, opsConfig: opsSched.config }),
  })), [registry, finInputs.config, opsSched.config]);

  const effectiveSummary = useMemo(() => {
    const byImplementation = {};
    effectiveRegistry.forEach((r) => { byImplementation[r.implementationStatus] = (byImplementation[r.implementationStatus] || 0) + 1; });
    return { total: effectiveRegistry.length, byImplementation };
  }, [effectiveRegistry]);

  const readiness = useMemo(() => buildDataReadinessSummary({
    registry: effectiveRegistry,
    finConfig: finInputs.config,
    finLineage: finInputs.lineage,
    opsConfig: opsSched.config,
    asOf: todayIso(),
  }), [effectiveRegistry, finInputs.config, finInputs.lineage, opsSched.config]);

  const priority = effectiveRegistry.filter((r) => r.reportId.startsWith('PR-'));
  const visible = filterReports(effectiveRegistry, { showAll, category, search, favorites });
  const selected = effectiveRegistry.find((r) => r.reportId === selectedId) || null;
  const allowed = selected ? canRoleAccess(userRole, selected) : false;
  const generatable = Boolean(selected && selected.datasetProvider);

  const cptList = surgeries.flatMap((s) => (Array.isArray(s.cpt_codes) ? s.cpt_codes : String(s.cpt_codes || '').split(',')).map((c) => String(c).trim()));
  const options = {
    surgeon: distinct(surgeries, (s) => s.doctor_name || s.surgeon_name),
    payer: distinct(surgeries, (s) => s.payer_name || s.payer || s.insurance_provider),
    specialty: distinct(surgeries, (s) => s.specialty),
    operatingRoom: distinct(surgeries, (s) => {
      const room = s.or_room ?? s.operating_room_id;
      return room === null || room === undefined ? null : String(room);
    }),
    claimStatus: distinct(surgeries, (s) => (s.claim_status ? String(s.claim_status).toUpperCase() : null)),
    cptCode: distinct(cptList, (c) => c),
    paymentStatus: PAYMENT_STATES,
    scenario: ['BASE', 'CONSERVATIVE', 'OPTIMISTIC'],
  };

  const generate = (def = selected, overrides = {}) => {
    setMessage(null);
    // Operational schedule and approved financial / operational inputs come from the database only.
    // Anything missing stays UNAVAILABLE in the report; nothing is read from browser storage.
    const config = { ...opsSched.config, ...finInputs.config };
    const p = overrides.period || period;
    const periodInput = p.type === 'CUSTOM' ? { type: 'CUSTOM', start: p.start, end: p.end } : { type: p.type, anchorDate: p.anchorDate };
    try {
      if (!synthetic && sqlDataset.error) {
        setMessage(`Database reporting view unavailable (${sqlDataset.view}): ${sqlDataset.error}`);
        setDoc(null);
        return null;
      }
      const activeCases = !synthetic && sqlDataset.ok && Array.isArray(sqlDataset.rows) ? sqlDataset.rows : surgeries;
      const d = generateReport(def.reportId, {
        cases: activeCases, facility: { id: activeFacility?.id, name: activeFacility?.name, timezone: activeFacility?.timezone },
        period: periodInput, asOf: todayIso(), filters: overrides.filters || filters, config, synthetic,
      });
      setDoc(d);
      return d;
    } catch (e) {
      setMessage(`Report could not be generated: ${e.message}`);
      setDoc(null);
      return null;
    }
  };

  const doExport = async (format) => {
    const d = doc || generate();
    if (!d) return;
    setBusy(true);
    const r = await exportReport({ doc: d, format, facilityId: activeFacility?.id, requestPhi, options: { paper, variant } }); // orientation comes from the report's shared layout
    setBusy(false);
    if (!r.ok) { setMessage(describeReportDenial(r.reason)); return; }
    if (format === 'PRINT') {
      const w = window.open('', '_blank');
      if (w) { w.opener = null; w.document.open(); w.document.write(r.html); w.document.close(); w.focus(); w.print(); }
      setMessage('Print view opened.');
    } else {
      setMessage(`${r.fileName} saved${r.phiIncluded ? ' (includes patient-identifying columns)' : ''}. SHA-256 ${r.sha256.slice(0, 12)}…`);
      refreshHistory();
    }
  };

  if (showInputs) {
    return (
      <FinancialInputsCenter activeFacility={activeFacility} userRole={userRole}
        onClose={() => { setShowInputs(false); refreshFinInputs(); }} />
    );
  }

  const regenerate = (run) => {
    const def = registry.find((r) => r.reportId === run.report_id);
    if (!def) return;
    setSelectedId(def.reportId);
    const p = { type: 'CUSTOM', start: String(run.period_start).slice(0, 10), end: String(run.period_end).slice(0, 10) };
    setPeriod((cur) => ({ ...cur, ...p }));
    if (generate(def, { period: p, filters: {} })) setMessage(`Regenerated ${def.reportId} for ${p.start} to ${p.end} from current data.`);
  };

  const applicable = (selected?.filters || []).filter((f) => options[f]);
  const toggleFavorite = () => setFavorites((f) => (f.includes(selected.reportId) ? f.filter((x) => x !== selected.reportId) : [...f, selected.reportId]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, alignItems: 'center' }}>
            <span><strong>{effectiveSummary.total}</strong> reports catalogued</span>
            <span><strong>{priority.length}</strong> priority templates</span>
            {Object.entries(effectiveSummary.byImplementation || {}).map(([k, v]) => <Badge key={k} text={`${k}: ${v}`} color={STATUS_TONE[k]} />)}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn-header" onClick={() => setActiveTab('catalog')} style={{ fontWeight: activeTab === 'catalog' ? 700 : 400 }}>Report Catalog</button>
            <button type="button" className="btn-header" onClick={() => setActiveTab('readiness')} style={{ fontWeight: activeTab === 'readiness' ? 700 : 400 }}>
              Data Readiness Center ({readiness.summary.completeConfigurableInputs}/{readiness.summary.configurableInputs})
            </button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#667085', marginTop: 6 }}>
          Scheduled and emailed delivery is disabled until a secure scheduling and delivery backend is approved. Files are generated in your browser and are not stored or sent anywhere.
        </div>
      </div>

      {activeTab === 'readiness' && (
        <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>Data Readiness Center</h3>
              <div style={{ fontSize: 12, color: '#667085' }}>
                Tracks {readiness.summary.totalGroups} required input domains, approval status, missing periods ({readiness.periodsChecked.join(', ')}), responsible roles, and dependent reports.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn-header" onClick={() => setShowInputs(true)}>Open Financial Inputs Center</button>
              <button type="button" className="btn-header" onClick={() => { refreshFinInputs(); refreshOps(); }}>Refresh Readiness</button>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th>Domain Group</th>
                  <th>Required Input</th>
                  <th>Completion</th>
                  <th>Approval Status</th>
                  <th>Missing Periods</th>
                  <th>Data Source</th>
                  <th>Responsible Role</th>
                  <th>Dependent Reports</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {readiness.items.map((item) => (
                  <tr key={item.key}>
                    <td><strong>{item.groupLabel}</strong></td>
                    <td>{item.label}</td>
                    <td><Badge text={item.completion} color={item.completion === 'COMPLETE' ? '#0f7b3d' : (item.completion === 'EXTERNAL_REQUIRED' ? '#667085' : '#b54708')} /></td>
                    <td>{item.approvalStatus.replace(/_/g, ' ')}</td>
                    <td>{item.missingPeriods.length ? item.missingPeriods.join(', ') : 'None'}</td>
                    <td>{item.dataSource}</td>
                    <td>{item.responsibleRole}</td>
                    <td>
                      <span>{item.dependentCount} report(s)</span>
                      {item.dependentReports.slice(0, 3).map((dr) => (
                        <button key={dr.reportId} type="button" className="btn-header" style={{ fontSize: 10, padding: '1px 5px', marginLeft: 4 }}
                          onClick={() => { setSelectedId(dr.reportId); setActiveTab('catalog'); setDoc(null); }}>
                          {dr.reportId}
                        </button>
                      ))}
                    </td>
                    <td>
                      {item.targetScreen === 'financial_inputs' && (
                        <button type="button" className="btn-header" style={{ fontSize: 11 }} onClick={() => setShowInputs(true)}>Enter / Import</button>
                      )}
                      {item.targetScreen === 'operational_inputs' && (
                        <button type="button" className="btn-header" style={{ fontSize: 11 }} onClick={() => refreshOps()}>Sync Ops Schedule</button>
                      )}
                      {!['financial_inputs', 'operational_inputs'].includes(item.targetScreen) && (
                        <span style={{ fontSize: 11, color: '#667085' }}>External integration</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'catalog' && (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', gap: 12 }}>
        <div className="card" style={{ padding: 10, maxHeight: '75vh', overflowY: 'auto' }}>
          <input placeholder="Search reports" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%', marginBottom: 6 }} />
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: '100%', marginBottom: 6 }}>
            <option value="ALL">All categories</option>
            {REPORT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <label style={{ fontSize: 12 }}><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show all 188 inventory reports</label>
          {recentIds.length > 0 && (
            <div style={{ marginTop: 8, marginBottom: 4 }}>
              <div style={{ fontSize: 11, color: '#667085', marginBottom: 4 }}>Recently viewed</div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {recentIds.map((rid) => (
                  <button key={rid} type="button" className="btn-header" style={{ fontSize: 11, padding: '2px 6px' }}
                    onClick={() => { setSelectedId(rid); setDoc(null); setFilters({}); setMessage(null); }}>
                    {rid}
                  </button>
                ))}
              </div>
            </div>
          )}
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
            {visible.map((r) => (
              <li key={r.reportId}>
                <button type="button" onClick={() => { setSelectedId(r.reportId); setDoc(null); setFilters({}); setMessage(null); recordRecent(r.reportId); }}
                  style={{ width: '100%', textAlign: 'left', padding: 6, background: r.reportId === selectedId ? '#eef4ff' : 'transparent', border: 'none', cursor: 'pointer', opacity: canRoleAccess(userRole, r) ? 1 : 0.5 }}>
                  <span style={{ marginRight: 4 }}>{favorites.includes(r.reportId) ? '★' : ''}</span>
                  <strong style={{ fontSize: 12 }}>{r.reportId}</strong> <span style={{ fontSize: 12 }}>{r.name}</span>
                  <div><Badge text={r.implementationStatus} color={STATUS_TONE[r.implementationStatus]} /></div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="card" style={{ padding: 12 }}>
          {!selected && <p>Select a report.</p>}
          {selected && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <h3 style={{ margin: 0 }}>{selected.name}</h3>
                  <div style={{ fontSize: 12, color: '#667085' }}>{selected.reportId} · inventory {selected.inventoryId} · {selected.accessLevel} · v{selected.reportVersion}</div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <Badge text={selected.implementationStatus} color={STATUS_TONE[selected.implementationStatus]} />
                    <Badge text={selected.validationStatus} />
                  </div>
                </div>
                <button type="button" className="btn-header" onClick={toggleFavorite}>{favorites.includes(selected.reportId) ? '★ Favorite' : '☆ Add to favorites'}</button>
              </div>
              <p style={{ fontSize: 13 }}>{selected.description}</p>
              {(selected.implementationStatus !== 'AVAILABLE' || (selected.dataAvailability && selected.dataAvailability.length > 0)) && (
                <div style={{ fontSize: 12, padding: '6px 10px', marginBottom: 8, borderLeft: '3px solid #b54708', background: 'rgba(245, 158, 11, 0.08)' }}>
                  <strong>Data completeness notice:</strong>{' '}
                  {selected.dataAvailability?.length
                    ? selected.dataAvailability.join('; ')
                    : `Status is ${selected.implementationStatus.replace(/_/g, ' ')}.`}
                </div>
              )}
              {(selected.methodology || selected.sourceData?.length > 0) && (
                <details style={{ marginBottom: 8 }}>
                  <summary style={{ fontSize: 12, cursor: 'pointer' }}>Source data &amp; calculation methodology</summary>
                  {selected.methodology && <p style={{ fontSize: 12, margin: '4px 0', color: '#475467' }}>{selected.methodology}</p>}
                  {selected.sourceData?.length > 0 && (
                    <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: 12 }}>
                      {selected.sourceData.map((sd, idx) => (
                        <li key={idx}><strong>{sd.name}</strong>{sd.field ? ` (${sd.field})` : ''} — {sd.status}</li>
                      ))}
                    </ul>
                  )}
                </details>
              )}
              {!allowed && <p style={{ color: '#b42318' }}>Your role ({userRole}) does not have {selected.accessLevel} report access.</p>}
              {!generatable && <p style={{ fontSize: 13 }}>This inventory report has no generation template yet{selected.coveredByPriorityReport ? `; it is covered by ${selected.coveredByPriorityReport}` : ''}.</p>}
              {generatable && allowed && (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12 }}>Period
                      <select value={period.type} onChange={(e) => setPeriod({ ...period, type: e.target.value })}>
                        {selected.periods.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    {period.type === 'CUSTOM' ? (
                      <>
                        <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12 }}>Start<input type="date" value={period.start} onChange={(e) => setPeriod({ ...period, start: e.target.value })} /></label>
                        <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12 }}>End<input type="date" value={period.end} onChange={(e) => setPeriod({ ...period, end: e.target.value })} /></label>
                      </>
                    ) : (
                      <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12 }}>Anchor date<input type="date" value={period.anchorDate} onChange={(e) => setPeriod({ ...period, anchorDate: e.target.value })} /></label>
                    )}
                    {applicable.map((f) => <FilterField key={f} name={f} value={filters[f]} options={options[f]} onChange={(v) => setFilters({ ...filters, [f]: v })} />)}
                    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12 }}>Paper
                      <select value={paper} onChange={(e) => setPaper(e.target.value)}><option value="letter">Letter</option><option value="a4">A4</option></select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 12 }}>PDF edition
                      <select value={variant} onChange={(e) => setVariant(e.target.value)}><option value="detailed">Detailed</option><option value="executive">Executive</option></select>
                    </label>
                    {selected.requiredPermissions?.patientLevelDetail && (
                      <label style={{ fontSize: 12 }}><input type="checkbox" checked={requestPhi} onChange={(e) => setRequestPhi(e.target.checked)} /> Include patient-identifying columns (if authorized)</label>
                    )}
                  </div>
                  <details style={{ marginTop: 8 }}>
                    <summary style={{ fontSize: 12 }}>Report inputs</summary>
                    <div style={{ fontSize: 12, margin: '4px 0' }}>
                      Financial inputs: {finInputs.loading ? 'loading…' : (finInputs.ok
                        ? `${finInputs.lineage.length} approved input(s) in force (${finInputs.lineage.filter((l) => l.classification === 'ASSUMPTION').length} assumptions).`
                        : describeInputError(finInputs.reason))}{' '}
                      <button type="button" className="btn-header" onClick={() => setShowInputs(true)}>Financial Inputs Center</button>
                    </div>
                    <div style={{ fontSize: 12, margin: '4px 0' }}>
                      Operating room schedule: {opsSched.loading ? 'loading…' : (opsSched.ok
                        ? `${opsSched.config.operationalSource?.rooms ?? 0} room(s); ${(opsSched.config.blockSchedule || []).length} scheduled block(s) in the window. Days without a staffing window have no available time (utilization unavailable).`
                        : 'unavailable (secure backend not connected or migration 184 not applied). Utilization uses approved planned room hours if any, otherwise it is shown as unavailable.')}
                    </div>
                  </details>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
                    <button type="button" className="btn-header" disabled={busy} onClick={() => generate()}>Preview</button>
                    {['PDF', 'XLSX', 'CSV', 'PRINT'].map((f) => (
                      <button key={f} type="button" className="btn-header" disabled={busy || !activeFacility?.id} onClick={() => doExport(f)}>{{ XLSX: 'Excel', PRINT: 'Print' }[f] || f}</button>
                    ))}
                    <button type="button" className="btn-header" disabled title="Disabled until a secure scheduling and delivery backend is approved">Schedule delivery</button>
                  </div>
                  {message && <div role="status" style={{ fontSize: 13, margin: '6px 0' }}>{message}</div>}
                  {doc && doc.report.reportId === selected.reportId && <Preview doc={doc} />}
                </>
              )}
            </>
          )}
        </div>
      </div>
      )}

      <div className="card" style={{ padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <h4 style={{ margin: 0 }}>Report history</h4>
          <button type="button" className="btn-header" onClick={refreshHistory}>Refresh</button>
        </div>
        {history.error && <p style={{ fontSize: 12 }}>{history.error}</p>}
        {!history.error && !history.runs.length && <p style={{ fontSize: 12 }}>{history.loading ? 'Loading…' : 'No reports generated yet for this facility.'}</p>}
        {history.runs.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ fontSize: 12 }}>
              <thead><tr><th>Generated</th><th>Report</th><th>Format</th><th>Status</th><th>Period</th><th>Completeness</th><th>Rows</th><th>By</th><th>SHA-256</th><th>Action</th></tr></thead>
              <tbody>
                {history.runs.map((r) => (
                  <tr key={r.execution_id}>
                    <td>{new Date(r.created_at).toLocaleString()}</td><td>{r.report_id}</td><td>{r.export_format}</td><td>{r.status}</td>
                    <td>{String(r.period_start).slice(0, 10)} – {String(r.period_end).slice(0, 10)}</td><td>{r.data_quality_status}</td><td>{r.row_count}</td>
                    <td>{r.generated_by}</td><td title={r.content_checksum_sha256}>{(r.content_checksum_sha256 || '').slice(0, 10)}</td>
                    <td><button type="button" className="btn-header" onClick={() => regenerate(r)}>Regenerate</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

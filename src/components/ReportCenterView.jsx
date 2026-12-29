// Phase 2 Report Center: catalogue of the 188 inventory reports, the 25 priority report
// templates (generate / preview / PDF / Excel / CSV / print), favorites and run history.
// Authorization is enforced by the server (fn_authorize_report, migration 181) before any file
// is produced; the role filter here only hides reports the server would refuse anyway.
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Database,
  Download,
  Eye,
  FileBarChart2,
  FileSearch,
  FileSpreadsheet,
  FileText,
  History,
  Info,
  LayoutGrid,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { REPORT_CATEGORIES } from '../reporting/registry/categories.js';
import { getReportRegistry, registrySummary } from '../reporting/registry/reportRegistry.js';
import { generateReport } from '../reporting/generateReport.js';
import { resolvePeriod } from '../reporting/dataset/period.js';
import { exportReport, listReportRuns, describeReportDenial } from '../reporting/reportService.js';
import { formatValue } from '../reporting/export/format.js';
import { canRoleAccess } from '../reporting/reportAccess.js';
import { todayIso } from '../utils/financialMetricEngine.js';
import { loadReportConfig, describeInputError } from '../reporting/inputs/financialInputService.js';
import { loadOperationalConfig } from '../reporting/inputs/operationalService.js';
import { loadFacilityReportingBundle } from '../reporting/dataset/datasetLoader.js';
import { filterReports } from '../reporting/center/reportCatalog.js';
import { buildDataReadinessSummary, computeEffectiveReportStatus } from '../reporting/center/dataReadiness.js';
import * as F from '../reporting/dataset/caseFields.js';
import DataTable from './ui/DataTable.jsx';
import FinancialInputsCenter from './FinancialInputsCenter.jsx';
import './ReportCenterView.css';

const FAV_KEY = 'ascanalyst.reportCenter.favorites';
const RECENT_KEY = 'ascanalyst.reportCenter.recent';
// Operational (non-financial) inputs only. Financial inputs come from the approved database store
// (migration 183); the legacy financial keys under this browser key are offered for review/import only.
const PAYMENT_STATES = ['FULLY_PAID', 'PARTIALLY_PAID', 'UNPAID', 'PAYMENT_INFO_UNAVAILABLE', 'NO_CHARGE', 'NOT_APPLICABLE'];
const FILTER_LABELS = {
  surgeon: 'Surgeon',
  payer: 'Payer',
  specialty: 'Specialty',
  operatingRoom: 'Operating Room',
  claimStatus: 'Claim Status',
  cptCode: 'CPT Code',
  paymentStatus: 'Payment Status',
  caseStatus: 'Case Status',
};

const STATUS_PILL_CLASS = {
  AVAILABLE: 'rc-status-pill--available',
  PARTIALLY_AVAILABLE: 'rc-status-pill--partial',
  REQUIRES_ADDITIONAL_DATA: 'rc-status-pill--requires-data',
  UNDER_DEVELOPMENT: 'rc-status-pill--dev',
};

const REPORT_ITEM_STATUS_CLASS = {
  AVAILABLE: 'rc-report-item--available',
  PARTIALLY_AVAILABLE: 'rc-report-item--partial',
  REQUIRES_ADDITIONAL_DATA: 'rc-report-item--requires-data',
  UNDER_DEVELOPMENT: 'rc-report-item--dev',
};

const EXPORT_BUTTONS = [
  { format: 'PDF', label: 'PDF', Icon: FileText },
  { format: 'XLSX', label: 'Excel', Icon: FileSpreadsheet },
  { format: 'CSV', label: 'CSV', Icon: Download },
  { format: 'PRINT', label: 'Print', Icon: Printer },
];

const readJson = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

function StatusPill({ text, variant = 'rc-status-pill--neutral' }) {
  return (
    <span className={`rc-status-pill ${variant}`}>
      {String(text).replace(/_/g, ' ')}
    </span>
  );
}

const distinct = (items, fn) => [...new Set(items.map(fn).filter(Boolean))].sort();

function FilterField({ name, value, onChange, options }) {
  return (
    <label className="rc-field">
      <span className="rc-field-label">{name}</span>
      <select className="rc-select" value={value || 'ALL'} onChange={(e) => onChange(e.target.value)}>
        <option value="ALL">All</option>
        {options.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
      </select>
    </label>
  );
}

function Preview({ doc }) {
  const tables = doc.sections.filter((s) => s.type === 'table');
  const completenessVariant = doc.completeness === 'COMPLETE' ? 'rc-status-pill--available' : 'rc-status-pill--requires-data';

  return (
    <div className="rc-preview">
      <div className="rc-preview-meta">
        <StatusPill text={`Completeness: ${doc.completeness}`} variant={completenessVariant} />
        <StatusPill text={`${doc.period.label} (${doc.period.start} to ${doc.period.end})`} />
        <StatusPill text={`As of ${doc.asOf}`} />
        <StatusPill text={`Calc ${doc.report.calculationVersion}`} />
      </div>

      {doc.executiveSummary.length > 0 && (
        <div className="rc-exec-summary">
          {doc.executiveSummary.map((p) => <p key={p}>{p}</p>)}
        </div>
      )}

      {doc.kpis.length > 0 && (() => {
        const availableKpis = doc.kpis.filter((k) => k.basis !== 'UNAVAILABLE' && k.value !== null && k.value !== undefined);
        const unavailableKpis = doc.kpis.filter((k) => k.basis === 'UNAVAILABLE' || k.value === null || k.value === undefined);
        const renderKpiCard = (k, muted = false) => {
          const formatted = formatValue(k.value, k.format);
          const isCompact = muted || k.format === 'date' || String(formatted || '').length > 14;
          return (
            <div key={k.id} className={`rc-kpi-card ${muted ? 'is-unavailable' : ''}`}>
              <div className="rc-kpi-label">{k.label}</div>
              <div className={`rc-kpi-value ${isCompact ? 'is-compact' : ''} ${muted ? 'is-muted' : ''}`} title={String(k.value ?? '')}>
                {formatted}
              </div>
              <div className={`rc-kpi-basis ${muted ? 'is-unavailable' : ''}`}>
                {muted ? (k.note || 'Requires missing data / inputs') : `${k.basis}${k.note ? ` · ${k.note}` : ''}`}
              </div>
            </div>
          );
        };
        return (
          <>
            {availableKpis.length > 0 && (
              <div className="rc-kpi-grid">
                {availableKpis.map((k) => renderKpiCard(k, false))}
              </div>
            )}
            {unavailableKpis.length > 0 && (
              <div className="rc-kpi-unavailable-section">
                <div className="rc-kpi-unavailable-heading">
                  Unavailable Metrics ({unavailableKpis.length}) — Pending Inputs or Telemetry
                </div>
                <div className="rc-kpi-grid rc-kpi-grid--compact">
                  {unavailableKpis.map((k) => renderKpiCard(k, true))}
                </div>
              </div>
            )}
          </>
        );
      })()}

      {tables.map((t) => {
        const cols = t.columns.filter((c) => !c.phi);
        const dtCols = cols.map((c) => ({
          key: c.key,
          header: c.label,
          align: ['currency', 'integer', 'minutes', 'percent', 'number', 'days', 'factor'].includes(c.format) ? 'right' : undefined,
          render: (row) => formatValue(row[c.key], c.format),
          sortValue: (row) => row[c.key],
          searchValue: (row) => formatValue(row[c.key], c.format),
        }));
        const footerRow = t.totals && t.rows.length > 0 ? (
          <tr>
            {cols.map((c, i) => (
              <td
                key={c.key}
                className={['currency', 'integer', 'minutes', 'percent', 'number', 'days', 'factor'].includes(c.format) ? 'text-right' : undefined}
              >
                {i === 0 ? t.totalLabel : (c.total === 'sum' ? formatValue(t.totals[c.key], c.format) : '')}
              </td>
            ))}
          </tr>
        ) : null;
        return (
          <div key={t.id} className="rc-table-section">
            <h4 className="rc-table-title">{t.title}</h4>
            {t.note && <div className="rc-table-note">{t.note}</div>}
            <DataTable
              tableClassName="rc-table"
              columns={dtCols}
              data={t.rows}
              rowKey={(_r, idx) => idx}
              defaultPageSize={25}
              searchPlaceholder="Search rows..."
              emptyMessage="No records for the selected period and filters."
              footerRow={footerRow}
            />
          </div>
        );
      })}

      {(doc.missingData.length > 0 || doc.dataQuality.length > 0) && (
        <div className="rc-notice-banner rc-notice-banner--warning rc-limitations-card">
          <AlertTriangle size={16} className="rc-notice-icon" aria-hidden="true" />
          <div>
            <strong>Data limitations</strong>
            <ul className="rc-limitations-list">
              {doc.dataQuality.map((d) => (
                <li key={`${d.code}${d.message}`}>
                  [{d.severity}] {d.message}{d.count !== undefined ? ` (${d.count})` : ''}
                </li>
              ))}
              {doc.missingData.map((m) => (
                <li key={m.metric}>{m.metric}: {m.reason}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {doc.assumptions.length > 0 && (
        <div className="rc-assumptions">
          <strong>Assumptions:</strong>{' '}
          {doc.assumptions.map((a) => `${a.name}: ${a.display ?? a.value} (${a.source})`).join('; ')}
        </div>
      )}

      <div className="rc-methodology">{doc.report.methodology}</div>
    </div>
  );
}

export default function ReportCenterView({ activeFacility, surgeries = [], userRole = 'viewer', enabled = true, synthetic = false }) {
  const tz = activeFacility?.timezone;
  const registry = useMemo(() => getReportRegistry(), []);
  useMemo(() => registrySummary(), []);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [period, setPeriod] = useState(() => ({ type: 'MONTHLY', anchorDate: todayIso(tz), start: '', end: '' }));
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
    setDoc(null);
    setFilters({});
    setPeriod((cur) => ({ ...cur, anchorDate: todayIso(tz) }));
  }, [activeFacility?.id, synthetic, tz]);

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
        if (res.ok) {
          setSqlDataset({ loading: false, ok: true, rows: res.views.cases, views: res.views, view: 'vw_case_financials_base (+4)', error: null });
          setDoc(null);
        } else {
          setSqlDataset({ loading: false, ok: false, rows: null, views: null, view: res.view || 'vw_case_financials_base', error: res.error || res.reason });
        }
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
  const refreshOps = async ({ notify = false } = {}) => {
    if (!activeFacility?.id) return;
    setOpsSched((o) => ({ ...o, loading: true }));
    const t = Date.parse(`${todayIso(tz)}T00:00:00Z`);
    const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
    const r = await loadOperationalConfig(activeFacility.id, { start: iso(t - 730 * 864e5), end: iso(t + 90 * 864e5) })
      .catch(() => ({ ok: false, reason: 'BACKEND_UNAVAILABLE', config: {} }));
    setOpsSched({ loading: false, ok: r.ok, config: r.config || {}, reason: r.ok ? null : r.reason });
    if (notify) {
      setMessage(
        r.ok
          ? `OR schedule synced (${r.config?.operationalSource?.rooms ?? 0} rooms, ${(r.config?.blockSchedule || []).length} scheduled blocks).`
          : 'OR schedule sync unavailable — secure operational schedule store is not connected.'
      );
    }
  };
  useEffect(() => { refreshOps(); }, [activeFacility?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshFinInputs = async () => {
    if (!activeFacility?.id) return;
    setFinInputs((f) => ({ ...f, loading: true }));
    const r = await loadReportConfig(activeFacility.id, { asOf: todayIso(tz) }).catch(() => ({ ok: false, reason: 'BACKEND_UNAVAILABLE', config: {}, lineage: [] }));
    setFinInputs({ loading: false, ok: r.ok, config: r.config || {}, lineage: r.lineage || [], reason: r.ok ? null : r.reason });
  };
  useEffect(() => { refreshFinInputs(); }, [activeFacility?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshHistory = async () => {
    if (!activeFacility?.id) return;
    setHistory((h) => ({ ...h, loading: true }));
    const r = await listReportRuns(activeFacility.id, 50).catch(() => ({ ok: false, runs: [] }));
    setHistory({ loading: false, runs: r.runs || [], error: r.ok ? null : 'Report history is unavailable (secure reporting backend not connected).' });
  };
  useEffect(() => { refreshHistory(); }, [activeFacility?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
    asOf: todayIso(tz),
  }), [effectiveRegistry, finInputs.config, finInputs.lineage, opsSched.config, tz]);

  const activeCases = useMemo(
    () => (!synthetic && sqlDataset.ok && Array.isArray(sqlDataset.rows) ? sqlDataset.rows : surgeries),
    [synthetic, sqlDataset.ok, sqlDataset.rows, surgeries]
  );

  const options = useMemo(() => {
    const clean = (arr) => [...new Set(arr.filter((v) => v !== null && v !== undefined && v !== '' && v !== F.UNKNOWN))].sort();
    const surgeonNames = [];
    const cptList = [];
    activeCases.forEach((s) => {
      const attrs = F.attributedSurgeons(s);
      if (attrs.length) attrs.forEach((a) => { if (a.name && a.name !== 'Unattributed') surgeonNames.push(a.name); });
      const sn = F.surgeonName(s);
      if (sn) surgeonNames.push(sn);
      F.cptCodes(s).forEach((c) => cptList.push(c));
    });
    return {
      surgeon: clean(surgeonNames),
      payer: clean(activeCases.map((s) => F.payerName(s))),
      specialty: clean(activeCases.map((s) => F.specialty(s))),
      operatingRoom: clean(activeCases.map((s) => F.operatingRoom(s))),
      claimStatus: clean(activeCases.map((s) => F.claimStatus(s))),
      caseStatus: clean(activeCases.map((s) => F.caseStatus(s))),
      cptCode: clean(cptList),
      paymentStatus: PAYMENT_STATES,
    };
  }, [activeCases]);

  if (!enabled) {
    return (
      <div className="rc-root">
        <div className="rc-disabled-card">
          <div className="rc-hero-title">
            <span className="rc-title-icon" aria-hidden="true">
              <Lock size={20} />
            </span>
            <div>
              <h3 className="rc-disabled-title">Report Center</h3>
              <p className="rc-disabled-desc">
                The Report Center is disabled in this deployment until staging validation and deployment approval are complete.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const priority = effectiveRegistry.filter((r) => r.reportId.startsWith('PR-'));
  const visible = filterReports(effectiveRegistry, { showAll, category, search, favorites });
  const selected = effectiveRegistry.find((r) => r.reportId === selectedId) || null;
  const allowed = selected ? canRoleAccess(userRole, selected) : false;
  const generatable = Boolean(selected && selected.datasetProvider);

  const reconcilePeriodForDef = (def, curPeriod) => {
    const allowedPeriods = Array.isArray(def?.periods) && def.periods.length ? def.periods : ['MONTHLY'];
    const nextType = allowedPeriods.includes(curPeriod.type) ? curPeriod.type : allowedPeriods[0];
    const anchor = curPeriod.anchorDate || todayIso(tz);
    if (nextType === 'CUSTOM') {
      return {
        type: 'CUSTOM',
        anchorDate: anchor,
        start: curPeriod.start || `${anchor.slice(0, 7)}-01`,
        end: curPeriod.end || anchor,
      };
    }
    return { ...curPeriod, type: nextType, anchorDate: anchor };
  };

  const generate = (def = selected, overrides = {}) => {
    setMessage(null);
    // Operational schedule and approved financial / operational inputs come from the database only.
    // Anything missing stays UNAVAILABLE in the report; nothing is read from browser storage.
    const config = { ...opsSched.config, ...finInputs.config };
    const rawPeriod = overrides.period || period;
    const p = reconcilePeriodForDef(def, rawPeriod);
    const periodInput = p.type === 'CUSTOM' ? { type: 'CUSTOM', start: p.start, end: p.end } : { type: p.type, anchorDate: p.anchorDate };
    try {
      const hasFallbackCases = Array.isArray(surgeries) && surgeries.length > 0;
      if (!synthetic && sqlDataset.error && !hasFallbackCases) {
        setMessage(`Database reporting view unavailable (${sqlDataset.view}): ${sqlDataset.error}`);
        setDoc(null);
        return null;
      }
      const todayStr = todayIso(tz);
      let effectiveAsOf = todayStr;
      try {
        const resolvedP = resolvePeriod(periodInput, tz);
        if (resolvedP?.end && resolvedP.end < todayStr) effectiveAsOf = resolvedP.end;
      } catch {
        effectiveAsOf = todayStr;
      }
      const d = generateReport(def.reportId, {
        cases: activeCases, facility: { id: activeFacility?.id, name: activeFacility?.name, timezone: activeFacility?.timezone },
        period: periodInput, asOf: effectiveAsOf, filters: overrides.filters || filters, config, synthetic,
      });
      setDoc(d);
      if (!synthetic && sqlDataset.error && hasFallbackCases) {
        setMessage('Generated from loaded facility surgical cases (SQL reporting views unavailable).');
      }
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
    let printWin = null;
    if (format === 'PRINT') {
      printWin = typeof window !== 'undefined' ? window.open('', '_blank') : null;
      if (!printWin) {
        setMessage('Print pop-up was blocked by your browser. Please allow pop-ups for this site and try again.');
        return;
      }
    }
    setBusy(true);
    try {
      const r = await exportReport({ doc: d, format, facilityId: activeFacility?.id, requestPhi, options: { paper, variant } }); // orientation comes from the report's shared layout
      if (!r.ok) {
        if (printWin && !printWin.closed) printWin.close();
        setMessage(describeReportDenial(r.reason));
        return;
      }
      if (format === 'PRINT') {
        printWin.opener = null;
        printWin.document.open();
        printWin.document.write(r.html);
        printWin.document.close();
        printWin.focus();
        printWin.print();
        setMessage('Print view opened.');
      } else {
        setMessage(`${r.fileName} saved${r.phiIncluded ? ' (includes patient-identifying columns)' : ''}. SHA-256 ${r.sha256.slice(0, 12)}…`);
        refreshHistory();
      }
    } catch (e) {
      if (printWin && !printWin.closed) printWin.close();
      setMessage(`Report export failed: ${e?.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  if (showInputs) {
    return (
      <FinancialInputsCenter
        activeFacility={activeFacility}
        userRole={userRole}
        onClose={() => { setShowInputs(false); refreshFinInputs(); }}
      />
    );
  }

  const regenerate = (run) => {
    const def = effectiveRegistry.find((r) => r.reportId === run.report_id);
    if (!def) return;
    if (!canRoleAccess(userRole, def)) {
      setMessage(`Your role (${userRole}) does not have access to ${def.reportId}.`);
      return;
    }
    setActiveTab('catalog');
    setSelectedId(def.reportId);
    setFilters({});
    setRequestPhi(false);
    const startStr = run.period_start ? String(run.period_start).slice(0, 10) : '';
    const endStr = run.period_end ? String(run.period_end).slice(0, 10) : '';
    const validStart = /^\d{4}-\d{2}-\d{2}$/.test(startStr) ? startStr : '';
    const validEnd = /^\d{4}-\d{2}-\d{2}$/.test(endStr) ? endStr : '';
    const allowedPeriods = Array.isArray(def.periods) && def.periods.length ? def.periods : ['MONTHLY'];
    const p = allowedPeriods.includes('CUSTOM') && validStart && validEnd
      ? { type: 'CUSTOM', start: validStart, end: validEnd, anchorDate: validEnd }
      : { type: allowedPeriods[0], anchorDate: validEnd || validStart || todayIso(tz), start: '', end: '' };
    setPeriod(p);
    if (generate(def, { period: p, filters: {} })) {
      setMessage(`Regenerated ${def.reportId}${validStart && validEnd ? ` for ${validStart} to ${validEnd}` : ''} from current data.`);
    }
  };

  const selectReport = (reportId, { record = false } = {}) => {
    const def = effectiveRegistry.find((r) => r.reportId === reportId) || null;
    setSelectedId(reportId);
    setDoc(null);
    setFilters({});
    setRequestPhi(false);
    setMessage(null);
    if (def) {
      setPeriod((cur) => reconcilePeriodForDef(def, cur));
    }
    if (record) recordRecent(reportId);
  };

  const applicable = (selected?.filters || []).filter((f) => options[f]);
  const isSelectedFavorite = selected ? favorites.includes(selected.reportId) : false;
  const toggleFavorite = () => {
    if (!selected) return;
    setFavorites((f) => (f.includes(selected.reportId) ? f.filter((x) => x !== selected.reportId) : [...f, selected.reportId]));
  };

  return (
    <div className="rc-root">
      <header className="rc-hero-bar">
        <div className="rc-hero-top">
          <div className="rc-hero-title">
            <span className="rc-title-icon" aria-hidden="true">
              <FileBarChart2 size={20} />
            </span>
            <div>
              <h2>Report Center</h2>
              <p className="rc-hero-subtitle">
                {effectiveSummary.total} reports catalogued · {priority.length} priority templates · Browser-local generation
              </p>
            </div>
          </div>

          <div className="rc-subtabs" role="tablist" aria-label="Report Center sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'catalog'}
              className={`rc-subtab ${activeTab === 'catalog' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('catalog')}
            >
              <LayoutGrid size={15} aria-hidden="true" />
              <span>Report Catalog</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'readiness'}
              className={`rc-subtab ${activeTab === 'readiness' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('readiness')}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                Data Readiness Center ({readiness.summary.completeConfigurableInputs}/{readiness.summary.configurableInputs})
              </span>
            </button>
          </div>
        </div>

        <div className="rc-hero-metrics">
          <span className="rc-metric-chip">
            <strong>{effectiveSummary.total}</strong> reports catalogued
          </span>
          <span className="rc-metric-chip">
            <strong>{priority.length}</strong> priority templates
          </span>
          <div className="rc-hero-pills">
            {Object.entries(effectiveSummary.byImplementation || {}).map(([k, v]) => (
              <StatusPill key={k} text={`${k}: ${v}`} variant={STATUS_PILL_CLASS[k]} />
            ))}
          </div>
        </div>

        <div className="rc-hero-notice">
          <Lock size={13} aria-hidden="true" />
          <span>
            Scheduled and emailed delivery is disabled until a secure scheduling and delivery backend is approved. Files are generated in your browser and are not stored or sent anywhere.
          </span>
        </div>

        {/* 8 Flagship Management Reports */}
        {(() => {
          const flagshipDefs = [
            { id: 'PR-02', label: 'Executive Monthly Report', audience: 'Board / Admin / CFO' },
            { id: 'PR-17', label: 'OR Efficiency Report', audience: 'Admin / Clinical Mgr' },
            { id: 'PR-13', label: 'Surgeon Performance Report', audience: 'Exec / Surgeons' },
            { id: 'PR-19', label: 'Financial Management Report', audience: 'CFO / Finance' },
            { id: 'PR-10', label: 'Revenue Recovery Report', audience: 'CFO / Billing Mgr' },
            { id: 'PR-14', label: 'Insurance Performance Report', audience: 'CFO / Managed Care' },
            { id: 'PR-24', label: 'Five-Year Financial Model', audience: 'Owner / Bank / CFO' },
            { id: 'PR-22', label: 'Quarterly Board Package', audience: 'Owner / Board' }
          ];
          const visibleFlagships = flagshipDefs
            .map((f) => ({ ...f, def: effectiveRegistry.find((r) => r.reportId === f.id) }))
            .filter((f) => Boolean(f.def));
          if (visibleFlagships.length === 0) return null;
          return (
            <div
              aria-label="Flagship management reports"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                gap: '10px',
                marginTop: '14px'
              }}
            >
              {visibleFlagships.map(({ id, label, audience, def }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => { setActiveTab('catalog'); selectReport(id, { record: true }); }}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: selectedId === id ? '1.5px solid #0f766e' : '1px solid var(--border-color, #cbd5e1)',
                    background: selectedId === id ? 'rgba(15, 118, 110, 0.08)' : 'var(--bg-card, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0f766e' }}>{id}</span>
                    <StatusPill
                      text={def.effectiveStatus || def.implementationStatus}
                      variant={STATUS_PILL_CLASS[def.effectiveStatus || def.implementationStatus]}
                    />
                  </div>
                  <strong style={{ fontSize: '0.84rem', lineHeight: 1.25 }}>{label}</strong>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #475569)' }}>{audience}</span>
                </button>
              ))}
            </div>
          );
        })()}
      </header>

      {activeTab === 'readiness' && (
        <section className="rc-readiness-panel" aria-label="Data Readiness Center">
          <div className="rc-readiness-header">
            <div>
              <h3>Data Readiness Center</h3>
              <p className="rc-readiness-subtitle">
                Tracks {readiness.summary.totalGroups} required input domains, approval status, missing periods ({readiness.periodsChecked.join(', ')}), responsible roles, and dependent reports.
              </p>
            </div>
            <div className="rc-readiness-actions">
              <button type="button" className="rc-btn-primary" onClick={() => setShowInputs(true)}>
                <Database size={15} aria-hidden="true" />
                <span>Open Financial Inputs Center</span>
              </button>
              <button type="button" className="rc-btn-secondary" onClick={() => { refreshFinInputs(); refreshOps({ notify: true }); }}>
                <RefreshCw size={15} aria-hidden="true" />
                <span>Refresh Readiness</span>
              </button>
            </div>
          </div>

          {message && <div role="status" className="rc-status-banner">{message}</div>}

          <DataTable
            tableClassName="rc-table"
            columns={[
              { key: 'groupLabel', header: 'Domain Group', render: (item) => <strong>{item.groupLabel}</strong> },
              { key: 'label', header: 'Required Input' },
              {
                key: 'completion',
                header: 'Completion',
                render: (item) => {
                  const completionVariant = item.completion === 'COMPLETE'
                    ? 'rc-status-pill--available'
                    : (item.completion === 'EXTERNAL_REQUIRED' ? 'rc-status-pill--dev' : 'rc-status-pill--requires-data');
                  return <StatusPill text={item.completion} variant={completionVariant} />;
                },
              },
              { key: 'approvalStatus', header: 'Approval Status', render: (item) => String(item.approvalStatus || '').replace(/_/g, ' ') },
              { key: 'missingPeriods', header: 'Missing Periods', render: (item) => (item.missingPeriods?.length ? item.missingPeriods.join(', ') : 'None'), sortValue: (item) => (item.missingPeriods || []).join(', ') },
              { key: 'dataSource', header: 'Data Source' },
              { key: 'responsibleRole', header: 'Responsible Role' },
              {
                key: 'dependentCount',
                header: 'Dependent Reports',
                searchable: false,
                render: (item) => (
                  <div className="rc-dep-cell">
                    <span>{item.dependentCount} report(s)</span>
                    {item.dependentReports.slice(0, 3).map((dr) => (
                      <button
                        key={dr.reportId}
                        type="button"
                        className="rc-dep-chip"
                        onClick={() => { selectReport(dr.reportId, { record: true }); setActiveTab('catalog'); }}
                      >
                        {dr.reportId}
                      </button>
                    ))}
                  </div>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                sortable: false,
                searchable: false,
                render: (item) => (
                  item.targetScreen === 'financial_inputs' ? (
                    <button type="button" className="rc-btn-inline" onClick={() => setShowInputs(true)}>
                      Enter / Import
                    </button>
                  ) : item.targetScreen === 'operational_inputs' ? (
                    <button type="button" className="rc-btn-inline" onClick={() => refreshOps({ notify: true })}>
                      Sync Ops Schedule
                    </button>
                  ) : (
                    <span className="rc-external-note">External integration</span>
                  )
                ),
              },
            ]}
            data={readiness.items}
            rowKey="key"
            defaultPageSize={25}
            searchPlaceholder="Search readiness inputs, sources, roles..."
            emptyMessage="No readiness requirements matched."
          />
        </section>
      )}

      {activeTab === 'catalog' && (
        <div className="rc-catalog-grid">
          <aside className="rc-sidebar" aria-label="Report catalog navigation">
            <div className="rc-sidebar-controls">
              <div className="rc-search-wrap">
                <Search size={15} className="rc-search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="rc-search-input"
                  placeholder="Search reports"
                  aria-label="Search reports"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    className="rc-search-clear"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>

              <select
                className="rc-select"
                aria-label="Filter by category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="ALL">All categories</option>
                {REPORT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>

              <label className="rc-toggle-row">
                <span className="rc-toggle-label">
                  <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                  <span>Show all {effectiveSummary.total} inventory reports</span>
                </span>
                <span className="rc-toggle-count">{visible.length}</span>
              </label>

              {recentIds.length > 0 && (
                <div className="rc-recent-strip">
                  <div className="rc-recent-label">
                    <Clock size={12} aria-hidden="true" />
                    <span>Recently viewed</span>
                  </div>
                  <div className="rc-recent-list">
                    {recentIds.map((rid) => (
                      <button
                        key={rid}
                        type="button"
                        className={`rc-recent-chip ${rid === selectedId ? 'is-active' : ''}`}
                        onClick={() => selectReport(rid)}
                      >
                        {rid}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <ul className="rc-report-list">
              {visible.map((r) => {
                const isSelected = r.reportId === selectedId;
                const isFav = favorites.includes(r.reportId);
                const hasAccess = canRoleAccess(userRole, r);
                const statusClass = REPORT_ITEM_STATUS_CLASS[r.implementationStatus] || '';
                return (
                  <li key={r.reportId}>
                    <button
                      type="button"
                      className={`rc-report-item ${statusClass} ${isSelected ? 'is-selected' : ''} ${hasAccess ? '' : 'is-restricted'}`}
                      onClick={() => selectReport(r.reportId, { record: true })}
                    >
                      <div className="rc-report-item-top">
                        <span className="rc-report-id">{r.reportId}</span>
                        <span className="rc-report-item-icons">
                          {isFav && <Star size={12} className="rc-star-filled" aria-label="Favorited" />}
                          {!hasAccess && <Lock size={12} className="rc-lock-icon" aria-label="Restricted access" />}
                        </span>
                      </div>
                      <div className="rc-report-item-name">{r.name}</div>
                      <div className="rc-report-item-meta">
                        <StatusPill text={r.implementationStatus} variant={STATUS_PILL_CLASS[r.implementationStatus]} />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <section className="rc-workspace" aria-label="Report details and preview">
            {!synthetic && sqlDataset.error && (
              <div className="rc-notice-banner rc-notice-banner--warning" role="status">
                <AlertTriangle size={16} className="rc-notice-icon" aria-hidden="true" />
                <div>
                  <strong>Live reporting warehouse views unavailable — using loaded facility case records:</strong>{' '}
                  <span>{sqlDataset.error}</span>
                </div>
              </div>
            )}
            {!selected && (
              <div className="rc-empty-state">
                <div className="rc-empty-icon" aria-hidden="true">
                  <FileSearch size={28} />
                </div>
                <h3>Select a report from the catalog</h3>
                <p>
                  Choose a priority template from the sidebar to configure period filters, inspect data readiness, and generate a browser-local preview or export.
                </p>
              </div>
            )}

            {selected && (
              <>
                <div className="rc-detail-header">
                  <div>
                    <h3 className="rc-detail-title">{selected.name}</h3>
                    <div className="rc-detail-meta">
                      <span className="rc-meta-mono">{selected.reportId}</span>
                      <span>·</span>
                      <span>{selected.accessLevel}</span>
                      <span>·</span>
                      <span className="rc-meta-mono">v{selected.reportVersion}</span>
                    </div>
                    <div className="rc-detail-badges">
                      <StatusPill text={selected.implementationStatus} variant={STATUS_PILL_CLASS[selected.implementationStatus]} />
                      <StatusPill text={selected.validationStatus} />
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`rc-btn-favorite ${isSelectedFavorite ? 'is-active' : ''}`}
                    aria-pressed={isSelectedFavorite}
                    onClick={toggleFavorite}
                  >
                    <Star size={15} className={isSelectedFavorite ? 'rc-star-filled' : ''} aria-hidden="true" />
                    <span>{isSelectedFavorite ? 'Favorite' : 'Add to favorites'}</span>
                  </button>
                </div>

                <p className="rc-detail-desc">{selected.description}</p>

                {(selected.implementationStatus !== 'AVAILABLE' || (selected.dataAvailability && selected.dataAvailability.length > 0)) && (
                  <div className="rc-notice-banner rc-notice-banner--warning">
                    <AlertTriangle size={16} className="rc-notice-icon" aria-hidden="true" />
                    <div>
                      <strong>Data completeness notice:</strong>{' '}
                      {selected.dataAvailability?.length
                        ? selected.dataAvailability.join('; ')
                        : `Status is ${selected.implementationStatus.replace(/_/g, ' ')}.`}
                    </div>
                  </div>
                )}

                {(selected.methodology || selected.sourceData?.length > 0) && (
                  <details className="rc-accordion">
                    <summary className="rc-accordion-summary">Source data &amp; calculation methodology</summary>
                    <div className="rc-accordion-body">
                      {selected.methodology && <p className="rc-accordion-text">{selected.methodology}</p>}
                      {selected.sourceData?.length > 0 && (
                        <ul className="rc-source-list">
                          {selected.sourceData.map((sd, idx) => (
                            <li key={idx}>
                              <strong>{sd.name}</strong>{sd.field ? ` (${sd.field})` : ''} — {sd.status}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                )}

                {!allowed && (
                  <div className="rc-notice-banner rc-notice-banner--danger">
                    <Lock size={16} className="rc-notice-icon" aria-hidden="true" />
                    <span>Your role ({userRole}) does not have {selected.accessLevel} report access.</span>
                  </div>
                )}

                {!generatable && (
                  <div className="rc-notice-banner rc-notice-banner--info">
                    <Info size={16} className="rc-notice-icon" aria-hidden="true" />
                    <span>
                      This inventory report has no generation template yet
                      {selected.coveredByPriorityReport ? `; it is covered by ${selected.coveredByPriorityReport}` : ''}.
                    </span>
                  </div>
                )}

                {generatable && allowed && (
                  <>
                    <div className="rc-filter-grid">
                      <label className="rc-field">
                        <span className="rc-field-label">Period</span>
                        <select
                          className="rc-select"
                          value={selected.periods.includes(period.type) ? period.type : selected.periods[0]}
                          onChange={(e) => {
                            const nextType = e.target.value;
                            const anchor = period.anchorDate || todayIso(tz);
                            setDoc(null);
                            setPeriod((cur) => {
                              if (nextType === 'CUSTOM') {
                                const ym = anchor.slice(0, 7);
                                const [y, m] = ym.split('-').map(Number);
                                const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
                                return {
                                  ...cur,
                                  type: 'CUSTOM',
                                  anchorDate: anchor,
                                  start: cur.type === 'CUSTOM' && cur.start ? cur.start : `${ym}-01`,
                                  end: cur.type === 'CUSTOM' && cur.end ? cur.end : `${ym}-${String(lastDay).padStart(2, '0')}`,
                                };
                              }
                              return { ...cur, type: nextType, anchorDate: anchor };
                            });
                          }}
                        >
                          {selected.periods.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </label>

                      {(selected.periods.includes(period.type) ? period.type : selected.periods[0]) === 'CUSTOM' ? (
                        <>
                          <label className="rc-field">
                            <span className="rc-field-label">Start</span>
                            <input className="rc-input" type="date" value={period.start} onChange={(e) => { setDoc(null); setPeriod({ ...period, start: e.target.value }); }} />
                          </label>
                          <label className="rc-field">
                            <span className="rc-field-label">End</span>
                            <input className="rc-input" type="date" value={period.end} onChange={(e) => { setDoc(null); setPeriod({ ...period, end: e.target.value }); }} />
                          </label>
                        </>
                      ) : (selected.periods.includes(period.type) ? period.type : selected.periods[0]) === 'MONTHLY' ? (
                        <label className="rc-field">
                          <span className="rc-field-label">Month</span>
                          <input
                            className="rc-input"
                            type="month"
                            value={(period.anchorDate || todayIso(tz)).slice(0, 7)}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val) {
                                setDoc(null);
                                setPeriod({ ...period, anchorDate: `${val}-01` });
                              }
                            }}
                          />
                        </label>
                      ) : (
                        <label className="rc-field">
                          <span className="rc-field-label">Anchor date</span>
                          <input className="rc-input" type="date" value={period.anchorDate} onChange={(e) => { setDoc(null); setPeriod({ ...period, anchorDate: e.target.value }); }} />
                        </label>
                      )}
                      {(() => {
                        try {
                          const eff = reconcilePeriodForDef(selected, period);
                          const pIn = eff.type === 'CUSTOM' ? { type: 'CUSTOM', start: eff.start, end: eff.end } : { type: eff.type, anchorDate: eff.anchorDate };
                          const rp = resolvePeriod(pIn, tz);
                          return (
                            <div className="rc-field" style={{ justifyContent: 'flex-end', fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                              <span className="rc-field-label">Date range</span>
                              <span>{rp.start} → {rp.end}</span>
                            </div>
                          );
                        } catch {
                          return null;
                        }
                      })()}

                      {applicable.map((f) => (
                        <FilterField
                          key={f}
                          name={FILTER_LABELS[f] || f}
                          value={filters[f]}
                          options={options[f]}
                          onChange={(v) => { setDoc(null); setFilters({ ...filters, [f]: v }); }}
                        />
                      ))}

                      <label className="rc-field">
                        <span className="rc-field-label">Paper</span>
                        <select className="rc-select" value={paper} onChange={(e) => setPaper(e.target.value)}>
                          <option value="letter">Letter</option>
                          <option value="a4">A4</option>
                        </select>
                      </label>

                      <label className="rc-field">
                        <span className="rc-field-label">PDF edition</span>
                        <select className="rc-select" value={variant} onChange={(e) => setVariant(e.target.value)}>
                          <option value="detailed">Detailed</option>
                          <option value="executive">Executive</option>
                        </select>
                      </label>

                      {selected.requiredPermissions?.patientLevelDetail && (
                        <label className="rc-phi-toggle">
                          <input type="checkbox" checked={requestPhi} onChange={(e) => setRequestPhi(e.target.checked)} />
                          <ShieldAlert size={14} aria-hidden="true" />
                          <span>Include patient-identifying columns (if authorized)</span>
                        </label>
                      )}
                    </div>

                    <details className="rc-accordion">
                      <summary className="rc-accordion-summary">Report inputs</summary>
                      <div className="rc-accordion-body">
                        <div className="rc-input-row">
                          <span>
                            Financial inputs: {finInputs.loading ? 'loading…' : (finInputs.ok
                              ? `${finInputs.lineage.length} approved input(s) in force (${finInputs.lineage.filter((l) => l.classification === 'ASSUMPTION').length} assumptions).`
                              : describeInputError(finInputs.reason))}
                          </span>
                          <button type="button" className="rc-btn-inline" onClick={() => setShowInputs(true)}>
                            <Database size={13} aria-hidden="true" />
                            <span>Financial Inputs Center</span>
                          </button>
                        </div>
                        <div className="rc-input-row">
                          <span>
                            Operating room schedule: {opsSched.loading ? 'loading…' : (opsSched.ok
                              ? `${opsSched.config.operationalSource?.rooms ?? 0} room(s); ${(opsSched.config.blockSchedule || []).length} scheduled block(s) in the window. Days without a staffing window have no available time (utilization unavailable).`
                              : 'unavailable (secure operational schedule store is not connected). Utilization uses approved planned room hours if any, otherwise it is shown as unavailable.')}
                          </span>
                        </div>
                      </div>
                    </details>

                    <div className="rc-action-bar">
                      <button type="button" className="rc-btn-primary" disabled={busy} onClick={() => generate()}>
                        <Eye size={15} aria-hidden="true" />
                        <span>Preview</span>
                      </button>
                      {EXPORT_BUTTONS.map(({ format, label, Icon }) => (
                        <button
                          key={format}
                          type="button"
                          className="rc-btn-secondary"
                          disabled={busy || !activeFacility?.id}
                          onClick={() => doExport(format)}
                        >
                          <Icon size={15} aria-hidden="true" />
                          <span>{label}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        className="rc-btn-secondary rc-btn-disabled"
                        disabled
                        title="Disabled until a secure scheduling and delivery backend is approved"
                      >
                        <CalendarClock size={15} aria-hidden="true" />
                        <span>Schedule delivery</span>
                      </button>
                    </div>

                    {message && <div role="status" className="rc-status-banner">{message}</div>}
                    {doc && doc.report.reportId === selected.reportId && <Preview doc={doc} />}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      <section className="rc-history-card" aria-label="Report history">
        <div className="rc-history-header">
          <div className="rc-history-title">
            <History size={16} aria-hidden="true" />
            <h4>Report history</h4>
          </div>
          <button type="button" className="rc-btn-secondary" onClick={refreshHistory}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {history.error && <p className="rc-history-empty">{history.error}</p>}
        {!history.error && !history.runs.length && (
          <p className="rc-history-empty">
            {history.loading ? 'Loading…' : 'No reports generated yet for this facility.'}
          </p>
        )}

        {history.runs.length > 0 && (
          <DataTable
            tableClassName="rc-table"
            columns={[
              {
                key: 'created_at',
                header: 'Generated',
                render: (r) => (r.created_at && !Number.isNaN(new Date(r.created_at).getTime()) ? new Date(r.created_at).toLocaleString() : '—'),
              },
              { key: 'report_id', header: 'Report', cellClassName: 'rc-mono-cell' },
              { key: 'export_format', header: 'Format' },
              { key: 'status', header: 'Status' },
              {
                key: 'period_start',
                header: 'Period',
                render: (r) => `${r.period_start ? String(r.period_start).slice(0, 10) : '—'} – ${r.period_end ? String(r.period_end).slice(0, 10) : '—'}`,
              },
              { key: 'data_quality_status', header: 'Completeness', render: (r) => String(r.data_quality_status || '').replace(/_/g, ' ') },
              { key: 'row_count', header: 'Rows', align: 'right', cellClassName: 'rc-num-cell' },
              { key: 'generated_by', header: 'By' },
              {
                key: 'content_checksum_sha256',
                header: 'SHA-256',
                cellClassName: 'rc-mono-cell',
                render: (r) => (
                  <span title={r.content_checksum_sha256 || ''}>
                    {(r.content_checksum_sha256 || '').slice(0, 10) || '—'}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                sortable: false,
                searchable: false,
                render: (r) => (
                  <button type="button" className="rc-btn-inline" onClick={() => regenerate(r)}>
                    Regenerate
                  </button>
                ),
              },
            ]}
            data={history.runs}
            rowKey="execution_id"
            defaultPageSize={10}
            searchPlaceholder="Search report history..."
            emptyMessage="No reports generated yet for this facility."
          />
        )}
      </section>
    </div>
  );
}

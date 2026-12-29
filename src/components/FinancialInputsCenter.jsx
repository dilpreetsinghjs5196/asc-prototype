// Financial Inputs Center (Phase 3), opened from the Report Center. Entry, approval, history,
// completeness, spreadsheet import and a review of settings previously kept only in this browser.
// The database (migration 183) enforces every permission; the role checks here only decide which
// buttons to show. No figure is ever filled in automatically.
import { useEffect, useMemo, useState } from 'react';
import { INPUT_CATALOG, INPUT_GROUPS, INPUT_BY_KEY, INPUT_SOURCES, canEditDomain, canApproveDomain } from '../reporting/inputs/catalog.js';
import { listInputs, inputHistory, saveInput, submitInput, reviewInput, importInputs, describeInputError } from '../reporting/inputs/financialInputService.js';
import { parseCsv, parseXlsx, suggestMapping, validateImport, sha256Hex, IMPORT_FIELDS } from '../reporting/inputs/importParser.js';
import { reviewLocalSettings } from '../reporting/inputs/localSettingsReview.js';
import { formatValue } from '../reporting/export/format.js';
import { todayIso } from '../utils/financialMetricEngine.js';

const fmt = (r) => {
  if (r.value_json) return JSON.stringify(r.value_json).slice(0, 60);
  const u = r.unit;
  const v = Number(r.value_numeric);
  return u === 'USD' ? formatValue(v, 'currency') : `${v}${u === 'PERCENT' ? '%' : u === 'MULTIPLE' ? 'x' : ` ${u.toLowerCase()}`}`;
};
const period = (r) => (r.period_start ? `${r.period_start} – ${r.period_end}` : r.forecast_year ? `Forecast year ${r.forecast_year}` : `From ${r.effective_date}`);
const STATUS_COLOR = {
  APPROVED: 'var(--accent-success, #0f7b3d)',
  PENDING_APPROVAL: 'var(--accent-warning, #b45309)',
  DRAFT: 'var(--text-secondary, #475569)',
  REJECTED: 'var(--accent-danger, #dc2626)',
  SUPERSEDED: 'var(--text-muted, #94a3b8)',
};
const isImportableCandidate = (c) => c && c.value !== null && c.value !== undefined && !/not importable/i.test(c.note || '');
const formatSourceLabel = (s) => String(s || '').replace(/_/g, ' ');
const formatHistoryDetails = (d) => {
  if (!d) return '—';
  if (typeof d === 'string') return d;
  if (typeof d === 'object') {
    const parts = [];
    if (d.input_key) parts.push(INPUT_BY_KEY[d.input_key]?.label || d.input_key);
    if (d.label) parts.push(d.label);
    if (d.reason) parts.push(`Reason: ${d.reason}`);
    if (d.status) parts.push(`Status: ${String(d.status).replace(/_/g, ' ')}`);
    if (parts.length) return parts.join(' · ');
    return Object.entries(d).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(', ');
  }
  return String(d);
};
const EMPTY = { input_key: '', label: '', gl_account: '', value_numeric: '', value_json: '', effective_date: todayIso(), period_start: '', period_end: '', forecast_year: '', source: 'GENERAL_LEDGER', source_reference: '', classification: 'ACTUAL', notes: '' };

export default function FinancialInputsCenter({ activeFacility, userRole = 'viewer', onClose }) {
  const fac = activeFacility?.id;
  // FINANCIAL inputs: finance / CFO / admins. OPERATIONAL planning assumptions: operations roles.
  // The database enforces the same split (migration 184); this only hides controls.
  const editKey = (key) => canEditDomain(userRole, INPUT_BY_KEY[key]?.domain || 'FINANCIAL');
  const approveKey = (key) => canApproveDomain(userRole, INPUT_BY_KEY[key]?.domain || 'FINANCIAL');
  const canEdit = canEditDomain(userRole, 'FINANCIAL') || canEditDomain(userRole, 'OPERATIONAL');
  const canApprove = canApproveDomain(userRole, 'FINANCIAL') || canApproveDomain(userRole, 'OPERATIONAL');
  const [tab, setTab] = useState('inputs');
  const [rows, setRows] = useState([]);
  const [state, setState] = useState({ loading: true, error: null });
  const [msg, setMsg] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [events, setEvents] = useState([]);
  const [imp, setImp] = useState(null);
  const [cands, setCands] = useState([]);
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const refresh = async () => {
    if (!fac) return;
    setState({ loading: true, error: null });
    const r = await listInputs(fac);
    setRows(r.ok ? r.rows : []);
    setState({ loading: false, error: r.ok ? null : describeInputError(r.reason) });
  };
  useEffect(() => { refresh(); }, [fac]); // eslint-disable-line react-hooks/exhaustive-deps

  const approvedKeys = useMemo(() => new Set(rows.filter((r) => r.status === 'APPROVED').map((r) => r.input_key)), [rows]);
  const act = async (p, ok) => { const r = await p; setMsg(r.ok ? ok : describeInputError(r.reason)); if (r.ok) refresh(); return r; };

  const save = async (e) => {
    e.preventDefault();
    const c = INPUT_BY_KEY[form.input_key];
    if (!c) { setMsg('Choose an input.'); return; }
    let valueJson = null;
    if (c.value === 'SCHEDULE') { try { valueJson = JSON.parse(form.value_json); } catch { setMsg('Schedule must be valid JSON.'); return; } }
    const input = { ...form, value_json: valueJson, value_numeric: c.value === 'NUMBER' ? form.value_numeric : null };
    const r = await act(saveInput(fac, input), 'Saved as DRAFT. Submit it for approval when ready.');
    if (r.ok) setForm(EMPTY);
  };

  const onFile = async (file) => {
    setMsg(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setMsg('File is larger than 5 MB.'); return; }
    const buf = await file.arrayBuffer();
    const parsed = /\.xlsx$/i.test(file.name) ? await parseXlsx(buf) : parseCsv(new TextDecoder().decode(buf));
    const mapping = suggestMapping(parsed.headers);
    setImp({ fileName: file.name, sha256: await sha256Hex(buf), ...parsed, mapping, preview: validateImport(parsed.records, mapping) });
  };
  const remap = (h, f) => setImp((i) => { const mapping = { ...i.mapping, [h]: f || undefined }; return { ...i, mapping, preview: validateImport(i.records, mapping) }; });
  const confirmImport = async () => {
    const rowsToSend = imp.preview.rows.map(({ sourceRow, ...r }) => r); // eslint-disable-line no-unused-vars
    const r = await importInputs(fac, { fileName: imp.fileName, sha256: imp.sha256, mapping: imp.mapping, rows: rowsToSend });
    if (!r.ok) { setMsg(`Import refused: ${r.detail || describeInputError(r.reason)}. Nothing was stored.`); return; }
    setMsg(`Imported ${r.accepted} row(s) as DRAFT${r.duplicates?.length ? `; ${r.duplicates.length} already present and skipped` : ''}. Submit them for approval.`);
    setImp(null);
    refresh();
  };

  const importLocal = async () => {
    const chosen = cands.filter((c) => c.selected);
    if (chosen.some((c) => !c.input.input_key || !c.input.classification)) { setMsg('Every selected item needs a category and a classification.'); return; }
    let ok = 0;
    const fails = [];
    for (const c of chosen) {
      const r = await saveInput(fac, c.input);
      if (r.ok) ok += 1; else fails.push(`${c.field}: ${describeInputError(r.reason)}`);
    }
    setMsg(`${ok} browser setting(s) saved as DRAFT for approval.${fails.length ? ` Not saved: ${fails.join('; ')}` : ''}`);
    setCands([]);
    refresh();
  };

  if (!fac) return <div className="card" style={{ padding: 16 }}>Select a facility first. <button type="button" onClick={onClose}>Back</button></div>;
  const cat = INPUT_BY_KEY[form.input_key];
  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0 }}>Financial Inputs Center — {activeFacility?.name}</h3>
        <button type="button" className="btn-header" onClick={onClose}>Back to reports</button>
      </div>
      <p style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>
        Reports use only APPROVED inputs, each with its source and ACTUAL/ASSUMPTION label. Anything not entered is shown as unavailable. Your role: {userRole}
        {canEdit ? (canApprove ? ' (enter and approve; not your own entries)' : ' (enter and submit)') : ' (read only)'}.
      </p>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        {[['inputs', 'Inputs'], ['completeness', 'Completeness'], ['import', 'Import file'], ['local', 'Review browser settings'], ['history', 'History']]
          .filter(([k]) => canEdit || !['import', 'local'].includes(k))
          .map(([k, l]) => <button key={k} type="button" className="btn-header" aria-pressed={tab === k} style={{ fontWeight: tab === k ? 700 : 400 }}
            onClick={async () => { setTab(k); setMsg(null); if (k === 'history') { const r = await inputHistory(fac); setEvents(r.ok ? r.events : []); } if (k === 'local') setCands(reviewLocalSettings(window.localStorage, fac, { today: todayIso() })); }}>{l}</button>)}
      </div>
      {msg && <div role="status" style={{ fontSize: 13, margin: '6px 0', color: 'var(--text-primary, #0f172a)' }}>{msg}</div>}
      {state.error && <div role="alert" style={{ color: 'var(--accent-danger, #dc2626)', fontSize: 13 }}>{state.error}</div>}

      {tab === 'inputs' && (
        <>
          {canEdit && (
            <form onSubmit={save} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 6, fontSize: 12, marginBottom: 12 }}>
              <label>Input<select required value={form.input_key} onChange={(e) => { const c = INPUT_BY_KEY[e.target.value]; setForm({ ...form, input_key: e.target.value, classification: c?.assumptionOnly ? 'ASSUMPTION' : form.classification }); }}>
                <option value="">Choose…</option>
                {INPUT_GROUPS.map(([g, gl]) => <optgroup key={g} label={gl}>{INPUT_CATALOG.filter((i) => i.group === g && editKey(i.key)).map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}</optgroup>)}
              </select></label>
              <label>Label<input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
              {form.input_key === 'OPEX_OTHER' && <label>GL account<input required value={form.gl_account} onChange={(e) => setForm({ ...form, gl_account: e.target.value })} /></label>}
              {cat?.value === 'SCHEDULE'
                ? <label>Schedule (JSON)<textarea required rows={2} value={form.value_json} onChange={(e) => setForm({ ...form, value_json: e.target.value })} /></label>
                : <label>Value ({cat?.unit || '—'})<input required type="number" step="any" value={form.value_numeric} onChange={(e) => setForm({ ...form, value_numeric: e.target.value })} /></label>}
              <label>Effective date<input required type="date" value={form.effective_date} onChange={(e) => setForm({ ...form, effective_date: e.target.value })} /></label>
              {['MONTH', 'YEAR'].includes(cat?.period) && <>
                <label>Period start<input required type="date" value={form.period_start} onChange={(e) => setForm({ ...form, period_start: e.target.value })} /></label>
                <label>Period end<input required type="date" value={form.period_end} onChange={(e) => setForm({ ...form, period_end: e.target.value })} /></label>
              </>}
              {cat?.period === 'FORECAST_YEAR' && <label>Forecast year<input required type="number" min="1" max="10" value={form.forecast_year} onChange={(e) => setForm({ ...form, forecast_year: e.target.value })} /></label>}
              <label>Source<select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>{INPUT_SOURCES.filter((s) => s !== 'IMPORTED_FILE' && s !== 'BROWSER_LOCAL_REVIEWED').map((s) => <option key={s} value={s}>{formatSourceLabel(s)}</option>)}</select></label>
              <label>Source reference<input value={form.source_reference} placeholder="e.g. GL 6100, Nov statement" onChange={(e) => setForm({ ...form, source_reference: e.target.value })} /></label>
              <label>Classification<select value={form.classification} disabled={cat?.assumptionOnly} onChange={(e) => setForm({ ...form, classification: e.target.value })}><option>ACTUAL</option><option>ASSUMPTION</option></select></label>
              <label>Notes<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
              <div style={{ alignSelf: 'end', display: 'flex', gap: 6 }}>
                <button type="submit" className="btn-header">{form.lineage_id ? 'Save new version' : 'Save draft'}</button>
                {form.lineage_id && (
                  <button type="button" className="btn-header" onClick={() => setForm(EMPTY)}>Cancel revision</button>
                )}
              </div>
            </form>
          )}
          {state.loading ? <p>Loading…</p> : INPUT_GROUPS.map(([g, gl]) => {
            const gr = rows.filter((r) => INPUT_BY_KEY[r.input_key]?.group === g);
            if (!gr.length) return null;
            return (
              <div key={g} style={{ marginBottom: 10 }}>
                <h4 style={{ margin: '8px 0 4px' }}>{gl}</h4>
                <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                  <thead><tr>{['Input', 'Label', 'Period', 'Value', 'Basis', 'Source', 'Version', 'Status', ''].map((h) => <th key={h} style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>{h}</th>)}</tr></thead>
                  <tbody>{gr.map((r) => (
                    <tr key={r.id} style={{ opacity: r.status === 'SUPERSEDED' ? 0.55 : 1 }}>
                      <td>{INPUT_BY_KEY[r.input_key].label}</td><td>{r.label}{r.gl_account ? ` (GL ${r.gl_account})` : ''}</td><td>{period(r)}</td>
                      <td style={{ textAlign: 'right' }}>{fmt(r)}</td><td>{r.classification}</td><td title={r.source_reference || ''}>{formatSourceLabel(r.source)}</td><td>v{r.version}</td>
                      <td style={{ color: STATUS_COLOR[r.status] }} title={r.review_reason || ''}>{r.status.replace(/_/g, ' ')}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {editKey(r.input_key) && r.status === 'DRAFT' && <button type="button" onClick={() => act(submitInput(r.id), 'Submitted for approval.')}>Submit</button>}
                        {approveKey(r.input_key) && r.status === 'PENDING_APPROVAL' && (
                          rejectingId === r.id ? (
                            <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                              <input
                                type="text"
                                placeholder="Reason for rejection"
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                style={{ fontSize: 11, padding: '2px 6px', width: 150 }}
                              />
                              <button type="button" onClick={() => { if (!rejectReason.trim()) { setMsg('Give a reason for the rejection.'); return; } act(reviewInput(r.id, 'REJECT', rejectReason.trim()), 'Rejected.'); setRejectingId(null); setRejectReason(''); }}>Confirm</button>
                              <button type="button" onClick={() => { setRejectingId(null); setRejectReason(''); }}>Cancel</button>
                            </span>
                          ) : (
                            <>
                              <button type="button" onClick={() => act(reviewInput(r.id, 'APPROVE'), 'Approved; reports now use this value.')}>Approve</button>
                              <button type="button" onClick={() => { setRejectingId(r.id); setRejectReason(''); }}>Reject</button>
                            </>
                          )
                        )}
                        {editKey(r.input_key) && ['APPROVED', 'REJECTED'].includes(r.status) && !rows.some((x) => x.lineage_id === r.lineage_id && x.version > r.version) && (
                          <button type="button" onClick={() => { setForm({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, r[k] ?? ''])), value_json: r.value_json ? JSON.stringify(r.value_json) : '', lineage_id: r.lineage_id }); window.scrollTo?.(0, 0); }}>Revise</button>
                        )}
                      </td>
                    </tr>))}
                  </tbody>
                </table>
              </div>
            );
          })}
          {!state.loading && !rows.length && !state.error && <p style={{ fontSize: 13 }}>No financial inputs have been entered for this facility. Reports that need them show those figures as unavailable.</p>}
        </>
      )}

      {tab === 'completeness' && (
        <table style={{ width: '100%', fontSize: 12 }}>
          <thead><tr><th style={{ textAlign: 'left' }}>Group</th><th style={{ textAlign: 'left' }}>Approved</th><th style={{ textAlign: 'left' }}>Missing</th></tr></thead>
          <tbody>{INPUT_GROUPS.map(([g, gl]) => {
            const keys = INPUT_CATALOG.filter((i) => i.group === g);
            const miss = keys.filter((i) => !approvedKeys.has(i.key));
            return <tr key={g}><td>{gl}</td><td>{keys.length - miss.length} / {keys.length}</td><td>{miss.map((i) => i.label).join('; ') || '—'}</td></tr>;
          })}</tbody>
        </table>
      )}

      {tab === 'import' && canEdit && (
        <div style={{ fontSize: 12 }}>
          <p>CSV or Excel (.xlsx, first sheet). Columns: input key, label, GL account, value, effective date, period start/end, forecast year, classification (ACTUAL/ASSUMPTION). Imported rows are DRAFT and need approval. A file with any invalid row is rejected whole.</p>
          <input type="file" accept=".csv,.xlsx" onChange={(e) => onFile(e.target.files?.[0])} />
          {imp && (
            <div style={{ marginTop: 8 }}>
              <strong>{imp.fileName}</strong> — {imp.records.length} row(s), SHA-256 {imp.sha256.slice(0, 12)}…
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '6px 0' }}>
                {imp.headers.map((h) => <label key={h}>{h} → <select value={imp.mapping[h] || ''} onChange={(e) => remap(h, e.target.value)}><option value="">(ignore)</option>{IMPORT_FIELDS.map((f) => <option key={f}>{f}</option>)}</select></label>)}
              </div>
              <div>{imp.preview.rows.length} valid · {imp.preview.errors.length} error(s) · {imp.preview.duplicates.length} duplicate(s) in file</div>
              {imp.preview.errors.length > 0 && <ul style={{ color: 'var(--accent-danger, #dc2626)' }}>{imp.preview.errors.slice(0, 50).map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul>}
              <table style={{ fontSize: 11, marginTop: 6 }}><tbody>{imp.preview.rows.slice(0, 25).map((r) => <tr key={r.sourceRow}><td>{r.sourceRow}</td><td>{r.input_key}</td><td>{r.label}</td><td>{r.period_start || (r.forecast_year ? `Y${r.forecast_year}` : r.effective_date)}</td><td style={{ textAlign: 'right' }}>{r.value_numeric}</td><td>{r.classification}</td></tr>)}</tbody></table>
              <button type="button" className="btn-header" disabled={!imp.preview.rows.length || imp.preview.errors.length > 0} onClick={confirmImport}>
                Confirm import of {imp.preview.rows.length} row(s)
              </button>{' '}
              <button type="button" onClick={() => setImp(null)}>Cancel</button>
              {imp.preview.errors.length > 0 && <div>Fix the errors in the file (or the mapping) before importing.</div>}
            </div>
          )}
        </div>
      )}

      {tab === 'local' && canEdit && (
        <div style={{ fontSize: 12 }}>
          <p>Values found in this browser&apos;s earlier report settings. They were never verified. Select only figures you can support, choose a category and basis, and they are saved as DRAFT for approval. Nothing is uploaded unless you confirm.</p>
          {!cands.length ? <p>No browser-stored financial settings found for this facility.</p> : (
            <>
              <table style={{ width: '100%' }}><tbody>{cands.map((c, i) => {
                const canSelect = isImportableCandidate(c);
                return (
                <tr key={c.id} style={{ opacity: canSelect ? 1 : 0.65 }}>
                  <td><input type="checkbox" disabled={!canSelect} checked={canSelect && !!c.selected} onChange={(e) => setCands(cands.map((x, j) => (j === i ? { ...x, selected: e.target.checked } : x)))} /></td>
                  <td>{c.origin}: {c.field}</td><td style={{ textAlign: 'right' }}>{c.value ?? '—'}</td>
                  <td><select disabled={!canSelect} value={c.input.input_key || ''} onChange={(e) => setCands(cands.map((x, j) => (j === i ? { ...x, input: { ...x.input, input_key: e.target.value || null } } : x)))}>
                    <option value="">Choose category…</option>{INPUT_CATALOG.filter((k) => k.value === 'NUMBER').map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></td>
                  <td><select disabled={!canSelect} value={c.input.classification || ''} onChange={(e) => setCands(cands.map((x, j) => (j === i ? { ...x, input: { ...x.input, classification: e.target.value } } : x)))}>
                    <option value="">Basis…</option><option>ACTUAL</option><option>ASSUMPTION</option></select></td>
                  <td style={{ color: 'var(--accent-warning, #b45309)' }}>{c.note || ''}</td>
                </tr>);
              })}</tbody></table>
              <button type="button" className="btn-header" disabled={!cands.some((c) => c.selected)} onClick={importLocal}>Save selected as drafts</button>
            </>
          )}
        </div>
      )}

      {tab === 'history' && (
        <table style={{ width: '100%', fontSize: 12 }}>
          <thead><tr>{['When', 'Action', 'Role', 'Details'].map((h) => <th key={h} style={{ textAlign: 'left' }}>{h}</th>)}</tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td>{e.created_at ? String(e.created_at).slice(0, 19).replace('T', ' ') : '—'}</td><td>{String(e.action || '').replace(/_/g, ' ')}</td><td>{e.actor_role ? String(e.actor_role).replace(/_/g, ' ') : '—'}</td><td>{formatHistoryDetails(e.details)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

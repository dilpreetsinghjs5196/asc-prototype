// Financial input import: parse CSV/XLSX rows, map columns, validate against the catalogue, detect
// duplicates within the file, and produce a preview. Nothing is stored here; the confirmed rows go
// to fn_fin_input_import, which re-validates everything server-side and lands them as DRAFT.
import { INPUT_BY_KEY } from './catalog.js';

export const IMPORT_FIELDS = ['input_key', 'label', 'gl_account', 'value_numeric', 'effective_date', 'period_start', 'period_end', 'forecast_year', 'classification', 'currency', 'notes'];
const ALIASES = {
  input_key: ['input key', 'key', 'category', 'input'], label: ['label', 'description', 'name', 'account name'], gl_account: ['gl', 'gl account', 'account'],
  value_numeric: ['value', 'amount', 'value numeric'], effective_date: ['effective date', 'effective', 'as of'], period_start: ['period start', 'start'],
  period_end: ['period end', 'end'], forecast_year: ['forecast year', 'year'], classification: ['classification', 'basis', 'actual/assumption'],
  currency: ['currency'], notes: ['notes', 'comment'],
};
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[_\s]+/g, ' ');

/** Suggested header -> field mapping (user confirms or edits it). */
export function suggestMapping(headers) {
  const m = {};
  headers.forEach((h) => {
    const f = IMPORT_FIELDS.find((k) => norm(k) === norm(h) || ALIASES[k].includes(norm(h)));
    if (f && !Object.values(m).includes(f)) m[h] = f;
  });
  return m;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
function toIso(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  if (ISO.test(s)) return s;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : (s ? null : '');
}
function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').trim().replace(/[$,\s]/g, '');
  if (s === '') return '';
  const neg = /^\(.*\)$/.test(s);
  const n = Number(neg ? s.slice(1, -1) : s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}
const lastDay = (iso) => { const [y, m] = iso.split('-').map(Number); return `${iso.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

/**
 * @param {object[]} records objects keyed by source header
 * @param {Record<string,string>} mapping header -> IMPORT_FIELD
 * @returns {{rows:object[], errors:{row:number,message:string}[], duplicates:number[]}}
 */
export function validateImport(records, mapping) {
  const rows = [];
  const errors = [];
  const duplicates = [];
  const seen = new Map();
  records.forEach((rec, i) => {
    const n = i + 1;
    const r = {};
    Object.entries(mapping).forEach(([h, f]) => { if (f) r[f] = rec[h]; });
    if (Object.values(r).every((v) => v === undefined || v === null || String(v).trim() === '')) return;
    const errs = [];
    const key = String(r.input_key ?? '').trim().toUpperCase();
    const c = INPUT_BY_KEY[key];
    if (!c) errs.push(`unknown input key "${r.input_key ?? ''}"`);
    if (c?.value === 'SCHEDULE') errs.push('schedules cannot be imported from a spreadsheet; enter them in the Financial Inputs Center');
    const value = toNumber(r.value_numeric);
    if (value === '' || value === null) errs.push('value is missing or not a number');
    const eff = toIso(r.effective_date);
    const ps = toIso(r.period_start);
    let pe = toIso(r.period_end);
    if (!eff) errs.push('effective date is missing or not a date (YYYY-MM-DD or MM/DD/YYYY)');
    if (ps === null || pe === null) errs.push('period start/end is not a date');
    if (c?.period === 'MONTH') {
      if (!ps) errs.push('monthly input needs a period start');
      else if (!ps.endsWith('-01')) errs.push('monthly period must start on the 1st');
      else if (!pe) pe = lastDay(ps);
      else if (pe !== lastDay(ps)) errs.push('monthly period must end on the last day of the same month');
    }
    if (c?.period === 'YEAR' && (!ps || !pe)) errs.push('annual input needs period start and end');
    const fy = r.forecast_year === undefined || String(r.forecast_year).trim() === '' ? null : Number(r.forecast_year);
    if (c?.period === 'FORECAST_YEAR' && !(fy >= 1 && fy <= 10)) errs.push('forecast year 1-10 is required');
    const cls = String(r.classification ?? '').trim().toUpperCase();
    if (!['ACTUAL', 'ASSUMPTION'].includes(cls)) errs.push('classification must be ACTUAL or ASSUMPTION');
    if (c?.assumptionOnly && cls === 'ACTUAL') errs.push('forecast and valuation inputs must be ASSUMPTION');
    if (key === 'OPEX_OTHER' && !String(r.gl_account ?? '').trim()) errs.push('GL account required for other operating expenses');
    if (errs.length) { errors.push({ row: n, message: errs.join('; ') }); return; }
    const out = {
      input_key: key, label: String(r.label ?? '').trim(), gl_account: String(r.gl_account ?? '').trim() || null, value_numeric: value,
      effective_date: eff, period_start: ps || null, period_end: pe || null, forecast_year: fy, classification: cls,
      currency: String(r.currency ?? '').trim().toUpperCase() || 'USD', notes: String(r.notes ?? '').trim() || null, sourceRow: n,
    };
    const dk = [out.input_key, out.label, out.period_start, out.forecast_year].join('|');
    if (seen.has(dk)) { duplicates.push(n); errors.push({ row: n, message: `duplicates row ${seen.get(dk)} (same input, label and period)` }); return; }
    seen.set(dk, n);
    rows.push(out);
  });
  return { rows, errors, duplicates };
}

/** Parse CSV text (RFC 4180 quoting) into header-keyed records. */
export function parseCsv(text) {
  const t = String(text).replace(/^\uFEFF/, '');
  const out = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i += 1;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  const [headers = [], ...body] = out.filter((r) => r.some((c) => c.trim() !== ''));
  return { headers, records: body.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))) };
}

/** Parse the first worksheet of an .xlsx file (ArrayBuffer) with SheetJS; values only, no formulas run. */
export async function parseXlsx(buffer) {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: false, cellHTML: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const records = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
  const headers = records.length ? Object.keys(records[0]) : [];
  return { headers, records };
}

export async function sha256Hex(bytes) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

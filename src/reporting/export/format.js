// Display formatting shared by preview, PDF and print. Values are never altered, only rendered.
export const UNAVAILABLE_TEXT = 'Unavailable';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const dec4 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const dec = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatIsoTimestamp(raw) {
  const isoTs = String(raw).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!isoTs) return null;
  const tzTag = isoTs[3] === 'Z' || isoTs[3] === '+00:00' || isoTs[3] === '+0000' ? ' UTC' : (isoTs[3] ? ` ${isoTs[3]}` : '');
  return `${isoTs[1]} ${isoTs[2]}${tzTag}`;
}

export function formatValue(value, format) {
  if (value === null || value === undefined || value === '') return format === 'text' ? '' : UNAVAILABLE_TEXT;
  if (format === 'date') {
    const raw = String(value);
    return formatIsoTimestamp(raw) || raw;
  }
  if (format === 'text') {
    const raw = String(value);
    return formatIsoTimestamp(raw) || humanizeCode(raw);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  switch (format) {
    case 'currency': return usd.format(n);
    case 'percent': return `${dec.format(n)}%`;
    case 'integer': return int.format(Math.round(n));
    case 'minutes': return `${int.format(Math.round(n))} min`;
    case 'factor': return dec4.format(n);
    case 'days': return `${dec.format(n)} days`;
    default: return Number.isInteger(n) ? int.format(n) : dec.format(n);
  }
}

const PRESERVED_ACRONYMS = new Set([
  'BCBS', 'EBITDA', 'HIPAA', 'AETNA', 'CIGNA', 'TRICARE', 'CMS', 'CPT', 'ICD', 'EDI',
  'ASC', 'NPI', 'TIN', 'CARC', 'RARC', 'DSO', 'KPI', 'PHI', 'RCM', 'WACC', 'FCFF',
  'DCF', 'GAAP', 'YTD', 'TTM', 'SIS', 'HST', 'EHR', 'EMR', 'QAPI', 'OSHA', 'AAAHC',
  'UDI', 'UHC',
]);

/** Display-only: system codes such as PARTIALLY_PAID or DENIED read as "Partially paid", "Denied". */
export function humanizeCode(value) {
  const t = String(value);
  if (PRESERVED_ACRONYMS.has(t)) return t;
  if (!/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(t) && !/^[A-Z]{4,}$/.test(t)) return t;
  const words = t.toLowerCase().split('_');
  return [words[0][0].toUpperCase() + words[0].slice(1), ...words.slice(1)].join(' ');
}

/** jsPDF's built-in fonts are WinAnsi: map the Unicode punctuation we use to safe equivalents. */
export function pdfSafe(textValue) {
  return String(textValue ?? '')
    .replace(/[—–−]/g, '-')
    .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/×/g, 'x')
    .replace(/…/g, '...').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/→/g, '->')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
}

export const tablesOf = (doc) => doc.sections.filter((s) => s.type === 'table');
export const chartsOf = (doc) => doc.sections.filter((s) => s.type === 'chart');

export function filterSummary(doc) {
  const entries = Object.entries(doc.filters || {}).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length));
  return entries.length ? entries.map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('; ') : 'None';
}

export function fileBaseName(doc) {
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${doc.synthetic ? 'SYNTHETIC_' : ''}${doc.report.reportId}_${slug(doc.report.name)}_${doc.period.start}_${doc.period.end}`;
}

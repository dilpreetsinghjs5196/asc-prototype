// Normalized report document: the single dataset consumed by previews, dashboards, the PDF, XLSX
// and CSV exporters and the print renderer. Totals and subtotals are computed HERE, once, in
// integer cents; exporters render them and never recompute.
import { CALCULATION_VERSION, REPORT_ENGINE_VERSION } from '../version.js';

export const DOCUMENT_SCHEMA = 'ascanalyst.report-document/1';
export const FORMATS = ['currency', 'percent', 'integer', 'number', 'days', 'minutes', 'factor', 'date', 'text'];
export const COMPLETENESS = ['COMPLETE', 'PARTIAL', 'INCOMPLETE', 'ASSUMPTION_BASED', 'UNAVAILABLE'];

const cents = (v) => Math.round(Number(v) * 100);
const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

/** Sum a numeric column exactly (cents for currency); nulls are skipped and counted. */
export function sumColumn(rows, key, format) {
  let total = 0;
  let missing = 0;
  for (const r of rows) {
    const v = r[key];
    if (!isNum(v)) { missing += 1; continue; }
    total += format === 'currency' ? cents(v) : Number(v);
  }
  const present = rows.length - missing;
  if (present === 0) return { value: null, missing };
  return { value: format === 'currency' ? total / 100 : Math.round(total * 1e6) / 1e6, missing };
}

export function kpi(id, label, value, format, basis, note = null) {
  if (!FORMATS.includes(format)) throw new Error(`Unknown format ${format}`);
  const present = isNum(value);
  return {
    id, label,
    value: present ? Number(value) : (format === 'text' ? (value ?? null) : null),
    format,
    basis: present || format === 'text' ? basis : 'UNAVAILABLE',
    ...(note ? { note } : {}),
  };
}

/**
 * Table section. columns: [{ key, label, format, total?: 'sum', phi?: boolean }]
 * subtotalBy: optional column key; rows must already be ordered by it.
 */
export function table(id, title, columns, rows, { subtotalBy = null, note = null, totalLabel = 'Total' } = {}) {
  columns.forEach((c) => { if (!FORMATS.includes(c.format)) throw new Error(`${id}.${c.key}: unknown format ${c.format}`); });
  const sumCols = columns.filter((c) => c.total === 'sum');
  const totals = {};
  const missingInTotals = {};
  for (const c of sumCols) {
    const s = sumColumn(rows, c.key, c.format);
    totals[c.key] = s.value;
    if (s.missing) missingInTotals[c.key] = s.missing;
  }
  let subtotals = null;
  if (subtotalBy) {
    subtotals = [];
    let group = null;
    rows.forEach((r, i) => {
      const k = r[subtotalBy] ?? '—';
      if (!group || group.key !== k) { group = { key: k, startIndex: i, endIndex: i, values: {} }; subtotals.push(group); } else group.endIndex = i;
    });
    subtotals.forEach((g) => {
      const slice = rows.slice(g.startIndex, g.endIndex + 1);
      sumCols.forEach((c) => { g.values[c.key] = sumColumn(slice, c.key, c.format).value; });
    });
  }
  return { type: 'table', id, title, columns, rows, totals: sumCols.length ? totals : null, totalLabel, missingInTotals, subtotalBy, subtotals, ...(note ? { note } : {}) };
}

/** Chart section: categorical bar/line data. Values are taken from table rows by the provider. */
export function chart(id, title, chartType, categories, series, { format = 'currency', note = null } = {}) {
  return { type: 'chart', id, title, chartType, categories, series, format, ...(note ? { note } : {}) };
}

export const text = (id, title, paragraphs) => ({ type: 'text', id, title, paragraphs });

export const dq = (severity, code, message, count = null) => ({ severity, code, message, ...(count !== null ? { count } : {}) });

/**
 * Assemble the document. Provenance never includes patient identifiers: case IDs are reduced to a
 * count and an order-independent hash.
 */
export function createReportDocument({
  definition, facility, organization = null, period, asOf, filters = {}, kpis = [], sections = [], dataQuality = [],
  missingData = [], assumptions = [], coverage = {}, completeness, comparison = null, generatedAt = new Date().toISOString(),
  synthetic = false, caseIds = [], executiveSummary = [],
}) {
  const level = completeness || (missingData.length ? 'PARTIAL' : 'COMPLETE');
  if (!COMPLETENESS.includes(level)) throw new Error(`Unknown completeness ${level}`);
  return {
    schema: DOCUMENT_SCHEMA,
    report: {
      reportId: definition.reportId ?? definition.id,
      inventoryId: definition.inventoryId,
      name: definition.name,
      category: definition.category,
      reportVersion: definition.reportVersion,
      calculationVersion: CALCULATION_VERSION,
      engineVersion: REPORT_ENGINE_VERSION,
      methodology: definition.methodology,
      containsPatientLevelRows: Boolean(definition.requiredPermissions?.patientLevelDetail ?? definition.containsPatientLevelRows),
    },
    organization,
    facility: { id: facility?.id ?? null, name: facility?.name ?? 'Facility', timezone: facility?.timezone ?? period.timezone ?? 'UTC' },
    period,
    comparison,
    asOf,
    generatedAt,
    filters,
    coverage,
    completeness: level,
    executiveSummary,
    kpis,
    sections,
    dataQuality,
    missingData,
    assumptions,
    synthetic: Boolean(synthetic),
    confidentiality: (definition.requiredPermissions?.patientLevelDetail ?? definition.containsPatientLevelRows)
      ? 'CONFIDENTIAL — contains patient-linked case records (HIPAA minimum necessary). Do not forward.'
      : 'CONFIDENTIAL — internal management information.',
    provenance: {
      calculationVersion: CALCULATION_VERSION,
      engineVersion: REPORT_ENGINE_VERSION,
      sourceCaseCount: caseIds.length,
      sourceCaseSetHash: hashIds(caseIds),
    },
  };
}

/** FNV-1a over sorted IDs: detects dataset drift without storing identifiers. */
export function hashIds(ids) {
  let h = 0x811c9dc5;
  for (const id of [...ids].map(String).sort()) {
    for (let i = 0; i < id.length; i += 1) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    h ^= 0x2c; h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Every KPI value and table total in a document, flattened, for reconciliation across formats. */
export function documentFingerprint(doc) {
  const out = { kpis: {}, totals: {}, rowCounts: {} };
  doc.kpis.forEach((k) => { out.kpis[k.id] = k.value; });
  doc.sections.filter((s) => s.type === 'table').forEach((t) => {
    out.rowCounts[t.id] = t.rows.length;
    if (t.totals) Object.entries(t.totals).forEach(([k, v]) => { out.totals[`${t.id}.${k}`] = v; });
  });
  return out;
}

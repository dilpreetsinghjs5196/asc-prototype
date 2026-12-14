// CSV rendering of one report table. Builds on src/utils/secureExport.js (RFC 4180 quoting,
// formula-injection neutralisation, PHI column minimisation). Authorization and audit are NOT done
// here: the generation service routes every file through fn_authorize_report and the export audit.
import { buildCsv, minimizeColumns } from '../../utils/secureExport.js';
import { SYNTHETIC_BANNER } from '../version.js';
import { tablesOf } from './format.js';

/** Pick the table a CSV represents: explicit id, else the report's detail table, else the first. */
export function csvTableFor(doc, tableId = null) {
  const tables = tablesOf(doc);
  if (!tables.length) return null;
  return (tableId && tables.find((t) => t.id === tableId)) || tables.find((t) => t.detail) || tables[0];
}

function cell(value, format) {
  if (value === null || value === undefined || value === '') return null; // empty cell = unavailable
  if (format === 'currency') return Number(Number(value).toFixed(2));
  if (['percent', 'integer', 'number', 'days', 'minutes', 'factor'].includes(format)) return Number(value);
  return String(value);
}

/**
 * @returns {{ csv, headers, rowCount, removedColumns, tableId }}
 * Headers are the stable column keys (snake_case), not display labels.
 */
export function documentToCsv(doc, { tableId = null, includePhi = false } = {}) {
  const t = csvTableFor(doc, tableId);
  if (!t) return { csv: '', headers: [], rows: [], rowCount: 0, removedColumns: [], tableId: null };
  let headers = t.columns.map((c) => c.key);
  let rows = t.rows.map((r) => t.columns.map((c) => cell(r[c.key], c.format)));
  let removed = [];
  if (!includePhi) {
    const phi = new Set(t.columns.filter((c) => c.phi).map((c) => c.key));
    if (phi.size) ({ headers, rows, removed } = minimizeColumns(headers, rows, phi));
  }
  if (doc.synthetic) {
    headers = ['data_classification', ...headers];
    rows = rows.map((r) => [SYNTHETIC_BANNER, ...r]);
  }
  return { csv: buildCsv(headers, rows), headers, rows, rowCount: rows.length, removedColumns: removed, tableId: t.id };
}

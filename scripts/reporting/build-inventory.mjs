// docs/reporting-phase3/UPDATED_REPORT_INVENTORY.csv: the 188-report inventory with Phase 3
// evidence-based status. Priority reports take their status from the acceptance matrix (synthetic,
// local); the others take their backlog classification. Nothing is marked staging/production verified.
// Usage: node scripts/reporting/build-inventory.mjs (after build-acceptance-matrix and build-backlog)
import fs from 'node:fs';
import { buildCsv } from '../../src/utils/secureExport.js';
import { parseCsv } from '../../tests/reporting/_helpers.mjs';

const D = 'docs/reporting-phase3';
const read = (f) => { const r = parseCsv(fs.readFileSync(`${D}/${f}`, 'utf8').replace(/^\uFEFF/, '')); return r.slice(1).filter((x) => x.length > 1).map((x) => Object.fromEntries(r[0].map((h, i) => [h, x[i]]))); };
const inv = read('UPDATED_188_REPORT_INVENTORY.csv');
const matrix = Object.fromEntries(read('PRIORITY_REPORT_ACCEPTANCE_MATRIX.csv').map((r) => [r.report_id, r]));
const backlog = Object.fromEntries(read('REMAINING_163_REPORT_BACKLOG.csv').map((r) => [r.report_id, r]));
const rows = inv.map((r) => {
  const m = matrix[r.report_id];
  const b = backlog[r.report_id];
  return {
    ...r,
    phase3_status: m ? m.acceptance : (b ? b.classification : 'UNCLASSIFIED'),
    phase3_evidence: m ? `${m.reconciled_pass}/${m.reconciled_columns} reconciled columns; samples/${r.report_id}_*.{pdf,xlsx,csv}; Excel COM 0 errors` : (b ? `backlog family ${b.template_family}; priority ${b.priority}; complexity ${b.complexity}` : ''),
    staging_verified: 'NO', production_verified: 'NO',
  };
});
const h = Object.keys(rows[0]);
fs.writeFileSync(`${D}/UPDATED_REPORT_INVENTORY.csv`, `\uFEFF${buildCsv(h, rows.map((r) => h.map((k) => r[k])))}`);
const c = rows.reduce((a, r) => ({ ...a, [r.phase3_status]: (a[r.phase3_status] || 0) + 1 }), {});
console.log(rows.length, JSON.stringify(c));

// Re-scores the 188 reports with the original 10-layer rubric (docs/reporting-audit/REPORT_COMPLETION_MATRIX.md):
// 10 layers x 10 points (10 full, 5 partial/client-only, 0 missing). Reports with no new evidence keep their
// original audit score. Priority-template coverage is scored from Phase 2/3 evidence only (local, synthetic).
// Usage: node scripts/reporting/rescore-matrix.mjs
import fs from 'node:fs';
import { buildCsv } from '../../src/utils/secureExport.js';
import { getReportRegistry } from '../../src/reporting/registry/reportRegistry.js';
import { parseCsv } from '../../tests/reporting/_helpers.mjs';

const rd = (p) => { const r = parseCsv(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); return r.slice(1).filter((x) => x.length > 1).map((x) => Object.fromEntries(r[0].map((h, i) => [h, x[i]]))); };
const orig = Object.fromEntries(rd('docs/reporting-audit/REPORT_INVENTORY.csv').map((r) => [r['Report ID'], r]));
const inv = getReportRegistry();
// Layer scores for a report delivered by a priority template (evidence in docs/reporting-phase3 & phase4):
const PR_LAYERS = {
  source_data: 5,        // synthetic only; real facility inputs not yet entered
  db_structure: 5,       // inputs/schedules in DB (183/184/185); case data still via existing client loader
  relationships_rls: 10, // RLS 176/181/182/184/185 verified on PGlite
  calculation: 10,       // canonical engine, hand-computed reconciliation, 0 failures
  api_integration: 5,    // RPCs exist; never exercised against a running Supabase
  ui: 5,                 // Report Center wired; synthetic preview verified, staging pending
  filtering: 5,          // client-side period/entity filters
  access_control: 10,    // server decision fn_authorize_report + export auth 178/181/185
  export: 10,            // PDF/XLSX/CSV/print with headers, filters, totals, audit log
  tests: 5,              // unit + PGlite + reconciliation; no E2E, no staging
};
const prScore = Object.values(PR_LAYERS).reduce((a, b) => a + b, 0);
const rows = inv.map((r) => {
  const o = orig[r.inventoryId] || {};
  const before = Number(String(o['Completion %'] || '0').replace('%', '')) || 0;
  const covered = Boolean(r.datasetProvider || r.coveredByPriorityReport);
  const after = covered ? Math.max(before, prScore) : before;
  return {
    report_id: r.reportId, inventory_id: r.inventoryId, name: r.name, category: o.Category || r.category,
    covered_by_priority_report: r.datasetProvider ? r.reportId : (r.coveredByPriorityReport || ''),
    ui: covered ? 'Report Center template (synthetic preview verified; staging pending)' : (o.Frontend ? 'existing screen (per 2026-12-11 audit)' : 'none'),
    calculation_accuracy: covered ? 'reconciled to engine, 0 failures (synthetic)' : 'per original audit',
    source_data: covered ? 'synthetic only; facility inputs pending' : (o['Source Data'] || ''),
    database_integration: covered ? 'inputs/schedules/access DB-backed; cases via client loader' : 'per original audit',
    facility_permissions: covered ? 'server-enforced (PGlite-verified)' : 'per original audit',
    pdf: covered ? 'yes' : 'no', excel: covered ? 'yes' : 'no', csv: covered ? 'yes' : (o.Export ? 'legacy flat CSV only' : 'no'),
    browser_verified: 'SYNTHETIC_ONLY', staging_verified: 'NO', production_deployed: 'NO',
    original_score_pct: before, rescored_pct: after,
  };
});
const avg = (a) => Math.round((a.reduce((s, r) => s + r, 0) / a.length) * 10) / 10;
const h = Object.keys(rows[0]);
fs.writeFileSync('docs/reporting-phase3/REPORT_COMPLETION_MATRIX_RESCORED.csv', `\uFEFF${buildCsv(h, rows.map((r) => h.map((k) => r[k])))}`);
const cov = rows.filter((r) => r.covered_by_priority_report);
console.log(JSON.stringify({ reports: rows.length, original: avg(rows.map((r) => r.original_score_pct)), rescored: avg(rows.map((r) => r.rescored_pct)), coveredRows: cov.length, coveredBefore: avg(cov.map((r) => r.original_score_pct)), coveredAfter: avg(cov.map((r) => r.rescored_pct)), prScore, verifiedComplete: 0 }));

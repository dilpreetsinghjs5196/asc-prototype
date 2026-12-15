// docs/reporting-phase3/samples/index.html: one-page index of the 25 priority reports linking the existing
// 75 sample files (no regeneration). Opens from disk in any browser.
import fs from 'node:fs';
import { parseCsv } from '../../tests/reporting/_helpers.mjs';
import { PRIORITY_REPORTS } from '../../src/reporting/registry/priorityReports.js';

const D = 'docs/reporting-phase3';
const rd = (p) => { const r = parseCsv(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); return r.slice(1).filter((x) => x.length > 1).map((x) => Object.fromEntries(r[0].map((h, i) => [h, x[i]]))); };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const man = JSON.parse(fs.readFileSync(`${D}/samples/MANIFEST.json`, 'utf8'));
const acc = Object.fromEntries(rd(`${D}/PRIORITY_REPORT_ACCEPTANCE_MATRIX.csv`).map((r) => [r.report_id, r]));
const pri = Object.fromEntries(PRIORITY_REPORTS.map((p) => [p.id, p]));
const rows = man.reports.map((m) => {
  const a = acc[m.reportId] || {}; const p = pri[m.reportId] || {};
  const link = (ext) => { const f = m.files.find((x) => x.file.endsWith(ext)); return f ? `<a href="${esc(f.file)}">${ext.slice(1).toUpperCase()}</a>` : '-'; };
  const filters = (p.filters || []).map((f) => (typeof f === 'string' ? f : f.key || f.id)).join(', ') || 'facility, period';
  return `<tr><td><b>${esc(m.reportId)}</b></td><td>${esc(m.name)}</td><td>Sidebar &rsaquo; Report Center &rsaquo; ${esc(p.category || a.access_level || '')} &rsaquo; ${esc(m.name)}</td>
<td>${esc(filters)}</td><td>${link('.pdf')} ${link('.xlsx')} ${link('.csv')}</td>
<td>${esc(a.reconciled_pass)}/${esc(a.reconciled_columns)} columns, ${esc(a.reconciled_fail)} fail</td>
<td>${esc(a.approved_inputs_required)}</td><td>${esc(a.known_limitations || '')} Not browser- or staging-verified.</td></tr>`;
});
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>ASCANALYST priority report samples</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;color:#1b2430}h1{font-size:20px}.b{background:#fff4d6;border:1px solid #e0b84a;padding:8px 12px;margin:12px 0}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #d5dbe3;padding:6px 8px;vertical-align:top;text-align:left}th{background:#eef2f7}tr:nth-child(even){background:#fafbfd}</style></head><body>
<h1>ASCANALYST priority reports: sample files</h1>
<div class="b"><b>SYNTHETIC DATA.</b> ${esc(man.banner || '')} Facility: ${esc(man.facility?.name || man.facility)} · as of ${esc(man.asOf)} · generated ${esc(man.generatedAt)}.
These files were produced by the same code the Report Center uses, but outside a browser. No screen screenshots exist yet: the application has not been run against a database in this environment.</div>
<table><thead><tr><th>ID</th><th>Report</th><th>Navigation path</th><th>Filters</th><th>Samples</th><th>Calculation check</th><th>Required inputs</th><th>Limitations</th></tr></thead><tbody>
${rows.join('\n')}
</tbody></table></body></html>`;
fs.writeFileSync(`${D}/samples/index.html`, html);
console.log('rows', rows.length);

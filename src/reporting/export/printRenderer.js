// Printable HTML rendering of a report document (browser print / "Save as PDF"). All values and
// totals come from the document; table headers repeat on every printed page (thead).
import { formatValue, tablesOf, filterSummary } from './format.js';
import { SYNTHETIC_BANNER } from '../version.js';
import { definitionsFor } from './definitions.js';
import { layoutFor, BRAND } from './layouts.js';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const numClass = (c) => (c.format === 'text' || c.format === 'date' ? '' : 'num');

function tableHtml(t, includePhi) {
  const cols = t.columns.filter((c) => includePhi || !c.phi);
  const head = `<thead><tr>${cols.map((c) => `<th class="${numClass(c)}">${esc(c.label)}</th>`).join('')}</tr></thead>`;
  const subtotalAt = new Map((t.subtotals || []).map((g) => [g.endIndex, g]));
  const body = [];
  t.rows.forEach((r, i) => {
    body.push(`<tr>${cols.map((c) => `<td class="${numClass(c)}${r[c.key] === null || r[c.key] === undefined ? ' na' : ''}">${esc(formatValue(r[c.key], c.format))}</td>`).join('')}</tr>`);
    const g = subtotalAt.get(i);
    if (g) body.push(`<tr class="subtotal">${cols.map((c, ci) => `<td class="num">${ci === 0 ? esc(`Subtotal: ${g.key}`) : (c.total === 'sum' ? esc(formatValue(g.values[c.key], c.format)) : '')}</td>`).join('')}</tr>`);
  });
  const foot = t.totals
    ? `<tfoot><tr class="total">${cols.map((c, ci) => `<td class="num">${ci === 0 ? esc(t.totalLabel) : (c.total === 'sum' ? esc(formatValue(t.totals[c.key], c.format)) : '')}</td>`).join('')}</tr></tfoot>`
    : '';
  const empty = t.rows.length ? '' : `<tr><td colspan="${cols.length}">No records for the selected period and filters.</td></tr>`;
  return `<section class="tbl"><h2>${esc(t.title)}</h2>${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}<table>${head}<tbody>${body.join('')}${empty}</tbody>${foot}</table></section>`;
}

export function documentToHtml(doc, { paper = 'letter', orientation: requested = null, includePhi = false } = {}) {
  const orientation = requested || layoutFor(doc).orientation;
  const banner = doc.synthetic ? `<div class="synthetic">${esc(SYNTHETIC_BANNER)}</div>` : '';
  const kpis = doc.kpis.map((k) => `<div class="kpi"><div class="kl">${esc(k.label)}</div><div class="kv">${esc(formatValue(k.value, k.format))}</div><div class="kb">${esc(k.basis)}${k.note ? ` · ${esc(k.note)}` : ''}</div></div>`).join('');
  const dqRows = doc.dataQuality.map((d) => `<li class="${esc(d.severity.toLowerCase())}">[${esc(d.severity)}] ${esc(d.message)}${d.count !== undefined ? ` (${esc(d.count)})` : ''}</li>`).join('');
  const missing = doc.missingData.map((m) => `<li>${esc(m.metric)}: ${esc(m.reason)}</li>`).join('');
  const assumptions = doc.assumptions.map((a) => `<li>${esc(a.name)}: ${esc(a.display ?? a.value)} <em>(${esc(a.source)})</em></li>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(doc.report.name)}</title><style>
@page { size: ${paper === 'a4' ? 'A4' : 'letter'} ${orientation}; margin: 14mm 12mm; }
body { font: 10pt/1.35 Arial, Helvetica, sans-serif; color: #111; }
h1 { font-size: 16pt; margin: 0 0 4px; } h2 { font-size: 12pt; margin: 14px 0 6px; }
.meta { color: #444; font-size: 9pt; } .synthetic { border: 2px solid #b00020; color: #b00020; font-weight: bold; padding: 6px; text-align: center; margin-bottom: 8px; }
.kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; } .kpi { border: 1px solid #ccc; padding: 6px; break-inside: avoid; }
.kl { font-size: 8pt; color: #555; } .kv { font-size: 13pt; font-weight: bold; } .kb { font-size: 7pt; color: #777; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; } thead { display: table-header-group; } tfoot { display: table-footer-group; }
th, td { border: 1px solid #ccc; padding: 3px 4px; vertical-align: top; overflow-wrap: anywhere; } th { background: #eef2f7; text-align: left; }
.num { text-align: right; white-space: nowrap; } .na { color: #888; font-style: italic; } tr { break-inside: avoid; }
.subtotal td { background: #f6f6f6; font-weight: bold; } .total td { background: #e4e9f0; font-weight: bold; }
.warning { color: #8a5a00; } .blocker { color: #b00020; } .note { font-size: 8pt; color: #555; } footer { margin-top: 16px; font-size: 7.5pt; color: #555; }
</style></head><body>${banner}
<header><div class="meta" style="color:#2563eb;font-weight:600">${BRAND.name} · ${esc(layoutFor(doc).label)}</div><h1>${esc(doc.report.name)}</h1><div class="meta">${esc(doc.facility.name)} · ${esc(doc.period.label)} (${esc(doc.period.start)} to ${esc(doc.period.end)}, ${esc(doc.facility.timezone)})<br>
As of ${esc(doc.asOf)} · Generated ${esc(doc.generatedAt)} · Filters: ${esc(filterSummary(doc))}<br>
Completeness: <strong>${esc(doc.completeness)}</strong> · Report ${esc(doc.report.reportId)} v${esc(doc.report.reportVersion)} · Calculation ${esc(doc.report.calculationVersion)}</div></header>
${doc.executiveSummary.length ? `<h2>Executive summary</h2><ul>${doc.executiveSummary.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
${kpis ? `<h2>Key metrics</h2><div class="kpis">${kpis}</div>` : ''}
${tablesOf(doc).map((t) => tableHtml(t, includePhi)).join('')}
${dqRows ? `<h2>Data quality</h2><ul>${dqRows}</ul>` : ''}${missing ? `<h2>Missing data</h2><ul>${missing}</ul>` : ''}${assumptions ? `<h2>Assumptions</h2><ul>${assumptions}</ul>` : ''}
${definitionsFor(doc).length ? `<h2>Financial definitions</h2>${definitionsFor(doc).map((d) => `<p class="note"><b>${esc(d.term)}:</b> ${esc(d.meaning)}</p>`).join('')}` : ''}
<h2>Methodology</h2><p class="note">${esc(doc.report.methodology)}</p>
<footer>${esc(doc.confidentiality)} · Case set ${esc(doc.provenance.sourceCaseCount)} records (hash ${esc(doc.provenance.sourceCaseSetHash)})</footer>${banner}
</body></html>`;
}

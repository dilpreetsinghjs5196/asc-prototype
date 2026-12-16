// XLSX report engine (exceljs, WRITE-ONLY: this module never reads or loads workbooks, so the
// unzipper extraction path flagged by npm audit is never exercised).
//
// Integrity rules:
//  * Values are written as typed cells (numbers as numbers, text as strings). Text is never written
//    as a formula, so source text such as "=HYPERLINK(...)" cannot execute.
//  * The only formulas are SUBTOTAL(9, range) totals/subtotals over the data cells written from the
//    document; each carries the document's canonical total as its cached result, and the test
//    suite asserts formula range sum == cached result == document total.
//  * Unavailable values are the text "Unavailable" (ignored by SUBTOTAL), never 0.
//  * Chart objects: exceljs cannot write native charts. Chart datasets are written as data ranges
//    and the PDF carries the rendered charts. Documented limitation.
import ExcelJS from 'exceljs';
import { tablesOf, chartsOf, filterSummary, humanizeCode } from './format.js';
import { definitionsFor } from './definitions.js';
import { SYNTHETIC_BANNER } from '../version.js';

const NUMFMT = {
  currency: '"$"#,##0.00;[Red]-"$"#,##0.00',
  percent: '0.0"%"',
  integer: '#,##0',
  number: '#,##0.00',
  days: '0.0',
  minutes: '#,##0',
  factor: '0.0000',
};
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }; // ASCANALYST ink #0f172a
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E9F0' } };
const SUB_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
const RED_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEBEE' } };
const UNAVAILABLE = 'Unavailable';
const MAX_DATA_ROWS = 1_048_000;

const colLetter = (n) => { let s = ''; let x = n; while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); } return s; };

function uniqueSheetName(wb, wanted) {
  const base = String(wanted).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet';
  let name = base;
  let i = 2;
  while (wb.getWorksheet(name)) { const suffix = ` (${i})`; name = base.slice(0, 31 - suffix.length) + suffix; i += 1; }
  return name;
}

function writeValue(cell, value, format) {
  if (value === null || value === undefined || value === '') {
    if (format === 'text' || format === 'date') { cell.value = ''; return; }
    cell.value = UNAVAILABLE;
    cell.font = { italic: true, color: { argb: 'FF888888' } };
    cell.alignment = { horizontal: 'right' };
    return;
  }
  if (format === 'text' || format === 'date') {
    // String type: never interpreted as a formula. System codes are shown in words (CSV keeps raw codes).
    cell.value = format === 'text' ? humanizeCode(value) : String(value);
    return;
  }
  cell.value = Number(value);
  cell.numFmt = NUMFMT[format] || NUMFMT.number;
}

const headerStyle = (row) => row.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = HEADER_FILL; c.alignment = { wrapText: true, vertical: 'middle' }; });

function addBanner(ws, doc, width) {
  const rows = [];
  if (doc.synthetic) rows.push([SYNTHETIC_BANNER, { bold: true, color: { argb: 'FFB00020' } }, RED_FILL]);
  rows.push([doc.report.name, { bold: true, size: 14, color: { argb: 'FF182D4D' } }]);
  rows.push([`${doc.facility.name} | ${doc.period.label} (${doc.period.start} to ${doc.period.end}, ${doc.facility.timezone})`, { color: { argb: 'FF555555' } }]);
  rows.push([`As of ${doc.asOf} | Generated ${doc.generatedAt} | Completeness ${doc.completeness} | Calc ${doc.report.calculationVersion}`, { size: 9, color: { argb: 'FF555555' } }]);
  rows.forEach(([txt, font, fill]) => {
    const r = ws.addRow([txt]);
    r.getCell(1).font = font;
    if (fill) for (let c = 1; c <= Math.max(width, 1); c += 1) r.getCell(c).fill = fill;
  });
  ws.addRow([]);
  return ws.rowCount;
}

const sheetWidth = (ws) => ws.columns.reduce((a, c) => a + (c.width || 9), 0);

function pageSetup(ws, paper, orientation, headerRow) {
  ws.pageSetup = {
    paperSize: paper === 'a4' ? 9 : 1,
    orientation,
    fitToPage: true,
    // Landscape Letter holds ~150 character-widths legibly; wider sheets print across pages
    // (header row repeats) instead of shrinking to an unreadable scale.
    fitToWidth: Math.max(1, Math.ceil(sheetWidth(ws) / 150)),
    fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    ...(headerRow ? { printTitlesRow: `${headerRow}:${headerRow}` } : {}),
  };
  ws.headerFooter = { oddFooter: '&L&8Confidential&R&8Page &P of &N' };
}

/** Write one table section; returns layout metadata used by reconciliation tests. */
function writeTable(ws, t, { includePhi }) {
  const cols = t.columns.filter((c) => includePhi || !c.phi);
  const headerRow = ws.addRow(cols.map((c) => c.label));
  headerStyle(headerRow);
  const hr = headerRow.number;
  const firstData = hr + 1;
  const subtotalAt = new Map((t.subtotals || []).map((g) => [g.endIndex, g]));
  const subtotalRows = [];
  let groupStart = firstData;
  if (t.rows.length > MAX_DATA_ROWS) throw new Error(`Table ${t.id} exceeds the Excel row limit`);
  t.rows.forEach((r, i) => {
    const row = ws.addRow([]);
    cols.forEach((c, ci) => writeValue(row.getCell(ci + 1), r[c.key], c.format));
    const g = subtotalAt.get(i);
    if (g) {
      const sr = ws.addRow([]);
      sr.getCell(1).value = `Subtotal: ${g.key}`;
      cols.forEach((c, ci) => {
        if (c.total !== 'sum' || ci === 0) return;
        const L = colLetter(ci + 1);
        const cell = sr.getCell(ci + 1);
        cell.value = { formula: `SUBTOTAL(9,${L}${groupStart}:${L}${row.number})`, result: g.values[c.key] ?? 0 };
        cell.numFmt = NUMFMT[c.format] || NUMFMT.number;
      });
      sr.eachCell((cell) => { cell.font = { bold: true }; cell.fill = SUB_FILL; });
      subtotalRows.push(sr.number);
      groupStart = sr.number + 1;
    }
  });
  const lastData = ws.rowCount;
  let totalRow = null;
  if (t.totals && t.rows.length) {
    const tr = ws.addRow([]);
    tr.getCell(1).value = t.totalLabel;
    cols.forEach((c, ci) => {
      if (c.total !== 'sum' || ci === 0) return;
      const L = colLetter(ci + 1);
      const cell = tr.getCell(ci + 1);
      cell.value = { formula: `SUBTOTAL(9,${L}${firstData}:${L}${lastData})`, result: t.totals[c.key] ?? 0 };
      cell.numFmt = NUMFMT[c.format] || NUMFMT.number;
    });
    tr.eachCell((cell) => { cell.font = { bold: true }; cell.fill = TOTAL_FILL; });
    totalRow = tr.number;
  } else if (!t.rows.length) {
    ws.addRow(['No records for the selected period and filters.']);
  }
  if (t.rows.length) {
    ws.autoFilter = { from: { row: hr, column: 1 }, to: { row: lastData, column: cols.length } };
    cols.forEach((c, ci) => {
      if (c.format !== 'currency') return;
      const L = colLetter(ci + 1);
      ws.addConditionalFormatting({
        ref: `${L}${firstData}:${L}${lastData}`,
        rules: [{ type: 'cellIs', operator: 'lessThan', formulae: ['0'], priority: 1, style: { fill: RED_FILL } }],
      });
    });
  }
  cols.forEach((c, ci) => {
    const longest = Math.max(String(c.label).length, ...t.rows.slice(0, 500).map((r) => String(r[c.key] ?? '').length));
    ws.getColumn(ci + 1).width = Math.min(t.columns.length > 12 ? 26 : 48, Math.max(c.format === 'currency' ? 14 : 10, longest + 2));
    // Wrap only data cells of capped text columns (not the banner rows above the table).
    if (c.format === 'text' && longest + 2 > 26 && t.columns.length > 12) {
      for (let r = firstData; r <= lastData; r += 1) ws.getRow(r).getCell(ci + 1).alignment = { wrapText: true, vertical: 'top' };
    }
  });
  if (cols.length > 12) {
    for (let r = firstData; r <= lastData; r += 1) {
      ws.getRow(r).eachCell((cell) => { cell.alignment = { ...(cell.alignment || {}), vertical: 'top' }; });
    }
  }
  if (t.note) ws.addRow([t.note]).getCell(1).font = { italic: true, size: 9, color: { argb: 'FF555555' } };
  return { headerRow: hr, firstData, lastData, totalRow, subtotalRows, columns: cols.map((c) => c.key) };
}

/**
 * @returns {Promise<{ buffer, sheets: string[], tableLayout: Record<string, object> }>}
 */
export async function documentToXlsx(doc, { includePhi = false, paper = 'letter' } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ASCANALYST report engine';
  wb.created = new Date(doc.generatedAt);
  wb.modified = new Date(doc.generatedAt); // deterministic bytes: same document, same file
  wb.title = doc.report.name;
  wb.subject = `${doc.report.reportId} ${doc.report.calculationVersion}`;
  const tableLayout = {};

  // 1. Executive Summary
  const ex = wb.addWorksheet('Executive Summary');
  const exBanner = addBanner(ex, doc, 4);
  if (doc.executiveSummary.length) {
    ex.addRow(['Summary']).getCell(1).font = { bold: true };
    doc.executiveSummary.forEach((p) => ex.addRow([p]));
    ex.addRow([]);
  }
  const kh = ex.addRow(['Metric', 'Value', 'Basis', 'Note']);
  headerStyle(kh);
  doc.kpis.forEach((k) => {
    const r = ex.addRow([k.label]);
    writeValue(r.getCell(2), k.value, k.format);
    r.getCell(3).value = k.basis;
    r.getCell(4).value = k.note || '';
  });
  ex.views = [{ state: 'frozen', ySplit: exBanner }];
  [42, 18, 14, 60].forEach((w, i) => { ex.getColumn(i + 1).width = w; });
  pageSetup(ex, paper, 'portrait', null);

  // 2. Detailed Records, 4-8 breakdown sheets (one per table section)
  const ordered = [...tablesOf(doc)].sort((a, b) => Number(Boolean(b.detail)) - Number(Boolean(a.detail)));
  for (const t of ordered) {
    const name = uniqueSheetName(wb, t.detail ? 'Detailed Records' : (t.sheet || t.title));
    const ws = wb.addWorksheet(name);
    const bannerEnd = addBanner(ws, doc, Math.min(t.columns.length, 12));
    ws.addRow([t.title]).getCell(1).font = { bold: true, size: 12 };
    const layout = writeTable(ws, t, { includePhi });
    ws.views = [{ state: 'frozen', ySplit: layout.headerRow, xSplit: 0, topLeftCell: `A${layout.headerRow + 1}` }];
    pageSetup(ws, paper, t.columns.length > 7 ? 'landscape' : 'portrait', layout.headerRow);
    tableLayout[t.id] = { sheet: name, bannerEnd, ...layout };
  }

  // 3. KPI Summary
  const ks = wb.addWorksheet(uniqueSheetName(wb, 'KPI Summary'));
  addBanner(ks, doc, 5);
  const ksh = ks.addRow(['KPI ID', 'Metric', 'Value', 'Basis', 'Note']);
  headerStyle(ksh);
  doc.kpis.forEach((k) => { const r = ks.addRow([k.id, k.label]); writeValue(r.getCell(3), k.value, k.format); r.getCell(4).value = k.basis; r.getCell(5).value = k.note || ''; });
  ks.views = [{ state: 'frozen', ySplit: ksh.number }];
  [18, 42, 18, 14, 60].forEach((w, i) => { ks.getColumn(i + 1).width = w; });
  pageSetup(ks, paper, 'portrait', ksh.number);

  // 5. Monthly Trends / chart datasets
  const charts = chartsOf(doc).filter((c) => c.categories.length);
  if (charts.length) {
    const cs = wb.addWorksheet(uniqueSheetName(wb, charts.some((c) => /month/i.test(c.title)) ? 'Monthly Trends' : 'Chart Data'));
    addBanner(cs, doc, 4);
    charts.forEach((c) => {
      cs.addRow([c.title]).getCell(1).font = { bold: true };
      headerStyle(cs.addRow(['Category', ...c.series.map((s) => s.name)]));
      c.categories.forEach((cat, i) => {
        const r = cs.addRow([String(cat)]);
        c.series.forEach((s, si) => writeValue(r.getCell(si + 2), s.values[i], c.format));
      });
      cs.addRow(['Native Excel chart objects are not generated by this engine; the PDF contains the rendered chart.']).getCell(1).font = { italic: true, size: 9 };
      cs.addRow([]);
    });
    cs.getColumn(1).width = 28; for (let i = 2; i <= 6; i += 1) cs.getColumn(i).width = 18;
    pageSetup(cs, paper, 'portrait', null);
  }

  // 9. Data Quality
  const dqs = wb.addWorksheet(uniqueSheetName(wb, 'Data Quality'));
  addBanner(dqs, doc, 4);
  const dh = dqs.addRow(['Severity', 'Code', 'Message', 'Count']);
  headerStyle(dh);
  doc.dataQuality.forEach((d) => dqs.addRow([d.severity, d.code, d.message, d.count ?? '']));
  doc.missingData.forEach((m) => dqs.addRow(['MISSING', m.metric, m.reason, '']));
  if (!doc.dataQuality.length && !doc.missingData.length) dqs.addRow(['INFO', 'NONE', 'No data quality issues detected for this dataset.', '']);
  [12, 32, 90, 10].forEach((w, i) => { dqs.getColumn(i + 1).width = w; });
  pageSetup(dqs, paper, 'landscape', dh.number);

  // 10. Report Information
  const info = wb.addWorksheet(uniqueSheetName(wb, 'Report Information'));
  addBanner(info, doc, 2);
  const kv = [
    ['Report ID', doc.report.reportId], ['Inventory ID', doc.report.inventoryId], ['Report name', doc.report.name],
    ['Report version', doc.report.reportVersion], ['Calculation version', doc.report.calculationVersion], ['Engine version', doc.report.engineVersion],
    ['Facility', doc.facility.name], ['Facility timezone', doc.facility.timezone], ['Period', `${doc.period.label} (${doc.period.start} to ${doc.period.end})`],
    ['As of', doc.asOf], ['Generated at', doc.generatedAt], ['Filters', filterSummary(doc)], ['Completeness', doc.completeness],
    ['Source case count', doc.provenance.sourceCaseCount], ['Source case-set hash', doc.provenance.sourceCaseSetHash],
    ['Patient-identifying columns included', includePhi ? 'Yes (authorized)' : 'No (minimized)'],
    ['Methodology', doc.report.methodology || ''], ['Confidentiality', doc.confidentiality],
    ...doc.assumptions.map((a) => [`Assumption: ${a.name}`, `${a.display ?? a.value} (${a.source})`]),
    ...definitionsFor(doc).map((d) => [`Definition: ${d.term}`, d.meaning]),
  ];
  kv.forEach(([k, v]) => { const r = info.addRow([k, typeof v === 'number' ? v : String(v ?? '')]); r.getCell(1).font = { bold: true }; r.getCell(2).alignment = { wrapText: true, vertical: 'top' }; });
  info.getColumn(1).width = 34; info.getColumn(2).width = 100;
  pageSetup(info, paper, 'portrait', null);

  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, sheets: wb.worksheets.map((w) => w.name), tableLayout };
}

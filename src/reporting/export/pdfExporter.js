// PDF report engine: searchable text, vector tables (jspdf-autotable) and vector bar charts drawn
// with jsPDF primitives. No screenshots. All figures come from the report document.
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { formatValue, pdfSafe, tablesOf, chartsOf, filterSummary } from './format.js';
import { SYNTHETIC_BANNER } from '../version.js';
import { BRAND, layoutFor } from './layouts.js';
import { definitionsFor } from './definitions.js';

const NAVY = BRAND.ink;
const GREY = BRAND.muted;
const RED = BRAND.danger;
const SERIES = [BRAND.accent, [234, 88, 12], [22, 163, 74], [147, 51, 234]];
const compactUsd = (n) => {
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(0)}K`;
  return `${sign}$${a.toFixed(0)}`;
};
const MARGIN = 40;

/**
 * @param {object} doc report document
 * @param {object} opts { paper: 'letter'|'a4', orientation: 'portrait'|'landscape',
 *   variant: 'detailed'|'executive', includePhi: boolean, logo: { dataUrl, format, width, height } | null,
 *   executiveRowLimit: number }
 * @returns {{ bytes: ArrayBuffer, pageCount: number, renderedRows: Record<string, number>, omittedRows: Record<string, number> }}
 */
export function documentToPdf(doc, {
  paper = 'letter', orientation: requestedOrientation = null, variant = 'detailed', includePhi = false, logo = null, executiveRowLimit = 25,
} = {}) {
  const layout = layoutFor(doc);
  const orientation = requestedOrientation || layout.orientation;
  const pdf = new jsPDF({ unit: 'pt', format: paper === 'a4' ? 'a4' : 'letter', orientation, compress: true });
  pdf.setProperties({
    title: pdfSafe(doc.report.name),
    subject: pdfSafe(`${doc.facility.name} - ${doc.period.label}`),
    creator: 'ASCANALYST report engine',
    keywords: `${doc.report.reportId} ${doc.report.calculationVersion}`,
  });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const contentWidth = W - MARGIN * 2;
  const renderedRows = {};
  const omittedRows = {};
  const top = doc.synthetic ? 78 : 64;
  let y = top;

  const ensure = (needed) => { if (y + needed > H - 50) { pdf.addPage(); y = top; } };
  // keepWithNext: space the following block needs so a heading never sits alone at a page bottom.
  const heading = (txt, keepWithNext = 40) => {
    if (y > top) y += 6; // breathing room after the previous block
    ensure(28 + keepWithNext);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.setTextColor(...NAVY);
    pdf.text(pdfSafe(txt), MARGIN, y); y += 16;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(0, 0, 0);
  };
  const paragraph = (txt, size = 9, color = [0, 0, 0]) => {
    pdf.setFontSize(size); pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(pdfSafe(txt), contentWidth);
    lines.forEach((ln) => { ensure(size + 3); pdf.text(ln, MARGIN, y); y += size + 3; });
    pdf.setTextColor(0, 0, 0);
  };

  // Title block
  if (logo?.dataUrl) {
    try { pdf.addImage(logo.dataUrl, logo.format || 'PNG', W - MARGIN - (logo.width || 90), y - 18, logo.width || 90, logo.height || 30); } catch { /* logo optional */ }
  }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.setTextColor(...BRAND.accent);
  pdf.text(`${BRAND.name}  |  ${pdfSafe(layout.label).toUpperCase()}`, MARGIN, y - 4); y += 14;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18); pdf.setTextColor(...NAVY);
  pdf.text(pdfSafe(doc.report.name), MARGIN, y); y += 6;
  pdf.setDrawColor(...BRAND.accent); pdf.setLineWidth(1.5); pdf.line(MARGIN, y, MARGIN + 60, y); pdf.setLineWidth(0.5); y += 14;
  paragraph(`${doc.facility.name} | ${doc.period.label} (${doc.period.start} to ${doc.period.end}, ${doc.facility.timezone})`, 10, GREY);
  paragraph(`As of ${doc.asOf} | Generated ${doc.generatedAt} | Filters: ${filterSummary(doc)}`, 8.5, GREY);
  paragraph(`Completeness: ${doc.completeness} | Report ${doc.report.reportId} v${doc.report.reportVersion} | Calculation ${doc.report.calculationVersion} | ${variant === 'executive' ? 'Executive edition' : 'Detailed edition'}`, 8.5, GREY);
  y += 6;

  if (doc.executiveSummary.length) {
    heading('Executive summary');
    doc.executiveSummary.forEach((p) => paragraph(`- ${p}`));
    y += 4;
  }

  // KPI scorecards
  if (doc.kpis.length) {
    heading('Key metrics');
    const cols = orientation === 'landscape' ? layout.kpiColumns : Math.min(3, layout.kpiColumns);
    const gap = 8;
    const cw = (contentWidth - gap * (cols - 1)) / cols;
    const ch = 54;
    doc.kpis.forEach((k, i) => {
      if (i % cols === 0) { if (i) y += ch + gap; ensure(ch + gap); }
      const x = MARGIN + (i % cols) * (cw + gap);
      pdf.setDrawColor(...BRAND.rule); pdf.setFillColor(...BRAND.panel); pdf.roundedRect(x, y, cw, ch, 3, 3, 'FD');
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(...GREY);
      pdf.text(pdf.splitTextToSize(pdfSafe(k.label), cw - 10)[0], x + 5, y + 11);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
      if (k.value === null) pdf.setTextColor(150, 150, 150); else pdf.setTextColor(0, 0, 0);
      pdf.text(pdfSafe(formatValue(k.value, k.format)), x + 5, y + 28);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
      const noteLines = pdf.splitTextToSize(pdfSafe(k.basis + (k.note ? ` - ${k.note}` : '')), cw - 10);
      const shownNote = noteLines.slice(0, 2);
      if (noteLines.length > 2) shownNote[1] = `${shownNote[1].replace(/\s+\S*$/, '')} ...`;
      shownNote.forEach((ln, li) => pdf.text(ln, x + 5, y + 39 + li * 7.5));
    });
    y += ch + 14; pdf.setTextColor(0, 0, 0);
  }

  // Charts
  chartsOf(doc).forEach((c) => {
    if (!c.categories.length) return;
    const chH = layout.chartHeight;
    heading(c.title, chH + 16);
    drawBarChart(pdf, c, MARGIN, y, contentWidth, chH);
    y += chH + 15;
  });

  // Tables
  tablesOf(doc).forEach((t) => {
    const cols = t.columns.filter((c) => includePhi || !c.phi);
    const limit = variant === 'executive' && t.detail ? executiveRowLimit : Infinity;
    const shown = t.rows.slice(0, limit);
    renderedRows[t.id] = shown.length;
    omittedRows[t.id] = t.rows.length - shown.length;
    heading(t.title, 70);
    if (t.note) paragraph(t.note, 8, GREY);
    if (omittedRows[t.id] > 0) paragraph(`Executive edition shows the first ${shown.length} of ${t.rows.length} rows. Totals below cover ALL ${t.rows.length} rows; the detailed edition, XLSX and CSV contain every row.`, 8, RED);
    const subtotalAt = new Map((t.subtotals || []).map((g) => [g.endIndex, g]));
    const body = [];
    shown.forEach((r, i) => {
      body.push(cols.map((c) => pdfSafe(formatValue(r[c.key], c.format))));
      const g = subtotalAt.get(i);
      if (g && limit === Infinity) {
        body.push(cols.map((c, ci) => ({
          content: ci === 0 ? pdfSafe(`Subtotal: ${g.key}`) : (c.total === 'sum' ? pdfSafe(formatValue(g.values[c.key], c.format)) : ''),
          styles: { fontStyle: 'bold', fillColor: [242, 242, 242] },
        })));
      }
    });
    if (!shown.length) body.push([{ content: 'No records for the selected period and filters.', colSpan: cols.length }]);
    const foot = t.totals ? [cols.map((c, ci) => (ci === 0 ? pdfSafe(t.totalLabel) : (c.total === 'sum' ? pdfSafe(formatValue(t.totals[c.key], c.format)) : '')))] : undefined;
    // Numbers must never wrap mid-value: give numeric columns a minimum width that fits their
    // longest formatted value (body or total, bold); shrink the font if the table cannot fit.
    const available = pdf.internal.pageSize.getWidth() - 2 * MARGIN;
    const textOf = (cell) => String(cell && typeof cell === 'object' ? cell.content : (cell ?? ''));
    // Text columns: at least the longest single word (body or header), so words never split.
    const isText = (c) => c.format === 'text' || c.format === 'date';
    const rowsForWidth = [...body, ...(foot || [])].filter((row) => !(row[0] && row[0].colSpan));
    const longest = (i) => rowsForWidth.reduce((m, row) => Math.max(m, pdf.getStringUnitWidth(textOf(row[i]))), 0);
    const longestWord = (i) => [...rowsForWidth.map((row) => textOf(row[i])), pdfSafe(cols[i].label)]
      .flatMap((v) => v.split(/\s+/)).reduce((m, w) => Math.max(m, pdf.getStringUnitWidth(w)), 0);
    const unit = cols.map((c, i) => (isText(c) ? longestWord(i) : Math.max(longest(i), longestWord(i))));
    let fontSize = cols.length > 12 ? 6.5 : 8;
    const need = (fs) => unit.reduce((a, u) => a + u * fs * 1.1 + 6, 0);
    while (fontSize > 4.5 && need(fontSize) > available) fontSize -= 0.25;
    // At the smallest readable font, scale minimums to the page so nothing is clipped off the edge.
    const fit = Math.min(1, available / need(fontSize));
    const minW = Object.fromEntries(unit.map((u, i) => [i, (u * fontSize * 1.1 + 6) * fit]));
    const halign = cols.map((c) => (isText(c) ? 'left' : 'right'));
    autoTable(pdf, {
      startY: y,
      head: [cols.map((c) => pdfSafe(c.label))],
      body,
      foot,
      showHead: 'everyPage',
      showFoot: 'lastPage',
      margin: { left: MARGIN, right: MARGIN, top, bottom: 50 },
      styles: { fontSize, cellPadding: cols.length > 20 ? 1.8 : 2.5, overflow: 'linebreak', valign: 'top', lineColor: BRAND.rule },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', valign: 'bottom' },
      footStyles: { fillColor: [226, 232, 240], textColor: 0, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: BRAND.stripe },
      columnStyles: Object.fromEntries(cols.map((c, i) => [i, { halign: halign[i], minCellWidth: minW[i] }])),
      // Header and total cells follow their column's alignment (numbers right-aligned).
      didParseCell: (h) => { if (h.section !== 'body' && h.column.index > 0) h.cell.styles.halign = halign[h.column.index]; },
      rowPageBreak: 'avoid',
    });
    y = pdf.lastAutoTable.finalY + 16;
  });

  if (doc.dataQuality.length) {
    heading('Data quality');
    doc.dataQuality.forEach((d) => paragraph(`[${d.severity}] ${d.message}${d.count !== undefined ? ` (${d.count})` : ''}`, 8.5, d.severity === 'BLOCKER' ? RED : [0, 0, 0]));
  }
  if (doc.missingData.length) {
    heading('Missing data');
    doc.missingData.forEach((m) => paragraph(`${m.metric}: ${m.reason}`, 8.5));
  }
  if (doc.assumptions.length) {
    heading('Assumptions');
    doc.assumptions.forEach((a) => paragraph(`${a.name}: ${a.display ?? a.value} (${a.source})`, 8.5));
  }
  const defs = definitionsFor(doc);
  if (defs.length) {
    heading('Financial definitions');
    defs.forEach((d) => paragraph(`${d.term}: ${d.meaning}`, 8));
  }
  heading('Calculation methodology');
  paragraph(doc.report.methodology || 'See report registry.', 8.5);
  paragraph(`Source case set: ${doc.provenance.sourceCaseCount} records, hash ${doc.provenance.sourceCaseSetHash}. Engine ${doc.provenance.engineVersion}.`, 7.5, GREY);

  // Running header/footer on every page
  const pageCount = pdf.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    pdf.setPage(p);
    if (doc.synthetic) {
      pdf.setFillColor(255, 235, 238); pdf.setDrawColor(...RED); pdf.rect(MARGIN, 16, contentWidth, 20, 'FD');
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(...RED);
      pdf.text(pdfSafe(SYNTHETIC_BANNER), W / 2, 29, { align: 'center' });
    }
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.setTextColor(...GREY);
    pdf.text(pdfSafe(`${doc.report.name} | ${doc.facility.name} | ${doc.period.label}`), MARGIN, doc.synthetic ? 48 : 30);
    pdf.text(pdfSafe(`v${doc.report.reportVersion} / ${doc.report.calculationVersion}`), W - MARGIN, doc.synthetic ? 48 : 30, { align: 'right' });
    pdf.setDrawColor(...BRAND.rule); pdf.line(MARGIN, H - 32, W - MARGIN, H - 32);
    pdf.text(pdfSafe(doc.confidentiality), MARGIN, H - 22);
    pdf.setFontSize(6.5);
    pdf.text(pdfSafe(`${BRAND.name} | Generated ${doc.generatedAt} | As of ${doc.asOf}`), MARGIN, H - 13);
    pdf.setFontSize(7);
    pdf.text(`Page ${p} of ${pageCount}`, W - MARGIN, H - 22, { align: 'right' });
  }
  pdf.setTextColor(0, 0, 0);
  return { bytes: pdf.output('arraybuffer'), pageCount, renderedRows, omittedRows };
}

function drawBarChart(pdf, c, x, y, w, h) {
  const plotX = x + 50;
  const plotW = w - 60;
  const plotH = h - 34;
  const all = c.series.flatMap((s) => s.values).filter((v) => v !== null && Number.isFinite(Number(v)));
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const zeroY = y + plotH * (max / span);
  pdf.setDrawColor(180, 180, 180); pdf.setLineWidth(0.5);
  pdf.line(plotX, y, plotX, y + plotH); pdf.line(plotX, zeroY, plotX + plotW, zeroY);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
  const tick = (v) => (c.format === 'currency' ? compactUsd(v) : formatValue(v, c.format));
  // Gridlines at max, half-max, zero (and min when negative) with labels.
  [...new Set([max, max / 2, 0, min / 2, min])].filter((v) => v <= max && v >= min).forEach((v) => {
    const gy = y + plotH * ((max - v) / span);
    pdf.setDrawColor(226, 232, 240); if (v !== 0) pdf.line(plotX, gy, plotX + plotW, gy);
    pdf.text(pdfSafe(tick(v)), plotX - 3, gy + 2, { align: 'right' });
  });
  pdf.setDrawColor(150, 150, 150); pdf.line(plotX, zeroY, plotX + plotW, zeroY);
  const n = c.categories.length;
  const groupW = plotW / n;
  const barW = Math.max(1, (groupW * 0.75) / c.series.length);
  c.series.forEach((s, si) => {
    pdf.setFillColor(...SERIES[si % SERIES.length]);
    s.values.forEach((v, i) => {
      if (v === null || !Number.isFinite(Number(v))) return;
      const bh = (Math.abs(Number(v)) / span) * plotH;
      const bx = plotX + i * groupW + groupW * 0.125 + si * barW;
      pdf.rect(bx, Number(v) >= 0 ? zeroY - bh : zeroY, barW, Math.max(bh, 0.5), 'F');
    });
  });
  const step = Math.ceil(n / 14);
  c.categories.forEach((cat, i) => {
    if (i % step) return;
    pdf.text(pdfSafe(String(cat)).slice(0, 14), plotX + i * groupW + groupW / 2, y + plotH + 10, { align: 'center' });
  });
  c.series.forEach((s, si) => {
    pdf.setFillColor(...SERIES[si % SERIES.length]);
    pdf.rect(plotX + si * 120, y + plotH + 17, 7, 7, 'F');
    pdf.text(pdfSafe(s.name), plotX + si * 120 + 10, y + plotH + 23);
  });
  pdf.setTextColor(0, 0, 0);
}

// PDF report engine: searchable text, vector tables (jspdf-autotable) and vector bar charts drawn
// with jsPDF primitives. No screenshots. All figures come from the report document.
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { formatValue, pdfSafe, tablesOf, chartsOf, filterSummary } from './format.js';
import { SYNTHETIC_BANNER } from '../version.js';

const NAVY = [24, 45, 77];
const GREY = [90, 90, 90];
const RED = [176, 0, 32];
const SERIES = [[37, 99, 235], [234, 88, 12], [22, 163, 74], [147, 51, 234]];
const MARGIN = 40;

/**
 * @param {object} doc report document
 * @param {object} opts { paper: 'letter'|'a4', orientation: 'portrait'|'landscape',
 *   variant: 'detailed'|'executive', includePhi: boolean, logo: { dataUrl, format, width, height } | null,
 *   executiveRowLimit: number }
 * @returns {{ bytes: ArrayBuffer, pageCount: number, renderedRows: Record<string, number>, omittedRows: Record<string, number> }}
 */
export function documentToPdf(doc, {
  paper = 'letter', orientation = 'portrait', variant = 'detailed', includePhi = false, logo = null, executiveRowLimit = 25,
} = {}) {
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
  const heading = (txt) => {
    ensure(28);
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
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18); pdf.setTextColor(...NAVY);
  pdf.text(pdfSafe(doc.report.name), MARGIN, y); y += 20;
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
    const cols = orientation === 'landscape' ? 4 : 3;
    const gap = 8;
    const cw = (contentWidth - gap * (cols - 1)) / cols;
    const ch = 46;
    doc.kpis.forEach((k, i) => {
      if (i % cols === 0) { if (i) y += ch + gap; ensure(ch + gap); }
      const x = MARGIN + (i % cols) * (cw + gap);
      pdf.setDrawColor(200, 200, 200); pdf.setFillColor(247, 249, 252); pdf.roundedRect(x, y, cw, ch, 3, 3, 'FD');
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(...GREY);
      pdf.text(pdf.splitTextToSize(pdfSafe(k.label), cw - 10)[0], x + 5, y + 11);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
      if (k.value === null) pdf.setTextColor(150, 150, 150); else pdf.setTextColor(0, 0, 0);
      pdf.text(pdfSafe(formatValue(k.value, k.format)), x + 5, y + 28);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(...GREY);
      pdf.text(pdf.splitTextToSize(pdfSafe(k.basis + (k.note ? ` - ${k.note}` : '')), cw - 10)[0], x + 5, y + 40);
    });
    y += ch + 14; pdf.setTextColor(0, 0, 0);
  }

  // Charts
  chartsOf(doc).forEach((c) => {
    if (!c.categories.length) return;
    heading(c.title);
    ensure(170);
    drawBarChart(pdf, c, MARGIN, y, contentWidth, 150);
    y += 165;
  });

  // Tables
  tablesOf(doc).forEach((t) => {
    const cols = t.columns.filter((c) => includePhi || !c.phi);
    const limit = variant === 'executive' && t.detail ? executiveRowLimit : Infinity;
    const shown = t.rows.slice(0, limit);
    renderedRows[t.id] = shown.length;
    omittedRows[t.id] = t.rows.length - shown.length;
    heading(t.title);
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
    const numericIdx = cols.map((c, i) => (c.format === 'text' || c.format === 'date' ? -1 : i)).filter((i) => i >= 0);
    const longest = (i) => [...body, ...(foot || [])].reduce((m, row) => Math.max(m, pdf.getStringUnitWidth(textOf(row[i]))), 0);
    let fontSize = cols.length > 12 ? 6 : 7.5;
    const need = (fs) => numericIdx.reduce((a, i) => a + longest(i) * fs * 1.08 + 5, 0) + (cols.length - numericIdx.length) * 28;
    while (fontSize > 4.5 && need(fontSize) > available) fontSize -= 0.5;
    const minW = Object.fromEntries(numericIdx.map((i) => [i, longest(i) * fontSize * 1.08 + 5]));
    autoTable(pdf, {
      startY: y,
      head: [cols.map((c) => pdfSafe(c.label))],
      body,
      foot,
      showHead: 'everyPage',
      showFoot: 'lastPage',
      margin: { left: MARGIN, right: MARGIN, top, bottom: 50 },
      styles: { fontSize, cellPadding: 2.5, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [228, 233, 240], textColor: 0, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(cols.map((c, i) => [i, { halign: c.format === 'text' || c.format === 'date' ? 'left' : 'right', ...(minW[i] ? { minCellWidth: minW[i] } : {}) }])),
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
    pdf.text(pdfSafe(doc.confidentiality), MARGIN, H - 22);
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
  pdf.text(pdfSafe(formatValue(max, c.format)), plotX - 3, y + 4, { align: 'right' });
  if (min < 0) pdf.text(pdfSafe(formatValue(min, c.format)), plotX - 3, y + plotH, { align: 'right' });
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

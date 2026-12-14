// Independent readers used to verify exporter output (not the code under test):
// CSV via an RFC 4180 parser, XLSX via SheetJS (a different library from the exceljs writer),
// PDF via pdfjs text extraction.
import * as XLSX from 'xlsx';

export function parseCsv(text) {
  const src = text.replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i += 1; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; } else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export const toCents = (v) => Math.round(Number(v) * 100);

export function readXlsx(buffer) {
  return XLSX.read(Buffer.from(buffer), { type: 'buffer', cellFormula: true, cellNF: true });
}

/** Sum a column range in a SheetJS sheet, numeric cells only (text "Unavailable" is ignored like SUBTOTAL). */
export function sumRange(ws, col, fromRow, toRow, { skipRows = [] } = {}) {
  let cents = 0;
  for (let r = fromRow; r <= toRow; r += 1) {
    if (skipRows.includes(r)) continue;
    const cell = ws[`${col}${r}`];
    if (cell && cell.t === 'n' && !cell.f) cents += Math.round(cell.v * 100);
  }
  return cents / 100;
}

let pdfjs = null;
export async function pdfPages(bytes) {
  pdfjs = pdfjs || await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(bytes.slice ? bytes.slice(0) : bytes);
  const pdf = await pdfjs.getDocument({ data, verbosity: 0, useSystemFonts: false, disableFontFace: true }).promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const content = await (await pdf.getPage(p)).getTextContent();
    pages.push(content.items.map((i) => i.str));
  }
  return pages;
}

export const colLetter = (n) => { let s = ''; let x = n; while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); } return s; };

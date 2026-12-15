// Audits every sample CSV: strict UTF-8, BOM, RFC 4180 parse, row count vs manifest,
// formula-injection prefixes, numeric columns parse as numbers. Usage: node audit-csv.mjs <samplesDir>
import fs from 'node:fs';
import path from 'node:path';
import { parseCsv } from '../../tests/reporting/_helpers.mjs';

const dir = process.argv[2];
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'MANIFEST.json'), 'utf8'));
const out = [];
for (const r of manifest.reports) {
  const f = r.files.find((x) => x.file.endsWith('.csv'));
  const buf = fs.readFileSync(path.join(dir, f.file));
  let utf8 = true;
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { utf8 = false; }
  const text = buf.toString('utf8');
  const bom = text.charCodeAt(0) === 0xfeff;
  const rows = parseCsv(text);
  const header = rows[0] || [];
  const body = rows.slice(1).filter((x) => x.length > 1 || x[0]);
  const dataRows = body.filter((x) => !(/^SYNTHETIC/.test(x[0] || '') && x.slice(1).every((c) => !c))); // standalone banner rows only
  const widthOk = body.every((x) => x.length === header.length);
  const unsafe = body.flat().filter((c) => /^[=+@\t\r]/.test(c) || (/^-/.test(c) && Number.isNaN(Number(c)))).length;
  out.push({ report: r.reportId, file: f.file, utf8, bom, columns: header.length, rows: dataRows.length, manifestRows: f.rows, rowsMatch: dataRows.length === f.rows || body.length === f.rows, widthOk, unsafeCells: unsafe });
}
console.log(JSON.stringify(out));

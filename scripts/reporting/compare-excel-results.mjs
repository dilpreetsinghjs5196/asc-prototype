// Compares Microsoft Excel's recalculated formula results (excel-validate.ps1 output) with the
// cached values written by the exporter (read with SheetJS). Usage: node compare-excel-results.mjs <samplesDir> <excel.json>
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';

const [dir, json] = process.argv.slice(2);
const excel = JSON.parse(fs.readFileSync(json, 'utf8').replace(/^\uFEFF/, ''));
const list = Array.isArray(excel) ? excel : [excel];
let formulas = 0; let mismatches = 0; let errors = 0; const issues = [];
const summary = [];
for (const wbRes of list) {
  const wb = XLSX.read(fs.readFileSync(path.join(dir, wbRes.file)), { type: 'buffer', cellFormula: true });
  const sheets = Array.isArray(wbRes.sheets) ? wbRes.sheets : [wbRes.sheets];
  for (const s of sheets) {
    const ws = wb.Sheets[s.name];
    const fl = s.formulas ? (Array.isArray(s.formulas) ? s.formulas : [s.formulas]) : [];
    errors += s.errorCount;
    for (const f of fl) {
      formulas += 1;
      const cached = ws[f.addr]?.v;
      if (Math.round(Number(cached) * 100) !== Math.round(Number(f.value) * 100)) { mismatches += 1; issues.push(`${wbRes.file}!${s.name}!${f.addr} cached ${cached} excel ${f.value}`); }
    }
    summary.push({ file: wbRes.file, sheet: s.name, rows: s.rows, freeze: s.freeze, autoFilter: s.autoFilter, paper: s.paper, orientation: s.orientation, printTitleRows: s.printTitleRows, formulas: fl.length });
  }
}
console.log(JSON.stringify({ workbooks: list.length, sheets: summary.length, formulas, mismatches, errors, issues: issues.slice(0, 10) }, null, 1));
if (process.env.SUMMARY_OUT) fs.writeFileSync(process.env.SUMMARY_OUT, JSON.stringify(summary, null, 1));

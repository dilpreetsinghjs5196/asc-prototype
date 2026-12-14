// Builds docs/reporting-phase3/REMAINING_163_REPORT_BACKLOG.csv: every audited report without a
// shared-engine template, joined with the audit inventory evidence, grouped into template families
// and classified. Classification rules are explicit below; nothing is marked Ready without a
// priority report whose dataset it can reuse and fully captured source data.
// Usage: node scripts/reporting/build-backlog.mjs
import fs from 'node:fs';
import path from 'node:path';
import { getReportRegistry } from '../../src/reporting/registry/reportRegistry.js';
import { buildCsv } from '../../src/utils/secureExport.js';
import { parseCsv } from '../../tests/reporting/_helpers.mjs';

const inv = parseCsv(fs.readFileSync('docs/reporting-audit/REPORT_INVENTORY.csv', 'utf8'));
const H = inv[0];
const byId = Object.fromEntries(inv.slice(1).map((r) => [r[0], Object.fromEntries(H.map((h, i) => [h, r[i]]))]));

const FAMILY = {
  financial_performance: 'F1 Financial statements & revenue (PR-02/PR-19 dataset)', revenue_cycle: 'F2 Revenue cycle & AR (PR-04..PR-11 datasets)',
  cpt_economics: 'F3 CPT economics (PR-15 dataset)', surgical_cases: 'F4 Case logs & volume (PR-01/PR-03 datasets)',
  operating_rooms: 'F5 OR capacity & blocks (PR-17/PR-18 + fn_ops_schedule)', forecasting: 'F6 Forecast & valuation (PR-23..PR-25 + approved inputs)',
  surgeon_performance: 'F7 Surgeon scorecards (PR-12/PR-13 datasets)', insurance_payers: 'F8 Payer performance (PR-14 dataset)',
  inventory_implants: 'F9 Supplies & implants (PR-16 dataset)', executive_board: 'F10 Executive & board packs (PR-22 composition)',
  clinical_quality: 'F11 Clinical quality (needs clinical source system)', data_integrity: 'F12 Data quality & integrity (validation datasets)',
};
const INTEGRATION_RE = /\b(EHR|EMR|HL7|FHIR|clinical outcome|infection|readmission|complication|SSI|general ledger|\bGL\b|balance sheet|accrual|payroll system|835|837|clearinghouse|inventory system|PO\b|purchase order)/i;

function classify(r, e) {
  const notCaptured = r.sourceData.some((d) => d.status !== 'CAPTURED');
  const text = `${r.name} ${e?.['Missing Functionality'] || ''} ${e?.['Source Data'] || ''}`;
  if ((notCaptured || r.auditStatus === 'DATA BLOCKED') && (r.category === 'clinical_quality' || INTEGRATION_RE.test(text))) return 'Requires clinical or accounting integrations';
  if (notCaptured || r.auditStatus === 'DATA BLOCKED' || r.implementationStatus === 'REQUIRES_ADDITIONAL_DATA') return 'Requires additional source data';
  if (r.auditStatus === 'INCORRECT') return 'Requires calculation improvements';
  if (/client-side|localStorage|browser|no DB|not persisted|mock/i.test(e?.Backend || '') || ['MISSING', 'UI ONLY'].includes(r.auditStatus)) return 'Requires DB integration';
  if (r.coveredByPriorityReport) return 'Ready';
  return 'Requires DB integration';
}
const COMPLEXITY = { Ready: 'S', 'Requires calculation improvements': 'M', 'Requires DB integration': 'M-L', 'Requires additional source data': 'L', 'Requires clinical or accounting integrations': 'XL' };

const rows = getReportRegistry().filter((r) => !r.reportId.startsWith('PR-')).map((r) => {
  const e = byId[r.inventoryId];
  const cls = classify(r, e);
  return {
    report_id: r.reportId, inventory_id: r.inventoryId, name: r.name, audit_category: r.auditCategory, template_family: FAMILY[r.category] || r.category,
    existing_calculations: `${e?.Backend || ''}${r.coveredByPriorityReport ? ` | superseded in part by ${r.coveredByPriorityReport}` : ''}`,
    database_support: r.sourceData.map((d) => `${d.name}: ${d.status}`).join('; '),
    existing_components: e?.Frontend || '', existing_export: e?.Export || '',
    reusable_datasets: r.coveredByPriorityReport ? `${r.coveredByPriorityReport} provider + buildContext case dataset` : 'buildContext case dataset (shared engine)',
    new_logic_required: e?.['Missing Functionality'] || r.description || '',
    source_data: e?.['Source Data'] || '', audit_status: r.auditStatus, audit_completion_pct: r.auditCompletionPct,
    priority: r.auditPriority, complexity: COMPLEXITY[cls], classification: cls,
    security_requirements: `${r.accessLevel} access via fn_report_role_levels (181); facility RLS (176); exports via 178/181 authorization${r.requiredPermissions?.patientLevelDetail ? '; PHI gate' : '; aggregate only (no patient identifiers)'}`,
    validation_requirements: 'Engine parity test + cross-format reconciliation (preview/PDF/XLSX/CSV/print) + missing-data UNAVAILABLE test, as for PR-01..PR-25',
    export_requirements: 'Shared exporters (PDF/XLSX/CSV/print) through reportService.exportReport (audit + run history)',
    evidence: e?.Evidence || '',
  };
});
const header = Object.keys(rows[0]);
fs.writeFileSync(path.join('docs/reporting-phase3', 'REMAINING_163_REPORT_BACKLOG.csv'), `\uFEFF${buildCsv(header, rows.map((r) => header.map((h) => r[h])))}`);
const by = (k) => rows.reduce((a, r) => ({ ...a, [r[k]]: (a[r[k]] || 0) + 1 }), {});
console.log(rows.length, JSON.stringify(by('classification')), JSON.stringify(by('template_family')));

// Report Center export orchestration. Every file goes through, in order:
//   1. server authorization   fn_authorize_report (migration 181; role x access level from
//                             facility_memberships, PHI via migration 178). Fail closed.
//   2. minimisation           patient-identifying columns only when the report is patient-level,
//                             the user asked, the server allowed PHI AND VITE_ENABLE_PHI_EXPORTS.
//   3. generation             from the single report document (no recalculation per format).
//   4. audit                  fn_log_export_audit_event (176) must succeed, else nothing is saved.
//   5. run history            fn_record_report_run (181) with SHA-256 of the exact bytes.
//   6. download               Blob + revoked object URL. Nothing is uploaded or emailed.
// CSV additionally goes through secureCsvExport (fn_authorize_export, migration 178).
import { documentToCsv, csvTableFor } from './export/csvExporter.js';
import { documentToPdf } from './export/pdfExporter.js';
import { documentToXlsx } from './export/xlsxExporter.js';
import { documentToHtml } from './export/printRenderer.js';
import { fileBaseName } from './export/format.js';
import { secureCsvExport } from '../utils/secureExport.js';

export const EXPORT_FORMATS = ['PDF', 'XLSX', 'CSV', 'PRINT'];
const MIME = { PDF: 'application/pdf', XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', CSV: 'text/csv;charset=utf-8' };

export async function sha256Hex(bytes) {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function rpc(name, args) {
  const { supabase } = await import('../lib/supabase.js');
  if (!supabase || typeof supabase.rpc !== 'function') return { data: null, error: { message: 'NO_BACKEND' } };
  return supabase.rpc(name, args);
}

export const defaultDeps = {
  async authorizeReport({ facilityId, reportId, includePhi }) {
    const { data, error } = await rpc('fn_authorize_report', { p_facility_id: facilityId, p_report_id: reportId, p_include_phi: includePhi });
    if (error || !data) return { allowed: false, phi_allowed: false, reason: error ? 'AUTHORIZATION_ERROR' : 'NO_DECISION' };
    return data;
  },
  async recordRun(p) {
    const { data, error } = await rpc('fn_record_report_run', {
      p_facility_id: p.facilityId, p_report_id: p.reportId, p_report_version: p.reportVersion, p_calculation_version: p.calculationVersion,
      p_export_format: p.format, p_period_start: p.periodStart, p_period_end: p.periodEnd, p_as_of: p.asOf, p_filters: p.filters,
      p_row_count: p.rowCount, p_completeness: p.completeness, p_phi_included: p.phiIncluded, p_succeeded: p.succeeded,
      p_error: p.error ?? null, p_content_sha256: p.sha256 ?? null, p_file_name: p.fileName ?? null, p_byte_size: p.byteSize ?? 0, p_duration_ms: p.durationMs ?? 0,
    });
    return error ? { recorded: false, reason: 'RECORD_ERROR' } : data;
  },
  async audit(event) {
    const { db } = await import('../lib/supabase.js');
    return db && typeof db.logExportAuditEvent === 'function' ? db.logExportAuditEvent(event) : null;
  },
  async phiExportsEnabled() {
    const { ENV } = await import('../lib/env.js');
    return Boolean(ENV && ENV.enablePhiExports);
  },
  download(fileName, bytes, mime) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    try {
      const a = document.createElement('a');
      a.href = url; a.download = fileName; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    } finally { URL.revokeObjectURL(url); }
  },
};

const rowCountOf = (doc) => doc.sections.filter((s) => s.type === 'table').reduce((a, t) => Math.max(a, t.rows.length), 0);

/**
 * @returns {Promise<{ok:boolean, reason?:string, phiIncluded?:boolean, fileName?:string, sha256?:string, html?:string, executionId?:string}>}
 */
export async function exportReport({ doc, format, facilityId, requestPhi = false, options = {}, deps: injected = {} }) {
  const deps = { ...defaultDeps, ...injected };
  if (!EXPORT_FORMATS.includes(format)) return { ok: false, reason: 'INVALID_FORMAT' };
  if (!facilityId) return { ok: false, reason: 'FACILITY_REQUIRED' };
  const reportId = doc.report.reportId;
  const wantPhi = Boolean(requestPhi && doc.report.containsPatientLevelRows);
  let auth;
  try { auth = await deps.authorizeReport({ facilityId, reportId, includePhi: wantPhi }); } catch { auth = null; }
  if (!auth || auth.allowed !== true) return { ok: false, reason: auth?.reason || 'NOT_AUTHORIZED' };
  const includePhi = wantPhi && auth.phi_allowed === true && (await deps.phiExportsEnabled()) === true;
  const base = fileBaseName(doc);
  const started = Date.now();
  const runBase = {
    facilityId, reportId, reportVersion: doc.report.reportVersion, calculationVersion: doc.report.calculationVersion, periodStart: doc.period.start,
    periodEnd: doc.period.end, asOf: doc.asOf, filters: doc.filters, rowCount: rowCountOf(doc), completeness: doc.completeness, phiIncluded: includePhi,
  };

  if (format === 'PRINT') {
    const html = documentToHtml(doc, { includePhi, ...options });
    const audited = await deps.audit({ exportType: 'REPORT_PRINT', tableName: reportId, recordCount: runBase.rowCount, facilityId, filterMetadata: { ...doc.filters, phi_included: includePhi } }).catch(() => null);
    if (!audited) return { ok: false, reason: 'AUDIT_FAILED' };
    return { ok: true, html, phiIncluded: includePhi };
  }

  if (format === 'CSV') {
    const t = csvTableFor(doc);
    const full = documentToCsv(doc, { tableId: t?.id, includePhi: true });
    let captured = null;
    const res = await secureCsvExport({
      fileName: `${base}.csv`, headers: full.headers, rows: full.rows, exportType: `REPORT:${reportId}`, tableName: reportId, facilityId,
      phiHeaders: (t?.columns || []).filter((c) => c.phi).map((c) => c.key), filters: { ...doc.filters, report_id: reportId },
      // PHI stays only if migration 178 also allows it AND the 181 decision + deployment flag allowed it.
      deps: { authorize: deps.authorizeExport, audit: deps.audit, phiExportsEnabled: includePhi, download: (name, csv) => { captured = { name, csv }; } },
    });
    if (!res.ok) return res;
    // UTF-8 BOM so Excel on Windows decodes non-ASCII correctly; the hash covers the exact bytes saved.
    captured.csv = `\uFEFF${captured.csv}`;
    const sha = await sha256Hex(captured.csv);
    const rec = await deps.recordRun({ ...runBase, format: 'CSV', phiIncluded: res.phiIncluded, succeeded: true, sha256: sha, fileName: captured.name,
      byteSize: new TextEncoder().encode(captured.csv).length, durationMs: Date.now() - started }).catch(() => null);
    if (!rec || rec.recorded !== true) return { ok: false, reason: rec?.reason || 'HISTORY_FAILED' };
    deps.download(captured.name, captured.csv, MIME.CSV);
    return { ok: true, fileName: captured.name, sha256: sha, phiIncluded: res.phiIncluded, executionId: rec.execution_id };
  }

  let bytes;
  try {
    const raw = format === 'PDF' ? documentToPdf(doc, { includePhi, ...options }).bytes : (await documentToXlsx(doc, { includePhi, ...options })).buffer;
    bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  } catch (e) {
    await deps.recordRun({ ...runBase, format, succeeded: false, error: String(e?.message || e).slice(0, 500), durationMs: Date.now() - started }).catch(() => null);
    return { ok: false, reason: 'GENERATION_FAILED' };
  }
  const fileName = `${base}.${format.toLowerCase()}`;
  const sha = await sha256Hex(bytes);
  const audited = await deps.audit({ exportType: `REPORT_${format}`, tableName: reportId, recordCount: runBase.rowCount, facilityId,
    filterMetadata: { ...doc.filters, phi_included: includePhi, authorized_role: auth.role || null, sha256: sha } }).catch(() => null);
  if (!audited) return { ok: false, reason: 'AUDIT_FAILED' };
  const rec = await deps.recordRun({ ...runBase, format, succeeded: true, sha256: sha, fileName, byteSize: bytes.length, durationMs: Date.now() - started }).catch(() => null);
  if (!rec || rec.recorded !== true) return { ok: false, reason: rec?.reason || 'HISTORY_FAILED' };
  deps.download(fileName, bytes, MIME[format]);
  return { ok: true, fileName, sha256: sha, phiIncluded: includePhi, executionId: rec.execution_id };
}

export async function listReportRuns(facilityId, limit = 50) {
  const { data, error } = await rpc('fn_list_report_runs', { p_facility_id: facilityId, p_limit: limit });
  return error ? { ok: false, runs: [], reason: error.message } : { ok: true, runs: data || [] };
}

export function describeReportDenial(reason) {
  switch (reason) {
    case 'ROLE_NOT_PERMITTED': return 'Your role does not have access to this report.';
    case 'NOT_A_FACILITY_MEMBER': return 'You are not a member of this facility.';
    case 'UNAUTHENTICATED': return 'Sign in to generate reports.';
    case 'AUDIT_FAILED': return 'Export cancelled: the audit record could not be written.';
    case 'HISTORY_FAILED': return 'Export cancelled: the report run could not be recorded.';
    case 'GENERATION_FAILED': return 'The report file could not be generated. The failure was recorded.';
    case 'PHI_ROLE_REQUIRED': return 'Your role cannot export patient-identifying data.';
    case 'FACILITY_REQUIRED': return 'Select a facility first.';
    case 'NO_BACKEND': return 'Report exports need the secure backend; it is not connected.';
    default: return 'Report export not authorized.';
  }
}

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

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256FallbackHex(bytes) {
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const msg = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const bitLen = msg.length * 8;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}

export async function sha256Hex(bytes) {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  if (globalThis.crypto?.subtle?.digest) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256FallbackHex(data);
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

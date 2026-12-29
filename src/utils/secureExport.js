// Secure client export pipeline (reporting remediation phase 1B).
//
// Every CSV export that can contain patient-identifying information goes through secureCsvExport:
//   1. server authorization  - fn_authorize_export (migration 178) decides from facility_memberships;
//                              any failure denies (fail closed).
//   2. data minimisation     - columns flagged as PHI are dropped unless the server allowed PHI AND
//                              PHI exports are enabled for this deployment (VITE_ENABLE_PHI_EXPORTS).
//   3. audit                 - fn_log_export_audit_event (migration 176) must succeed before any file
//                              is produced; if the audit cannot be written, nothing is exported.
//   4. safe generation       - RFC 4180 quoting and spreadsheet formula-injection neutralisation;
//                              Blob + object URL revoked immediately (no data: URIs).
// RLS on the underlying queries remains the security boundary for which rows a user can read.

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Neutralise spreadsheet formula injection and quote per RFC 4180. */
export function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  const isPlainNumber = typeof value === 'number' && Number.isFinite(value);
  if (!isPlainNumber && FORMULA_PREFIX.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsv(headers, rows) {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) lines.push(row.map(sanitizeCsvCell).join(','));
  return lines.join('\r\n');
}

/** Header names that identify a patient (or carry free text that may). */
export const DEFAULT_PHI_HEADER_PATTERNS = [
  /patient\s*name/i, /^patient$/i, /\bmrn\b/i, /date of birth|\bdob\b/i, /\bssn\b|social security/i,
  /guarantor/i, /\baddress\b/i, /\bphone\b/i, /\bemail\b/i, /member\s*id|subscriber/i,
  /policy\s*(number|#)/i, /\bnotes?\b/i, /clinical/i, /diagnos/i, /\bicd/i,
];

export function isPhiHeader(header, patterns = DEFAULT_PHI_HEADER_PATTERNS) {
  return patterns.some((re) => re.test(String(header || '')));
}

/** Remove PHI columns. Returns { headers, rows, removed }. */
export function minimizeColumns(headers, rows, phiHeaders) {
  const drop = new Set(headers.map((h, i) => (phiHeaders.has(h) ? i : -1)).filter((i) => i >= 0));
  return {
    headers: headers.filter((_, i) => !drop.has(i)),
    rows: rows.map((r) => r.filter((_, i) => !drop.has(i))),
    removed: headers.filter((_, i) => drop.has(i)),
  };
}

function defaultDownload(fileName, content) {
  const blob = new Blob([`﻿${content}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function defaultAuthorize({ facilityId, exportType, containsPhi }) {
  const { supabase } = await import('../lib/supabase.js');
  if (!supabase || typeof supabase.rpc !== 'function') return { allowed: false, phi_allowed: false, reason: 'NO_BACKEND' };
  const { data, error } = await supabase.rpc('fn_authorize_export', {
    p_facility_id: facilityId,
    p_export_type: exportType,
    p_contains_phi: containsPhi,
  });
  if (error || !data) return { allowed: false, phi_allowed: false, reason: error ? 'AUTHORIZATION_ERROR' : 'NO_DECISION' };
  return data;
}

async function defaultAudit(event) {
  const { db } = await import('../lib/supabase.js');
  if (!db || typeof db.logExportAuditEvent !== 'function') return null;
  return db.logExportAuditEvent(event);
}

async function defaultPhiFlag() {
  const { ENV } = await import('../lib/env.js');
  return Boolean(ENV && ENV.enablePhiExports);
}

/**
 * @returns {Promise<{ok:boolean, reason?:string, phiIncluded?:boolean, removedColumns?:string[], recordCount?:number}>}
 */
export async function secureCsvExport({
  fileName,
  headers,
  rows,
  exportType,
  tableName,
  facilityId,
  phiHeaders = null,
  filters = {},
  deps = {},
}) {
  const authorize = deps.authorize || defaultAuthorize;
  const audit = deps.audit || defaultAudit;
  const phiExportsEnabled = deps.phiExportsEnabled ?? (await defaultPhiFlag());
  const download = deps.download || defaultDownload;

  const phiSet = new Set([
    ...(Array.isArray(phiHeaders) ? phiHeaders : []),
    ...headers.filter((h) => isPhiHeader(h))
  ]);
  const containsPhi = phiSet.size > 0;

  if (!facilityId) return { ok: false, reason: 'FACILITY_REQUIRED' };

  let decision;
  try {
    decision = await authorize({ facilityId, exportType, containsPhi });
  } catch {
    decision = { allowed: false, phi_allowed: false, reason: 'AUTHORIZATION_ERROR' };
  }
  if (!decision || decision.allowed !== true) {
    return { ok: false, reason: decision?.reason || 'NOT_AUTHORIZED' };
  }

  const includePhi = containsPhi && decision.phi_allowed === true && phiExportsEnabled === true;
  const shaped = includePhi ? { headers, rows, removed: [] } : minimizeColumns(headers, rows, phiSet);

  let auditResult = null;
  try {
    auditResult = await audit({
      exportType,
      tableName,
      recordCount: shaped.rows.length,
      facilityId,
      filterMetadata: {
        ...filters,
        phi_included: includePhi,
        removed_columns: shaped.removed,
        authorized_role: decision.role || null,
      },
    });
  } catch {
    auditResult = null;
  }
  if (!auditResult) return { ok: false, reason: 'AUDIT_FAILED' };

  download(fileName, buildCsv(shaped.headers, shaped.rows));
  return { ok: true, phiIncluded: includePhi, removedColumns: shaped.removed, recordCount: shaped.rows.length };
}

/** User-facing message for a denied export. */
export function describeExportDenial(reason) {
  switch (reason) {
    case 'AUDIT_FAILED': return 'Export cancelled: the export audit record could not be written.';
    case 'FACILITY_REQUIRED': return 'Select a facility before exporting.';
    case 'NOT_A_FACILITY_MEMBER': return 'You are not a member of this facility.';
    case 'UNAUTHENTICATED': return 'Sign in to export data.';
    case 'PHI_ROLE_REQUIRED': return 'Your role cannot export patient-identifying data.';
    default: return 'Export not authorized.';
  }
}

/** Strip legacy pre-quoting ("value" with doubled quotes) so cells are re-sanitised uniformly. */
export function unquoteLegacyCell(cell) {
  if (typeof cell !== 'string') return cell;
  const m = /^"([\s\S]*)"$/.exec(cell);
  return m ? m[1].replace(/""/g, '"') : cell;
}

/**
 * Adapter for existing report exports that already assemble `headers` + `rows`.
 * Resolves the active facility, runs the secure pipeline and announces the outcome through a
 * window 'asc-export-status' event (rendered by ExportStatusToast) instead of a blocking alert.
 */
export async function secureLegacyCsvExport({ fileName, headers, rows, tableName, facilityId = null, phiHeaders = null, filters = {}, deps = {} }) {
  let fac = facilityId;
  if (!fac && !deps.authorize) {
    try {
      const { db } = await import('../lib/supabase.js');
      fac = db?.getActiveFacility?.()?.id || null;
    } catch { fac = null; }
  }
  const result = await secureCsvExport({
    fileName,
    headers,
    rows: rows.map((r) => r.map(unquoteLegacyCell)),
    exportType: 'csv',
    tableName,
    facilityId: fac,
    phiHeaders,
    filters,
    deps,
  });
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('asc-export-status', {
      detail: {
        ok: result.ok,
        message: result.ok
          ? `Exported ${result.recordCount} rows${result.removedColumns.length ? `; removed: ${result.removedColumns.join(', ')}` : ''}.`
          : describeExportDenial(result.reason),
      },
    }));
  }
  return result;
}

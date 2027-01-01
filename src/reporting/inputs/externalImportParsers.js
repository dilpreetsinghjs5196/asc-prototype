// External Integration Import Foundations (EDI 835 Remittance & QAPI Clinical Quality)
// Provides validated parsing, facility isolation, duplicate prevention, and source tracking
// without requiring live external credentials or fabricating clinical/reimbursement data.
import { sha256Hex } from '../../utils/isomorphicSha256.js';

export const EXTERNAL_INTEGRATION_STATUS = 'PENDING_AUTHORIZED_SOURCE';

export const QAPI_EVENT_TYPES = new Set([
  'COMPLICATION',
  'UNPLANNED_TRANSFER',
  'SSI',
  'ADVERSE_EVENT',
  'SAFETY_INCIDENT',
  'PATIENT_SATISFACTION',
]);

function rowHash(facilityId, parts) {
  return sha256Hex(`${facilityId}|${parts.join('|')}`);
}

function isValidIsoCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseStrictFiniteAmount(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Validates and normalizes an EDI 835 ERA remittance batch for a single facility.
 */
export function parseEdi835RemittanceBatch({ facilityId, rows = [], existingKeys = new Set(), sourceBatchId = null } = {}) {
  if (!facilityId) throw new Error('facilityId is required for EDI 835 import.');
  const safeRows = Array.isArray(rows) ? rows : [];
  const accepted = [];
  const rejected = [];
  const seen = new Set(existingKeys);

  safeRows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      rejected.push({ rowIndex: idx, reason: 'INVALID_ROW_OBJECT', raw });
      return;
    }
    if (raw.facility_id && raw.facility_id !== facilityId) {
      rejected.push({ row: idx + 1, reason: 'CROSS_FACILITY_ROW_REJECTED' });
      return;
    }
    const claimRef = String(raw.claim_id || raw.surgery_id || '').trim();
    const payer = String(raw.payer_name || '').trim();
    const remDate = String(raw.remittance_date || '').slice(0, 10);
    const allowed = parseStrictFiniteAmount(raw.allowed_amount);
    const paid = parseStrictFiniteAmount(raw.paid_amount);
    const carc = Array.isArray(raw.carc_codes)
      ? raw.carc_codes.map((c) => String(c).trim()).filter(Boolean)
      : String(raw.carc_codes || '').split(',').map((c) => c.trim()).filter(Boolean);

    if (!claimRef || !payer || !isValidIsoCalendarDate(remDate) || allowed === null || paid === null) {
      rejected.push({ row: idx + 1, reason: 'INVALID_OR_MISSING_REQUIRED_FIELDS' });
      return;
    }
    const idempotencyKey = rowHash(facilityId, [claimRef, payer, remDate, allowed.toFixed(2), paid.toFixed(2), carc.join(';')]);
    if (seen.has(idempotencyKey)) {
      rejected.push({ row: idx + 1, reason: 'DUPLICATE_REMITTANCE_LINE' });
      return;
    }
    seen.add(idempotencyKey);
    accepted.push({
      facility_id: facilityId,
      claim_ref: claimRef,
      payer_name: payer,
      remittance_date: remDate,
      allowed_amount: Math.round(allowed * 100) / 100,
      paid_amount: Math.round(paid * 100) / 100,
      implant_carve_out_paid: Number.isFinite(Number(raw.implant_carve_out_paid)) ? Math.round(Number(raw.implant_carve_out_paid) * 100) / 100 : null,
      carc_codes: carc,
      rarc_codes: Array.isArray(raw.rarc_codes) ? raw.rarc_codes : [],
      source_system: 'EDI_835',
      source_batch_id: sourceBatchId,
      idempotency_key: idempotencyKey,
    });
  });

  return {
    integrationStatus: EXTERNAL_INTEGRATION_STATUS,
    facilityId,
    acceptedCount: accepted.length,
    rejectedCount: rejected.length,
    accepted,
    rejected,
  };
}

/**
 * Validates and normalizes an external QAPI clinical quality / safety batch (de-identified).
 */
export function parseQapiClinicalBatch({ facilityId, rows = [], existingKeys = new Set(), sourceBatchId = null } = {}) {
  if (!facilityId) throw new Error('facilityId is required for QAPI import.');
  const safeRows = Array.isArray(rows) ? rows : [];
  const accepted = [];
  const rejected = [];
  const seen = new Set(existingKeys);

  safeRows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      rejected.push({ rowIndex: idx, reason: 'INVALID_ROW_OBJECT', raw });
      return;
    }
    if (raw.facility_id && raw.facility_id !== facilityId) {
      rejected.push({ row: idx + 1, reason: 'CROSS_FACILITY_ROW_REJECTED' });
      return;
    }
    const eventType = String(raw.event_type || '').trim().toUpperCase();
    const eventDate = String(raw.event_date || '').slice(0, 10);
    const caseRef = String(raw.surgery_id || raw.case_ref || '').trim();
    if (!QAPI_EVENT_TYPES.has(eventType) || !isValidIsoCalendarDate(eventDate)) {
      rejected.push({ row: idx + 1, reason: 'INVALID_EVENT_TYPE_OR_DATE' });
      return;
    }
    const idempotencyKey = rowHash(facilityId, [eventType, eventDate, caseRef || String(idx)]);
    if (seen.has(idempotencyKey)) {
      rejected.push({ row: idx + 1, reason: 'DUPLICATE_QAPI_EVENT' });
      return;
    }
    seen.add(idempotencyKey);
    accepted.push({
      facility_id: facilityId,
      event_type: eventType,
      event_date: eventDate,
      case_ref: caseRef || null,
      score_pct: Number.isFinite(Number(raw.score_pct)) ? Number(raw.score_pct) : null,
      source_system: 'EXTERNAL_QAPI',
      source_batch_id: sourceBatchId,
      idempotency_key: idempotencyKey,
    });
  });

  return {
    integrationStatus: EXTERNAL_INTEGRATION_STATUS,
    facilityId,
    acceptedCount: accepted.length,
    rejectedCount: rejected.length,
    accepted,
    rejected,
  };
}

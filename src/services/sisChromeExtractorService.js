import { todayIso as todayIsoInZone } from '../utils/financialMetricEngine.js';
// Facility timezone for SIS date interpretation. Naples Surgery Center: America/New_York (verified
// facilities.timezone). Callers with a different facility should call setSisFacilityTimeZone().
let SIS_FACILITY_TIMEZONE = 'America/New_York';
export function setSisFacilityTimeZone(tz) { if (tz) SIS_FACILITY_TIMEZONE = String(tz); }
import { computeSisProvenanceSeal } from './sisIntegrationService.js';
import { normalizePrepaymentMethod } from '../utils/patientPrepaymentUtils.js';

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export const SIS_DATASETS = Object.freeze({
  BLOCKS: 'blocks',
  CASES: 'cases',
  PREFERENCE_CARDS: 'preferenceCards',
  BILLING: 'billingAndClearance'
});

export const ALIGNMENT_STATUSES = Object.freeze({
  ALIGNED: 'ALIGNED',
  FIELD_MISMATCH: 'FIELD_MISMATCH',
  MISSING_COSTS_OR_TIMESTAMPS: 'MISSING_COSTS_OR_TIMESTAMPS',
  MISSING_IN_ASC: 'MISSING_IN_ASC',
  MISSING_IN_SIS: 'MISSING_IN_SIS'
});

const norm = (v) => String(v ?? '').trim();
const lower = (v) => norm(v).toLowerCase();
const upper = (v) => norm(v).toUpperCase();

const parseCurrencyNumber = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  const cleaned = String(v).replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  return Number.isNaN(n) ? null : n;
};

export function parseDurationToMinutes(v, unitHint = null) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return null;
    return unitHint === 'hours' ? Math.round(v * 60) : Math.round(v);
  }
  const s = String(v).trim();
  if (!s) return null;

  // 1. Explicit hours (+ optional minutes), e.g. "1 hr 30 min", "1.5 hrs", "2h 15m", "2 hours"
  const hmMatch = s.match(
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![a-z])(?:\s*(?:,|and)?\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z]))?/i
  );
  if (hmMatch) {
    const hrs = Number(hmMatch[1]);
    const mins = hmMatch[2] ? Number(hmMatch[2]) : 0;
    return Math.round(hrs * 60 + mins);
  }

  // 2. Colon-delimited elapsed duration, e.g. "01:30" or "1:45:00"
  const colonMatch = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (colonMatch) {
    return Math.round(
      Number(colonMatch[1]) * 60 + Number(colonMatch[2]) + Number(colonMatch[3] || 0) / 60
    );
  }

  // 3. Explicit minutes, e.g. "75 min", "90 mins", "45m"
  const minMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z])/i);
  if (minMatch) return Math.round(Number(minMatch[1]));

  // 4. Unitless number: respect header unitHint ('hours' vs default minutes)
  const numMatch = s.match(/\d+(?:\.\d+)?/);
  if (!numMatch) return null;
  const num = Number(numMatch[0]);
  return unitHint === 'hours' ? Math.round(num * 60) : Math.round(num);
}

const parseIntMinutes = (v, unitHint = null) => parseDurationToMinutes(v, unitHint);

const inferDurationUnitHint = (headerKey) => {
  const k = lower(headerKey);
  if (!k) return null;
  if (/\b(?:hours?|hrs?|hr)\b/.test(k) && !/\b(?:minutes?|mins?|min)\b/.test(k)) return 'hours';
  return null;
};

const parseOptionalBoolean = (v) => {
  if (typeof v === 'boolean') return v;
  const s = lower(v);
  if (!s) return null;
  if (['true', 'yes', 'y', '1', 'probono', 'pro bono', 'pro-bono'].includes(s)) return true;
  if (['false', 'no', 'n', '0'].includes(s)) return false;
  return null;
};

const normalizeTimeHHMM = (raw) => {
  const s = norm(raw);
  if (!s) return null;
  const ampm = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = ampm[2];
    const period = ampm[3].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const hhmm = s.match(/\b(\d{1,2}):(\d{2})\b/);
  if (hhmm) {
    return `${String(parseInt(hhmm[1], 10)).padStart(2, '0')}:${hhmm[2]}`;
  }
  return null;
};

const normalizeDateISO = (raw) => {
  const s = norm(raw);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const slash = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slash) {
    const mm = String(slash[1]).padStart(2, '0');
    const dd = String(slash[2]).padStart(2, '0');
    const yyyy = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    // Interpret in the facility timezone (not UTC, not the browser) to avoid evening day-shift.
    return todayIsoInZone(SIS_FACILITY_TIMEZONE, d);
  }
  return null;
};

const parseDayOfWeekIndex = (raw) => {
  const s = lower(raw);
  if (!s) return null;
  for (let i = 0; i < DAY_NAMES.length; i += 1) {
    if (s.includes(DAY_NAMES[i]) || s.includes(DAY_NAMES[i].slice(0, 3))) return i;
  }
  const iso = normalizeDateISO(s);
  if (iso) {
    const d = new Date(`${iso}T00:00:00`);
    if (!Number.isNaN(d.getTime())) return d.getDay();
  }
  return null;
};

const calcMinutesDiff = (startHHMM, endHHMM) => {
  if (!startHHMM || !endHHMM) return null;
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const startM = sh * 60 + sm;
  const endM = eh * 60 + em;
  const diff = endM - startM;
  if (diff > 0) return diff;
  if (sh >= 18 && eh < 6) return diff + 1440;
  return null;
};

const addMinutesToHHMM = (hhmm, mins) => {
  if (!hhmm || !Number.isFinite(mins) || mins <= 0) return null;
  const [h, m] = hhmm.split(':').map(Number);
  const total = ((h * 60 + m + Math.round(mins)) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const stripCredentialTokens = (name) =>
  lower(name)
    .replace(/\b(dr\.?|md|do|dpm|dds|facs|rn|pa|np)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeSurgeonKey = (name) => stripCredentialTokens(name).replace(/\s+/g, '');

const normalizeSurgeonTokensKey = (name) => {
  const stripped = stripCredentialTokens(name);
  return stripped ? stripped.split(' ').filter(Boolean).sort().join('|') : '';
};

const normalizeRoomKey = (room) => {
  const s = lower(room).replace(/suite|room|operating/g, '').trim();
  const digits = s.match(/\d+/);
  return digits ? `or${digits[0]}` : s.replace(/[^a-z0-9]/g, '');
};

const normalizeOrLabel = (room) => {
  const s = norm(room);
  if (!s) return null;
  const match = s.match(/^(?:or|operating\s*room|room|suite)?[\s#-]*(\d+)$/i);
  return match ? `OR ${match[1]}` : s;
};

const normalizeCptCodes = (raw) => {
  if (!raw) return [];
  let parts;
  if (Array.isArray(raw)) {
    parts = raw.flatMap((v) => String(v ?? '').split(/[,;\s/|]+/));
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return normalizeCptCodes(parsed);
      } catch {
        // Fallback to delimiter split
      }
    }
    parts = trimmed.replace(/[[\]"']/g, '').split(/[,;\s/|]+/);
  } else {
    parts = [String(raw)];
  }
  const tokens = parts
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean)
    .map((t) => {
      const fiveChar = t.match(/^[A-Z0-9]{5}$/);
      return fiveChar ? fiveChar[0] : t;
    });
  return Array.from(new Set(tokens));
};

const normalizeNameTokensKey = (name) => {
  const cleaned = lower(name)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join('|');
  return cleaned;
};

const normalizePayerKey = (name) =>
  lower(name).replace(/[^a-z0-9]/g, '');

const normalizeCarcCodes = (raw) => {
  if (!raw) return [];
  let parts;
  if (Array.isArray(raw)) {
    parts = raw.flatMap((v) => String(v ?? '').split(/[,;\s/|]+/));
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return normalizeCarcCodes(parsed);
      } catch {
        // Fallback to delimiter split
      }
    }
    parts = trimmed.replace(/[[\]"']/g, '').split(/[,;\s/|]+/);
  } else {
    parts = [String(raw)];
  }
  return Array.from(
    new Set(
      parts
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean)
    )
  );
};

const parseClearanceBoolean = (v) => {
  if (typeof v === 'boolean') return v;
  const s = lower(v);
  if (!s) return null;
  if (/^(yes|y|true|1|cleared|clear|pass|passed|done|complete|completed|ok|approved)$/.test(s) || /\b(cleared|complete|passed)\b/.test(s)) {
    return true;
  }
  if (/^(no|n|false|0|pending|missing|incomplete|needed|required|fail|failed|not\s*cleared)$/.test(s)) {
    return false;
  }
  return null;
};

const normalizeTimestampOrDateISO = (raw) => {
  const s = norm(raw);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s;
  return normalizeDateISO(s);
};

const VALID_174_CLAIM_STATUSES = new Set([
  'SCHEDULED', 'READY_TO_BILL', 'ON_HOLD', 'BILLED', 'SUBMITTED',
  'IN_ADJUDICATION', 'PARTIALLY_PAID', 'PAID', 'DENIED', 'APPEALED', 'VOIDED', 'CLOSED'
]);

const normalizeClaimStatusValue = (raw) => {
  const s = upper(raw).replace(/[\s-]+/g, '_');
  if (!s) return null;
  if (VALID_174_CLAIM_STATUSES.has(s)) return s;
  if (s === 'TRANSMITTED' || s === 'ACCEPTED_CLEARINGHOUSE' || s === 'ACCEPTED_PAYER' || s === 'SENT' || s === 'REBILLED') return 'SUBMITTED';
  if (s === 'PARTIAL' || s === 'PARTIAL_PAID') return 'PARTIALLY_PAID';
  if (s === 'VOID' || s === 'CANCELLED' || s === 'CANCELED') return 'VOIDED';
  if (s === 'HOLD' || s === 'HELD' || s === 'SCRUB_FAILED') return 'ON_HOLD';
  if (s === 'ADJUDICATING' || s === 'PENDING') return 'IN_ADJUDICATION';
  if (s === 'READY' || s === 'READY_FOR_SUBMISSION' || s === 'READY_TO_TRANSMIT' || s === 'SCRUB_PASSED') return 'READY_TO_BILL';
  if (s === 'DRAFT' || s === 'UNSCRUBBED') return 'SCHEDULED';
  if (s === 'REJECTED' || s === 'REJECTED_CLEARINGHOUSE' || s === 'REJECTED_PAYER') return 'DENIED';
  if (s === 'SETTLED' || s === 'CLOSED_BALANCED' || s === 'BALANCED') return 'CLOSED';
  return null;
};

const VALID_174_PAYMENT_STATUSES = new Set([
  'UNPAID', 'PENDING_INSURANCE', 'PENDING_PATIENT', 'PARTIAL', 'PAID', 'DENIED', 'WRITEOFF'
]);

const BILLING_TRACKER_SET = new Set([
  'INSURANCE_BILLING',
  'REMITTANCE_POSTING',
  'PATIENT_STATEMENTS',
  'BALANCE_RECONCILIATION',
  'FINANCIAL_CLEARANCE'
]);

const derivePaymentStatus = ({
  paymentStatus,
  claimStatus,
  insurancePaid,
  insurancePending,
  patientPaid,
  patientBalance,
  carcCodes,
  isProbono
} = {}) => {
  if (isProbono === true) return 'WRITEOFF';
  const explicit = upper(paymentStatus).replace(/[\s-]+/g, '_');
  if (explicit) {
    if (VALID_174_PAYMENT_STATUSES.has(explicit)) return explicit;
    if (explicit === 'PAID_IN_FULL' || explicit === 'SETTLED' || explicit === 'CLOSED') return 'PAID';
    if (explicit === 'PARTIALLY_PAID' || explicit === 'PARTIAL_PAY') return 'PARTIAL';
    if (explicit === 'REJECTED' || explicit === 'ZERO_PAY') return 'DENIED';
    if (explicit === 'WRITE_OFF' || explicit === 'PRO_BONO' || explicit === 'PROBONO' || explicit === 'BAD_DEBT') return 'WRITEOFF';
    if (explicit === 'IN_ADJUDICATION' || explicit === 'OPEN') return 'PENDING_INSURANCE';
    if (explicit === 'PATIENT_DUE' || explicit === 'SELF_PAY') return 'PENDING_PATIENT';
    if (explicit === 'PENDING') {
      return (patientBalance ?? 0) > 0 && !(insurancePending > 0)
        ? 'PENDING_PATIENT'
        : 'PENDING_INSURANCE';
    }
  }

  if (/DENIED|REJECT/i.test(claimStatus || '')) return 'DENIED';

  const hasAnyAmount = [insurancePaid, insurancePending, patientPaid, patientBalance].some((v) => v != null);
  const totalPaid = (insurancePaid ?? 0) + (patientPaid ?? 0);
  const totalPending = (insurancePending ?? 0) + (patientBalance ?? 0);

  if (Array.isArray(carcCodes) && carcCodes.length > 0 && totalPaid === 0 && totalPending <= 0) {
    return 'DENIED';
  }

  if (!hasAnyAmount) return null;
  if (totalPaid > 0 && totalPending <= 0) return 'PAID';
  if (totalPaid > 0 && totalPending > 0) return 'PARTIAL';
  if ((insurancePending ?? 0) > 0) return 'PENDING_INSURANCE';
  if ((patientBalance ?? 0) > 0) return 'PENDING_PATIENT';
  return 'UNPAID';
};

/**
 * Parses CSV / TSV text cleanly into `{ headers, rows }` without mutating quoted values.
 */
function parseDelimitedText(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const first = lines[0];
  const sep = first.includes('\t') ? '\t' : ',';
  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const obj = {};
    headers.forEach((h, i) => {
      obj[h || `col_${i}`] = vals[i] ?? '';
    });
    return obj;
  });
  return { headers, rows };
}

/**
 * Parses HTML string (e.g., saved SIS Complete page or clipboard HTML) into raw tables.
 */
function parseHtmlTablesFromString(htmlText) {
  const tables = [];
  if (typeof DOMParser === 'undefined') return tables;
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  doc.querySelectorAll('table').forEach((table) => {
    const headerCells = Array.from(table.querySelectorAll('thead th, tr:first-child th, tr:first-child td'));
    const headers = headerCells.map((el) => norm(el.textContent));
    const bodyRows = Array.from(table.querySelectorAll('tbody tr, tr')).slice(
      table.querySelector('thead') ? 0 : 1
    );
    const rows = bodyRows
      .map((tr) => {
        const cells = Array.from(tr.querySelectorAll('td, th')).map((td) => norm(td.textContent));
        if (cells.length === 0 || cells.every((c) => !c)) return null;
        const rowObj = {};
        cells.forEach((val, idx) => {
          rowObj[headers[idx] || `col_${idx}`] = val;
        });
        return rowObj;
      })
      .filter(Boolean);
    if (rows.length > 0) tables.push({ headers, rows });
  });
  return tables;
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function getFieldEntry(row, aliases, excludeSubstrings = []) {
  const entries = Object.entries(row || {}).filter(([k]) => {
    const kl = lower(k);
    return !excludeSubstrings.some((ex) => kl.includes(ex));
  });

  // Pass 1: exact normalized key match
  for (const alias of aliases) {
    const found = entries.find(([k]) => lower(k).replace(/[_-]+/g, ' ') === alias);
    if (found && norm(found[1])) return { key: found[0], value: norm(found[1]) };
  }

  // Pass 2: word-boundary or long-substring match (avoids 'prior' matching 'or')
  for (const alias of aliases) {
    const boundary = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(alias)}(?:$|[^a-z0-9])`);
    const found = entries.find(([k]) => {
      const kl = lower(k).replace(/[_-]+/g, ' ');
      return boundary.test(kl) || (alias.length >= 4 && kl.includes(alias));
    });
    if (found && norm(found[1])) return { key: found[0], value: norm(found[1]) };
  }

  return { key: '', value: '' };
}

function getFieldValue(row, aliases, excludeSubstrings = []) {
  return getFieldEntry(row, aliases, excludeSubstrings).value;
}

function normalizeCaseRecord(raw = {}, idx = 0) {
  const startTime = normalizeTimeHHMM(raw.startTime ?? raw.start_time ?? raw.scheduledStartTime);
  const actualStartTime = normalizeTimeHHMM(raw.actualStartTime ?? raw.actual_start_time ?? raw.wheelsIn);
  const actualEndTime = normalizeTimeHHMM(raw.actualEndTime ?? raw.actual_end_time ?? raw.wheelsOut);
  const endTime = normalizeTimeHHMM(raw.endTime ?? raw.end_time);
  const durationMinutes =
    parseIntMinutes(raw.durationMinutes ?? raw.duration_minutes ?? raw.scheduledDurationMinutes) ??
    calcMinutesDiff(startTime, endTime);
  const actualDurationMinutes =
    parseIntMinutes(raw.actualDurationMinutes ?? raw.actual_duration_minutes) ??
    calcMinutesDiff(actualStartTime, actualEndTime);

  return {
    id: raw.id || `sis-case-${idx + 1}`,
    caseNumber: norm(raw.caseNumber ?? raw.case_number) || '',
    date: normalizeDateISO(raw.date ?? raw.dos) || null,
    orRoom: norm(raw.orRoom ?? raw.or_room ?? raw.or) || null,
    surgeonName: norm(raw.surgeonName ?? raw.doctor_name ?? raw.surgeon) || null,
    patientName: norm(raw.patientName ?? raw.patient_name ?? raw.patient) || null,
    mrn: norm(raw.mrn ?? raw.patientMrn) || null,
    cptCodes: normalizeCptCodes(raw.cptCodes ?? raw.cpt_codes ?? raw.cptCode ?? raw.cpt),
    procedureName: norm(raw.procedureName ?? raw.procedure_name) || null,
    specialty: norm(raw.specialty) || null,
    status: norm(raw.status) || null,
    cancellationReason: norm(
      raw.cancellationReason ?? raw.cancellation_reason ?? raw.cancellation_reason_text ?? raw.cancellation
    ) || null,
    startTime: startTime || null,
    endTime: endTime || null,
    actualStartTime: actualStartTime || null,
    actualEndTime: actualEndTime || null,
    durationMinutes: durationMinutes ?? null,
    actualDurationMinutes: actualDurationMinutes ?? null,
    turnoverMinutes: parseIntMinutes(raw.turnoverMinutes ?? raw.turnover_time),
    expectedReimbursement: parseCurrencyNumber(raw.expectedReimbursement ?? raw.expected_reimbursement),
    writeOff: parseCurrencyNumber(raw.writeOff ?? raw.write_off),
    isProbono: parseOptionalBoolean(raw.isProbono ?? raw.is_probono),
    suppliesCost: parseCurrencyNumber(raw.suppliesCost ?? raw.supplies_cost),
    implantsCost: parseCurrencyNumber(raw.implantsCost ?? raw.implants_cost),
    medicationsCost: parseCurrencyNumber(raw.medicationsCost ?? raw.medications_cost),
    trayCost: parseCurrencyNumber(raw.trayCost ?? raw.tray_cost),
    actualLaborCost: parseCurrencyNumber(raw.actualLaborCost ?? raw.actual_labor_cost),
    actualRoomCost: parseCurrencyNumber(raw.actualRoomCost ?? raw.actual_room_cost),
    payerName: norm(raw.payerName ?? raw.payer_name ?? raw.payer) || null,
    priorAuthStatus: upper(raw.priorAuthStatus ?? raw.prior_auth_status) || null,
    billedAmount: parseCurrencyNumber(raw.billedAmount ?? raw.billed_amount),
    claimStatus: normalizeClaimStatusValue(raw.claimStatus ?? raw.claim_status),
    insurancePaid: parseCurrencyNumber(raw.insurancePaid ?? raw.insurance_paid),
    insurancePending: parseCurrencyNumber(raw.insurancePending ?? raw.insurance_pending),
    patientPaid: (() => {
      const pp = parseCurrencyNumber(raw.patientPaid ?? raw.patient_paid);
      const prepay = parseCurrencyNumber(raw.patientPrepayment ?? raw.patient_prepayment ?? raw.prepayment ?? raw.depositPaid ?? raw.patientDeposit ?? raw.preOpDeposit);
      if (pp != null && prepay != null) return Math.max(pp, prepay);
      return pp != null ? pp : prepay;
    })(),
    patientBalance: parseCurrencyNumber(raw.patientBalance ?? raw.patient_balance),
    patientPrepayment: parseCurrencyNumber(raw.patientPrepayment ?? raw.patient_prepayment ?? raw.prepayment ?? raw.depositPaid ?? raw.patientDeposit ?? raw.preOpDeposit),
    prepaymentDate: normalizeDateISO(raw.prepaymentDate ?? raw.prepayment_date),
    prepaymentMethod: normalizePrepaymentMethod(raw.prepaymentMethod ?? raw.prepayment_method),
    prepaymentReference: norm(raw.prepaymentReference ?? raw.prepayment_reference) || null,
    remittanceDate: normalizeDateISO(raw.remittanceDate ?? raw.remittance_date),
    paidAt: normalizeTimestampOrDateISO(raw.paidAt ?? raw.paid_at),
    carcCodes: normalizeCarcCodes(raw.carcCodes ?? raw.carc_codes),
    statementDate: normalizeDateISO(raw.statementDate ?? raw.statement_date),
    hpCleared: raw.hpCleared !== undefined
      ? parseClearanceBoolean(raw.hpCleared)
      : (raw.hp_cleared !== undefined ? parseClearanceBoolean(raw.hp_cleared) : null),
    labsCleared: raw.labsCleared !== undefined
      ? parseClearanceBoolean(raw.labsCleared)
      : (raw.labs_cleared !== undefined ? parseClearanceBoolean(raw.labs_cleared) : null),
    paymentStatus: derivePaymentStatus({
      paymentStatus: raw.paymentStatus ?? raw.payment_status,
      claimStatus: normalizeClaimStatusValue(raw.claimStatus ?? raw.claim_status),
      insurancePaid: parseCurrencyNumber(raw.insurancePaid ?? raw.insurance_paid),
      insurancePending: parseCurrencyNumber(raw.insurancePending ?? raw.insurance_pending),
      patientPaid: parseCurrencyNumber(raw.patientPaid ?? raw.patient_paid),
      patientBalance: parseCurrencyNumber(raw.patientBalance ?? raw.patient_balance),
      carcCodes: normalizeCarcCodes(raw.carcCodes ?? raw.carc_codes),
      isProbono: parseOptionalBoolean(raw.isProbono ?? raw.is_probono)
    })
  };
}

function normalizeBillingRecord(raw = {}, idx = 0) {
  const billedAmount = parseCurrencyNumber(raw.billedAmount ?? raw.billed_amount);
  const insurancePaid = parseCurrencyNumber(raw.insurancePaid ?? raw.insurance_paid);
  const insurancePending = parseCurrencyNumber(raw.insurancePending ?? raw.insurance_pending);
  const patientPrepayment = parseCurrencyNumber(raw.patientPrepayment ?? raw.patient_prepayment ?? raw.prepayment ?? raw.depositPaid ?? raw.patientDeposit ?? raw.preOpDeposit);
  const rawPatientPaid = parseCurrencyNumber(raw.patientPaid ?? raw.patient_paid);
  const patientPaid = rawPatientPaid != null && patientPrepayment != null
    ? Math.max(rawPatientPaid, patientPrepayment)
    : (rawPatientPaid != null ? rawPatientPaid : patientPrepayment);
  const patientBalance = parseCurrencyNumber(raw.patientBalance ?? raw.patient_balance);
  const claimStatus = normalizeClaimStatusValue(raw.claimStatus ?? raw.claim_status);
  const carcCodes = normalizeCarcCodes(raw.carcCodes ?? raw.carc_codes);
  const isProbono = parseOptionalBoolean(raw.isProbono ?? raw.is_probono);
  const hpCleared = raw.hpCleared !== undefined
    ? parseClearanceBoolean(raw.hpCleared)
    : (raw.hp_cleared !== undefined ? parseClearanceBoolean(raw.hp_cleared) : null);
  const labsCleared = raw.labsCleared !== undefined
    ? parseClearanceBoolean(raw.labsCleared)
    : (raw.labs_cleared !== undefined ? parseClearanceBoolean(raw.labs_cleared) : null);

  return {
    id: raw.id || `sis-bill-${idx + 1}`,
    caseNumber: norm(raw.caseNumber ?? raw.case_number) || '',
    patientName: norm(raw.patientName ?? raw.patient_name ?? raw.patient) || null,
    mrn: norm(raw.mrn ?? raw.patientMrn) || null,
    date: normalizeDateISO(raw.date ?? raw.dos) || null,
    surgeonName: norm(raw.surgeonName ?? raw.doctor_name ?? raw.surgeon) || null,
    payerName: norm(raw.payerName ?? raw.payer_name ?? raw.payer) || null,
    priorAuthStatus: upper(raw.priorAuthStatus ?? raw.prior_auth_status) || null,
    hpCleared,
    labsCleared,
    billedAmount,
    claimStatus,
    paymentStatus: derivePaymentStatus({
      paymentStatus: raw.paymentStatus ?? raw.payment_status,
      claimStatus,
      insurancePaid,
      insurancePending,
      patientPaid,
      patientBalance,
      carcCodes,
      isProbono
    }),
    insurancePaid,
    insurancePending,
    patientPaid,
    patientBalance,
    patientPrepayment,
    prepaymentDate: normalizeDateISO(raw.prepaymentDate ?? raw.prepayment_date),
    prepaymentMethod: normalizePrepaymentMethod(raw.prepaymentMethod ?? raw.prepayment_method),
    prepaymentReference: norm(raw.prepaymentReference ?? raw.prepayment_reference) || null,
    remittanceDate: normalizeDateISO(raw.remittanceDate ?? raw.remittance_date),
    paidAt: normalizeTimestampOrDateISO(raw.paidAt ?? raw.paid_at),
    carcCodes,
    statementDate: normalizeDateISO(raw.statementDate ?? raw.statement_date),
    expectedReimbursement: parseCurrencyNumber(raw.expectedReimbursement ?? raw.expected_reimbursement),
    writeOff: parseCurrencyNumber(raw.writeOff ?? raw.write_off),
    isProbono,
    suppliesCost: parseCurrencyNumber(raw.suppliesCost ?? raw.supplies_cost),
    implantsCost: parseCurrencyNumber(raw.implantsCost ?? raw.implants_cost),
    medicationsCost: parseCurrencyNumber(raw.medicationsCost ?? raw.medications_cost),
    trayCost: parseCurrencyNumber(raw.trayCost ?? raw.tray_cost),
    actualLaborCost: parseCurrencyNumber(raw.actualLaborCost ?? raw.actual_labor_cost),
    actualRoomCost: parseCurrencyNumber(raw.actualRoomCost ?? raw.actual_room_cost),
    billingScope: raw.billingScope || 'GENERAL_BILLING'
  };
}

function parseCaseTableRow(row, idx) {
  const cptRaw = getFieldValue(row, ['cpt/hcpcs', 'cpt codes', 'cpt code', 'cpt', 'hcpcs']);
  const startTime = normalizeTimeHHMM(
    getFieldValue(row, ['scheduled start', 'sched start', 'start time', 'start', 'scheduled'], ['actual', 'wheels', 'incision'])
  );
  const schedEndTime = normalizeTimeHHMM(
    getFieldValue(row, ['scheduled end', 'sched end', 'end time', 'end'], ['actual', 'wheels'])
  );
  const actualStartTime = normalizeTimeHHMM(
    getFieldValue(row, ['actual start', 'wheels in', 'in room', 'incision'])
  );
  const actualEndTime = normalizeTimeHHMM(
    getFieldValue(row, ['actual end', 'wheels out', 'out of room', 'close'])
  );
  const durEntry = getFieldEntry(row, ['scheduled duration', 'sched dur', 'duration', 'dur', 'mins', 'minutes'], ['actual']);
  const dur =
    parseIntMinutes(durEntry.value, inferDurationUnitHint(durEntry.key)) ??
    calcMinutesDiff(startTime, schedEndTime);
  const actualDurEntry = getFieldEntry(row, ['actual duration', 'actual dur', 'actual mins', 'actual minutes']);
  const actualDur =
    parseIntMinutes(actualDurEntry.value, inferDurationUnitHint(actualDurEntry.key)) ??
    calcMinutesDiff(actualStartTime, actualEndTime);

  return normalizeCaseRecord(
    {
      id: `sis-case-${idx + 1}`,
      caseNumber: getFieldValue(row, ['sis case id', 'case number', 'case id', 'case #', 'case', 'encounter', 'acct']),
      date: getFieldValue(row, ['dos', 'date of service', 'surgery date', 'date']),
      orRoom: getFieldValue(row, ['or room', 'room', 'suite', 'or'], ['prior', 'doctor', 'surgeon', 'labor', 'probono', 'turnover']),
      surgeonName: getFieldValue(row, ['surgeon', 'provider', 'doctor', 'physician']),
      patientName: getFieldValue(row, ['patient name', 'patient']),
      mrn: getFieldValue(row, ['mrn', 'medical record']),
      cptCodes: cptRaw,
      procedureName: getFieldValue(row, ['procedure name', 'procedure', 'desc', 'surgery']),
      specialty: getFieldValue(row, ['specialty', 'spec', 'service']),
      status: getFieldValue(row, ['case status', 'status'], ['auth', 'prior']),
      cancellationReason: getFieldValue(row, ['cancellation reason', 'cancel reason', 'cancellation']),
      startTime,
      endTime: schedEndTime,
      actualStartTime,
      actualEndTime,
      durationMinutes: dur,
      actualDurationMinutes: actualDur,
      turnoverMinutes: getFieldValue(row, ['turnover']),
      expectedReimbursement: getFieldValue(row, ['expected reimbursement', 'expected reimb', 'reimb', 'rev', 'allowed', 'fee']),
      writeOff: getFieldValue(row, ['write off', 'write-off', 'writeoff', 'adjustment']),
      isProbono: getFieldValue(row, ['pro bono', 'probono', 'pro-bono']),
      suppliesCost: getFieldValue(row, ['supplies cost', 'supplies', 'suppl']),
      implantsCost: getFieldValue(row, ['implants cost', 'implants', 'implant']),
      medicationsCost: getFieldValue(row, ['medications cost', 'medication', 'meds', 'drugs']),
      trayCost: getFieldValue(row, ['tray cost', 'tray']),
      actualLaborCost: getFieldValue(row, ['actual labor cost', 'labor cost', 'labor']),
      actualRoomCost: getFieldValue(row, ['actual room cost', 'room cost', 'or cost']),
      payerName: getFieldValue(row, ['payer', 'insurance', 'plan']),
      priorAuthStatus: getFieldValue(row, ['prior auth', 'pre-auth', 'auth']),
      billedAmount: getFieldValue(row, ['billed amount', 'billed amt', 'total billed', 'billed', 'gross charge']),
      claimStatus: getFieldValue(row, ['claim status', 'clm status', 'billing status', 'invoice status']),
      paymentStatus: getFieldValue(row, ['payment status', 'pmt status', 'pay status', 'remittance status']),
      insurancePaid: getFieldValue(row, ['insurance paid', 'ins paid', 'payer paid', 'plan paid'], ['patient', 'pat ']),
      insurancePending: getFieldValue(row, ['insurance pending', 'ins pending', 'payer pending', 'insurance balance', 'ins bal', 'insurance due'], ['patient', 'pat ']),
      patientPaid: getFieldValue(row, ['patient paid', 'pat paid', 'copay paid', 'patient pmt']),
      patientBalance: getFieldValue(row, ['patient balance', 'pat balance', 'patient bal', 'pat bal', 'patient due', 'patient responsibility', 'balance due']),
      patientPrepayment: getFieldValue(row, ['patient prepayment', 'prepayment', 'pre-op deposit', 'patient deposit', 'deposit paid', 'prepay amt', 'prepay']),
      prepaymentDate: getFieldValue(row, ['prepayment date', 'prepay date', 'deposit date']),
      prepaymentMethod: getFieldValue(row, ['prepayment method', 'prepay method', 'deposit method']),
      prepaymentReference: getFieldValue(row, ['prepayment ref', 'prepay ref', 'deposit ref', 'receipt #']),
      remittanceDate: getFieldValue(row, ['remittance date', 'remit date', 'era date', 'eob date']),
      paidAt: getFieldValue(row, ['paid at', 'paid date', 'payment date']),
      carcCodes: getFieldValue(row, ['carc codes', 'carc code', 'carc', 'rarc']),
      statementDate: getFieldValue(row, ['statement date', 'stmt date', 'invoice date']),
      hpCleared: getFieldValue(row, ['h&p cleared', 'h&p', 'hp cleared', 'hp']),
      labsCleared: getFieldValue(row, ['labs cleared', 'lab cleared', 'labs', 'lab', 'ekg'])
    },
    idx
  );
}

function detectBillingTableSubScope(hStr, fallbackTracker = null) {
  if (/(remit|era\b|835|eob|carc|rarc|check\s*(#|no|num|number|date)|eft|payment\s*post|paid\s*(at|date)|contractual\s*adj)/.test(hStr)) {
    return 'REMITTANCE_POSTING';
  }
  if (/(statement\s*(date|id|#|no|num|number|status|sent)|guarantor|dunning)/.test(hStr)) {
    return 'PATIENT_STATEMENTS';
  }
  if (
    /(reconcil|ins(urance)?\s*balance|patient\s*balance|open\s*balance|remaining\s*bal|variance|unreconciled)/.test(hStr)
    || (/\bbalance\b/.test(hStr) && /\b(paid|pending|write[\s-]?off|billed)\b/.test(hStr))
  ) {
    return 'BALANCE_RECONCILIATION';
  }
  if (/(prior\s*auth|pre[-\s]?auth|pre[-\s]?cert|clearance|h&p|labs?\s*clear|ekg|eligibility)/.test(hStr)) {
    return 'FINANCIAL_CLEARANCE';
  }
  if (/(billed|claim\s*status|claim\s*(#|id|no|number)|insurance\s*(paid|pending|billed)|submission\s*date)/.test(hStr)) {
    return 'INSURANCE_BILLING';
  }
  if (
    fallbackTracker &&
    ['INSURANCE_BILLING', 'REMITTANCE_POSTING', 'PATIENT_STATEMENTS', 'BALANCE_RECONCILIATION', 'FINANCIAL_CLEARANCE'].includes(fallbackTracker)
  ) {
    return fallbackTracker;
  }
  return 'GENERAL_BILLING';
}

function classifyTableIntoDatasets(headers = [], rows = [], options = {}) {
  const hStr = headers.map(lower).join(' | ');
  const trackerUpper = upper(typeof options === 'string' ? options : options?.detectedTracker);
  const out = {
    blocks: [],
    cases: [],
    preferenceCards: [],
    billingAndClearance: []
  };

  const hasBillingTracker = BILLING_TRACKER_SET.has(trackerUpper);
  const isPrefCard = !hasBillingTracker
    && /(sku|implant|preference|bom|item|supply|staging|open\/hold|tray|qty|quantity)/.test(hStr)
    && !/case\s*(id|#|number)|wheels|dos\b|actual/.test(hStr);
  const isCaseSchedule = /(or\s*room|operating\s*room|wheels|duration|sched(uled)?\s*(start|end)|actual\s*(start|end)|turnover)/.test(hStr);
  const hasBillingPrimary = /(claim\s*(#|id|no|num|number|status)|billed|allowed|reimb|carc|rarc|prior\s*auth|pre[-\s]?auth|clearance|h&p|labs|consent|copay|coinsurance|deductible|remit|statement|payment\s*status|insurance\s*(paid|pending|billed|bal)|patient\s*(paid|bal|balance|resp|due)|paid\s*amount|amount\s*paid|balance\s*due|reconcil|check\s*(#|no|num|number|date)|\beft\b|payer)/.test(hStr);
  const hasBillingSecondary = /(charge|amount|amt|billed|auth|clear|h&p|claim|paid|pending|balance|bal|statement|remit|carc|rarc|write[-\s]?off|adj|copay|deductible|coinsurance|check|eft|cost|reimb|allowed|payer)/.test(hStr);
  const billingPriorityOverride = Boolean(options.preferBilling) && !isPrefCard && !isCaseSchedule && (hasBillingPrimary || hasBillingSecondary);
  const isAscReportLedger = !hasBillingTracker && /sis case id/.test(hStr) && /cpt\/hcpcs/.test(hStr) && /invoice status/.test(hStr);
  const isBilling = hasBillingTracker || (!isPrefCard && !isCaseSchedule && !isAscReportLedger && ((hasBillingPrimary && hasBillingSecondary) || billingPriorityOverride));
  const isBlock = !isPrefCard && !isBilling && (
    trackerUpper === 'BLOCK_SCHEDULE'
    || /(block|release|recurrence|allocated|owner|day of week|template)/.test(hStr)
    || (/(room|or|suite)/.test(hStr) && /(start|time)/.test(hStr) && /(end|until|release)/.test(hStr) && !/(patient|mrn|cpt|case)/.test(hStr))
  );
  const billingScope = isBilling ? detectBillingTableSubScope(hStr, trackerUpper || options.detectedTracker) : 'GENERAL_BILLING';

  rows.forEach((row, idx) => {
    if (isPrefCard) {
      out.preferenceCards.push({
        id: `sis-pref-${idx + 1}`,
        surgeonName: getFieldValue(row, ['surgeon', 'provider', 'doctor', 'physician']) || 'Unassigned Surgeon',
        procedureName: getFieldValue(row, ['procedure', 'card', 'title']),
        cptCode: normalizeCptCodes(getFieldValue(row, ['cpt', 'code']))[0] || '',
        itemName: getFieldValue(row, ['item', 'supply', 'implant', 'description', 'product']),
        category: getFieldValue(row, ['category', 'type']) || 'STERILE_DISPOSABLE',
        sku: getFieldValue(row, ['sku', 'catalog', 'udi']),
        quantity: parseIntMinutes(getFieldValue(row, ['qty', 'quantity'])) || 1,
        unitCost: parseCurrencyNumber(getFieldValue(row, ['cost', 'price', 'unit'])) || 0,
        stagingBehavior: lower(getFieldValue(row, ['staging', 'hold', 'open'])).includes('hold') ? 'HOLD' : 'OPEN'
      });
      return;
    }

    if (isBilling) {
      const authRaw = getFieldValue(row, ['prior auth', 'pre-auth', 'auth status', 'auth']);
      const hpRaw = getFieldValue(row, ['h&p cleared', 'h&p', 'hp cleared', 'hp', 'h & p', 'pre-op clearance']);
      const labsRaw = getFieldValue(row, ['labs cleared', 'lab cleared', 'labs', 'lab', 'ekg']);
      const patPaidRaw = getFieldValue(row, ['patient paid', 'pat paid', 'copay paid', 'patient pmt', 'pat pmt', 'self pay paid']);
      let patBalanceRaw = getFieldValue(row, ['patient balance', 'pat balance', 'patient bal', 'pat bal', 'patient due', 'patient responsibility', 'patient resp', 'pat resp', 'balance due', 'statement balance', 'copay due']);
      if (!patBalanceRaw) {
        const ded = parseCurrencyNumber(getFieldValue(row, ['deductible']));
        const coins = parseCurrencyNumber(getFieldValue(row, ['coinsurance', 'co-insurance']));
        const copay = parseCurrencyNumber(getFieldValue(row, ['copay', 'co-pay']));
        if (ded != null || coins != null || copay != null) {
          const patPaidNum = parseCurrencyNumber(patPaidRaw) ?? 0;
          patBalanceRaw = Math.max(0, (ded ?? 0) + (coins ?? 0) + (copay ?? 0) - patPaidNum);
        }
      }
      out.billingAndClearance.push(
        normalizeBillingRecord(
          {
            id: `sis-bill-${idx + 1}`,
            caseNumber: getFieldValue(row, ['sis case id', 'case number', 'case id', 'case #', 'case', 'encounter', 'acct']),
            patientName: getFieldValue(row, ['patient name', 'patient']),
            mrn: getFieldValue(row, ['mrn', 'medical record']),
            date: getFieldValue(row, ['dos', 'date of service', 'surgery date', 'date'], ['remit', 'era', 'eob', 'check', 'eft', 'paid', 'payment', 'statement', 'stmt', 'deposit', 'bill', 'post', 'adjudicat']),
            surgeonName: getFieldValue(row, ['surgeon', 'provider', 'doctor', 'physician']),
            payerName: getFieldValue(row, ['payer', 'insurance', 'plan'], ['paid', 'pending', 'balance', 'resp']),
            priorAuthStatus: authRaw || null,
            hpCleared: hpRaw,
            labsCleared: labsRaw,
            billedAmount: getFieldValue(row, ['billed amount', 'billed amt', 'total billed', 'billed', 'gross charge', 'charge amount', 'charge'], ['date', 'status']),
            claimStatus: getFieldValue(row, ['claim status', 'clm status', 'billing status', 'submission status', 'rcm status', 'invoice status']),
            paymentStatus: getFieldValue(row, ['payment status', 'pmt status', 'pay status', 'remittance status', 'settlement status']),
            insurancePaid: getFieldValue(row, ['insurance paid', 'ins paid', 'payer paid', 'plan paid', 'primary paid', 'era paid', 'remit paid', 'paid amount', 'amount paid', 'ins pmt'], ['patient', 'pat ']),
            insurancePending: getFieldValue(row, ['insurance pending', 'ins pending', 'payer pending', 'insurance balance', 'ins bal', 'pending ins', 'pending payer', 'insurance due'], ['patient', 'pat ']),
            patientPaid: patPaidRaw,
            patientBalance: patBalanceRaw,
            remittanceDate: getFieldValue(row, ['remittance date', 'remit date', 'era date', 'eob date', 'check date', 'adjudication date']),
            paidAt: getFieldValue(row, ['paid at', 'paid date', 'payment date', 'posted date', 'deposit date']),
            carcCodes: getFieldValue(row, ['carc codes', 'carc code', 'carc', 'rarc', 'denial code', 'reason code', 'adj code']),
            statementDate: getFieldValue(row, ['statement date', 'stmt date', 'last statement', 'bill date', 'invoice date']),
            expectedReimbursement: getFieldValue(row, ['expected reimbursement', 'expected reimb', 'expected', 'allowed amount', 'allowed', 'reimb'], ['patient', 'insurance paid', 'ins paid']),
            writeOff: getFieldValue(row, ['write off', 'write-off', 'writeoff', 'contractual adj', 'adjustment']),
            isProbono: getFieldValue(row, ['pro bono', 'probono']),
            suppliesCost: getFieldValue(row, ['suppl']),
            implantsCost: getFieldValue(row, ['implant']),
            medicationsCost: getFieldValue(row, ['medication', 'meds']),
            trayCost: getFieldValue(row, ['tray']),
            actualLaborCost: getFieldValue(row, ['labor']),
            actualRoomCost: getFieldValue(row, ['room cost', 'or cost']),
            billingScope
          },
          idx
        )
      );
      return;
    }

    if (isBlock) {
      const timeEntry = getFieldEntry(row, ['time', 'window', 'hours', 'block time']);
      const timeRange = timeEntry.value;
      let start = normalizeTimeHHMM(getFieldValue(row, ['start', 'from', 'begin']));
      let end = normalizeTimeHHMM(getFieldValue(row, ['end', 'to', 'stop', 'until']));
      if ((!start || !end) && timeRange.includes('-')) {
        const [rawS, rawE] = timeRange.split('-');
        start = start || normalizeTimeHHMM(rawS);
        end = end || normalizeTimeHHMM(rawE);
      } else if ((!start || !end) && timeRange && !timeRange.includes(':')) {
        const blockMins = parseDurationToMinutes(timeRange, inferDurationUnitHint(timeEntry.key) || 'hours');
        if (blockMins && blockMins > 0 && blockMins <= 720) {
          start = start || '07:30';
          end = end || addMinutesToHHMM(start, blockMins);
        }
      }
      const dateStr = normalizeDateISO(getFieldValue(row, ['date', 'dos']));
      const rawDay = getFieldValue(row, ['day', 'weekday']) || dateStr;
      out.blocks.push({
        id: `sis-blk-${idx + 1}`,
        roomName: getFieldValue(row, ['room', 'or', 'suite'], ['prior', 'doctor']) || 'OR 1',
        ownerName: getFieldValue(row, ['owner', 'surgeon', 'provider', 'doctor', 'group']) || 'Unassigned',
        date: dateStr,
        dayOfWeek: parseDayOfWeekIndex(rawDay),
        startTime: start || '07:30',
        endTime: end || '15:30',
        recurrence: upper(getFieldValue(row, ['recurrence', 'pattern', 'freq']) || (dateStr ? 'ONE_TIME' : 'WEEKLY')),
        specialty: getFieldValue(row, ['spec', 'service']) || 'GENERAL',
        autoReleaseLeadDays: parseIntMinutes(getFieldValue(row, ['release', 'lead'])) ?? 5
      });
      return;
    }

    out.cases.push(parseCaseTableRow(row, idx));
  });

  return out;
}

function resolveRequestedScopes(requestedScopes) {
  if (!requestedScopes || typeof requestedScopes !== 'object') {
    return {
      isFiltered: false,
      blocks: true,
      cases: true,
      preferenceCards: true,
      billingAndClearance: true,
      hasSubScopes: false,
      billingSubScopes: null
    };
  }

  const subScopeKeys = [
    ['INSURANCE_BILLING', 'insuranceBilling'],
    ['REMITTANCE_POSTING', 'remittancePosting'],
    ['PATIENT_STATEMENTS', 'patientStatements'],
    ['BALANCE_RECONCILIATION', 'balanceReconciliation'],
    ['FINANCIAL_CLEARANCE', 'financialClearance']
  ];
  const anySubScopeTrue = subScopeKeys.some(([, k]) => requestedScopes[k] === true);
  const anySubScopeFalse = subScopeKeys.some(([, k]) => requestedScopes[k] === false);

  const billingEnabled = requestedScopes.billingAndClearance === false
    ? anySubScopeTrue
    : true;

  const billingSubScopes = {};
  subScopeKeys.forEach(([scopeName, key]) => {
    billingSubScopes[scopeName] = requestedScopes[key] !== false;
  });

  return {
    isFiltered: true,
    blocks: requestedScopes.blocks !== false,
    cases: requestedScopes.cases !== false,
    preferenceCards: requestedScopes.preferenceCards !== false,
    billingAndClearance: billingEnabled,
    hasSubScopes: anySubScopeFalse,
    billingSubScopes,
    raw: requestedScopes
  };
}

const V65_TRACKER_SOURCE_MAP = {
  financial_clearance: 'FINANCIAL_CLEARANCE',
  insurance_billing: 'INSURANCE_BILLING',
  patient_statements: 'PATIENT_STATEMENTS',
  reconciliation: 'BALANCE_RECONCILIATION',
  rcm: 'BALANCE_RECONCILIATION',
  remittance: 'REMITTANCE_POSTING',
  coding_queue: 'INSURANCE_BILLING',
  charge_queue: 'INSURANCE_BILLING'
};

function hexToUint8Array(hexStr) {
  const clean = String(hexStr || '').trim().replace(/\s+/g, '');
  if (!clean || clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) {
    throw new Error('Invalid hex encoding in encrypted ASCANALYST payload.');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
}

/**
 * Decrypts an `ASCANALYST_ENCRYPTED_V1` payload exported by
 * `ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix` (`core.js#seal`).
 * Passphrase stays strictly in memory and is never persisted or logged.
 */
export async function decryptAscAnalystEncryptedPayload(envelope, passphrase) {
  if (!envelope || envelope.format !== 'ASCANALYST_ENCRYPTED_V1') {
    throw new Error('Payload is not an ASCANALYST_ENCRYPTED_V1 archive.');
  }
  if (typeof passphrase !== 'string' || passphrase.length < 16) {
    throw new Error('Passphrase must be at least 16 characters.');
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto AES-GCM decryption is unavailable in this environment.');
  }
  const salt = hexToUint8Array(envelope.salt);
  const iv = hexToUint8Array(envelope.iv);
  const ciphertext = hexToUint8Array(envelope.ciphertext);
  const material = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: Number(envelope.iterations) || 600000,
      hash: 'SHA-256'
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  const plainText = new TextDecoder().decode(plainBuf);
  return JSON.parse(plainText);
}

function splitUnifiedTitle(title) {
  const parts = String(title || '').split(/\s*\|\s*/).map((v) => v.trim()).filter(Boolean);
  return {
    patient: parts[0] || '',
    procedure: parts.length >= 3 ? parts.slice(1, -1).join(' | ') : parts[1] || '',
    surgeon: parts.length >= 3 ? parts[parts.length - 1] : ''
  };
}

function mapV65UnifiedRecordIntoDatasets(parsedObj, out, scopeConfig) {
  const records = Array.isArray(parsedObj?.records) ? parsedObj.records : [];
  if (records.length === 0) return null;

  const detectedTrackers = new Set();
  const DEVICE_CPTS = new Set(['C1789', 'C1889', 'C1762', 'C1713', 'L8600']);

  records.forEach((rec, recIdx) => {
    if (!rec || typeof rec !== 'object') return;

    // 1. v6.5 Smart Sync Tracker Batch (`6.0-batch` / `5.1-batch` / `6.0-staging`)
    if (rec.source && Array.isArray(rec.rows)) {
      const sourceKey = lower(rec.source).replace(/\s+/g, '_');
      const mappedTracker = V65_TRACKER_SOURCE_MAP[sourceKey] || upper(rec.source);
      if (mappedTracker) detectedTrackers.add(mappedTracker);

      const normalizedRows = rec.rows.map((r) => {
        const vals = (r && typeof r === 'object' && r.values && typeof r.values === 'object') ? { ...r.values } : { ...(r || {}) };
        const minor = (r && typeof r === 'object' && r.amounts_minor && typeof r.amounts_minor === 'object') ? r.amounts_minor : {};
        Object.entries(minor).forEach(([k, cents]) => {
          if (cents != null && Number.isFinite(Number(cents)) && (vals[k] == null || vals[k] === '')) {
            vals[k] = Number((Number(cents) / 100).toFixed(2));
          }
        });
        if (vals.balance != null && vals.insurance_pending == null && vals.patient_balance == null) {
          const resp = lower(vals.responsible_party || '');
          if (resp.includes('patient') || resp.includes('self')) vals.patient_balance = vals.balance;
          else vals.insurance_pending = vals.balance;
        }
        if (vals.total_balance != null && vals.patient_balance == null) vals.patient_balance = vals.total_balance;
        if (vals.check_date && !vals.remittance_date) vals.remittance_date = vals.check_date;
        if (vals.check_amount != null && vals.insurance_paid == null) vals.insurance_paid = vals.check_amount;
        if (vals.billable_charges != null && vals.billed_amount == null) vals.billed_amount = vals.billable_charges;
        if (vals.last_payment_date && !vals.paid_at) vals.paid_at = vals.last_payment_date;
        if (vals.billed_statements && !vals.statement_date && /\d{2,4}[-/]\d{1,2}/.test(String(vals.billed_statements))) {
          vals.statement_date = vals.billed_statements;
        }
        return vals;
      });

      const headerSet = new Set();
      normalizedRows.forEach((row) => Object.keys(row).forEach((k) => headerSet.add(k)));
      const headers = Array.from(headerSet);
      if (headers.length > 0 && normalizedRows.length > 0) {
        const cls = classifyTableIntoDatasets(headers, normalizedRows, {
          detectedTracker: mappedTracker,
          preferBilling: BILLING_TRACKER_SET.has(mappedTracker)
        });
        out.blocks.push(...cls.blocks);
        out.cases.push(...cls.cases);
        out.preferenceCards.push(...cls.preferenceCards);
        out.billingAndClearance.push(...cls.billingAndClearance);
      }
      return;
    }

    // 2. v6.5 Case & Patient Ledger JSON (`batch.js` records with `invoice` & `caseDetails`)
    if (rec.scheduleDate || rec.dayISO || rec.caseId || rec.sourceCaseId || rec.invoice || rec.caseDetails) {
      const inv = rec.invoice || null;
      const details = rec.caseDetails || {};
      const titleParts = splitUnifiedTitle(rec.title || rec.caseTitle);
      const txList = Array.isArray(inv?.transactions) ? inv.transactions : [];
      const cptSet = new Set();
      let txChargesSum = 0;
      let txPaidSum = 0;
      txList.forEach((tx) => {
        const rawText = [tx.cptCode, tx.cpt_code, tx.description].filter(Boolean).join(' ');
        const matches = rawText.match(/\b(?:[0-9]{5}|[0-9]{4}[A-Z]|[A-Z][0-9]{4})\b/g);
        if (matches) {
          matches.forEach((c) => {
            const up = upper(c);
            if (!DEVICE_CPTS.has(up)) cptSet.add(up);
          });
        }
        const chargeAmt = parseCurrencyNumber(tx.charge ?? tx.amount ?? tx.billed ?? tx.fee);
        const paidAmt = parseCurrencyNumber(tx.payment ?? tx.paid);
        if (chargeAmt != null && chargeAmt > 0) txChargesSum += chargeAmt;
        if (paidAmt != null && paidAmt > 0) txPaidSum += paidAmt;
      });

      const totals = inv?.totals || {};
      const insDue = parseCurrencyNumber(totals.insuranceDue ?? rec.insuranceDue);
      const patDue = parseCurrencyNumber(totals.patientDue ?? rec.patientDue);
      const totalBal = parseCurrencyNumber(totals.totalBalance ?? rec.totalBalance);
      const invStatus = upper(rec.invoiceStatus || rec.status);
      const mappedClaimStatus = invStatus === 'EXTRACTED' || invStatus === 'GENERATED'
        ? 'SUBMITTED'
        : (invStatus === 'NOT_GENERATED' || invStatus === 'INVOICE_PENDING' ? 'READY_TO_BILL' : normalizeClaimStatusValue(rec.claimStatus));

      out.cases.push(
        normalizeCaseRecord(
          {
            id: `v65-case-${recIdx + 1}`,
            caseNumber: rec.caseId || rec.sourceCaseId || '',
            date: rec.scheduleDate || rec.dayISO || '',
            orRoom: details.orRoom || rec.orRoom || rec.room || '',
            startTime: details.startTime || rec.startTime || null,
            durationMinutes: details.durationMinutes ?? rec.durationMinutes ?? details.durationRaw ?? null,
            patientName: inv?.patientName || details.patientName || rec.patientName || titleParts.patient,
            mrn: rec.mrn || inv?.mrn || '',
            procedureName: details.procedure || rec.procedure || rec.procedureSummary || titleParts.procedure,
            surgeonName: details.physician || rec.surgeon || rec.surgeonName || titleParts.surgeon,
            cptCodes: Array.from(cptSet),
            status: rec.status === 'COMPLETE' ? 'Completed' : (rec.status || 'Scheduled'),
            billedAmount: txChargesSum > 0 ? Number(txChargesSum.toFixed(2)) : null,
            claimStatus: mappedClaimStatus,
            insurancePaid: txPaidSum > 0 ? Number(txPaidSum.toFixed(2)) : null,
            insurancePending: insDue ?? (patDue == null && totalBal != null ? totalBal : null),
            patientBalance: patDue,
            statementDate: normalizeDateISO(inv?.invoiceDate || rec.invoiceDate),
            payerName: details.primaryInsurance || details.insurance || details.payer || ''
          },
          recIdx
        )
      );
    }
  });

  if (detectedTrackers.size === 1) {
    out.detectedTracker = Array.from(detectedTrackers)[0];
  } else if (detectedTrackers.size > 1 && scopeConfig?.isFiltered === false) {
    out.detectedTracker = Array.from(detectedTrackers).join(', ');
  }
  return out;
}

/**
 * Normalizes any payload coming from the Companion Chrome Extension or clipboard/HTML/CSV paste.
 */
export function parseSisCompleteRawPayload(input) {
  const base = {
    sourceUrl: 'sis-clipboard-or-upload',
    capturedAt: new Date().toISOString(),
    blocks: [],
    cases: [],
    preferenceCards: [],
    billingAndClearance: []
  };

  if (!input) return base;

  let parsedObj = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return base;

    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsedObj = JSON.parse(trimmed);
      } catch {
        parsedObj = null;
      }
    } else if (/<table[\s>]/i.test(trimmed)) {
      const htmlTables = parseHtmlTablesFromString(trimmed);
      htmlTables.forEach((tbl) => {
        const cls = classifyTableIntoDatasets(tbl.headers, tbl.rows);
        base.blocks.push(...cls.blocks);
        base.cases.push(...cls.cases);
        base.preferenceCards.push(...cls.preferenceCards);
        base.billingAndClearance.push(...cls.billingAndClearance);
      });
      return base;
    } else {
      const delimited = parseDelimitedText(trimmed);
      if (delimited) {
        const cls = classifyTableIntoDatasets(delimited.headers, delimited.rows);
        return { ...base, ...cls };
      }
      return base;
    }
  }

  if (Array.isArray(parsedObj)) {
    const headers = parsedObj.length > 0 ? Object.keys(parsedObj[0]) : [];
    return { ...base, ...classifyTableIntoDatasets(headers, parsedObj) };
  }

  if (parsedObj && typeof parsedObj === 'object') {
    if (parsedObj.format === 'ASCANALYST_ENCRYPTED_V1' && parsedObj.ciphertext) {
      return {
        ...base,
        sourceUrl: 'ascanalyst-v6.5-encrypted-export',
        isEncryptedV1: true,
        encryptedEnvelope: parsedObj
      };
    }

    const scopeConfig = resolveRequestedScopes(parsedObj.requestedScopes);
    base.sourceUrl = parsedObj.sourceUrl || (parsedObj.schema_version ? `ascanalyst-${parsedObj.schema_version}` : base.sourceUrl);
    base.capturedAt = parsedObj.capturedAt || parsedObj.created_at || base.capturedAt;
    if (Array.isArray(parsedObj.blocks)) base.blocks.push(...parsedObj.blocks);
    if (Array.isArray(parsedObj.cases)) {
      base.cases.push(...parsedObj.cases.map((c, idx) => normalizeCaseRecord(c, idx)));
    }
    if (Array.isArray(parsedObj.preferenceCards)) base.preferenceCards.push(...parsedObj.preferenceCards);
    if (Array.isArray(parsedObj.billingAndClearance)) {
      base.billingAndClearance.push(
        ...parsedObj.billingAndClearance.map((b, idx) => normalizeBillingRecord(b, idx))
      );
    }
    if (Array.isArray(parsedObj.records)) {
      mapV65UnifiedRecordIntoDatasets(parsedObj, base, scopeConfig);
    }
    if (Array.isArray(parsedObj.tables)) {
      parsedObj.tables.forEach((tbl) => {
        const cls = classifyTableIntoDatasets(tbl.headers || [], tbl.rows || [], {
          detectedTracker: tbl.detectedTracker || parsedObj.detectedTracker || null,
          preferBilling: scopeConfig.isFiltered && scopeConfig.billingAndClearance && !scopeConfig.cases
        });
        base.blocks.push(...cls.blocks);
        base.cases.push(...cls.cases);
        base.preferenceCards.push(...cls.preferenceCards);
        base.billingAndClearance.push(...cls.billingAndClearance);
      });
    }

    if (scopeConfig.isFiltered) {
      if (!scopeConfig.blocks) base.blocks = [];
      if (!scopeConfig.cases) base.cases = [];
      if (!scopeConfig.preferenceCards) base.preferenceCards = [];
      if (!scopeConfig.billingAndClearance) {
        base.billingAndClearance = [];
      } else if (scopeConfig.hasSubScopes) {
        base.billingAndClearance = base.billingAndClearance.filter((b) => {
          const sub = b.billingScope || 'GENERAL_BILLING';
          if (sub === 'GENERAL_BILLING') return true;
          return scopeConfig.billingSubScopes[sub] !== false;
        });
      }
      base.requestedScopes = scopeConfig.raw;
    }
  }

  return base;
}

function buildResolvers({ operatingRooms = [], surgeons = [], patients = [], payers = [] }) {
  const findRoom = (rawRoom) => {
    const key = normalizeRoomKey(rawRoom);
    if (!key) return null;
    return operatingRooms.find((r) => {
      const rk = normalizeRoomKey(r.room_name || r.room_number || r.name);
      return rk && rk === key;
    }) || null;
  };

  const findSurgeon = (rawName) => {
    const key = normalizeSurgeonKey(rawName);
    const tokKey = normalizeSurgeonTokensKey(rawName);
    if (!key && !tokKey) return null;

    const candidates = surgeons.map((s) => {
      const first = s.firstname || s.first_name || '';
      const last = s.lastname || s.last_name || '';
      const fl = normalizeSurgeonKey(`${first} ${last}`);
      const lf = normalizeSurgeonKey(`${last} ${first}`);
      const nm = normalizeSurgeonKey(s.name || '');
      const tk = normalizeSurgeonTokensKey(s.name || `${first} ${last}`);
      return { s, keys: [fl, lf, nm].filter(Boolean), tk };
    });

    const exact = candidates.find(
      ({ keys, tk }) => (tokKey && tk === tokKey) || keys.some((k) => k === key)
    );
    if (exact) return exact.s;

    if (key.length < 4) return null;
    return candidates.find(({ keys }) =>
      keys.some((k) => k.length >= 4 && (k.includes(key) || key.includes(k)))
    )?.s || null;
  };

  const findPatient = ({ mrn, patientName }) => {
    const mrnKey = lower(mrn);
    if (mrnKey) {
      const byMrn = patients.find((p) => lower(p.mrn) === mrnKey);
      if (byMrn) return byMrn;
    }
    const nameTokens = normalizeNameTokensKey(patientName);
    if (!nameTokens) return null;
    return patients.find((p) => {
      const first = p.firstname || p.first_name || '';
      const last = p.lastname || p.last_name || '';
      const pNameTokens = normalizeNameTokensKey(p.name || `${first} ${last}`);
      return pNameTokens && pNameTokens === nameTokens;
    }) || null;
  };

  const findPayer = (rawPayer) => {
    const key = normalizePayerKey(rawPayer);
    if (!key) return null;
    const exact = payers.find((p) => {
      const pk = normalizePayerKey(p.name);
      const ck = normalizePayerKey(p.payer_code);
      return (pk && pk === key) || (ck && ck === key);
    });
    if (exact) return exact;
    if (key.length < 3) return null;
    return payers.find((p) => {
      const pk = normalizePayerKey(p.name);
      return pk && (pk.includes(key) || key.includes(pk));
    }) || null;
  };

  return { findRoom, findSurgeon, findPatient, findPayer };
}

function mergeCaseWithBilling(caseObj, billingObj) {
  if (!billingObj) return { ...caseObj };
  const pickNum = (caseVal, billVal) => {
    const parsedBill = parseCurrencyNumber(billVal);
    if (caseVal != null && caseVal > 0) return caseVal;
    if (parsedBill != null && (caseVal == null || parsedBill > 0)) return parsedBill;
    return caseVal;
  };
  const pickBillingNum = (caseVal, billVal) => {
    const parsedBill = parseCurrencyNumber(billVal);
    if (parsedBill != null && (caseVal == null || parsedBill > 0 || caseVal === 0)) return parsedBill;
    return caseVal ?? parsedBill ?? null;
  };

  const mergedInsurancePaid = pickBillingNum(caseObj.insurancePaid, billingObj.insurancePaid);
  const mergedInsurancePending = pickBillingNum(caseObj.insurancePending, billingObj.insurancePending);
  const mergedPatientPaid = pickBillingNum(caseObj.patientPaid, billingObj.patientPaid);
  const mergedPatientBalance = pickBillingNum(caseObj.patientBalance, billingObj.patientBalance);
  const mergedClaimStatus = normalizeClaimStatusValue(billingObj.claimStatus) || caseObj.claimStatus || null;
  const mergedCarcCodes = Array.from(
    new Set([
      ...(Array.isArray(caseObj.carcCodes) ? caseObj.carcCodes : []),
      ...normalizeCarcCodes(billingObj.carcCodes)
    ])
  );
  const mergedProbono = caseObj.isProbono ?? parseOptionalBoolean(billingObj.isProbono);

  return {
    ...caseObj,
    patientName: caseObj.patientName || norm(billingObj.patientName) || null,
    mrn: caseObj.mrn || norm(billingObj.mrn) || null,
    payerName: caseObj.payerName || norm(billingObj.payerName) || null,
    priorAuthStatus: caseObj.priorAuthStatus || upper(billingObj.priorAuthStatus) || null,
    expectedReimbursement: pickNum(caseObj.expectedReimbursement, billingObj.expectedReimbursement),
    writeOff: pickNum(caseObj.writeOff, billingObj.writeOff),
    isProbono: mergedProbono,
    suppliesCost: pickNum(caseObj.suppliesCost, billingObj.suppliesCost),
    implantsCost: pickNum(caseObj.implantsCost, billingObj.implantsCost),
    medicationsCost: pickNum(caseObj.medicationsCost, billingObj.medicationsCost),
    trayCost: pickNum(caseObj.trayCost, billingObj.trayCost),
    actualLaborCost: pickNum(caseObj.actualLaborCost, billingObj.actualLaborCost),
    actualRoomCost: pickNum(caseObj.actualRoomCost, billingObj.actualRoomCost),
    billedAmount: pickBillingNum(caseObj.billedAmount, billingObj.billedAmount),
    claimStatus: mergedClaimStatus,
    insurancePaid: mergedInsurancePaid,
    insurancePending: mergedInsurancePending,
    patientPaid: mergedPatientPaid,
    patientBalance: mergedPatientBalance,
    remittanceDate: normalizeDateISO(billingObj.remittanceDate) || caseObj.remittanceDate || null,
    paidAt: normalizeTimestampOrDateISO(billingObj.paidAt) || caseObj.paidAt || null,
    carcCodes: mergedCarcCodes,
    statementDate: normalizeDateISO(billingObj.statementDate) || caseObj.statementDate || null,
    hpCleared: billingObj.hpCleared != null ? parseClearanceBoolean(billingObj.hpCleared) : (caseObj.hpCleared ?? null),
    labsCleared: billingObj.labsCleared != null ? parseClearanceBoolean(billingObj.labsCleared) : (caseObj.labsCleared ?? null),
    paymentStatus: derivePaymentStatus({
      paymentStatus: billingObj.paymentStatus || caseObj.paymentStatus,
      claimStatus: mergedClaimStatus,
      insurancePaid: mergedInsurancePaid,
      insurancePending: mergedInsurancePending,
      patientPaid: mergedPatientPaid,
      patientBalance: mergedPatientBalance,
      carcCodes: mergedCarcCodes,
      isProbono: mergedProbono
    })
  };
}

function reconcileCasesAndBilling(rawCases = [], rawBilling = []) {
  const normalizedCases = rawCases.map((c, idx) => normalizeCaseRecord(c, idx));
  const mergedBillingIndices = new Set();

  const dateSurgeonCaseCounts = new Map();
  normalizedCases.forEach((c) => {
    const sk = normalizeSurgeonTokensKey(c.surgeonName);
    if (c.date && sk) {
      const k = `${c.date}|${sk}`;
      dateSurgeonCaseCounts.set(k, (dateSurgeonCaseCounts.get(k) || 0) + 1);
    }
  });

  const dateSurgeonBillCounts = new Map();
  rawBilling.forEach((b) => {
    const d = normalizeDateISO(b.date);
    const sk = normalizeSurgeonTokensKey(b.surgeonName);
    if (d && sk) {
      const k = `${d}|${sk}`;
      dateSurgeonBillCounts.set(k, (dateSurgeonBillCounts.get(k) || 0) + 1);
    }
  });

  const unifiedCases = normalizedCases.map((c) => {
    const cNum = lower(c.caseNumber);
    const sk = normalizeSurgeonTokensKey(c.surgeonName);
    const dsKey = c.date && sk ? `${c.date}|${sk}` : null;

    let matchIdx = -1;
    if (cNum) {
      matchIdx = rawBilling.findIndex((b, idx) => !mergedBillingIndices.has(idx) && lower(b.caseNumber) === cNum);
    }
    if (
      matchIdx === -1 &&
      dsKey &&
      dateSurgeonCaseCounts.get(dsKey) === 1 &&
      dateSurgeonBillCounts.get(dsKey) === 1
    ) {
      matchIdx = rawBilling.findIndex(
        (b, idx) =>
          !mergedBillingIndices.has(idx) &&
          normalizeDateISO(b.date) === c.date &&
          normalizeSurgeonTokensKey(b.surgeonName) === sk
      );
    }

    if (matchIdx === -1) {
      return { rawParsed: c, mergedCase: c, billingMerged: false };
    }

    mergedBillingIndices.add(matchIdx);
    const mergedCase = mergeCaseWithBilling(c, rawBilling[matchIdx]);
    return { rawParsed: c, mergedCase, billingMerged: true };
  });

  const unmatchedBilling = rawBilling.filter((_, idx) => !mergedBillingIndices.has(idx));
  return { unifiedCases, unmatchedBilling };
}

function buildCaseDiffComparable(c, resolved) {
  const comparable = {};
  if (c.caseNumber) comparable.case_number = c.caseNumber;
  if (c.date) comparable.date = c.date;
  if (c.orRoom) comparable.or_room = resolved.room?.room_name || normalizeOrLabel(c.orRoom);
  if (resolved.room?.id != null) comparable.operating_room_id = resolved.room.id;
  if (resolved.surgeon?.id != null) comparable.surgeon_id = resolved.surgeon.id;
  if (c.surgeonName) comparable.doctor_name = c.surgeonName;
  if (resolved.patient?.id != null) comparable.patient_id = resolved.patient.id;
  if (resolved.payer?.id != null) comparable.primary_payer_id = resolved.payer.id;
  if (c.procedureName) comparable.procedure_name = c.procedureName;
  if (c.cptCodes && c.cptCodes.length > 0) comparable.cpt_codes = c.cptCodes;
  if (c.specialty) comparable.specialty = c.specialty;
  if (c.status) comparable.status = c.status;
  if (c.cancellationReason) comparable.cancellation_reason = c.cancellationReason;
  if (c.startTime) comparable.start_time = c.startTime;
  if (c.actualStartTime) comparable.actual_start_time = c.actualStartTime;
  if (c.actualEndTime) comparable.actual_end_time = c.actualEndTime;
  if (c.durationMinutes != null) comparable.duration_minutes = c.durationMinutes;
  if (c.actualDurationMinutes != null) comparable.actual_duration_minutes = c.actualDurationMinutes;
  if (c.turnoverMinutes != null) comparable.turnover_time = c.turnoverMinutes;
  if (c.expectedReimbursement != null) comparable.expected_reimbursement = c.expectedReimbursement;
  if (c.writeOff != null) comparable.write_off = c.writeOff;
  if (c.isProbono != null) comparable.is_probono = c.isProbono;
  if (c.suppliesCost != null) comparable.supplies_cost = c.suppliesCost;
  if (c.implantsCost != null) comparable.implants_cost = c.implantsCost;
  if (c.medicationsCost != null) comparable.medications_cost = c.medicationsCost;
  if (c.trayCost != null) comparable.tray_cost = c.trayCost;
  if (c.actualLaborCost != null) comparable.actual_labor_cost = c.actualLaborCost;
  if (c.actualRoomCost != null) comparable.actual_room_cost = c.actualRoomCost;
  if (c.priorAuthStatus) comparable.prior_auth_status = c.priorAuthStatus;
  if (c.billedAmount != null) comparable.billed_amount = c.billedAmount;
  if (c.claimStatus) comparable.claim_status = c.claimStatus;
  if (c.paymentStatus) comparable.payment_status = c.paymentStatus;
  if (c.insurancePaid != null) comparable.insurance_paid = c.insurancePaid;
  if (c.insurancePending != null) comparable.insurance_pending = c.insurancePending;
  if (c.patientPaid != null) comparable.patient_paid = c.patientPaid;
  if (c.patientBalance != null) comparable.patient_balance = c.patientBalance;
  if (c.patientPrepayment != null) comparable.patient_prepayment = c.patientPrepayment;
  if (c.prepaymentDate) comparable.prepayment_date = c.prepaymentDate;
  if (c.prepaymentMethod) comparable.prepayment_method = c.prepaymentMethod;
  if (c.prepaymentReference) comparable.prepayment_reference = c.prepaymentReference;
  if (c.remittanceDate) comparable.remittance_date = c.remittanceDate;
  if (c.paidAt) comparable.paid_at = c.paidAt;
  if (Array.isArray(c.carcCodes) && c.carcCodes.length > 0) comparable.carc_codes = c.carcCodes;
  if (c.statementDate) comparable.statement_date = c.statementDate;
  if (c.hpCleared != null) comparable.hp_cleared = c.hpCleared;
  if (c.labsCleared != null) comparable.labs_cleared = c.labsCleared;
  return comparable;
}

function computeCaseFieldDiffs(comparable, existing, resolved) {
  const diffs = [];
  const push = (field, oldVal, newVal) => diffs.push({ field, oldVal, newVal });

  if (comparable.case_number && lower(comparable.case_number) !== lower(existing.case_number)) {
    push('case_number', existing.case_number || '—', comparable.case_number);
  }
  if (comparable.date && comparable.date !== normalizeDateISO(existing.date)) {
    push('date', existing.date || '—', comparable.date);
  }
  if (comparable.or_room && normalizeRoomKey(comparable.or_room) !== normalizeRoomKey(existing.or_room || existing.or)) {
    push('or_room', existing.or_room || existing.or || '—', comparable.or_room);
  }
  if (comparable.operating_room_id != null && String(existing.operating_room_id || '') !== String(comparable.operating_room_id)) {
    push('operating_room_id', existing.operating_room_id || '—', comparable.operating_room_id);
  }
  if (comparable.surgeon_id != null && String(existing.surgeon_id || '') !== String(comparable.surgeon_id)) {
    push('surgeon_id', existing.surgeon_id || '—', comparable.surgeon_id);
  }
  if (comparable.doctor_name) {
    const existingDoc = existing.doctor_name || existing.doctor || '';
    const sameFk = resolved.surgeon?.id != null && String(existing.surgeon_id || '') === String(resolved.surgeon.id);
    if (!sameFk && normalizeSurgeonTokensKey(comparable.doctor_name) !== normalizeSurgeonTokensKey(existingDoc)) {
      push('doctor_name', existingDoc || '—', comparable.doctor_name);
    }
  }
  if (comparable.patient_id != null && String(existing.patient_id || '') !== String(comparable.patient_id)) {
    push('patient_id', existing.patient_id || '—', comparable.patient_id);
  }
  if (comparable.primary_payer_id != null && String(existing.primary_payer_id || '') !== String(comparable.primary_payer_id)) {
    push('primary_payer_id', existing.primary_payer_id || '—', comparable.primary_payer_id);
  }
  if (comparable.procedure_name && lower(comparable.procedure_name) !== lower(existing.procedure_name)) {
    push('procedure_name', existing.procedure_name || '—', comparable.procedure_name);
  }
  if (comparable.cpt_codes) {
    const existingCpts = normalizeCptCodes(existing.cpt_codes);
    const left = [...comparable.cpt_codes].sort().join(',');
    const right = [...existingCpts].sort().join(',');
    if (left !== right) {
      push('cpt_codes', existingCpts.join(', ') || '—', comparable.cpt_codes.join(', '));
    }
  }
  if (comparable.specialty && lower(comparable.specialty) !== lower(existing.specialty)) {
    push('specialty', existing.specialty || '—', comparable.specialty);
  }
  if (comparable.status && lower(comparable.status) !== lower(existing.status)) {
    push('status', existing.status || 'Scheduled', comparable.status);
  }
  if (comparable.cancellation_reason) {
    const existingReason = norm(existing.cancellation_reason_text ?? existing.cancellation_reason);
    if (lower(comparable.cancellation_reason) !== lower(existingReason)) {
      push('cancellation_reason', existingReason || '—', comparable.cancellation_reason);
    }
  }
  if (comparable.start_time && comparable.start_time !== normalizeTimeHHMM(existing.start_time)) {
    push('start_time', normalizeTimeHHMM(existing.start_time) || '—', comparable.start_time);
  }
  if (comparable.actual_start_time && comparable.actual_start_time !== normalizeTimeHHMM(existing.actual_start_time)) {
    push('actual_start_time', normalizeTimeHHMM(existing.actual_start_time) || '—', comparable.actual_start_time);
  }
  if (comparable.actual_end_time && comparable.actual_end_time !== normalizeTimeHHMM(existing.actual_end_time)) {
    push('actual_end_time', normalizeTimeHHMM(existing.actual_end_time) || '—', comparable.actual_end_time);
  }
  if (comparable.duration_minutes != null && Number(comparable.duration_minutes) !== Number(existing.duration_minutes)) {
    push('duration_minutes', existing.duration_minutes != null ? `${existing.duration_minutes}m` : '—', `${comparable.duration_minutes}m`);
  }
  if (
    comparable.actual_duration_minutes != null &&
    Number(comparable.actual_duration_minutes) !== Number(existing.actual_duration_minutes)
  ) {
    push(
      'actual_duration_minutes',
      existing.actual_duration_minutes != null ? `${existing.actual_duration_minutes}m` : '—',
      `${comparable.actual_duration_minutes}m`
    );
  }
  if (comparable.turnover_time != null && Number(comparable.turnover_time) !== Number(existing.turnover_time)) {
    push('turnover_time', existing.turnover_time != null ? `${existing.turnover_time}m` : '—', `${comparable.turnover_time}m`);
  }

  const currencyFields = [
    ['expected_reimbursement', existing.expected_reimbursement ?? 0],
    ['write_off', existing.write_off ?? 0],
    ['supplies_cost', existing.supplies_cost ?? existing.supplies ?? 0],
    ['implants_cost', existing.implants_cost ?? existing.implants ?? 0],
    ['medications_cost', existing.medications_cost ?? 0],
    ['tray_cost', existing.tray_cost ?? 0],
    ['actual_labor_cost', existing.actual_labor_cost ?? existing.labor ?? 0],
    ['actual_room_cost', existing.actual_room_cost ?? existing.roomCost ?? 0],
    ['billed_amount', existing.billed_amount ?? 0],
    ['insurance_paid', existing.insurance_paid ?? 0],
    ['insurance_pending', existing.insurance_pending ?? 0],
    ['patient_paid', existing.patient_paid ?? 0],
    ['patient_balance', existing.patient_balance ?? 0],
    ['patient_prepayment', existing.patient_prepayment ?? 0]
  ];
  for (const [field, existingVal] of currencyFields) {
    if (comparable[field] != null && Number(comparable[field]) !== Number(existingVal)) {
      push(field, `$${existingVal}`, `$${comparable[field]}`);
    }
  }

  if (comparable.is_probono != null && Boolean(comparable.is_probono) !== Boolean(existing.is_probono)) {
    push('is_probono', String(Boolean(existing.is_probono)), String(Boolean(comparable.is_probono)));
  }
  if (comparable.prior_auth_status && upper(comparable.prior_auth_status) !== upper(existing.prior_auth_status)) {
    push('prior_auth_status', existing.prior_auth_status || 'PENDING', comparable.prior_auth_status);
  }
  if (comparable.claim_status && upper(comparable.claim_status) !== upper(existing.claim_status)) {
    push('claim_status', existing.claim_status || '—', comparable.claim_status);
  }
  if (comparable.payment_status && upper(comparable.payment_status) !== upper(existing.payment_status)) {
    push('payment_status', existing.payment_status || '—', comparable.payment_status);
  }
  if (comparable.remittance_date && comparable.remittance_date !== normalizeDateISO(existing.remittance_date)) {
    push('remittance_date', normalizeDateISO(existing.remittance_date) || '—', comparable.remittance_date);
  }
  if (comparable.paid_at && normalizeDateISO(comparable.paid_at) !== normalizeDateISO(existing.paid_at)) {
    push('paid_at', normalizeDateISO(existing.paid_at) || '—', normalizeDateISO(comparable.paid_at));
  }
  if (comparable.statement_date && comparable.statement_date !== normalizeDateISO(existing.statement_date)) {
    push('statement_date', normalizeDateISO(existing.statement_date) || '—', comparable.statement_date);
  }
  if (comparable.prepayment_date && comparable.prepayment_date !== normalizeDateISO(existing.prepayment_date)) {
    push('prepayment_date', normalizeDateISO(existing.prepayment_date) || '—', comparable.prepayment_date);
  }
  if (comparable.prepayment_method && upper(comparable.prepayment_method) !== upper(existing.prepayment_method)) {
    push('prepayment_method', existing.prepayment_method || '—', comparable.prepayment_method);
  }
  if (comparable.prepayment_reference && lower(comparable.prepayment_reference) !== lower(existing.prepayment_reference)) {
    push('prepayment_reference', existing.prepayment_reference || '—', comparable.prepayment_reference);
  }
  if (Array.isArray(comparable.carc_codes) && comparable.carc_codes.length > 0) {
    const existingCarcs = normalizeCarcCodes(existing.carc_codes);
    const left = [...comparable.carc_codes].sort().join(',');
    const right = [...existingCarcs].sort().join(',');
    if (left !== right) {
      push('carc_codes', existingCarcs.join(', ') || '—', comparable.carc_codes.join(', '));
    }
  }
  if (comparable.hp_cleared != null && (existing.hp_cleared == null || Boolean(comparable.hp_cleared) !== Boolean(existing.hp_cleared))) {
    push('hp_cleared', existing.hp_cleared == null ? '—' : String(Boolean(existing.hp_cleared)), String(Boolean(comparable.hp_cleared)));
  }
  if (comparable.labs_cleared != null && (existing.labs_cleared == null || Boolean(comparable.labs_cleared) !== Boolean(existing.labs_cleared))) {
    push('labs_cleared', existing.labs_cleared == null ? '—' : String(Boolean(existing.labs_cleared)), String(Boolean(comparable.labs_cleared)));
  }

  return diffs;
}

function getAscCaseCompletenessGaps(existing, mergedCase = null) {
  if (!existing) return [];
  const gaps = [];
  const cpts = normalizeCptCodes(existing.cpt_codes);
  if (cpts.length === 0) gaps.push('cpt_codes');
  if (existing.duration_minutes == null && existing.actual_duration_minutes == null) gaps.push('duration_minutes');
  if (!existing.patient_id) gaps.push('patient_id');
  if (!existing.primary_payer_id) gaps.push('primary_payer_id');

  const statusLower = lower(existing.status || mergedCase?.status);
  const isCancelled = ['cancelled', 'canceled', 'void'].includes(statusLower);
  const isCompletedOrBilled = ['completed', 'billed'].includes(statusLower);

  if (isCompletedOrBilled) {
    if (!existing.actual_start_time) gaps.push('actual_start_time');
    if (!existing.actual_end_time) gaps.push('actual_end_time');
    if (existing.actual_duration_minutes == null) gaps.push('actual_duration_minutes');
  }

  if (!isCancelled) {
    const totalCost =
      Number(existing.supplies_cost ?? existing.supplies ?? 0) +
      Number(existing.implants_cost ?? existing.implants ?? 0) +
      Number(existing.medications_cost ?? 0) +
      Number(existing.tray_cost ?? 0) +
      Number(existing.actual_labor_cost ?? existing.labor ?? 0) +
      Number(existing.actual_room_cost ?? existing.roomCost ?? 0);
    if (totalCost === 0) gaps.push('costs_zero');
  }

  return gaps;
}

function computeDateWindow(unifiedCases, existingData) {
  const explicit = existingData.dateRange;
  if (explicit && (explicit.minDate || explicit.startDate) && (explicit.maxDate || explicit.endDate)) {
    return {
      minDate: normalizeDateISO(explicit.minDate || explicit.startDate),
      maxDate: normalizeDateISO(explicit.maxDate || explicit.endDate)
    };
  }
  const dates = unifiedCases
    .map((u) => u.mergedCase.date)
    .filter(Boolean)
    .sort();
  if (dates.length === 0) return { minDate: null, maxDate: null };
  return { minDate: dates[0], maxDate: dates[dates.length - 1] };
}

function buildMissingInSisItems(surgeries, matchedSurgeryIds, dateWindow, includeAllDates) {
  const useWindow = Boolean(dateWindow.minDate && dateWindow.maxDate && !includeAllDates);
  return surgeries
    .filter((s, idx) => {
      const idKey = s.id != null ? String(s.id) : `idx:${idx}`;
      if (matchedSurgeryIds.has(idKey)) return false;
      if (!useWindow) return true;
      const d = normalizeDateISO(s.date);
      return Boolean(d && d >= dateWindow.minDate && d <= dateWindow.maxDate);
    })
    .map((s, idx) => ({
      stagingId: `missing-sis:${s.id ?? idx}`,
      dataset: SIS_DATASETS.CASES,
      status: ALIGNMENT_STATUSES.MISSING_IN_SIS,
      alignmentStatus: ALIGNMENT_STATUSES.MISSING_IN_SIS,
      selected: false,
      matchedExistingId: s.id ?? null,
      raw: {
        caseNumber: s.case_number || '',
        date: normalizeDateISO(s.date),
        orRoom: s.or_room || s.or || '',
        surgeonName: s.doctor_name || s.doctor || '',
        procedureName: s.procedure_name || '',
        cptCodes: normalizeCptCodes(s.cpt_codes),
        specialty: s.specialty || '',
        status: s.status || '',
        durationMinutes: s.actual_duration_minutes ?? s.duration_minutes ?? null,
        startTime: normalizeTimeHHMM(s.start_time)
      },
      diffs: [],
      completenessGaps: getAscCaseCompletenessGaps(s, null)
    }));
}

/**
 * Compares extracted SIS rows against live ASC database records to produce an
 * interactive bidirectional staging diff without touching existing rows.
 */
export function computeSisStagingDiff(extractedPayload, existingData = {}) {
  const {
    orBlockDefinitions = [],
    orBlockSchedule = [],
    surgeries = [],
    operatingRooms = [],
    surgeons = [],
    patients = [],
    payers = [],
    includeAllDates = false
  } = existingData;

  const { findRoom, findSurgeon, findPatient, findPayer } = buildResolvers({
    operatingRooms,
    surgeons,
    patients,
    payers
  });

  // 1. Diff OR Block Schedules
  const blockRows = (extractedPayload.blocks || []).map((blk, idx) => {
    const stagingId = `blk:${blk.id || idx}`;
    const roomObj = findRoom(blk.roomName);
    const surgeonObj = findSurgeon(blk.ownerName);
    const ownerKey = normalizeSurgeonTokensKey(blk.ownerName);
    const roomKey = normalizeRoomKey(blk.roomName);

    const existingSchedule = blk.date
      ? orBlockSchedule.find(
          (s) =>
            s.date === blk.date &&
            normalizeRoomKey(s.room_name) === roomKey &&
            normalizeSurgeonTokensKey(s.provider_name) === ownerKey
        )
      : null;

    const existingDef = !blk.date && blk.dayOfWeek !== null
      ? orBlockDefinitions.find(
          (d) =>
            Number(d.day_of_week) === Number(blk.dayOfWeek) &&
            normalizeRoomKey(d.room_name || d.room_number) === roomKey &&
            normalizeSurgeonTokensKey(d.owner_name) === ownerKey
        )
      : null;

    const existing = existingSchedule || existingDef;
    const diffs = [];
    let status = 'NEW';

    if (existing) {
      const oldStart = String(existing.start_time || '').slice(0, 5);
      const oldEnd = String(existing.end_time || '').slice(0, 5);
      if (blk.startTime && oldStart && blk.startTime !== oldStart) {
        diffs.push({ field: 'start_time', oldVal: oldStart, newVal: blk.startTime });
      }
      if (blk.endTime && oldEnd && blk.endTime !== oldEnd) {
        diffs.push({ field: 'end_time', oldVal: oldEnd, newVal: blk.endTime });
      }
      status = diffs.length > 0 ? 'UPDATE' : 'UNCHANGED';
    } else if (blk.date) {
      const overlapping = orBlockSchedule.find((s) => {
        if (s.date !== blk.date || normalizeRoomKey(s.room_name) !== roomKey) return false;
        const sStart = String(s.start_time || '07:00').slice(0, 5);
        const sEnd = String(s.end_time || '15:00').slice(0, 5);
        return blk.startTime < sEnd && blk.endTime > sStart && normalizeSurgeonTokensKey(s.provider_name) !== ownerKey;
      });
      if (overlapping) {
        status = 'CONFLICT';
        diffs.push({
          field: 'room_collision',
          oldVal: `${overlapping.provider_name} (${String(overlapping.start_time).slice(0, 5)}-${String(overlapping.end_time).slice(0, 5)})`,
          newVal: `${blk.ownerName} (${blk.startTime}-${blk.endTime})`
        });
      }
    }

    return {
      stagingId,
      dataset: SIS_DATASETS.BLOCKS,
      status,
      selected: status === 'NEW' || status === 'UPDATE',
      raw: blk,
      matchedExistingId: existing?.id || null,
      existingTargetTable: blk.date ? 'or_block_schedule' : (roomObj ? 'or_block_definitions' : 'or_block_schedule'),
      resolvedRoom: roomObj,
      resolvedSurgeon: surgeonObj,
      diffs
    };
  });

  // 2. Unify cases + matching billingAndClearance, then diff bidirectionally against surgeries
  const { unifiedCases, unmatchedBilling } = reconcileCasesAndBilling(
    extractedPayload.cases || [],
    extractedPayload.billingAndClearance || []
  );

  const matchedSurgeryIds = new Set();

  const caseRows = unifiedCases.map(({ rawParsed, mergedCase, billingMerged }, idx) => {
    const c = mergedCase;
    const stagingId = `case:${c.id || idx}`;
    const cNum = lower(c.caseNumber);
    const surgeonTokKey = normalizeSurgeonTokensKey(c.surgeonName);
    const roomKey = normalizeRoomKey(c.orRoom);

    const resolvedRoom = findRoom(c.orRoom);
    const resolvedSurgeon = findSurgeon(c.surgeonName);
    const resolvedPatient = findPatient({ mrn: c.mrn, patientName: c.patientName });
    const resolvedPayer = findPayer(c.payerName);

    let matchedIndex = -1;
    if (cNum) {
      matchedIndex = surgeries.findIndex((s) => lower(s.case_number) === cNum);
    }
    if (matchedIndex === -1) {
      matchedIndex = surgeries.findIndex((s) => {
        const sDate = normalizeDateISO(s.date);
        const sSurg = normalizeSurgeonTokensKey(
          s.doctor_name || s.doctor || (s.surgeons ? `${s.surgeons.firstname || ''} ${s.surgeons.lastname || ''}` : '')
        );
        const sRoom = normalizeRoomKey(s.or_room || s.or || s.operating_rooms?.room_name);
        const sStart = normalizeTimeHHMM(s.start_time);
        const sameSurgeon =
          (resolvedSurgeon?.id != null && String(s.surgeon_id || '') === String(resolvedSurgeon.id)) ||
          (surgeonTokKey && sSurg === surgeonTokKey);
        return (
          c.date &&
          sDate === c.date &&
          sameSurgeon &&
          (!roomKey || !sRoom || sRoom === roomKey) &&
          (!c.startTime || !sStart || sStart === c.startTime)
        );
      });
    }

    const existing = matchedIndex >= 0 ? surgeries[matchedIndex] : null;
    if (existing) {
      matchedSurgeryIds.add(existing.id != null ? String(existing.id) : `idx:${matchedIndex}`);
    }

    const diffComparable = buildCaseDiffComparable(c, {
      room: resolvedRoom,
      surgeon: resolvedSurgeon,
      patient: resolvedPatient,
      payer: resolvedPayer
    });

    let status = 'NEW';
    let alignmentStatus = ALIGNMENT_STATUSES.MISSING_IN_ASC;
    let diffs = [];
    let completenessGaps = [];

    if (existing) {
      diffs = computeCaseFieldDiffs(diffComparable, existing, { surgeon: resolvedSurgeon });
      completenessGaps = getAscCaseCompletenessGaps(existing, c);

      if (diffs.length > 0) {
        status = 'UPDATE';
        alignmentStatus = ALIGNMENT_STATUSES.FIELD_MISMATCH;
      } else if (completenessGaps.length > 0) {
        status = 'UNCHANGED';
        alignmentStatus = ALIGNMENT_STATUSES.MISSING_COSTS_OR_TIMESTAMPS;
      } else {
        status = 'UNCHANGED';
        alignmentStatus = ALIGNMENT_STATUSES.ALIGNED;
      }
    }

    return {
      stagingId,
      dataset: SIS_DATASETS.CASES,
      status,
      alignmentStatus,
      selected: status === 'NEW' || status === 'UPDATE',
      raw: c,
      rawParsed,
      diffComparable,
      billingMerged,
      matchedExistingId: existing?.id ?? null,
      resolvedRoom,
      resolvedSurgeon,
      resolvedPatient,
      resolvedPayer,
      diffs,
      completenessGaps
    };
  });

  const dateWindow = computeDateWindow(unifiedCases, existingData);
  const missingInSis = buildMissingInSisItems(surgeries, matchedSurgeryIds, dateWindow, includeAllDates);

  // 3. Diff Preference Cards & Implants
  const prefRows = (extractedPayload.preferenceCards || []).map((p, idx) => ({
    stagingId: `pref:${p.id || idx}`,
    dataset: SIS_DATASETS.PREFERENCE_CARDS,
    status: 'NEW',
    selected: true,
    raw: p,
    matchedExistingId: null,
    resolvedSurgeon: findSurgeon(p.surgeonName),
    diffs: []
  }));

  // 4. Diff Standalone / Unmatched Pre-Op Clearance & Billing Charges
  const billingRows = unmatchedBilling.map((b, idx) => {
    const normalizedBill = normalizeBillingRecord(b, idx);
    const cNum = lower(normalizedBill.caseNumber);
    const bMrn = lower(normalizedBill.mrn);
    const surgeonTokKey = normalizeSurgeonTokensKey(normalizedBill.surgeonName);
    const bDate = normalizeDateISO(normalizedBill.date);
    let existing = surgeries.find((s) =>
      (cNum && lower(s.case_number) === cNum) ||
      (bMrn && bDate && lower(s.patients?.mrn || s.patient_mrn) === bMrn && normalizeDateISO(s.date) === bDate) ||
      (bDate && normalizeDateISO(s.date) === bDate && surgeonTokKey && normalizeSurgeonTokensKey(s.doctor_name || s.doctor) === surgeonTokKey)
    );
    if (!existing && bMrn && !bDate) {
      const mrnMatches = surgeries.filter((s) => lower(s.patients?.mrn || s.patient_mrn) === bMrn);
      if (mrnMatches.length === 1) existing = mrnMatches[0];
    }

    const resolvedPayer = findPayer(normalizedBill.payerName);
    const diffs = [];
    let status = existing ? 'UNCHANGED' : 'NEW';
    if (existing) {
      const comparable = {};
      if (normalizedBill.expectedReimbursement != null && normalizedBill.expectedReimbursement > 0) {
        comparable.expected_reimbursement = normalizedBill.expectedReimbursement;
      }
      if (normalizedBill.writeOff != null) comparable.write_off = normalizedBill.writeOff;
      if (normalizedBill.isProbono != null) comparable.is_probono = normalizedBill.isProbono;
      if (normalizedBill.suppliesCost != null && normalizedBill.suppliesCost > 0) comparable.supplies_cost = normalizedBill.suppliesCost;
      if (normalizedBill.implantsCost != null && normalizedBill.implantsCost > 0) comparable.implants_cost = normalizedBill.implantsCost;
      if (normalizedBill.medicationsCost != null && normalizedBill.medicationsCost > 0) comparable.medications_cost = normalizedBill.medicationsCost;
      if (normalizedBill.trayCost != null && normalizedBill.trayCost > 0) comparable.tray_cost = normalizedBill.trayCost;
      if (normalizedBill.actualLaborCost != null && normalizedBill.actualLaborCost > 0) comparable.actual_labor_cost = normalizedBill.actualLaborCost;
      if (normalizedBill.actualRoomCost != null && normalizedBill.actualRoomCost > 0) comparable.actual_room_cost = normalizedBill.actualRoomCost;
      if (normalizedBill.priorAuthStatus) comparable.prior_auth_status = normalizedBill.priorAuthStatus;
      if (resolvedPayer?.id != null) comparable.primary_payer_id = resolvedPayer.id;
      if (normalizedBill.billedAmount != null) comparable.billed_amount = normalizedBill.billedAmount;
      if (normalizedBill.claimStatus) comparable.claim_status = normalizedBill.claimStatus;
      if (normalizedBill.paymentStatus) comparable.payment_status = normalizedBill.paymentStatus;
      if (normalizedBill.insurancePaid != null) comparable.insurance_paid = normalizedBill.insurancePaid;
      if (normalizedBill.insurancePending != null) comparable.insurance_pending = normalizedBill.insurancePending;
      if (normalizedBill.patientPaid != null) comparable.patient_paid = normalizedBill.patientPaid;
      if (normalizedBill.patientBalance != null) comparable.patient_balance = normalizedBill.patientBalance;
      if (normalizedBill.patientPrepayment != null) comparable.patient_prepayment = normalizedBill.patientPrepayment;
      if (normalizedBill.prepaymentDate) comparable.prepayment_date = normalizedBill.prepaymentDate;
      if (normalizedBill.prepaymentMethod) comparable.prepayment_method = normalizedBill.prepaymentMethod;
      if (normalizedBill.prepaymentReference) comparable.prepayment_reference = normalizedBill.prepaymentReference;
      if (normalizedBill.remittanceDate) comparable.remittance_date = normalizedBill.remittanceDate;
      if (normalizedBill.paidAt) comparable.paid_at = normalizedBill.paidAt;
      if (normalizedBill.carcCodes.length > 0) comparable.carc_codes = normalizedBill.carcCodes;
      if (normalizedBill.statementDate) comparable.statement_date = normalizedBill.statementDate;
      if (normalizedBill.hpCleared != null) comparable.hp_cleared = normalizedBill.hpCleared;
      if (normalizedBill.labsCleared != null) comparable.labs_cleared = normalizedBill.labsCleared;

      diffs.push(...computeCaseFieldDiffs(comparable, existing, {}));
      status = diffs.length > 0 ? 'UPDATE' : 'UNCHANGED';
    }

    return {
      stagingId: `bill:${normalizedBill.id || idx}`,
      dataset: SIS_DATASETS.BILLING,
      status,
      selected: status === 'UPDATE' || status === 'NEW',
      raw: normalizedBill,
      matchedExistingId: existing?.id || null,
      resolvedPayer,
      diffs
    };
  });

  const allRows = [...blockRows, ...caseRows, ...prefRows, ...billingRows];
  const summary = {
    total: allRows.length,
    newCount: allRows.filter((r) => r.status === 'NEW').length,
    updateCount: allRows.filter((r) => r.status === 'UPDATE').length,
    conflictCount: allRows.filter((r) => r.status === 'CONFLICT').length,
    unchangedCount: allRows.filter((r) => r.status === 'UNCHANGED').length,
    byDataset: {
      blocks: blockRows.length,
      cases: caseRows.length,
      preferenceCards: prefRows.length,
      billingAndClearance: billingRows.length
    }
  };

  const alignedCount = caseRows.filter((r) => r.alignmentStatus === ALIGNMENT_STATUSES.ALIGNED).length;
  const mismatchCount = caseRows.filter((r) => r.alignmentStatus === ALIGNMENT_STATUSES.FIELD_MISMATCH).length;
  const missingCompletenessCount = caseRows.filter((r) => r.alignmentStatus === ALIGNMENT_STATUSES.MISSING_COSTS_OR_TIMESTAMPS).length;
  const missingInAscCount = caseRows.filter((r) => r.alignmentStatus === ALIGNMENT_STATUSES.MISSING_IN_ASC).length;
  const missingInSisCount = missingInSis.length;
  const totalEvaluated = caseRows.length + missingInSisCount;

  const alignmentSummary = {
    alignedCount,
    mismatchCount,
    missingCompletenessCount,
    missingInAscCount,
    missingInSisCount,
    totalEvaluated,
    alignedPct: totalEvaluated > 0 ? Math.round((alignedCount / totalEvaluated) * 1000) / 10 : 0,
    dateWindow
  };

  return {
    blocks: blockRows,
    cases: caseRows,
    missingInSis,
    preferenceCards: prefRows,
    billingAndClearance: billingRows,
    summary,
    alignmentSummary
  };
}

const csvEscape = (val) => {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

/**
 * Exports a clean audit CSV of bidirectional case alignment without raw PHI beyond case metadata.
 */
export function buildAlignmentAuditTable(diff = {}) {
  const headers = [
    'Alignment Status',
    'Sync Action',
    'Case Number',
    'Date',
    'OR Room',
    'Surgeon',
    'CPT Codes',
    'Procedure',
    'Case Status',
    'ASC Match ID',
    'Field Diffs',
    'Completeness Gaps'
  ];

  const rows = [...(diff.cases || []), ...(diff.missingInSis || [])].map((row) => {
    const r = row.raw || {};
    const diffSummary = (row.diffs || [])
      .map((d) => `${d.field}: ${d.oldVal} -> ${d.newVal}`)
      .join(' | ');
    const gapsSummary = (row.completenessGaps || []).join('; ');
    return [
      row.alignmentStatus || row.status || '',
      row.status || '',
      r.caseNumber || '',
      r.date || '',
      row.resolvedRoom?.room_name || normalizeOrLabel(r.orRoom) || '',
      r.surgeonName || '',
      Array.isArray(r.cptCodes) ? r.cptCodes.join(' ') : (r.cptCodes || ''),
      r.procedureName || '',
      r.status || '',
      row.matchedExistingId ?? '',
      diffSummary,
      gapsSummary
    ];
  });

  return { headers, rows };
}

export function buildAlignmentAuditCsv(diff = {}) {
  const { headers, rows } = buildAlignmentAuditTable(diff);
  return [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

function buildCaseInsertPayload(item, facilityId) {
  const c = item.raw || {};
  const payload = {
    facility_id: facilityId,
    date: c.date || todayIsoInZone(SIS_FACILITY_TIMEZONE),
    or_room: item.resolvedRoom?.room_name || normalizeOrLabel(c.orRoom) || 'OR 1',
    operating_room_id: item.resolvedRoom?.id ?? null,
    doctor_name: c.surgeonName || 'Attending Surgeon',
    surgeon_id: item.resolvedSurgeon?.id ?? null,
    procedure_name: c.procedureName || 'SIS Imported Procedure',
    cpt_codes: Array.isArray(c.cptCodes) ? c.cptCodes : [],
    specialty: c.specialty || 'General Surgery',
    duration_minutes: c.durationMinutes ?? 60,
    status: c.status || 'Scheduled'
  };

  if (item.resolvedPatient?.id != null) payload.patient_id = item.resolvedPatient.id;
  if (item.resolvedPayer?.id != null) payload.primary_payer_id = item.resolvedPayer.id;
  if (c.caseNumber) payload.case_number = c.caseNumber;
  if (c.cancellationReason) payload.cancellation_reason_text = c.cancellationReason;
  if (c.startTime) payload.start_time = c.startTime;
  if (c.actualStartTime) payload.actual_start_time = c.actualStartTime;
  if (c.actualEndTime) payload.actual_end_time = c.actualEndTime;
  if (c.actualDurationMinutes != null) payload.actual_duration_minutes = c.actualDurationMinutes;
  if (c.turnoverMinutes != null) payload.turnover_time = c.turnoverMinutes;
  if (c.expectedReimbursement != null) payload.expected_reimbursement = c.expectedReimbursement;
  if (c.writeOff != null) payload.write_off = c.writeOff;
  if (c.isProbono != null) payload.is_probono = c.isProbono;
  if (c.suppliesCost != null) payload.supplies_cost = c.suppliesCost;
  if (c.implantsCost != null) payload.implants_cost = c.implantsCost;
  if (c.medicationsCost != null) payload.medications_cost = c.medicationsCost;
  if (c.trayCost != null) payload.tray_cost = c.trayCost;
  if (c.actualLaborCost != null) payload.actual_labor_cost = c.actualLaborCost;
  if (c.actualRoomCost != null) payload.actual_room_cost = c.actualRoomCost;
  if (c.priorAuthStatus) payload.prior_auth_status = c.priorAuthStatus;
  if (c.billedAmount != null) payload.billed_amount = c.billedAmount;
  if (c.claimStatus) payload.claim_status = c.claimStatus;
  if (c.paymentStatus) payload.payment_status = c.paymentStatus;
  if (c.insurancePaid != null) payload.insurance_paid = c.insurancePaid;
  if (c.insurancePending != null) payload.insurance_pending = c.insurancePending;
  if (c.patientPaid != null) payload.patient_paid = c.patientPaid;
  if (c.patientBalance != null) payload.patient_balance = c.patientBalance;
  if (c.patientPrepayment != null) payload.patient_prepayment = c.patientPrepayment;
  if (c.prepaymentDate) payload.prepayment_date = c.prepaymentDate;
  if (c.prepaymentMethod) payload.prepayment_method = c.prepaymentMethod;
  if (c.prepaymentReference) payload.prepayment_reference = c.prepaymentReference;
  if (c.remittanceDate) payload.remittance_date = c.remittanceDate;
  if (c.paidAt) payload.paid_at = c.paidAt;
  if (Array.isArray(c.carcCodes) && c.carcCodes.length > 0) payload.carc_codes = c.carcCodes.join(', ');
  if (c.statementDate) payload.statement_date = c.statementDate;
  if (c.hpCleared != null) payload.hp_cleared = c.hpCleared;
  if (c.labsCleared != null) payload.labs_cleared = c.labsCleared;

  return payload;
}

function buildCaseSparseUpdatePayload(item) {
  const c = item.raw || {};
  const patch = {};

  if (c.caseNumber) patch.case_number = c.caseNumber;
  if (c.date) patch.date = c.date;
  const orLabel = item.resolvedRoom?.room_name || normalizeOrLabel(c.orRoom);
  if (orLabel) patch.or_room = orLabel;
  if (item.resolvedRoom?.id != null) patch.operating_room_id = item.resolvedRoom.id;
  if (c.surgeonName) patch.doctor_name = c.surgeonName;
  if (item.resolvedSurgeon?.id != null) patch.surgeon_id = item.resolvedSurgeon.id;
  if (item.resolvedPatient?.id != null) patch.patient_id = item.resolvedPatient.id;
  if (item.resolvedPayer?.id != null) patch.primary_payer_id = item.resolvedPayer.id;
  if (c.procedureName) patch.procedure_name = c.procedureName;
  if (Array.isArray(c.cptCodes) && c.cptCodes.length > 0) patch.cpt_codes = c.cptCodes;
  if (c.specialty) patch.specialty = c.specialty;
  if (c.status) patch.status = c.status;
  if (c.cancellationReason) patch.cancellation_reason_text = c.cancellationReason;
  if (c.startTime) patch.start_time = c.startTime;
  if (c.actualStartTime) patch.actual_start_time = c.actualStartTime;
  if (c.actualEndTime) patch.actual_end_time = c.actualEndTime;
  if (c.durationMinutes != null) patch.duration_minutes = c.durationMinutes;
  if (c.actualDurationMinutes != null) patch.actual_duration_minutes = c.actualDurationMinutes;
  if (c.turnoverMinutes != null) patch.turnover_time = c.turnoverMinutes;
  if (c.expectedReimbursement != null) patch.expected_reimbursement = c.expectedReimbursement;
  if (c.writeOff != null) patch.write_off = c.writeOff;
  if (c.isProbono != null) patch.is_probono = c.isProbono;
  if (c.suppliesCost != null) patch.supplies_cost = c.suppliesCost;
  if (c.implantsCost != null) patch.implants_cost = c.implantsCost;
  if (c.medicationsCost != null) patch.medications_cost = c.medicationsCost;
  if (c.trayCost != null) patch.tray_cost = c.trayCost;
  if (c.actualLaborCost != null) patch.actual_labor_cost = c.actualLaborCost;
  if (c.actualRoomCost != null) patch.actual_room_cost = c.actualRoomCost;
  if (c.priorAuthStatus) patch.prior_auth_status = c.priorAuthStatus;
  if (c.billedAmount != null) patch.billed_amount = c.billedAmount;
  if (c.claimStatus) patch.claim_status = c.claimStatus;
  if (c.paymentStatus) patch.payment_status = c.paymentStatus;
  if (c.insurancePaid != null) patch.insurance_paid = c.insurancePaid;
  if (c.insurancePending != null) patch.insurance_pending = c.insurancePending;
  if (c.patientPaid != null) patch.patient_paid = c.patientPaid;
  if (c.patientBalance != null) patch.patient_balance = c.patientBalance;
  if (c.patientPrepayment != null) patch.patient_prepayment = c.patientPrepayment;
  if (c.prepaymentDate) patch.prepayment_date = c.prepaymentDate;
  if (c.prepaymentMethod) patch.prepayment_method = c.prepaymentMethod;
  if (c.prepaymentReference) patch.prepayment_reference = c.prepaymentReference;
  if (c.remittanceDate) patch.remittance_date = c.remittanceDate;
  if (c.paidAt) patch.paid_at = c.paidAt;
  if (Array.isArray(c.carcCodes) && c.carcCodes.length > 0) patch.carc_codes = c.carcCodes.join(', ');
  if (c.statementDate) patch.statement_date = c.statementDate;
  if (c.hpCleared != null) patch.hp_cleared = c.hpCleared;
  if (c.labsCleared != null) patch.labs_cleared = c.labsCleared;

  return patch;
}

const BILLING_SYNC_PATCH_KEYS = [
  'billed_amount',
  'claim_status',
  'payment_status',
  'insurance_paid',
  'insurance_pending',
  'patient_paid',
  'patient_balance',
  'patient_prepayment',
  'prepayment_date',
  'prepayment_method',
  'prepayment_reference',
  'remittance_date',
  'paid_at',
  'carc_codes',
  'statement_date',
  'hp_cleared',
  'labs_cleared'
];

function buildBillingSparseUpdatePayload(item) {
  const b = normalizeBillingRecord(item.raw || {});
  const patch = {};

  if (b.expectedReimbursement != null && b.expectedReimbursement > 0) patch.expected_reimbursement = b.expectedReimbursement;
  if (b.writeOff != null) patch.write_off = b.writeOff;
  if (b.isProbono != null) patch.is_probono = b.isProbono;
  if (b.suppliesCost != null && b.suppliesCost > 0) patch.supplies_cost = b.suppliesCost;
  if (b.implantsCost != null && b.implantsCost > 0) patch.implants_cost = b.implantsCost;
  if (b.medicationsCost != null && b.medicationsCost > 0) patch.medications_cost = b.medicationsCost;
  if (b.trayCost != null && b.trayCost > 0) patch.tray_cost = b.trayCost;
  if (b.actualLaborCost != null && b.actualLaborCost > 0) patch.actual_labor_cost = b.actualLaborCost;
  if (b.actualRoomCost != null && b.actualRoomCost > 0) patch.actual_room_cost = b.actualRoomCost;
  if (b.priorAuthStatus) patch.prior_auth_status = upper(b.priorAuthStatus);
  if (item.resolvedPayer?.id != null) patch.primary_payer_id = item.resolvedPayer.id;
  if (b.billedAmount != null) patch.billed_amount = b.billedAmount;
  if (b.claimStatus) patch.claim_status = b.claimStatus;
  if (b.paymentStatus) patch.payment_status = b.paymentStatus;
  if (b.insurancePaid != null) patch.insurance_paid = b.insurancePaid;
  if (b.insurancePending != null) patch.insurance_pending = b.insurancePending;
  if (b.patientPaid != null) patch.patient_paid = b.patientPaid;
  if (b.patientBalance != null) patch.patient_balance = b.patientBalance;
  if (b.patientPrepayment != null) patch.patient_prepayment = b.patientPrepayment;
  if (b.prepaymentDate) patch.prepayment_date = b.prepaymentDate;
  if (b.prepaymentMethod) patch.prepayment_method = b.prepaymentMethod;
  if (b.prepaymentReference) patch.prepayment_reference = b.prepaymentReference;
  if (b.remittanceDate) patch.remittance_date = b.remittanceDate;
  if (b.paidAt) patch.paid_at = b.paidAt;
  if (Array.isArray(b.carcCodes) && b.carcCodes.length > 0) patch.carc_codes = b.carcCodes.join(', ');
  if (b.statementDate) patch.statement_date = b.statementDate;
  if (b.hpCleared != null) patch.hp_cleared = b.hpCleared;
  if (b.labsCleared != null) patch.labs_cleared = b.labsCleared;

  return patch;
}

async function persistSurgeryPatch(db, surgeryId, patch) {
  const hasBillingFields = BILLING_SYNC_PATCH_KEYS.some((k) => Object.prototype.hasOwnProperty.call(patch, k));
  if (hasBillingFields && typeof db.updateSurgeryBillingAndPayment === 'function') {
    return db.updateSurgeryBillingAndPayment(surgeryId, patch);
  }
  return db.updateSurgery(surgeryId, patch);
}

/**
 * Strictly non-destructive sync executor: inserts or updates ONLY explicitly approved staged rows.
 * Never deletes existing surgical cases or blocks.
 */
export async function commitApprovedSisSync({
  stagedDiff,
  selectedIds = new Set(),
  db,
  facilityId,
  preferenceCardService = null
}) {
  const results = {
    inserted: 0,
    updated: 0,
    skipped: 0,
    errors: [],
    provenanceSeal: null,
    committedAt: new Date().toISOString()
  };

  const approved = [
    ...(stagedDiff.blocks || []),
    ...(stagedDiff.cases || []),
    ...(stagedDiff.billingAndClearance || []),
    ...(stagedDiff.preferenceCards || [])
  ].filter(
    (item) =>
      selectedIds.has(item.stagingId) &&
      item.status !== ALIGNMENT_STATUSES.MISSING_IN_SIS &&
      item.alignmentStatus !== ALIGNMENT_STATUSES.MISSING_IN_SIS
  );

  // 1. Commit Blocks
  for (const item of approved.filter((i) => i.dataset === SIS_DATASETS.BLOCKS)) {
    try {
      const b = item.raw;
      if (item.existingTargetTable === 'or_block_schedule' || b.date) {
        const schedPayload = {
          date: b.date || todayIsoInZone(SIS_FACILITY_TIMEZONE),
          room_name: item.resolvedRoom?.room_name || b.roomName || 'OR 1',
          provider_name: b.ownerName,
          start_time: b.startTime,
          end_time: b.endTime,
          facility_id: facilityId
        };
        if (item.matchedExistingId) {
          await db.updateORBlockSchedule(item.matchedExistingId, schedPayload);
          results.updated += 1;
        } else {
          await db.addORBlockSchedule(schedPayload);
          results.inserted += 1;
        }
      } else {
        const mins = calcMinutesDiff(b.startTime, b.endTime) || 480;
        const defPayload = {
          facility_id: facilityId,
          operating_room_id: item.resolvedRoom?.id,
          block_name: `${b.ownerName} — SIS Block`,
          owner_type: 'INDIVIDUAL_SURGEON',
          surgeon_id: item.resolvedSurgeon?.id || null,
          owner_name: b.ownerName,
          specialty_code: upper(b.specialty || 'GENERAL'),
          day_of_week: b.dayOfWeek ?? 1,
          recurrence_type: b.recurrence || 'WEEKLY',
          start_time: `${b.startTime}:00`,
          end_time: `${b.endTime}:00`,
          allocated_minutes: mins,
          auto_release_lead_days: b.autoReleaseLeadDays ?? 5,
          is_active: true
        };
        if (item.matchedExistingId) {
          await db.updateORBlockDefinition(item.matchedExistingId, defPayload);
          results.updated += 1;
        } else {
          await db.addORBlockDefinition(defPayload);
          results.inserted += 1;
        }
      }
    } catch (err) {
      results.errors.push(`${item.stagingId}: ${err.message || 'Block sync error'}`);
    }
  }

  // 2. Commit Surgical Cases (Non-destructive insert or sparse field merge)
  for (const item of approved.filter((i) => i.dataset === SIS_DATASETS.CASES)) {
    try {
      if (item.matchedExistingId) {
        const patch = buildCaseSparseUpdatePayload(item);
        if (Object.keys(patch).length > 0) {
          await persistSurgeryPatch(db, item.matchedExistingId, patch);
          results.updated += 1;
        } else {
          results.skipped += 1;
        }
      } else {
        await db.addSurgery(buildCaseInsertPayload(item, facilityId));
        results.inserted += 1;
      }
    } catch (err) {
      results.errors.push(`${item.stagingId}: ${err.message || 'Case sync error'}`);
    }
  }

  // 3. Commit Standalone Billing & Pre-Op Clearance updates into matching cases
  for (const item of approved.filter((i) => i.dataset === SIS_DATASETS.BILLING)) {
    try {
      if (item.matchedExistingId) {
        const patch = buildBillingSparseUpdatePayload(item);

        if (Object.keys(patch).length > 0) {
          await persistSurgeryPatch(db, item.matchedExistingId, patch);
          results.updated += 1;
        } else {
          results.skipped += 1;
        }
      } else {
        results.skipped += 1;
      }
    } catch (err) {
      results.errors.push(`${item.stagingId}: ${err.message || 'Billing sync error'}`);
    }
  }

  // 4. Commit Preference Card BOM items if preferenceCardService provided
  const prefItems = approved.filter((i) => i.dataset === SIS_DATASETS.PREFERENCE_CARDS);
  if (prefItems.length > 0 && preferenceCardService?.importSisPreferenceCards) {
    try {
      const res = await preferenceCardService.importSisPreferenceCards(
        facilityId,
        prefItems.map((p) => p.raw)
      );
      results.inserted += res?.inserted || 0;
      results.updated += res?.updated || 0;
    } catch (err) {
      results.errors.push(`Preference cards: ${err.message || 'Sync warning'}`);
    }
  } else {
    results.skipped += prefItems.length;
  }

  results.provenanceSeal = computeSisProvenanceSeal({
    facilityId,
    approvedCount: approved.length,
    inserted: results.inserted,
    updated: results.updated,
    ts: results.committedAt
  });

  return results;
}

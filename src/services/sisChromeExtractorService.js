import { todayIso as todayIsoInZone } from '../utils/financialMetricEngine.js';
// Facility timezone for SIS date interpretation. Naples Surgery Center: America/New_York (verified
// facilities.timezone). Callers with a different facility should call setSisFacilityTimeZone().
let SIS_FACILITY_TIMEZONE = 'America/New_York';
export function setSisFacilityTimeZone(tz) { if (tz) SIS_FACILITY_TIMEZONE = String(tz); }
import { normalizePrepaymentMethod } from '../utils/patientPrepaymentUtils.js';

const SIS_SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function sha256HexFallback(bytes) {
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
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SIS_SHA256_K[i] + w[i]) >>> 0;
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

/**
 * Generates a real SHA-256 provenance digest (`sha256_<64 hex>`), using Web Crypto
 * with a pure-JS SHA-256 fallback on non-HTTPS origins or restricted runtimes.
 */
export async function computeRealSha256Seal(payload) {
  const content = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
  const bytes = new TextEncoder().encode(content);
  let hex;
  if (globalThis.crypto?.subtle?.digest) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    hex = sha256HexFallback(bytes);
  }
  return `sha256_${hex}`;
}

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
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: SIS_FACILITY_TIMEZONE,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).formatToParts(d);
      const hhRaw = parts.find((p) => p.type === 'hour')?.value || '00';
      const mm = parts.find((p) => p.type === 'minute')?.value || '00';
      const hh = hhRaw === '24' ? '00' : hhRaw.padStart(2, '0');
      return `${hh}:${mm.padStart(2, '0')}`;
    }
  }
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
  // Preserve literal calendar date for midnight-UTC ISO date strings (avoid shifting back 1 day in US timezones).
  const midnightUtc = s.match(/^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.\d+)?)?(?:Z|\+00:00)$/i);
  if (midnightUtc) return midnightUtc[1];
  const slash = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slash) {
    const mm = String(slash[1]).padStart(2, '0');
    const dd = String(slash[2]).padStart(2, '0');
    const yyyy = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  // Support SIS parenthesized headings like "Monday (December 21, 2026)"
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const fullMonth = s.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if (fullMonth) {
    const mm = String(monthNames.indexOf(fullMonth[1].toLowerCase()) + 1).padStart(2, '0');
    const dd = String(Number(fullMonth[2])).padStart(2, '0');
    return `${fullMonth[3]}-${mm}-${dd}`;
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

const normalizeMrnKey = (raw) => {
  const stripped = lower(raw)
    .replace(/\bmrn\b/g, '')
    .replace(/[#\s-]+/g, '');
  if (!stripped) return '';
  return /^\d+$/.test(stripped) ? (stripped.replace(/^0+/, '') || '0') : stripped;
};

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
  const claimStatus = normalizeClaimStatusValue(raw.claimStatus ?? raw.claim_status);
  const insurancePaid = parseCurrencyNumber(raw.insurancePaid ?? raw.insurance_paid);
  const insurancePending = parseCurrencyNumber(raw.insurancePending ?? raw.insurance_pending);
  const patientPrepayment = parseCurrencyNumber(raw.patientPrepayment ?? raw.patient_prepayment ?? raw.prepayment ?? raw.depositPaid ?? raw.patientDeposit ?? raw.preOpDeposit);
  const rawPatientPaid = parseCurrencyNumber(raw.patientPaid ?? raw.patient_paid);
  const patientPaid = rawPatientPaid != null && patientPrepayment != null
    ? Math.max(rawPatientPaid, patientPrepayment)
    : (rawPatientPaid != null ? rawPatientPaid : patientPrepayment);
  const patientBalance = parseCurrencyNumber(raw.patientBalance ?? raw.patient_balance);
  const carcCodes = normalizeCarcCodes(raw.carcCodes ?? raw.carc_codes);
  const isProbono = parseOptionalBoolean(raw.isProbono ?? raw.is_probono);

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
    discountAmount: parseCurrencyNumber(raw.discountAmount ?? raw.discount_amount ?? raw.discount),
    isProbono,
    preOpDiagnosis: norm(raw.preOpDiagnosis ?? raw.pre_op_diagnosis ?? raw.dxCode ?? raw.dx_code) || null,
    suppliesCost: parseCurrencyNumber(raw.suppliesCost ?? raw.supplies_cost),
    implantsCost: parseCurrencyNumber(raw.implantsCost ?? raw.implants_cost),
    medicationsCost: parseCurrencyNumber(raw.medicationsCost ?? raw.medications_cost),
    trayCost: parseCurrencyNumber(raw.trayCost ?? raw.tray_cost),
    actualLaborCost: parseCurrencyNumber(raw.actualLaborCost ?? raw.actual_labor_cost),
    actualRoomCost: parseCurrencyNumber(raw.actualRoomCost ?? raw.actual_room_cost),
    payerName: norm(raw.payerName ?? raw.payer_name ?? raw.payer) || null,
    paymentModel: inferPaymentModelFromSisCase(raw),
    priorAuthStatus: upper(raw.priorAuthStatus ?? raw.prior_auth_status) || null,
    billedAmount: parseCurrencyNumber(raw.billedAmount ?? raw.billed_amount),
    claimStatus,
    insurancePaid,
    insurancePending,
    patientPaid,
    patientBalance,
    patientPrepayment,
    prepaymentDate: normalizeDateISO(raw.prepaymentDate ?? raw.prepayment_date),
    prepaymentMethod: normalizePrepaymentMethod(raw.prepaymentMethod ?? raw.prepayment_method),
    prepaymentReference: norm(raw.prepaymentReference ?? raw.prepayment_reference) || null,
    primaryInsurance: norm(
      raw.primaryInsurance ?? raw.primary_insurance ?? raw.payerName ?? raw.payer_name ?? raw.payer
    ) || null,
    refPhysician: norm(
      raw.refPhysician ?? raw.ref_physician ?? raw.referringPhysician ?? raw.referring_physician
    ) || null,
    anesthesia: norm(raw.anesthesia ?? raw.anesthesiaType ?? raw.anesthesia_type) || null,
    orTimeBooked: norm(raw.orTimeBooked ?? raw.or_time_booked) || null,
    caseIdStatus: norm(raw.caseIdStatus ?? raw.case_id_status) || null,
    caseIdReason: norm(raw.caseIdReason ?? raw.case_id_reason) || null,
    failedStage: norm(raw.failedStage ?? raw.failed_stage) || null,
    remittanceDate: normalizeDateISO(raw.remittanceDate ?? raw.remittance_date),
    paidAt: normalizeTimestampOrDateISO(raw.paidAt ?? raw.paid_at),
    carcCodes,
    statementDate: normalizeDateISO(raw.statementDate ?? raw.statement_date),
    hpCleared: raw.hpCleared !== undefined
      ? parseClearanceBoolean(raw.hpCleared)
      : (raw.hp_cleared !== undefined ? parseClearanceBoolean(raw.hp_cleared) : null),
    labsCleared: raw.labsCleared !== undefined
      ? parseClearanceBoolean(raw.labsCleared)
      : (raw.labs_cleared !== undefined ? parseClearanceBoolean(raw.labs_cleared) : null),
    paymentStatus: derivePaymentStatus({
      paymentStatus: raw.paymentStatus ?? raw.payment_status,
      claimStatus,
      insurancePaid,
      insurancePending,
      patientPaid,
      patientBalance,
      carcCodes,
      isProbono
    })
  };
}

const VALID_PAYMENT_MODELS = new Set(['Insurance', 'Cosmetic_Fixed', 'Self_Pay', 'Pro_Bono', 'Workers_Comp']);

const PRO_BONO_RE = /\b(pro[\s-]?bono|charity|indigent|free\s*care)\b/i;
const WORKERS_COMP_RE = /\b(workers?[\s']*comp|work\s*comp|\bwc\b)\b/i;
const COSMETIC_PAYER_RE = /\b(cosmetic|aesthetic|fixed\s*fee|package\s*price|cosmetic\s*fixed)\b/i;
const SELF_PAY_PAYER_RE = /\b(self[\s-]?pay|cash\s*pay|uninsured|private\s*pay|direct\s*pay|no\s*insurance|patient\s*pay)\b/i;
const COSMETIC_PROC_RE = /\b(cosmetic|aesthetic|rhinoplasty|blepharoplasty|facelift|abdominoplasty|liposuction|breast\s*(aug|lift|implant|mastopexy)|botox|plastic)\b/i;

/**
 * Deterministically infers public.surgeries.payment_model from SIS case/billing fields.
 * Returns null when no positive signal exists (so UPDATEs never overwrite existing values).
 */
export function inferPaymentModelFromSisCase(caseObj = {}, { resolvedPayer = null, resolvedSurgeon = null } = {}) {
  const explicit = norm(caseObj?.paymentModel ?? caseObj?.payment_model);
  if (explicit) {
    for (const model of VALID_PAYMENT_MODELS) {
      if (model.toLowerCase() === explicit.toLowerCase().replace(/[\s-]+/g, '_')) return model;
    }
  }

  const payerName = norm(caseObj?.payerName ?? caseObj?.payer_name ?? caseObj?.payer ?? resolvedPayer?.name ?? resolvedPayer?.trade_name);
  const payerCat = norm(resolvedPayer?.payer_category ?? resolvedPayer?.payer_type);
  const payerCode = upper(resolvedPayer?.payer_code);
  const procText = `${norm(caseObj?.procedureName ?? caseObj?.procedure_name)} ${norm(caseObj?.specialty)} ${norm(resolvedSurgeon?.specialty)}`;

  if (caseObj?.isProbono === true || PRO_BONO_RE.test(payerName) || PRO_BONO_RE.test(payerCat)) {
    return 'Pro_Bono';
  }
  if (WORKERS_COMP_RE.test(payerName) || WORKERS_COMP_RE.test(payerCat)) {
    return 'Workers_Comp';
  }

  const isSelfPaySignal =
    payerCat.toLowerCase().replace(/[\s-]+/g, '_') === 'self_pay' ||
    payerCode === 'SELFPAY' ||
    payerCode === 'SELFPAY-DIRECT' ||
    SELF_PAY_PAYER_RE.test(payerName) ||
    (!payerName &&
      (Number(caseObj?.patientPrepayment || 0) > 0 || Number(caseObj?.patientPaid || 0) > 0 || Number(caseObj?.patientBalance || 0) > 0) &&
      Number(caseObj?.insurancePaid || 0) === 0 &&
      Number(caseObj?.insurancePending || 0) === 0);

  if (COSMETIC_PAYER_RE.test(payerName) || COSMETIC_PAYER_RE.test(payerCat)) {
    return 'Cosmetic_Fixed';
  }
  if (isSelfPaySignal && (COSMETIC_PROC_RE.test(procText) || Number(caseObj?.cosmeticFacilityFee ?? caseObj?.cosmetic_facility_fee ?? 0) > 0)) {
    return 'Cosmetic_Fixed';
  }
  if (isSelfPaySignal) {
    return 'Self_Pay';
  }

  if (
    resolvedPayer?.id != null ||
    Boolean(payerName && !/^none$/i.test(payerName)) ||
    Number(caseObj?.insurancePaid || 0) > 0 ||
    Number(caseObj?.insurancePending || 0) > 0
  ) {
    return 'Insurance';
  }

  return null;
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
    paymentModel: inferPaymentModelFromSisCase(raw),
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
    discountAmount: parseCurrencyNumber(raw.discountAmount ?? raw.discount_amount ?? raw.discount),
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
  charge_queue: 'INSURANCE_BILLING',
  inventory_queue: 'INVENTORY_QUEUE',
  case_requests: 'CASE_REQUESTS',
  rfi: 'RFI'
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
  const rawParts = String(title || '').split(/\s*\|\s*/).map((v) => v.trim()).filter(Boolean);
  const parts = rawParts.filter((p) => !/^\d{2,12}$/.test(p) && !/^(male|female|other|m|f|u|unknown)$/i.test(p));
  const rawPatient = parts[0] || '';
  return {
    patient: rawPatient.replace(/\s+\d{1,3}\s*(?:yrs?|y\/o|years?)\b.*$/i, '').trim(),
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
    if (rec.scheduleDate || rec.dayISO || rec.caseId || rec.sourceCaseId || rec.invoice || rec.caseDetails || parsedObj.dateLabel) {
      const inv = rec.invoice || null;
      const details = rec.caseDetails || {};
      const titleParts = splitUnifiedTitle(rec.title || rec.caseTitle);
      const txList = Array.isArray(inv?.transactions) ? inv.transactions : [];
      const cptSet = new Set();
      const dxSet = new Set();
      let txChargesSum = 0;
      let txInsPaidSum = 0;
      let txPatPaidSum = 0;
      let txPatPrepaySum = 0;
      let txWriteOffSum = 0;
      let txDiscountSum = 0;
      let remittanceDate = null;

      txList.forEach((tx) => {
        const descText = String(tx.description || '');
        const rawText = [tx.cptCode, tx.cpt_code, descText].filter(Boolean).join(' ');
        const matches = rawText.match(/\b(?:[0-9]{5}|[0-9]{4}[A-Z]|[A-Z][0-9]{4})\b/g);
        if (matches) {
          matches.forEach((c) => {
            const up = upper(c);
            if (!DEVICE_CPTS.has(up)) cptSet.add(up);
          });
        }
        if (tx.dxCode || tx.dx_code) {
          dxSet.add(String(tx.dxCode || tx.dx_code).trim());
        }

        // Support BOTH singular (`charge`/`payment`/`paid`) and plural (`charges`/`adjustments`/`balances`) from pdf-ledger.js
        const chargeAmt = parseCurrencyNumber(tx.charges ?? tx.charge ?? tx.amount ?? tx.billed ?? tx.fee);
        if (chargeAmt != null && chargeAmt > 0) {
          txChargesSum += chargeAmt;
        }

        const explicitPaid = parseCurrencyNumber(tx.payment ?? tx.paid);
        const adjAmt = parseCurrencyNumber(tx.adjustments ?? tx.adjustment);
        const lowerDesc = descText.toLowerCase();
        const isPatientPmt = /\b(patient|copay|co-pay|deductible|prepay|pre-pay|deposit|self[- ]pay|cash|card|check from patient)\b/i.test(lowerDesc);
        const isPrepay = /\b(prepay|pre-pay|deposit|upfront)\b/i.test(lowerDesc);
        const isInsPmt = /\b(payment|pmt|era|eft|remit|paid|ins\s*pmt|insurance|payer|check)\b/i.test(lowerDesc) && !isPatientPmt;
        const isDiscount = /\b(discount|prompt[\s-]?pay|self[\s-]?pay\s*disc|courtesy\s*disc|cash\s*disc|package\s*disc)\b/i.test(lowerDesc) && !isInsPmt && !isPatientPmt;
        const isWriteOff = /\b(contractual|write[- ]?off|adj|adjustment|co-?45|allowable|bad debt)\b/i.test(lowerDesc) && !isDiscount && !isInsPmt && !isPatientPmt;

        if (explicitPaid != null && explicitPaid > 0) {
          if (isPatientPmt) {
            txPatPaidSum += explicitPaid;
            if (isPrepay) txPatPrepaySum += explicitPaid;
          } else {
            txInsPaidSum += explicitPaid;
            if (!remittanceDate && tx.date) remittanceDate = normalizeDateISO(tx.date);
          }
        }

        if (adjAmt != null && adjAmt !== 0) {
          const absAdj = Math.abs(adjAmt);
          if (isPatientPmt) {
            txPatPaidSum += absAdj;
            if (isPrepay) txPatPrepaySum += absAdj;
          } else if (isInsPmt) {
            txInsPaidSum += absAdj;
            if (!remittanceDate && tx.date) remittanceDate = normalizeDateISO(tx.date);
          } else if (isDiscount) {
            txDiscountSum += absAdj;
          } else if (isWriteOff || adjAmt < 0) {
            txWriteOffSum += absAdj;
          }
        }
      });

      const totals = inv?.totals || {};
      const insDue = parseCurrencyNumber(totals.insuranceDue ?? rec.insuranceDue);
      const patDue = parseCurrencyNumber(totals.patientDue ?? rec.patientDue);
      const totalBal = parseCurrencyNumber(totals.totalBalance ?? rec.totalBalance);
      const depositAmt = parseCurrencyNumber(details.deposit ?? rec.deposit);
      if (depositAmt != null && depositAmt > 0) {
        txPatPrepaySum = Math.max(txPatPrepaySum, depositAmt);
        txPatPaidSum = Math.max(txPatPaidSum, depositAmt);
      }

      const invStatus = upper(rec.invoiceStatus || rec.status);
      const mappedClaimStatus = invStatus === 'EXTRACTED' || invStatus === 'GENERATED'
        ? 'SUBMITTED'
        : (invStatus === 'NOT_GENERATED' || invStatus === 'INVOICE_PENDING' ? 'READY_TO_BILL' : normalizeClaimStatusValue(rec.claimStatus));

      const titleSegments = String(rec.title || rec.caseTitle || '').split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
      const mrnSegment = titleSegments.find((seg) => /^\d{2,12}$/.test(seg)) || '';
      const payerHint = details.primaryInsurance || details.insurance || details.payer || rec.payerName || rec.payer || '';
      const procHint = details.procedure || rec.procedure || rec.procedureSummary || titleParts.procedure || '';
      const isLikelySelfPayOrCosmetic =
        SELF_PAY_PAYER_RE.test(payerHint) ||
        COSMETIC_PAYER_RE.test(payerHint) ||
        COSMETIC_PROC_RE.test(procHint) ||
        /\b(self[\s-]?pay|cosmetic)\b/i.test(String(rec.paymentModel || rec.payment_model || ''));

      out.cases.push(
        normalizeCaseRecord(
          {
            id: `v65-case-${recIdx + 1}`,
            caseNumber: rec.caseId || rec.sourceCaseId || '',
            date: rec.scheduleDate || rec.dayISO || parsedObj.dateLabel || '',
            orRoom: details.orRoom || rec.orRoom || rec.room || '',
            startTime: details.startTime || rec.startTime || null,
            endTime: details.endTime || rec.endTime || null,
            actualStartTime: details.actualStartTime || rec.actualStartTime || null,
            actualEndTime: details.actualEndTime || rec.actualEndTime || null,
            durationMinutes: details.durationMinutes ?? rec.durationMinutes ?? details.durationRaw ?? null,
            patientName: inv?.patientName || details.patientName || rec.patientName || titleParts.patient,
            mrn: rec.mrn || details.mrn || inv?.mrn || mrnSegment || '',
            procedureName: details.procedure || rec.procedure || rec.procedureSummary || titleParts.procedure,
            surgeonName: details.physician || rec.surgeon || rec.surgeonName || titleParts.surgeon,
            cptCodes: Array.from(cptSet),
            preOpDiagnosis: Array.from(dxSet).join(', '),
            status: rec.status === 'COMPLETE' ? 'Completed' : (details.caseStatus || rec.status || 'Scheduled'),
            billedAmount: txChargesSum > 0 ? Number(txChargesSum.toFixed(2)) : null,
            writeOff: txWriteOffSum > 0 ? Number(txWriteOffSum.toFixed(2)) : null,
            discountAmount: txDiscountSum > 0 ? Number(txDiscountSum.toFixed(2)) : null,
            claimStatus: mappedClaimStatus,
            insurancePaid: txInsPaidSum > 0 ? Number(txInsPaidSum.toFixed(2)) : null,
            insurancePending: insDue ?? (patDue == null && totalBal != null && !isLikelySelfPayOrCosmetic ? totalBal : null),
            patientPrepayment: txPatPrepaySum > 0 ? Number(txPatPrepaySum.toFixed(2)) : null,
            patientPaid: txPatPaidSum > 0 ? Number(txPatPaidSum.toFixed(2)) : null,
            patientBalance: patDue,
            remittanceDate,
            statementDate: normalizeDateISO(inv?.invoiceDate || rec.invoiceDate),
            payerName: payerHint,
            primaryInsurance: details.primaryInsurance || rec.primaryInsurance || payerHint || null,
            refPhysician: details.refPhysician || rec.refPhysician || null,
            anesthesia: details.anesthesia || rec.anesthesia || null,
            orTimeBooked: details.orTimeBooked || rec.orTimeBooked || null,
            caseIdStatus: rec.caseIdStatus || details.caseIdStatus || null,
            caseIdReason: rec.caseIdReason || details.caseIdReason || null,
            failedStage: rec.failedStage || details.failedStage || null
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
    if (Array.isArray(parsedObj.blocks)) {
      base.blocks.push(...parsedObj.blocks.map((b, idx) => normalizeBlockRecord(b, idx)));
    }
    if (Array.isArray(parsedObj.cases)) {
      const hasLedgerRecords = parsedObj.cases.some((c) => c && (c.caseDetails || c.invoice || c.caseId));
      if (hasLedgerRecords) {
        mapV65UnifiedRecordIntoDatasets({ ...parsedObj, records: parsedObj.cases }, base, scopeConfig);
      } else {
        base.cases.push(
          ...parsedObj.cases.map((c, idx) => {
            if (c && c.title) {
              const titleSegments = String(c.title).split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
              const mrnSegment = titleSegments.find((seg) => /^\d{2,12}$/.test(seg)) || '';
              if (!c.surgeonName && !c.procedureName) {
                const parts = splitUnifiedTitle(c.title);
                return normalizeCaseRecord(
                  {
                    ...c,
                    patientName: c.patientName || parts.patient || '',
                    procedureName: c.procedureName || parts.procedure || '',
                    surgeonName: c.surgeonName || parts.surgeon || '',
                    mrn: c.mrn || mrnSegment
                  },
                  idx
                );
              }
              if (!c.mrn && mrnSegment) {
                return normalizeCaseRecord({ ...c, mrn: mrnSegment }, idx);
              }
            }
            return normalizeCaseRecord(c, idx);
          })
        );
      }
    }
    if (Array.isArray(parsedObj.preferenceCards)) base.preferenceCards.push(...parsedObj.preferenceCards);
    if (Array.isArray(parsedObj.billingAndClearance)) {
      base.billingAndClearance.push(
        ...parsedObj.billingAndClearance.map((b, idx) => normalizeBillingRecord(b, idx))
      );
    }
    if (Array.isArray(parsedObj.records)) {
      mapV65UnifiedRecordIntoDatasets(parsedObj, base, scopeConfig);
    } else if (parsedObj.source && Array.isArray(parsedObj.rows)) {
      mapV65UnifiedRecordIntoDatasets({ ...parsedObj, records: [parsedObj] }, base, scopeConfig);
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
    // Parse 2D rawTables (`{ headers: [...], rows: [[...]] }`) when structured datasets are still empty (e.g., block_schedule or header-variant trackers)
    const alreadyPopulated =
      base.blocks.length + base.cases.length + base.preferenceCards.length + base.billingAndClearance.length > 0;
    if (Array.isArray(parsedObj.rawTables) && !alreadyPopulated) {
      parsedObj.rawTables.forEach((tbl) => {
        const headers = Array.isArray(tbl?.headers) ? tbl.headers : [];
        const rawRows = Array.isArray(tbl?.rows) ? tbl.rows : [];
        if (!headers.length || !rawRows.length) return;
        const rowObjects = rawRows.map((r) => {
          if (r && typeof r === 'object' && !Array.isArray(r)) return r;
          const obj = {};
          headers.forEach((h, i) => {
            obj[h] = Array.isArray(r) ? (r[i] ?? '') : '';
          });
          return obj;
        });
        const trackerHint = parsedObj.tracker || tbl.detectedTracker || parsedObj.detectedTracker || null;
        const cls = classifyTableIntoDatasets(headers, rowObjects, {
          detectedTracker: trackerHint,
          preferBilling: BILLING_TRACKER_SET.has(trackerHint) || (scopeConfig.isFiltered && scopeConfig.billingAndClearance && !scopeConfig.cases)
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

const NON_SURGEON_BLOCK_RE = /\b(vacation|vac|pto|out\s+of\s+office|ooo|off\s+duty|day\s+off|closed|holiday|maintenance|released|release|open\s*time|open\s*block|unavailable|cancelled|canceled|no\s+block|blocked|hold|meeting|conference|admin|cleaning)\b/i;

export function isNonSurgeonBlockLabel(rawName) {
  const s = norm(rawName);
  if (!s) return true;
  if (NON_SURGEON_BLOCK_RE.test(s)) return true;
  if (/\b(?:off|out)\s*$/i.test(s)) return true;
  return false;
}

function formatCanonicalSurgeonName(surgeon) {
  if (!surgeon || typeof surgeon !== 'object') return '';
  const first = norm(surgeon.firstname || surgeon.first_name || '');
  const last = norm(surgeon.lastname || surgeon.last_name || '');
  return `${first} ${last}`.trim() || norm(surgeon.name || '');
}

function normalizeBlockRecord(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return raw;
  const startTime = normalizeTimeHHMM(raw.startTime ?? raw.start_time) || null;
  const endTime = normalizeTimeHHMM(raw.endTime ?? raw.end_time) || null;
  const dur = Number.isFinite(Number(raw.durationMinutes ?? raw.duration_minutes))
    ? Number(raw.durationMinutes ?? raw.duration_minutes)
    : calcMinutesDiff(startTime, endTime);
  return {
    ...raw,
    id: raw.id || `sis-blk-${idx + 1}`,
    date: normalizeDateISO(raw.date) || raw.date || null,
    roomName: norm(raw.roomName ?? raw.room_name ?? raw.room ?? ''),
    ownerName: norm(raw.ownerName ?? raw.owner_name ?? raw.provider_name ?? raw.surgeonName ?? raw.surgeon ?? ''),
    startTime,
    endTime,
    durationMinutes: dur
  };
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
    if (isNonSurgeonBlockLabel(rawName)) return null;
    const key = normalizeSurgeonKey(rawName);
    const tokKey = normalizeSurgeonTokensKey(rawName);
    if (!key && !tokKey) return null;

    const cleanNameTokens = (val) =>
      norm(val)
        .replace(/^(dr\.?|doctor)\s+/i, '')
        .replace(/,?\s+(md|do|dpm|dds|dmd|np|pa|pa-c|phd|rn)\.?$/i, '')
        .trim();

    const rawClean = cleanNameTokens(rawName);
    let rawFirstTok = '';
    let rawLastTok = '';
    if (rawClean.includes(',')) {
      const [afterCommaLast, afterCommaFirst] = rawClean.split(',');
      rawLastTok = normalizeSurgeonKey(afterCommaLast);
      const firstParts = norm(afterCommaFirst).split(/\s+/).filter(Boolean);
      rawFirstTok = normalizeSurgeonKey(firstParts[0] || '');
    } else {
      const parts = rawClean.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        rawFirstTok = normalizeSurgeonKey(parts[0]);
        rawLastTok = normalizeSurgeonKey(parts[parts.length - 1]);
      }
    }

    const candidates = surgeons.map((s) => {
      const first = s.firstname || s.first_name || '';
      const last = s.lastname || s.last_name || '';
      const fl = normalizeSurgeonKey(`${first} ${last}`);
      const lf = normalizeSurgeonKey(`${last} ${first}`);
      const nm = normalizeSurgeonKey(s.name || '');
      const tk = normalizeSurgeonTokensKey(s.name || `${first} ${last}`);

      const surnameSet = new Set();
      const rawLast = norm(last);
      let firstTok = normalizeSurgeonKey(norm(first).split(/\s+/)[0] || '');
      let lastTok = normalizeSurgeonKey(rawLast.split(/\s+/).slice(-1)[0] || '');

      if (rawLast) {
        const lk = normalizeSurgeonKey(rawLast);
        if (lk) surnameSet.add(lk);
        rawLast.split(/[-\s]+/).forEach((part) => {
          const pk = normalizeSurgeonKey(part);
          if (pk) surnameSet.add(pk);
        });
      }
      if (!rawLast && s.name) {
        const stripped = cleanNameTokens(s.name);
        if (stripped.includes(',')) {
          const [lastPart, firstPart] = stripped.split(',');
          const lk = normalizeSurgeonKey(lastPart);
          if (lk) surnameSet.add(lk);
          lastTok = lk;
          firstTok = normalizeSurgeonKey(norm(firstPart).split(/\s+/)[0] || '');
        } else {
          const parts = stripped.split(/\s+/).filter(Boolean);
          if (parts.length >= 1) {
            const lk = normalizeSurgeonKey(parts[parts.length - 1]);
            if (lk) surnameSet.add(lk);
            lastTok = lk;
          }
          if (parts.length >= 2) {
            firstTok = normalizeSurgeonKey(parts[0]);
          }
        }
      }
      return { s, keys: [fl, lf, nm].filter(Boolean), tk, surnameSet, firstTok, lastTok };
    });

    // 1. Exact full-name or token-set match
    const exactMatches = candidates.filter(
      ({ keys, tk }) => (tokKey && tk === tokKey) || keys.some((k) => k === key)
    );
    if (exactMatches.length >= 1) return exactMatches[0].s;

    // 2. Exact unique surname match (supports short surnames like "Lee", rejects ambiguous shared surnames)
    if (key) {
      const surnameMatches = candidates.filter(({ surnameSet }) => surnameSet.has(key));
      if (surnameMatches.length === 1) return surnameMatches[0].s;
      if (surnameMatches.length > 1) return null;
      // 2b. Fallback for single-token SIS surnames when DB only stores `name` in "Last First" order (no `lastname`).
      const reversedMatches = candidates.filter(
        ({ s, firstTok }) => !(s.lastname || s.last_name) && firstTok && firstTok === key
      );
      if (reversedMatches.length === 1) return reversedMatches[0].s;
    }

    // 3. Unique First + Last match (handles swapped "Last First" order and ignores middle names/initials)
    if (rawFirstTok && rawLastTok) {
      const flMatches = candidates.filter(
        ({ firstTok, lastTok }) =>
          (firstTok === rawFirstTok && lastTok === rawLastTok) ||
          (firstTok === rawLastTok && lastTok === rawFirstTok)
      );
      if (flMatches.length === 1) return flMatches[0].s;
    }

    // Strict match only: never do loose substring inclusion so labels like "Prysi vacation" cannot match.
    return null;
  };

  const findPatient = ({ mrn, patientName }) => {
    const mrnKey = normalizeMrnKey(mrn);
    if (mrnKey) {
      const byMrn = patients.find((p) => normalizeMrnKey(p.mrn) === mrnKey);
      if (byMrn) return byMrn;
    }
    const nameTokens = normalizeNameTokensKey(patientName);
    if (!nameTokens) return null;
    const matches = patients.filter((p) => {
      const first = p.firstname || p.first_name || '';
      const last = p.lastname || p.last_name || '';
      const pNameTokens = normalizeNameTokensKey(p.name || `${first} ${last}`);
      return pNameTokens && pNameTokens === nameTokens;
    });
    return matches.length === 1 ? matches[0] : null;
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
      return pk && pk.length >= 3 && (pk.includes(key) || key.includes(pk));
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
    paymentModel: inferPaymentModelFromSisCase({
      ...caseObj,
      payerName: caseObj.payerName || norm(billingObj.payerName) || null,
      paymentModel: caseObj.paymentModel || billingObj.paymentModel || null,
      isProbono: mergedProbono,
      insurancePaid: mergedInsurancePaid,
      insurancePending: mergedInsurancePending,
      patientPaid: mergedPatientPaid,
      patientBalance: mergedPatientBalance
    }),
    priorAuthStatus: caseObj.priorAuthStatus || upper(billingObj.priorAuthStatus) || null,
    expectedReimbursement: pickNum(caseObj.expectedReimbursement, billingObj.expectedReimbursement),
    writeOff: pickNum(caseObj.writeOff, billingObj.writeOff),
    discountAmount: pickNum(caseObj.discountAmount, billingObj.discountAmount),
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

function reconcileCasesAndBilling(rawCases = [], rawBilling = [], { findSurgeon = null } = {}) {
  const normalizedCases = rawCases.map((c, idx) => normalizeCaseRecord(c, idx));
  const mergedBillingIndices = new Set();

  const resolveSurgeonKey = (name) => {
    if (typeof findSurgeon === 'function') {
      const resolved = findSurgeon(name);
      if (resolved) {
        if (resolved.id != null) return `id:${resolved.id}`;
        const canon = normalizeSurgeonTokensKey(formatCanonicalSurgeonName(resolved));
        if (canon) return `tok:${canon}`;
      }
    }
    const tok = normalizeSurgeonTokensKey(name);
    return tok ? `tok:${tok}` : '';
  };

  const dateMrnCaseCounts = new Map();
  const dateSurgeonCaseCounts = new Map();
  normalizedCases.forEach((c) => {
    const mrnKey = normalizeMrnKey(c.mrn);
    if (c.date && mrnKey) {
      const mk = `${c.date}|${mrnKey}`;
      dateMrnCaseCounts.set(mk, (dateMrnCaseCounts.get(mk) || 0) + 1);
    }
    const sk = resolveSurgeonKey(c.surgeonName);
    if (c.date && sk) {
      const k = `${c.date}|${sk}`;
      dateSurgeonCaseCounts.set(k, (dateSurgeonCaseCounts.get(k) || 0) + 1);
    }
  });

  const dateMrnBillCounts = new Map();
  const dateSurgeonBillCounts = new Map();
  rawBilling.forEach((b) => {
    const d = normalizeDateISO(b.date);
    const mrnKey = normalizeMrnKey(b.mrn);
    if (d && mrnKey) {
      const mk = `${d}|${mrnKey}`;
      dateMrnBillCounts.set(mk, (dateMrnBillCounts.get(mk) || 0) + 1);
    }
    const sk = resolveSurgeonKey(b.surgeonName);
    if (d && sk) {
      const k = `${d}|${sk}`;
      dateSurgeonBillCounts.set(k, (dateSurgeonBillCounts.get(k) || 0) + 1);
    }
  });

  const unifiedCases = normalizedCases.map((c) => {
    const cNum = lower(c.caseNumber);
    const cMrn = normalizeMrnKey(c.mrn);
    const dmKey = c.date && cMrn ? `${c.date}|${cMrn}` : null;
    const sk = resolveSurgeonKey(c.surgeonName);
    const dsKey = c.date && sk ? `${c.date}|${sk}` : null;

    let matchIdx = -1;
    if (cNum) {
      matchIdx = rawBilling.findIndex((b, idx) => !mergedBillingIndices.has(idx) && lower(b.caseNumber) === cNum);
    }
    if (
      matchIdx === -1 &&
      dmKey &&
      dateMrnCaseCounts.get(dmKey) === 1 &&
      dateMrnBillCounts.get(dmKey) === 1
    ) {
      matchIdx = rawBilling.findIndex(
        (b, idx) =>
          !mergedBillingIndices.has(idx) &&
          normalizeDateISO(b.date) === c.date &&
          normalizeMrnKey(b.mrn) === cMrn
      );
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
          resolveSurgeonKey(b.surgeonName) === sk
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

const getSurgeonWordTokens = (name) =>
  stripCredentialTokens(name).split(/\s+/).filter(Boolean);

const isSingleTokenBareSurgeon = (name) => {
  const toks = getSurgeonWordTokens(name);
  return toks.length === 1;
};

const hasMultipleSurgeonTokens = (name) => getSurgeonWordTokens(name).length >= 2;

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
  const inferredPaymentModel = inferPaymentModelFromSisCase(c, {
    resolvedPayer: resolved.payer,
    resolvedSurgeon: resolved.surgeon
  });
  if (inferredPaymentModel) comparable.payment_model = inferredPaymentModel;
  if (c.procedureName) comparable.procedure_name = c.procedureName;
  if (c.preOpDiagnosis) comparable.pre_op_diagnosis = c.preOpDiagnosis;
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
  if (c.discountAmount != null) comparable.discount_amount = c.discountAmount;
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
    const bareOverMulti =
      isSingleTokenBareSurgeon(comparable.doctor_name) &&
      hasMultipleSurgeonTokens(existingDoc) &&
      getSurgeonWordTokens(existingDoc).includes(getSurgeonWordTokens(comparable.doctor_name)[0]);
    if (!sameFk && !bareOverMulti && normalizeSurgeonTokensKey(comparable.doctor_name) !== normalizeSurgeonTokensKey(existingDoc)) {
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
  if (comparable.pre_op_diagnosis && lower(comparable.pre_op_diagnosis) !== lower(existing.pre_op_diagnosis)) {
    push('pre_op_diagnosis', existing.pre_op_diagnosis || '—', comparable.pre_op_diagnosis);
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
  if (comparable.duration_minutes != null && Number(comparable.duration_minutes) > 0 && Number(comparable.duration_minutes) !== Number(existing.duration_minutes)) {
    push('duration_minutes', existing.duration_minutes != null ? `${existing.duration_minutes}m` : '—', `${comparable.duration_minutes}m`);
  }
  if (
    comparable.actual_duration_minutes != null &&
    Number(comparable.actual_duration_minutes) > 0 &&
    Number(comparable.actual_duration_minutes) !== Number(existing.actual_duration_minutes)
  ) {
    push(
      'actual_duration_minutes',
      existing.actual_duration_minutes != null ? `${existing.actual_duration_minutes}m` : '—',
      `${comparable.actual_duration_minutes}m`
    );
  }
  if (comparable.turnover_time != null && Number(comparable.turnover_time) > 0 && Number(comparable.turnover_time) !== Number(existing.turnover_time)) {
    push('turnover_time', existing.turnover_time != null ? `${existing.turnover_time}m` : '—', `${comparable.turnover_time}m`);
  }

  const currencyFields = [
    ['expected_reimbursement', existing.expected_reimbursement ?? 0],
    ['write_off', existing.write_off ?? 0],
    ['discount_amount', existing.discount_amount ?? existing.discount ?? 0],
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
    // Match sparse update > 0 guards so unbilled $0 rows never surface fake UPDATE/FIELD_CONFLICT diffs
    if (comparable[field] != null && Number(comparable[field]) > 0 && Number(comparable[field]) !== Number(existingVal)) {
      push(field, `$${existingVal}`, `$${comparable[field]}`);
    }
  }

  if (comparable.is_probono != null && Boolean(comparable.is_probono) !== Boolean(existing.is_probono)) {
    push('is_probono', String(Boolean(existing.is_probono)), String(Boolean(comparable.is_probono)));
  }
  const existingPm = lower(existing.payment_model || '');
  const existingIsSelfPay =
    existingPm.includes('self') ||
    existingPm.includes('cosmetic') ||
    Boolean(existing.notes && String(existing.notes).includes('Fixed Facility Fee Case'));
  if (
    comparable.payment_model &&
    !(existingIsSelfPay && comparable.payment_model === 'Insurance') &&
    String(comparable.payment_model) !== String(existing.payment_model || 'Insurance')
  ) {
    push('payment_model', existing.payment_model || 'Insurance', comparable.payment_model);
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
  const hasWindow = Boolean(dateWindow.minDate && dateWindow.maxDate);
  if (!hasWindow && !includeAllDates) return [];
  const useWindow = hasWindow && !includeAllDates;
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
  const blockRows = (extractedPayload.blocks || []).map((rawBlk, idx) => {
    const blk = normalizeBlockRecord(rawBlk, idx);
    const stagingId = `blk:${blk.id || idx}`;
    const roomObj = findRoom(blk.roomName);

    if (isNonSurgeonBlockLabel(blk.ownerName)) {
      return {
        stagingId,
        dataset: SIS_DATASETS.BLOCKS,
        status: 'SKIPPED_NON_BLOCK',
        selected: false,
        raw: blk,
        matchedExistingId: null,
        conflictingExistingIds: [],
        conflictingBlocks: [],
        existingTargetTable: blk.date ? 'or_block_schedule' : (roomObj ? 'or_block_definitions' : 'or_block_schedule'),
        resolvedRoom: roomObj,
        resolvedSurgeon: null,
        resolvedSurgeonName: '',
        matchConfidence: 'NON_BLOCK',
        diffs: [{ field: 'non_operative_block', oldVal: blk.ownerName || '—', newVal: 'Skipped (vacation/non-block)' }]
      };
    }

    const surgeonObj = findSurgeon(blk.ownerName);
    const resolvedSurgeonName = surgeonObj ? formatCanonicalSurgeonName(surgeonObj) : '';
    const ownerKey = normalizeSurgeonTokensKey(blk.ownerName);
    const canonicalOwnerKey = normalizeSurgeonTokensKey(resolvedSurgeonName || blk.ownerName);
    const roomKey = normalizeRoomKey(blk.roomName);

    const sameSurgeonRecord = (existingProviderName) => {
      const exKey = normalizeSurgeonTokensKey(existingProviderName);
      if (exKey && (exKey === ownerKey || exKey === canonicalOwnerKey)) return true;
      if (surgeonObj && existingProviderName) {
        const exSurgeon = findSurgeon(existingProviderName);
        if (exSurgeon && exSurgeon.id != null && surgeonObj.id != null && String(exSurgeon.id) === String(surgeonObj.id)) {
          return true;
        }
      }
      return false;
    };

    const existingSchedule = blk.date
      ? orBlockSchedule.find(
          (s) =>
            normalizeDateISO(s.date) === blk.date &&
            normalizeRoomKey(s.room_name) === roomKey &&
            sameSurgeonRecord(s.provider_name)
        )
      : null;

    const existingDef = !blk.date && blk.dayOfWeek !== null
      ? orBlockDefinitions.find(
          (d) =>
            Number(d.day_of_week) === Number(blk.dayOfWeek) &&
            normalizeRoomKey(d.room_name || d.room_number) === roomKey &&
            sameSurgeonRecord(d.owner_name)
        )
      : null;

    const existing = existingSchedule || existingDef;
    const diffs = [];
    let status = 'NEW';
    let conflictingExistingIds = [];
    let conflictingBlocks = [];

    if (existing) {
      const oldStart = normalizeTimeHHMM(existing.start_time) || '';
      const oldEnd = normalizeTimeHHMM(existing.end_time) || '';
      if (blk.startTime && oldStart && blk.startTime !== oldStart) {
        diffs.push({ field: 'start_time', oldVal: oldStart, newVal: blk.startTime });
      }
      if (blk.endTime && oldEnd && blk.endTime !== oldEnd) {
        diffs.push({ field: 'end_time', oldVal: oldEnd, newVal: blk.endTime });
      }
      status = diffs.length > 0 ? 'UPDATE' : 'UNCHANGED';
    } else if (blk.date) {
      const overlappingBlocks = orBlockSchedule.filter((s) => {
        if (normalizeDateISO(s.date) !== blk.date || normalizeRoomKey(s.room_name) !== roomKey) return false;
        const sStart = normalizeTimeHHMM(s.start_time) || '07:00';
        const sEnd = normalizeTimeHHMM(s.end_time) || '15:00';
        return blk.startTime < sEnd && blk.endTime > sStart && !sameSurgeonRecord(s.provider_name);
      });
      if (overlappingBlocks.length > 0) {
        status = 'CONFLICT';
        conflictingExistingIds = overlappingBlocks.map((o) => o.id).filter((id) => id != null);
        conflictingBlocks = overlappingBlocks.map((o) => ({
          id: o.id,
          provider_name: o.provider_name,
          start_time: normalizeTimeHHMM(o.start_time) || '',
          end_time: normalizeTimeHHMM(o.end_time) || ''
        }));
        diffs.push({
          field: 'room_collision',
          oldVal: overlappingBlocks
            .map((o) => `${o.provider_name} (${normalizeTimeHHMM(o.start_time) || ''}-${normalizeTimeHHMM(o.end_time) || ''})`)
            .join(', '),
          newVal: `${resolvedSurgeonName || blk.ownerName} (${blk.startTime}-${blk.endTime})`
        });
      }
    }

    if (!surgeonObj && diffs.length === 0) {
      diffs.push({
        field: 'surgeon_match',
        oldVal: blk.ownerName,
        newVal: 'Unmatched ASC surgeon — match required before sync'
      });
    }

    return {
      stagingId,
      dataset: SIS_DATASETS.BLOCKS,
      status,
      selected: Boolean(surgeonObj) && (status === 'NEW' || status === 'UPDATE'),
      raw: blk,
      matchedExistingId: existing?.id || null,
      conflictingExistingIds,
      conflictingBlocks,
      existingTargetTable: blk.date ? 'or_block_schedule' : (roomObj ? 'or_block_definitions' : 'or_block_schedule'),
      resolvedRoom: roomObj,
      resolvedSurgeon: surgeonObj,
      resolvedSurgeonName,
      matchConfidence: surgeonObj ? 'MATCHED' : 'UNMATCHED',
      diffs
    };
  });

  // 2. Unify cases + matching billingAndClearance, then diff bidirectionally against surgeries
  const { unifiedCases, unmatchedBilling } = reconcileCasesAndBilling(
    extractedPayload.cases || [],
    extractedPayload.billingAndClearance || [],
    { findSurgeon }
  );

  const matchedSurgeryIds = new Set();

  const isSameSurgeonMatch = (s, resolvedSurgeon, surgeonTokKey) => {
    const existingName = s.doctor_name || s.doctor || (s.surgeons ? `${s.surgeons.firstname || ''} ${s.surgeons.lastname || ''}` : '');
    const sSurg = normalizeSurgeonTokensKey(existingName);
    if (resolvedSurgeon?.id != null && s.surgeon_id != null && String(s.surgeon_id) === String(resolvedSurgeon.id)) {
      return true;
    }
    if (resolvedSurgeon && existingName) {
      const matchedExisting = findSurgeon(existingName);
      if (matchedExisting && resolvedSurgeon.id != null && matchedExisting.id != null && String(matchedExisting.id) === String(resolvedSurgeon.id)) {
        return true;
      }
      const canonicalResolved = formatCanonicalSurgeonName(resolvedSurgeon);
      if (matchedExisting) {
        const canonicalExisting = formatCanonicalSurgeonName(matchedExisting);
        if (canonicalExisting && canonicalResolved === canonicalExisting) {
          return true;
        }
      } else {
        const resolvedTok = normalizeSurgeonTokensKey(canonicalResolved);
        if (resolvedTok && sSurg === resolvedTok) {
          return true;
        }
      }
    }
    return Boolean(surgeonTokKey && sSurg === surgeonTokKey);
  };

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

    const cMrn = normalizeMrnKey(c.mrn);
    const isNonOpCase = Boolean(c.surgeonName && isNonSurgeonBlockLabel(c.surgeonName) && !resolvedSurgeon);
    const isUnmatched = (s, sIdx) => {
      const idKey = s.id != null ? String(s.id) : `idx:${sIdx}`;
      return !matchedSurgeryIds.has(idKey);
    };
    const isSameSurgeon = (s) => isSameSurgeonMatch(s, resolvedSurgeon, surgeonTokKey);

    // 4-Tier deterministic case matching hierarchy (local browser only)
    let matchedIndex = -1;
    let matchMethod = 'UNMATCHED';

    // Tier 1: Exact case_number (must still be unmatched so duplicates cannot double-bind)
    if (!isNonOpCase && cNum) {
      matchedIndex = surgeries.findIndex((s, idx) => isUnmatched(s, idx) && lower(s.case_number) === cNum);
      if (matchedIndex >= 0) matchMethod = 'CASE_NUMBER';
    }
    // Tier 2: Date + resolvedPatient/MRN + same surgeon (catches OR room & start time mismatches!)
    if (!isNonOpCase && matchedIndex === -1 && c.date && (resolvedPatient?.id != null || cMrn)) {
      matchedIndex = surgeries.findIndex((s, idx) => {
        if (!isUnmatched(s, idx)) return false;
        if (normalizeDateISO(s.date) !== c.date) return false;
        const sMrn = normalizeMrnKey(s.patients?.mrn || s.patient_mrn);
        const samePatient =
          (resolvedPatient?.id != null && String(s.patient_id || '') === String(resolvedPatient.id)) ||
          (cMrn && sMrn && sMrn === cMrn);
        return Boolean(samePatient && (!surgeonTokKey || isSameSurgeon(s)));
      });
      if (matchedIndex >= 0) matchMethod = 'PATIENT_DATE_SURGEON';
    }
    // Tier 3: Date + surgeon + OR room + start time (require both start times to prevent greedy mismatches)
    if (!isNonOpCase && matchedIndex === -1 && c.date && surgeonTokKey && c.startTime) {
      matchedIndex = surgeries.findIndex((s, idx) => {
        if (!isUnmatched(s, idx)) return false;
        if (normalizeDateISO(s.date) !== c.date) return false;
        if (!isSameSurgeon(s)) return false;
        const sRoom = normalizeRoomKey(s.or_room || s.or || s.operating_rooms?.room_name);
        const sStart = normalizeTimeHHMM(s.start_time);
        return Boolean(
          (!roomKey || !sRoom || sRoom === roomKey) &&
          sStart &&
          sStart === c.startTime
        );
      });
      if (matchedIndex >= 0) matchMethod = 'DATE_SURGEON_ROOM_TIME';
    }
    // Tier 4: Unique unmatched surgery for (date, surgeon)
    if (!isNonOpCase && matchedIndex === -1 && c.date && surgeonTokKey) {
      const candidates = [];
      surgeries.forEach((s, idx) => {
        if (isUnmatched(s, idx) && normalizeDateISO(s.date) === c.date && isSameSurgeon(s)) {
          candidates.push(idx);
        }
      });
      if (candidates.length === 1) {
        matchedIndex = candidates[0];
        matchMethod = 'DATE_SURGEON_SLOT';
      }
    }

    const existing = matchedIndex >= 0 ? surgeries[matchedIndex] : null;
    if (existing) {
      matchedSurgeryIds.add(existing.id != null ? String(existing.id) : `idx:${matchedIndex}`);
    }

    let patientLinkStatus = 'UNRESOLVED_IN_SIS';
    if (!existing) {
      patientLinkStatus = 'MISSING_IN_ASC';
    } else {
      const sMrn = normalizeMrnKey(existing.patients?.mrn || existing.patient_mrn);
      if (resolvedPatient?.id != null && existing.patient_id != null) {
        patientLinkStatus = String(existing.patient_id) === String(resolvedPatient.id)
          ? 'MATCHED'
          : 'MISMATCHED_PATIENT';
      } else if (cMrn && sMrn) {
        patientLinkStatus = cMrn === sMrn ? 'MATCHED' : 'MISMATCHED_PATIENT';
      }
    }

    const diffComparable = buildCaseDiffComparable(c, {
      room: resolvedRoom,
      surgeon: resolvedSurgeon,
      patient: resolvedPatient,
      payer: resolvedPayer
    });

    let status = isNonOpCase ? 'SKIPPED_NON_CASE' : 'NEW';
    let alignmentStatus = isNonOpCase ? 'SKIPPED_NON_CASE' : ALIGNMENT_STATUSES.MISSING_IN_ASC;
    let diffs = [];
    let completenessGaps = [];

    if (!isNonOpCase && existing) {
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
      matchMethod,
      patientLinkStatus,
      selected: !isNonOpCase && (status === 'NEW' || status === 'UPDATE'),
      raw: c,
      rawParsed,
      diffComparable,
      billingMerged,
      matchedExistingId: existing?.id ?? null,
      existingDoctorName: existing?.doctor_name || existing?.doctor || null,
      existingPaymentModel: existing?.payment_model || null,
      existingNotes: existing?.notes || null,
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
    const bMrn = normalizeMrnKey(normalizedBill.mrn);
    const surgeonTokKey = normalizeSurgeonTokensKey(normalizedBill.surgeonName);
    const bDate = normalizeDateISO(normalizedBill.date);
    const resolvedSurgeon = findSurgeon(normalizedBill.surgeonName);
    const resolvedPatient = findPatient({ mrn: normalizedBill.mrn, patientName: normalizedBill.patientName });
    const resolvedPayer = findPayer(normalizedBill.payerName);

    const isUnmatchedSurgery = (s, sIdx) => {
      const idKey = s.id != null ? String(s.id) : `idx:${sIdx}`;
      return !matchedSurgeryIds.has(idKey);
    };

    let existing = null;
    if (cNum) {
      existing = surgeries.find((s, sIdx) => isUnmatchedSurgery(s, sIdx) && lower(s.case_number) === cNum) || null;
    }
    if (!existing && bDate && (resolvedPatient?.id != null || bMrn)) {
      existing = surgeries.find((s, sIdx) => {
        if (!isUnmatchedSurgery(s, sIdx)) return false;
        if (normalizeDateISO(s.date) !== bDate) return false;
        const sMrn = normalizeMrnKey(s.patients?.mrn || s.patient_mrn);
        const samePatient =
          (resolvedPatient?.id != null && String(s.patient_id || '') === String(resolvedPatient.id)) ||
          (bMrn && sMrn && sMrn === bMrn);
        return Boolean(samePatient && (!surgeonTokKey || isSameSurgeonMatch(s, resolvedSurgeon, surgeonTokKey)));
      }) || null;
    }
    if (!existing && bDate && surgeonTokKey) {
      const candidates = surgeries.filter(
        (s, sIdx) =>
          isUnmatchedSurgery(s, sIdx) &&
          normalizeDateISO(s.date) === bDate &&
          isSameSurgeonMatch(s, resolvedSurgeon, surgeonTokKey)
      );
      if (candidates.length === 1) existing = candidates[0];
    }
    if (!existing && bMrn && !bDate) {
      const mrnMatches = surgeries.filter(
        (s, sIdx) => isUnmatchedSurgery(s, sIdx) && normalizeMrnKey(s.patients?.mrn || s.patient_mrn) === bMrn
      );
      if (mrnMatches.length === 1) existing = mrnMatches[0];
    }

    const diffs = [];
    let status = existing ? 'UNCHANGED' : 'NEW';
    if (existing) {
      const comparable = {};
      if (normalizedBill.expectedReimbursement != null && normalizedBill.expectedReimbursement > 0) {
        comparable.expected_reimbursement = normalizedBill.expectedReimbursement;
      }
      if (normalizedBill.writeOff != null && normalizedBill.writeOff > 0) comparable.write_off = normalizedBill.writeOff;
      if (normalizedBill.discountAmount != null && normalizedBill.discountAmount > 0) comparable.discount_amount = normalizedBill.discountAmount;
      if (normalizedBill.isProbono != null) comparable.is_probono = normalizedBill.isProbono;
      if (normalizedBill.suppliesCost != null && normalizedBill.suppliesCost > 0) comparable.supplies_cost = normalizedBill.suppliesCost;
      if (normalizedBill.implantsCost != null && normalizedBill.implantsCost > 0) comparable.implants_cost = normalizedBill.implantsCost;
      if (normalizedBill.medicationsCost != null && normalizedBill.medicationsCost > 0) comparable.medications_cost = normalizedBill.medicationsCost;
      if (normalizedBill.trayCost != null && normalizedBill.trayCost > 0) comparable.tray_cost = normalizedBill.trayCost;
      if (normalizedBill.actualLaborCost != null && normalizedBill.actualLaborCost > 0) comparable.actual_labor_cost = normalizedBill.actualLaborCost;
      if (normalizedBill.actualRoomCost != null && normalizedBill.actualRoomCost > 0) comparable.actual_room_cost = normalizedBill.actualRoomCost;
      if (normalizedBill.priorAuthStatus) comparable.prior_auth_status = normalizedBill.priorAuthStatus;
      if (resolvedPayer?.id != null) comparable.primary_payer_id = resolvedPayer.id;
      const inferredBillModel = inferPaymentModelFromSisCase(normalizedBill, {
        resolvedPayer,
        resolvedSurgeon
      });
      if (inferredBillModel) comparable.payment_model = inferredBillModel;
      if (normalizedBill.billedAmount != null && normalizedBill.billedAmount > 0) comparable.billed_amount = normalizedBill.billedAmount;
      if (normalizedBill.claimStatus) comparable.claim_status = normalizedBill.claimStatus;
      if (normalizedBill.paymentStatus) comparable.payment_status = normalizedBill.paymentStatus;
      if (normalizedBill.insurancePaid != null && normalizedBill.insurancePaid > 0) comparable.insurance_paid = normalizedBill.insurancePaid;
      if (normalizedBill.insurancePending != null && normalizedBill.insurancePending > 0) comparable.insurance_pending = normalizedBill.insurancePending;
      if (normalizedBill.patientPaid != null && normalizedBill.patientPaid > 0) comparable.patient_paid = normalizedBill.patientPaid;
      if (normalizedBill.patientBalance != null && normalizedBill.patientBalance > 0) comparable.patient_balance = normalizedBill.patientBalance;
      if (normalizedBill.patientPrepayment != null && normalizedBill.patientPrepayment > 0) comparable.patient_prepayment = normalizedBill.patientPrepayment;
      if (normalizedBill.prepaymentDate) comparable.prepayment_date = normalizedBill.prepaymentDate;
      if (normalizedBill.prepaymentMethod) comparable.prepayment_method = normalizedBill.prepaymentMethod;
      if (normalizedBill.prepaymentReference) comparable.prepayment_reference = normalizedBill.prepaymentReference;
      if (normalizedBill.remittanceDate) comparable.remittance_date = normalizedBill.remittanceDate;
      if (normalizedBill.paidAt) comparable.paid_at = normalizedBill.paidAt;
      if (normalizedBill.carcCodes.length > 0) comparable.carc_codes = normalizedBill.carcCodes;
      if (normalizedBill.statementDate) comparable.statement_date = normalizedBill.statementDate;
      if (normalizedBill.hpCleared != null) comparable.hp_cleared = normalizedBill.hpCleared;
      if (normalizedBill.labsCleared != null) comparable.labs_cleared = normalizedBill.labsCleared;

      diffs.push(...computeCaseFieldDiffs(comparable, existing, { surgeon: resolvedSurgeon }));
      status = diffs.length > 0 ? 'UPDATE' : 'UNCHANGED';
    }

    return {
      stagingId: `bill:${normalizedBill.id || idx}`,
      dataset: SIS_DATASETS.BILLING,
      status,
      selected: status === 'UPDATE' || status === 'NEW',
      raw: normalizedBill,
      matchedExistingId: existing?.id || null,
      existingPaymentModel: existing?.payment_model || null,
      existingNotes: existing?.notes || null,
      resolvedSurgeon,
      resolvedPatient,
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

export function buildBlockScheduleAuditTable(diff = {}) {
  const headers = [
    'Sync Status',
    'Date',
    'OR Room',
    'Matched Surgeon',
    'SIS Label',
    'Match Status',
    'Start Time',
    'End Time',
    'Duration (mins)',
    'Target Table',
    'ASC Match ID',
    'Conflict / Field Diffs'
  ];

  const calcDurationMins = (start, end) => {
    if (!start || !end) return '';
    const [sh, sm] = String(start).slice(0, 5).split(':').map(Number);
    const [eh, em] = String(end).slice(0, 5).split(':').map(Number);
    if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return '';
    const diffMins = (eh * 60 + em) - (sh * 60 + sm);
    return diffMins > 0 ? diffMins : '';
  };

  const rows = (diff.blocks || []).map((row) => {
    const b = row.raw || {};
    const start = b.startTime ? String(b.startTime).slice(0, 5) : '';
    const end = b.endTime ? String(b.endTime).slice(0, 5) : '';
    const duration = Number.isFinite(Number(b.durationMinutes)) && Number(b.durationMinutes) > 0
      ? Number(b.durationMinutes)
      : calcDurationMins(start, end);
    const conflictSummary = (row.conflictingBlocks || [])
      .map((c) => `Conflicts with ${c.provider_name || 'existing block'} (${c.start_time || ''}-${c.end_time || ''})`)
      .join('; ');
    const diffSummary = (row.diffs || [])
      .map((d) => `${d.field}: ${d.oldVal} -> ${d.newVal}`)
      .join(' | ');
    const combinedDiffs = [conflictSummary, diffSummary].filter(Boolean).join(' | ');

    return [
      row.status || '',
      b.date || '',
      row.resolvedRoom?.room_name || normalizeOrLabel(b.roomName) || b.roomName || '',
      row.resolvedSurgeonName || '',
      b.ownerName || '',
      row.matchConfidence || (row.resolvedSurgeon ? 'MATCHED' : 'UNMATCHED'),
      start,
      end,
      duration,
      row.existingTargetTable || 'or_block_schedule',
      row.matchedExistingId ?? '',
      combinedDiffs
    ];
  });

  return {
    headers,
    rows,
    fileSlug: 'sis-block-schedule-audit',
    tableName: 'sis_block_schedule_audit',
    phiHeaders: []
  };
}

export function buildDatasetAuditTable(diff = {}, activeDatasetTab = SIS_DATASETS.CASES, exceptions = []) {
  const caseRowsCount = (diff.cases?.length || 0) + (diff.missingInSis?.length || 0);
  const blockRowsCount = diff.blocks?.length || 0;
  const prefRowsCount = diff.preferenceCards?.length || 0;
  const billingRowsCount = diff.billingAndClearance?.length || 0;

  let target = activeDatasetTab;
  if (target === SIS_DATASETS.CASES && caseRowsCount === 0) {
    if (blockRowsCount > 0) target = SIS_DATASETS.BLOCKS;
    else if (prefRowsCount > 0) target = SIS_DATASETS.PREFERENCE_CARDS;
    else if (billingRowsCount > 0) target = SIS_DATASETS.BILLING;
  }

  if (target === SIS_DATASETS.BLOCKS) {
    return buildBlockScheduleAuditTable(diff);
  }

  if (target === SIS_DATASETS.PREFERENCE_CARDS) {
    const headers = ['Sync Status', 'Surgeon', 'Procedure / Card', 'Specialty', 'ASC Match ID', 'Field Diffs'];
    const rows = (diff.preferenceCards || []).map((row) => {
      const r = row.raw || {};
      const diffSummary = (row.diffs || []).map((d) => `${d.field}: ${d.oldVal} -> ${d.newVal}`).join(' | ');
      return [
        row.status || '',
        row.resolvedSurgeonName || r.surgeonName || '',
        r.cardName || r.procedureName || '',
        r.specialty || '',
        row.matchedExistingId ?? '',
        diffSummary
      ];
    });
    return {
      headers,
      rows,
      fileSlug: 'sis-preference-cards-audit',
      tableName: 'sis_preference_cards_audit',
      phiHeaders: []
    };
  }

  if (target === SIS_DATASETS.BILLING) {
    const headers = ['Sync Status', 'Date', 'Surgeon', 'Procedure / CPT', 'Payer', 'Status', 'Billed / Expected', 'ASC Match ID', 'Field Diffs'];
    const rows = (diff.billingAndClearance || []).map((row) => {
      const r = row.raw || {};
      const diffSummary = (row.diffs || []).map((d) => `${d.field}: ${d.oldVal} -> ${d.newVal}`).join(' | ');
      return [
        row.status || '',
        r.date || '',
        row.resolvedSurgeonName || r.surgeonName || '',
        Array.isArray(r.cptCodes) ? r.cptCodes.join(' ') : (r.procedureName || ''),
        r.payerName || '',
        r.status || r.clearanceStatus || '',
        r.billedAmount ?? r.expectedReimbursement ?? '',
        row.matchedExistingId ?? '',
        diffSummary
      ];
    });
    return {
      headers,
      rows,
      fileSlug: 'sis-billing-audit',
      tableName: 'sis_billing_audit',
      phiHeaders: ['Field Diffs']
    };
  }

  if (target === 'exceptions') {
    const headers = ['Staging Row ID', 'Severity', 'Exception Code', 'Dataset', 'Summary', 'Details'];
    const rows = (Array.isArray(exceptions) ? exceptions : []).map((ex) => [
      ex.stagingRowId || ex.id || '',
      ex.severity || '',
      ex.exceptionCode || ex.code || '',
      ex.dataset || '',
      ex.summary || ex.message || '',
      ex.details && typeof ex.details === 'object' ? JSON.stringify(ex.details) : (ex.suggestedAction || '')
    ]);
    return {
      headers,
      rows,
      fileSlug: 'sis-exception-queue-audit',
      tableName: 'sis_exception_queue_audit',
      phiHeaders: ['Summary', 'Details']
    };
  }

  const caseAudit = buildAlignmentAuditTable(diff);
  return {
    ...caseAudit,
    fileSlug: 'sis-case-alignment-audit',
    tableName: 'sis_case_alignment_audit',
    phiHeaders: ['Field Diffs']
  };
}

export function buildAlignmentAuditCsv(diff = {}) {
  const { headers, rows } = buildAlignmentAuditTable(diff);
  return [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

function buildCaseInsertPayload(item, facilityId) {
  const c = item.raw || {};
  const derivedDuration = c.durationMinutes ?? calcMinutesDiff(c.startTime, c.endTime);
  // Note: public.surgeries does not have end_time, scheduled_end_time, anesthesia_type,
  // referring_physician, or_time_booked, case_id_status, case_id_reason, or failed_stage columns.
  // Keep those on the normalized JS object and derive duration_minutes instead of sending unknown DB columns.
  const payload = {
    facility_id: facilityId,
    date: c.date || todayIsoInZone(SIS_FACILITY_TIMEZONE),
    or_room: item.resolvedRoom?.room_name || normalizeOrLabel(c.orRoom) || 'OR 1',
    operating_room_id: item.resolvedRoom?.id ?? null,
    doctor_name: (item.resolvedSurgeon ? formatCanonicalSurgeonName(item.resolvedSurgeon) : '') || c.surgeonName || 'Attending Surgeon',
    surgeon_id: item.resolvedSurgeon?.id ?? null,
    procedure_name: c.procedureName || 'SIS Imported Procedure',
    cpt_codes: Array.isArray(c.cptCodes) ? c.cptCodes : [],
    specialty: c.specialty || 'General Surgery',
    duration_minutes: derivedDuration ?? 60,
    status: c.status || 'Scheduled'
  };

  if (item.resolvedPatient?.id != null) payload.patient_id = item.resolvedPatient.id;
  if (item.resolvedPayer?.id != null) payload.primary_payer_id = item.resolvedPayer.id;
  payload.payment_model = inferPaymentModelFromSisCase(c, {
    resolvedPayer: item.resolvedPayer,
    resolvedSurgeon: item.resolvedSurgeon
  }) || 'Insurance';
  if (c.caseNumber) payload.case_number = c.caseNumber;
  if (c.preOpDiagnosis) payload.pre_op_diagnosis = c.preOpDiagnosis;
  if (c.cancellationReason) payload.cancellation_reason_text = c.cancellationReason;
  if (c.startTime) payload.start_time = c.startTime;
  if (c.actualStartTime) payload.actual_start_time = c.actualStartTime;
  if (c.actualEndTime) payload.actual_end_time = c.actualEndTime;
  if (c.actualDurationMinutes != null) payload.actual_duration_minutes = c.actualDurationMinutes;
  if (c.turnoverMinutes != null) payload.turnover_time = c.turnoverMinutes;
  if (c.expectedReimbursement != null) payload.expected_reimbursement = c.expectedReimbursement;
  if (c.writeOff != null) payload.write_off = c.writeOff;
  if (c.discountAmount != null) payload.discount_amount = c.discountAmount;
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
  const incomingDocName = (item.resolvedSurgeon ? formatCanonicalSurgeonName(item.resolvedSurgeon) : '') || c.surgeonName;
  if (incomingDocName) {
    const existingDoc = norm(item.existingDoctorName);
    const incomingIsBare = isSingleTokenBareSurgeon(incomingDocName);
    const existingIsMulti = hasMultipleSurgeonTokens(existingDoc);
    const sameDocTokens = existingDoc && normalizeSurgeonTokensKey(incomingDocName) === normalizeSurgeonTokensKey(existingDoc);
    if (!sameDocTokens && !(incomingIsBare && existingIsMulti)) {
      patch.doctor_name = incomingDocName;
    }
  }
  if (item.resolvedSurgeon?.id != null) patch.surgeon_id = item.resolvedSurgeon.id;
  if (item.resolvedPatient?.id != null) patch.patient_id = item.resolvedPatient.id;
  if (item.resolvedPayer?.id != null) patch.primary_payer_id = item.resolvedPayer.id;
  const existingPm = lower(item.existingPaymentModel || '');
  const existingIsSelfPay = existingPm.includes('self') || existingPm.includes('cosmetic') || Boolean(item.existingNotes && String(item.existingNotes).includes('Fixed Facility Fee Case'));
  const inferredPatchModel = inferPaymentModelFromSisCase(c, {
    resolvedPayer: item.resolvedPayer,
    resolvedSurgeon: item.resolvedSurgeon
  });
  // Protect Self-Pay / Cosmetic cases from accidental flip to Insurance on stray payer strings
  if (inferredPatchModel && !(existingIsSelfPay && inferredPatchModel === 'Insurance')) {
    patch.payment_model = inferredPatchModel;
  }
  if (c.procedureName) patch.procedure_name = c.procedureName;
  if (c.preOpDiagnosis) patch.pre_op_diagnosis = c.preOpDiagnosis;
  if (Array.isArray(c.cptCodes) && c.cptCodes.length > 0) patch.cpt_codes = c.cptCodes;
  if (c.specialty) patch.specialty = c.specialty;
  if (c.status) patch.status = c.status;
  if (c.cancellationReason) patch.cancellation_reason_text = c.cancellationReason;
  if (c.startTime) patch.start_time = c.startTime;
  if (c.actualStartTime) patch.actual_start_time = c.actualStartTime;
  if (c.actualEndTime) patch.actual_end_time = c.actualEndTime;
  // Derive duration_minutes from startTime/endTime when explicit duration is absent;
  // do not write non-existent end_time/anesthesia_type/referring_physician columns to public.surgeries.
  const sparseDuration = (c.durationMinutes != null && Number(c.durationMinutes) > 0)
    ? c.durationMinutes
    : calcMinutesDiff(c.startTime, c.endTime);
  if (sparseDuration != null && Number(sparseDuration) > 0) patch.duration_minutes = sparseDuration;
  if (c.actualDurationMinutes != null && Number(c.actualDurationMinutes) > 0) patch.actual_duration_minutes = c.actualDurationMinutes;
  if (c.turnoverMinutes != null && Number(c.turnoverMinutes) > 0) patch.turnover_time = c.turnoverMinutes;
  // Guard currency fields against unbilled $0 SIS Schedule Grid rows wiping real ASC values
  if (c.expectedReimbursement != null && Number(c.expectedReimbursement) > 0) patch.expected_reimbursement = c.expectedReimbursement;
  if (c.writeOff != null && Number(c.writeOff) > 0) patch.write_off = c.writeOff;
  if (c.discountAmount != null && Number(c.discountAmount) > 0) patch.discount_amount = c.discountAmount;
  if (c.isProbono != null) patch.is_probono = c.isProbono;
  if (c.suppliesCost != null && Number(c.suppliesCost) > 0) patch.supplies_cost = c.suppliesCost;
  if (c.implantsCost != null && Number(c.implantsCost) > 0) patch.implants_cost = c.implantsCost;
  if (c.medicationsCost != null && Number(c.medicationsCost) > 0) patch.medications_cost = c.medicationsCost;
  if (c.trayCost != null && Number(c.trayCost) > 0) patch.tray_cost = c.trayCost;
  if (c.actualLaborCost != null && Number(c.actualLaborCost) > 0) patch.actual_labor_cost = c.actualLaborCost;
  if (c.actualRoomCost != null && Number(c.actualRoomCost) > 0) patch.actual_room_cost = c.actualRoomCost;
  if (c.priorAuthStatus) patch.prior_auth_status = c.priorAuthStatus;
  if (c.billedAmount != null && Number(c.billedAmount) > 0) patch.billed_amount = c.billedAmount;
  if (c.claimStatus) patch.claim_status = c.claimStatus;
  if (c.paymentStatus) patch.payment_status = c.paymentStatus;
  if (c.insurancePaid != null && Number(c.insurancePaid) > 0) patch.insurance_paid = c.insurancePaid;
  if (c.insurancePending != null && Number(c.insurancePending) > 0) patch.insurance_pending = c.insurancePending;
  if (c.patientPaid != null && Number(c.patientPaid) > 0) patch.patient_paid = c.patientPaid;
  if (c.patientBalance != null && Number(c.patientBalance) > 0) patch.patient_balance = c.patientBalance;
  if (c.patientPrepayment != null && Number(c.patientPrepayment) > 0) patch.patient_prepayment = c.patientPrepayment;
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
  'labs_cleared',
  'discount_amount'
];

function buildBillingSparseUpdatePayload(item) {
  const b = normalizeBillingRecord(item.raw || {});
  const patch = {};

  if (b.expectedReimbursement != null && b.expectedReimbursement > 0) patch.expected_reimbursement = b.expectedReimbursement;
  if (b.writeOff != null && b.writeOff > 0) patch.write_off = b.writeOff;
  if (b.discountAmount != null && b.discountAmount > 0) patch.discount_amount = b.discountAmount;
  if (b.isProbono != null) patch.is_probono = b.isProbono;
  if (b.suppliesCost != null && b.suppliesCost > 0) patch.supplies_cost = b.suppliesCost;
  if (b.implantsCost != null && b.implantsCost > 0) patch.implants_cost = b.implantsCost;
  if (b.medicationsCost != null && b.medicationsCost > 0) patch.medications_cost = b.medicationsCost;
  if (b.trayCost != null && b.trayCost > 0) patch.tray_cost = b.trayCost;
  if (b.actualLaborCost != null && b.actualLaborCost > 0) patch.actual_labor_cost = b.actualLaborCost;
  if (b.actualRoomCost != null && b.actualRoomCost > 0) patch.actual_room_cost = b.actualRoomCost;
  if (b.priorAuthStatus) patch.prior_auth_status = upper(b.priorAuthStatus);
  if (item.resolvedPayer?.id != null) patch.primary_payer_id = item.resolvedPayer.id;
  const existingPm = lower(item.existingPaymentModel || '');
  const existingIsSelfPay =
    existingPm.includes('self') ||
    existingPm.includes('cosmetic') ||
    Boolean(item.existingNotes && String(item.existingNotes).includes('Fixed Facility Fee Case'));
  const inferredBillModel = inferPaymentModelFromSisCase(b, {
    resolvedPayer: item.resolvedPayer,
    resolvedSurgeon: item.resolvedSurgeon
  });
  if (inferredBillModel && !(existingIsSelfPay && inferredBillModel === 'Insurance')) {
    patch.payment_model = inferredBillModel;
  }
  if (b.billedAmount != null && b.billedAmount > 0) patch.billed_amount = b.billedAmount;
  if (b.claimStatus) patch.claim_status = b.claimStatus;
  if (b.paymentStatus) patch.payment_status = b.paymentStatus;
  if (b.insurancePaid != null && b.insurancePaid > 0) patch.insurance_paid = b.insurancePaid;
  if (b.insurancePending != null && b.insurancePending > 0) patch.insurance_pending = b.insurancePending;
  if (b.patientPaid != null && b.patientPaid > 0) patch.patient_paid = b.patientPaid;
  if (b.patientBalance != null && b.patientBalance > 0) patch.patient_balance = b.patientBalance;
  if (b.patientPrepayment != null && b.patientPrepayment > 0) patch.patient_prepayment = b.patientPrepayment;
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

export async function persistSurgeryPatch(db, surgeryId, patch, options = {}) {
  const billingKeySet = new Set(BILLING_SYNC_PATCH_KEYS);
  const billingPatch = {};
  const corePatch = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (billingKeySet.has(k)) billingPatch[k] = v;
    else corePatch[k] = v;
  }
  const hasBilling = Object.keys(billingPatch).length > 0;
  const hasCore = Object.keys(corePatch).length > 0;

  if (hasBilling && typeof db.updateSurgeryBillingAndPayment === 'function') {
    if (hasCore && typeof db.updateSurgery === 'function') {
      await db.updateSurgery(surgeryId, corePatch);
    }
    if (patch.payment_model) billingPatch.payment_model = patch.payment_model;
    return db.updateSurgeryBillingAndPayment(surgeryId, billingPatch, {
      strictColumns: options?.strictColumns !== false,
      isSelfPay: Boolean(options?.isSelfPay)
    });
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
  preferenceCardService = null,
  existingData = null
}) {
  const results = {
    inserted: 0,
    updated: 0,
    conflictsResolved: 0,
    skipped: 0,
    errors: [],
    provenanceSeal: null,
    committedAt: new Date().toISOString()
  };

  const overrideSurgeons = Array.isArray(existingData?.surgeons) ? existingData.surgeons : [];
  const overrideResolvers = overrideSurgeons.length > 0 ? buildResolvers({ surgeons: overrideSurgeons }) : null;
  const resolveOverrideSurgeonId = (item) => {
    if (item.overrideSurgeonId != null) return item.overrideSurgeonId;
    if (item.overrideSurgeonName && overrideResolvers) {
      return overrideResolvers.findSurgeon(item.overrideSurgeonName)?.id ?? null;
    }
    return null;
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

  // 1. Commit Blocks (strictly requires matched ASC surgeon & non-vacation label; supports in-place conflict replacement)
  for (const item of approved.filter((i) => i.dataset === SIS_DATASETS.BLOCKS)) {
    try {
      const b = item.raw;
      if (item.status === 'SKIPPED_NON_BLOCK' || isNonSurgeonBlockLabel(b.ownerName)) {
        results.skipped += 1;
        continue;
      }
      const providerName =
        item.overrideSurgeonName ||
        item.resolvedSurgeonName ||
        (item.resolvedSurgeon ? formatCanonicalSurgeonName(item.resolvedSurgeon) : '');
      if (!providerName) {
        results.skipped += 1;
        results.errors.push(`${item.stagingId}: Skipped unmatched surgeon "${b.ownerName}" — match to an ASC surgeon first.`);
        continue;
      }
      const startHHMM = normalizeTimeHHMM(b.startTime) || b.startTime;
      const endHHMM = normalizeTimeHHMM(b.endTime) || b.endTime;
      if (item.existingTargetTable === 'or_block_schedule' || b.date) {
        const schedPayload = {
          date: b.date || todayIsoInZone(SIS_FACILITY_TIMEZONE),
          room_name: item.resolvedRoom?.room_name || b.roomName || 'OR 1',
          provider_name: providerName,
          start_time: startHHMM,
          end_time: endHHMM,
          facility_id: facilityId
        };
        const conflictIds =
          item.status === 'CONFLICT' && Array.isArray(item.conflictingExistingIds)
            ? item.conflictingExistingIds.filter((id) => id != null)
            : [];
        if (conflictIds.length > 0) {
          await db.updateORBlockSchedule(conflictIds[0], schedPayload);
          if (conflictIds.length > 1 && typeof db.deleteORBlockSchedule === 'function') {
            for (const extraId of conflictIds.slice(1)) {
              await db.deleteORBlockSchedule(extraId);
            }
          }
          results.updated += 1;
          results.conflictsResolved += 1;
        } else if (item.matchedExistingId) {
          await db.updateORBlockSchedule(item.matchedExistingId, schedPayload);
          results.updated += 1;
        } else {
          await db.addORBlockSchedule(schedPayload);
          results.inserted += 1;
        }
      } else {
        const mins = calcMinutesDiff(startHHMM, endHHMM) || 480;
        const defPayload = {
          facility_id: facilityId,
          operating_room_id: item.resolvedRoom?.id,
          block_name: `${providerName} — SIS Block`,
          owner_type: 'INDIVIDUAL_SURGEON',
          surgeon_id: resolveOverrideSurgeonId(item) ?? item.resolvedSurgeon?.id ?? null,
          owner_name: providerName,
          specialty_code: upper(b.specialty || 'GENERAL'),
          day_of_week: b.dayOfWeek ?? 1,
          recurrence_type: b.recurrence || 'WEEKLY',
          start_time: `${startHHMM}:00`,
          end_time: `${endHHMM}:00`,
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
      if (item.status === 'SKIPPED_NON_CASE') {
        results.skipped += 1;
        continue;
      }
      if (item.matchedExistingId) {
        const patch = buildCaseSparseUpdatePayload(item);
        if (item.overrideSurgeonName) {
          patch.doctor_name = item.overrideSurgeonName;
          const overrideSurgeonId = resolveOverrideSurgeonId(item);
          if (overrideSurgeonId != null) patch.surgeon_id = overrideSurgeonId;
        }
        if (Object.keys(patch).length > 0) {
          const existingPm = lower(item.existingPaymentModel || patch.payment_model || '');
          const isSelfPay =
            existingPm.includes('self') ||
            existingPm.includes('cosmetic') ||
            Boolean(item.existingNotes && String(item.existingNotes).includes('Fixed Facility Fee Case'));
          await persistSurgeryPatch(db, item.matchedExistingId, patch, { isSelfPay });
          results.updated += 1;
        } else {
          results.skipped += 1;
        }
      } else {
        const insertPayload = buildCaseInsertPayload(item, facilityId);
        if (item.overrideSurgeonName) {
          insertPayload.doctor_name = item.overrideSurgeonName;
          const overrideSurgeonId = resolveOverrideSurgeonId(item);
          if (overrideSurgeonId != null) insertPayload.surgeon_id = overrideSurgeonId;
        }
        if (!item.resolvedSurgeon && !item.overrideSurgeonName && isNonSurgeonBlockLabel(item.raw?.surgeonName)) {
          results.skipped += 1;
          continue;
        }
        await db.addSurgery(insertPayload);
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
          const existingPm = lower(item.existingPaymentModel || patch.payment_model || '');
          const isSelfPay =
            existingPm.includes('self') ||
            existingPm.includes('cosmetic') ||
            Boolean(item.existingNotes && String(item.existingNotes).includes('Fixed Facility Fee Case'));
          await persistSurgeryPatch(db, item.matchedExistingId, patch, { isSelfPay });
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

  const rawSeal = await computeRealSha256Seal({
    facilityId,
    approvedCount: approved.length,
    inserted: results.inserted,
    updated: results.updated,
    ts: results.committedAt
  });
  results.provenanceSeal = `sha256_sis_${rawSeal.slice('sha256_'.length)}`;

  return results;
}

const FINANCIAL_CONFLICT_FIELDS = new Set([
  'expected_reimbursement',
  'billed_amount',
  'insurance_paid',
  'insurance_pending',
  'patient_balance'
]);

/**
 * Deterministically inspects a staging diff for unmapped entities, missing
 * required metadata, block collisions, unmatched billing, and financial conflicts.
 */
export function extractStagingExceptions(stagedDiff) {
  if (!stagedDiff || typeof stagedDiff !== 'object') return [];
  const items = [];
  const seen = new Set();

  const pushExc = ({ stagingRowId, dataset, exceptionCode, severity, summary, details = {} }) => {
    const key = `${stagingRowId}::${exceptionCode}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ stagingRowId, dataset, exceptionCode, severity, summary, details });
  };

  for (const row of stagedDiff.cases || []) {
    const r = row.raw || {};
    const label = r.caseNumber || r.patientName || row.stagingId;
    if (norm(r.surgeonName) && !row.resolvedSurgeon) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.CASES,
        exceptionCode: 'UNMAPPED_SURGEON',
        severity: 'HIGH',
        summary: `Unmapped surgeon "${r.surgeonName}" on case ${label}`,
        details: { surgeonName: r.surgeonName, caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
    if (norm(r.payerName) && !row.resolvedPayer) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.CASES,
        exceptionCode: 'UNMAPPED_PAYER',
        severity: 'MEDIUM',
        summary: `Unmapped payer "${r.payerName}" on case ${label}`,
        details: { payerName: r.payerName, caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
    if (norm(r.orRoom) && !row.resolvedRoom) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.CASES,
        exceptionCode: 'UNMAPPED_ROOM',
        severity: 'MEDIUM',
        summary: `Unmapped OR room "${r.orRoom}" on case ${label}`,
        details: { orRoom: r.orRoom, caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
    if (row.status === 'NEW' && !norm(r.procedureName)) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.CASES,
        exceptionCode: 'MISSING_PROCEDURE',
        severity: 'LOW',
        summary: `Missing procedure name on new case ${label}`,
        details: { caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
    const finConflicts = (row.diffs || []).filter((d) => {
      if (!FINANCIAL_CONFLICT_FIELDS.has(d.field)) return false;
      const oldNum = parseCurrencyNumber(d.oldVal);
      const newNum = parseCurrencyNumber(d.newVal);
      return oldNum != null && oldNum !== 0 && newNum != null && newNum !== oldNum;
    });
    if (finConflicts.length > 0) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.CASES,
        exceptionCode: 'FIELD_CONFLICT',
        severity: 'HIGH',
        summary: `Financial conflict on ${finConflicts.map((c) => c.field).join(', ')} for case ${label}`,
        details: { conflicts: finConflicts, caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
  }

  for (const row of stagedDiff.blocks || []) {
    const r = row.raw || {};
    const label = `${r.ownerName || 'Block'} (${r.roomName || 'Room'})`;
    if (norm(r.ownerName) && !row.resolvedSurgeon) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.BLOCKS,
        exceptionCode: 'UNMAPPED_SURGEON',
        severity: 'HIGH',
        summary: `Unmapped block owner "${r.ownerName}" on ${r.roomName || 'OR'}`,
        details: { ownerName: r.ownerName, roomName: r.roomName || '', date: r.date || '' }
      });
    }
    if (norm(r.roomName) && !row.resolvedRoom) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.BLOCKS,
        exceptionCode: 'UNMAPPED_ROOM',
        severity: 'MEDIUM',
        summary: `Unmapped block room "${r.roomName}" for ${r.ownerName || 'surgeon'}`,
        details: { roomName: r.roomName, ownerName: r.ownerName || '', date: r.date || '' }
      });
    }
    if (row.status === 'CONFLICT') {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.BLOCKS,
        exceptionCode: 'ROOM_COLLISION',
        severity: 'HIGH',
        summary: `OR room schedule collision for ${label} on ${r.date || ''}`,
        details: { diffs: row.diffs || [], date: r.date || '', roomName: r.roomName || '' }
      });
    }
  }

  for (const row of stagedDiff.billingAndClearance || []) {
    const r = row.raw || {};
    const label = r.caseNumber || r.patientName || row.stagingId;
    if (norm(r.payerName) && !row.resolvedPayer) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.BILLING,
        exceptionCode: 'UNMAPPED_PAYER',
        severity: 'MEDIUM',
        summary: `Unmapped payer "${r.payerName}" on billing row ${label}`,
        details: { payerName: r.payerName, caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
    if (!row.matchedExistingId) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.BILLING,
        exceptionCode: 'UNMATCHED_BILLING',
        severity: 'MEDIUM',
        summary: `Standalone billing row ${label} did not match any existing case`,
        details: { caseNumber: r.caseNumber || '', patientName: r.patientName || '', date: r.date || '' }
      });
    }
    const finConflicts = (row.diffs || []).filter((d) => {
      if (!FINANCIAL_CONFLICT_FIELDS.has(d.field)) return false;
      const oldNum = parseCurrencyNumber(d.oldVal);
      const newNum = parseCurrencyNumber(d.newVal);
      return oldNum != null && oldNum !== 0 && newNum != null && newNum !== oldNum;
    });
    if (finConflicts.length > 0) {
      pushExc({
        stagingRowId: row.stagingId,
        dataset: SIS_DATASETS.BILLING,
        exceptionCode: 'FIELD_CONFLICT',
        severity: 'HIGH',
        summary: `Billing financial conflict on ${finConflicts.map((c) => c.field).join(', ')} for ${label}`,
        details: { conflicts: finConflicts, caseNumber: r.caseNumber || '', date: r.date || '' }
      });
    }
  }

  return items;
}

/**
 * Runs deterministic parsing, facility diffing, exception extraction, and
 * clean-match classification on any raw or cloud-staged SIS payload.
 */
export function runAutoMatchOnStagedPayload(rawPayload, existingData = {}, requestedScopes = null) {
  let effectiveInput = rawPayload;
  if (
    requestedScopes &&
    rawPayload &&
    typeof rawPayload === 'object' &&
    !Array.isArray(rawPayload)
  ) {
    effectiveInput = { ...rawPayload, requestedScopes };
  }
  let parsed = parseSisCompleteRawPayload(effectiveInput);
  if (requestedScopes && (typeof rawPayload === 'string' || Array.isArray(rawPayload))) {
    parsed = parseSisCompleteRawPayload({ ...parsed, requestedScopes });
  }

  const stagedDiff = computeSisStagingDiff(parsed, existingData);
  const exceptions = extractStagingExceptions(stagedDiff);
  const highExceptionIds = new Set(
    exceptions.filter((e) => e.severity === 'HIGH').map((e) => e.stagingRowId)
  );
  const exceptionRowIds = new Set(exceptions.map((e) => e.stagingRowId));

  const actionableRows = [
    ...(stagedDiff.blocks || []),
    ...(stagedDiff.cases || []),
    ...(stagedDiff.preferenceCards || []),
    ...(stagedDiff.billingAndClearance || [])
  ];

  const cleanMatchIds = new Set(
    actionableRows
      .filter(
        (r) =>
          (r.status === 'NEW' || r.status === 'UPDATE') &&
          !highExceptionIds.has(r.stagingId)
      )
      .map((r) => r.stagingId)
  );

  const byCode = {};
  for (const exc of exceptions) {
    byCode[exc.exceptionCode] = (byCode[exc.exceptionCode] || 0) + 1;
  }

  const summary = {
    totalExtracted: actionableRows.length,
    cleanMatchCount: cleanMatchIds.size,
    exceptionCount: exceptions.length,
    highExceptionCount: exceptions.filter((e) => e.severity === 'HIGH').length,
    byCode,
    alignmentSummary: stagedDiff.alignmentSummary
  };

  return {
    parsed,
    stagedDiff,
    exceptions,
    cleanMatchIds,
    exceptionRowIds,
    summary
  };
}

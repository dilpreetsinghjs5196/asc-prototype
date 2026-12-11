import { computeSisProvenanceSeal } from './sisIntegrationService.js';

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

const parseIntMinutes = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && !Number.isNaN(v)) return Math.round(v);
  const match = String(v).match(/\d+/);
  return match ? parseInt(match[0], 10) : null;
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
    return d.toISOString().slice(0, 10);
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
  const diff = (eh * 60 + em) - (sh * 60 + sm);
  return diff > 0 ? diff : null;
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

function getFieldValue(row, aliases, excludeSubstrings = []) {
  const entries = Object.entries(row || {}).filter(([k]) => {
    const kl = lower(k);
    return !excludeSubstrings.some((ex) => kl.includes(ex));
  });

  // Pass 1: exact normalized key match
  for (const alias of aliases) {
    const found = entries.find(([k]) => lower(k).replace(/[_-]+/g, ' ') === alias);
    if (found && norm(found[1])) return norm(found[1]);
  }

  // Pass 2: word-boundary or long-substring match (avoids 'prior' matching 'or')
  for (const alias of aliases) {
    const boundary = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(alias)}(?:$|[^a-z0-9])`);
    const found = entries.find(([k]) => {
      const kl = lower(k).replace(/[_-]+/g, ' ');
      return boundary.test(kl) || (alias.length >= 4 && kl.includes(alias));
    });
    if (found && norm(found[1])) return norm(found[1]);
  }

  return '';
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
    priorAuthStatus: upper(raw.priorAuthStatus ?? raw.prior_auth_status) || null
  };
}

function parseCaseTableRow(row, idx) {
  const cptRaw = getFieldValue(row, ['cpt codes', 'cpt code', 'cpt', 'hcpcs']);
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
  const dur =
    parseIntMinutes(getFieldValue(row, ['scheduled duration', 'sched dur', 'duration', 'dur', 'mins', 'minutes'], ['actual'])) ??
    calcMinutesDiff(startTime, schedEndTime);
  const actualDur =
    parseIntMinutes(getFieldValue(row, ['actual duration', 'actual dur', 'actual mins', 'actual minutes'])) ??
    calcMinutesDiff(actualStartTime, actualEndTime);

  return normalizeCaseRecord(
    {
      id: `sis-case-${idx + 1}`,
      caseNumber: getFieldValue(row, ['case number', 'case id', 'case #', 'case', 'encounter', 'acct']),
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
      priorAuthStatus: getFieldValue(row, ['prior auth', 'pre-auth', 'auth'])
    },
    idx
  );
}

function classifyTableIntoDatasets(headers = [], rows = []) {
  const hStr = headers.map(lower).join(' | ');
  const out = {
    blocks: [],
    cases: [],
    preferenceCards: [],
    billingAndClearance: []
  };

  const isPrefCard = /(sku|implant|preference|bom|item|supply|staging|open\/hold|tray|qty|quantity)/.test(hStr)
    && !/case\s*(id|#|number)|wheels|dos\b|actual/.test(hStr);
  const isBilling = /(billed|allowed|reimb|carc|rarc|prior\s*auth|clearance|h&p|labs|consent|copay|payer)/.test(hStr)
    && /(charge|amount|billed|auth|clear|h&p|claim)/.test(hStr)
    && !/(or\s*room|wheels|duration|cpt|procedure)/.test(hStr);
  const isBlock = /(block|release|recurrence|allocated|owner|day of week|template)/.test(hStr)
    || (/(room|or|suite)/.test(hStr) && /(start|time)/.test(hStr) && /(end|until|release)/.test(hStr) && !/(patient|mrn|cpt|case)/.test(hStr));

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
      out.billingAndClearance.push({
        id: `sis-bill-${idx + 1}`,
        caseNumber: getFieldValue(row, ['case number', 'case id', 'case', 'encounter']),
        patientName: getFieldValue(row, ['patient']),
        mrn: getFieldValue(row, ['mrn']),
        date: normalizeDateISO(getFieldValue(row, ['dos', 'date'])),
        surgeonName: getFieldValue(row, ['surgeon', 'provider', 'doctor']),
        payerName: getFieldValue(row, ['payer', 'insurance', 'plan']),
        priorAuthStatus: upper(getFieldValue(row, ['prior auth', 'pre-auth', 'auth']) || 'PENDING'),
        hpCleared: /yes|clear|pass|done|true|complete/i.test(getFieldValue(row, ['h&p', 'hp', 'clearance'])),
        labsCleared: /yes|clear|pass|done|true|complete/i.test(getFieldValue(row, ['lab', 'ekg', 'clearance'])),
        billedAmount: parseCurrencyNumber(getFieldValue(row, ['billed', 'charge', 'gross'])) ?? 0,
        expectedReimbursement: parseCurrencyNumber(getFieldValue(row, ['expected', 'allowed', 'reimb', 'paid'])),
        writeOff: parseCurrencyNumber(getFieldValue(row, ['write off', 'write-off', 'writeoff'])),
        isProbono: parseOptionalBoolean(getFieldValue(row, ['pro bono', 'probono'])),
        suppliesCost: parseCurrencyNumber(getFieldValue(row, ['suppl'])),
        implantsCost: parseCurrencyNumber(getFieldValue(row, ['implant'])),
        medicationsCost: parseCurrencyNumber(getFieldValue(row, ['medication', 'meds'])),
        trayCost: parseCurrencyNumber(getFieldValue(row, ['tray'])),
        actualLaborCost: parseCurrencyNumber(getFieldValue(row, ['labor'])),
        actualRoomCost: parseCurrencyNumber(getFieldValue(row, ['room cost', 'or cost']))
      });
      return;
    }

    if (isBlock) {
      const timeRange = getFieldValue(row, ['time', 'window', 'hours', 'block time']);
      let start = normalizeTimeHHMM(getFieldValue(row, ['start', 'from', 'begin']));
      let end = normalizeTimeHHMM(getFieldValue(row, ['end', 'to', 'stop', 'until']));
      if ((!start || !end) && timeRange.includes('-')) {
        const [rawS, rawE] = timeRange.split('-');
        start = start || normalizeTimeHHMM(rawS);
        end = end || normalizeTimeHHMM(rawE);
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
    base.sourceUrl = parsedObj.sourceUrl || base.sourceUrl;
    base.capturedAt = parsedObj.capturedAt || base.capturedAt;
    if (Array.isArray(parsedObj.blocks)) base.blocks.push(...parsedObj.blocks);
    if (Array.isArray(parsedObj.cases)) {
      base.cases.push(...parsedObj.cases.map((c, idx) => normalizeCaseRecord(c, idx)));
    }
    if (Array.isArray(parsedObj.preferenceCards)) base.preferenceCards.push(...parsedObj.preferenceCards);
    if (Array.isArray(parsedObj.billingAndClearance)) base.billingAndClearance.push(...parsedObj.billingAndClearance);
    if (Array.isArray(parsedObj.tables)) {
      parsedObj.tables.forEach((tbl) => {
        const cls = classifyTableIntoDatasets(tbl.headers || [], tbl.rows || []);
        base.blocks.push(...cls.blocks);
        base.cases.push(...cls.cases);
        base.preferenceCards.push(...cls.preferenceCards);
        base.billingAndClearance.push(...cls.billingAndClearance);
      });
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
  return {
    ...caseObj,
    patientName: caseObj.patientName || norm(billingObj.patientName) || null,
    mrn: caseObj.mrn || norm(billingObj.mrn) || null,
    payerName: caseObj.payerName || norm(billingObj.payerName) || null,
    priorAuthStatus: caseObj.priorAuthStatus || upper(billingObj.priorAuthStatus) || null,
    expectedReimbursement: pickNum(caseObj.expectedReimbursement, billingObj.expectedReimbursement),
    writeOff: pickNum(caseObj.writeOff, billingObj.writeOff),
    isProbono: caseObj.isProbono ?? parseOptionalBoolean(billingObj.isProbono),
    suppliesCost: pickNum(caseObj.suppliesCost, billingObj.suppliesCost),
    implantsCost: pickNum(caseObj.implantsCost, billingObj.implantsCost),
    medicationsCost: pickNum(caseObj.medicationsCost, billingObj.medicationsCost),
    trayCost: pickNum(caseObj.trayCost, billingObj.trayCost),
    actualLaborCost: pickNum(caseObj.actualLaborCost, billingObj.actualLaborCost),
    actualRoomCost: pickNum(caseObj.actualRoomCost, billingObj.actualRoomCost)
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
    ['actual_room_cost', existing.actual_room_cost ?? existing.roomCost ?? 0]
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
    const cNum = lower(b.caseNumber);
    const surgeonTokKey = normalizeSurgeonTokensKey(b.surgeonName);
    const bDate = normalizeDateISO(b.date);
    const existing = surgeries.find((s) =>
      (cNum && lower(s.case_number) === cNum) ||
      (bDate && normalizeDateISO(s.date) === bDate && surgeonTokKey && normalizeSurgeonTokensKey(s.doctor_name || s.doctor) === surgeonTokKey)
    );

    const diffs = [];
    let status = existing ? 'UNCHANGED' : 'NEW';
    if (existing) {
      const expReimb = parseCurrencyNumber(b.expectedReimbursement);
      const supCost = parseCurrencyNumber(b.suppliesCost);
      const impCost = parseCurrencyNumber(b.implantsCost);
      const medCost = parseCurrencyNumber(b.medicationsCost);
      const trCost = parseCurrencyNumber(b.trayCost);
      const auth = upper(b.priorAuthStatus);

      if (expReimb != null && expReimb > 0 && expReimb !== Number(existing.expected_reimbursement || 0)) {
        diffs.push({ field: 'expected_reimbursement', oldVal: `$${existing.expected_reimbursement || 0}`, newVal: `$${expReimb}` });
      }
      if (supCost != null && supCost > 0 && supCost !== Number(existing.supplies_cost || 0)) {
        diffs.push({ field: 'supplies_cost', oldVal: `$${existing.supplies_cost || 0}`, newVal: `$${supCost}` });
      }
      if (impCost != null && impCost > 0 && impCost !== Number(existing.implants_cost || 0)) {
        diffs.push({ field: 'implants_cost', oldVal: `$${existing.implants_cost || 0}`, newVal: `$${impCost}` });
      }
      if (medCost != null && medCost > 0 && medCost !== Number(existing.medications_cost || 0)) {
        diffs.push({ field: 'medications_cost', oldVal: `$${existing.medications_cost || 0}`, newVal: `$${medCost}` });
      }
      if (trCost != null && trCost > 0 && trCost !== Number(existing.tray_cost || 0)) {
        diffs.push({ field: 'tray_cost', oldVal: `$${existing.tray_cost || 0}`, newVal: `$${trCost}` });
      }
      if (auth && auth !== upper(existing.prior_auth_status)) {
        diffs.push({ field: 'prior_auth_status', oldVal: existing.prior_auth_status || 'PENDING', newVal: auth });
      }
      status = diffs.length > 0 ? 'UPDATE' : 'UNCHANGED';
    }

    return {
      stagingId: `bill:${b.id || idx}`,
      dataset: SIS_DATASETS.BILLING,
      status,
      selected: status === 'UPDATE' || status === 'NEW',
      raw: b,
      matchedExistingId: existing?.id || null,
      resolvedPayer: findPayer(b.payerName),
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
export function buildAlignmentAuditCsv(diff = {}) {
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
    ]
      .map(csvEscape)
      .join(',');
  });

  return [headers.map(csvEscape).join(','), ...rows].join('\n');
}

function buildCaseInsertPayload(item, facilityId) {
  const c = item.raw || {};
  const payload = {
    facility_id: facilityId,
    date: c.date || new Date().toISOString().slice(0, 10),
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

  return patch;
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
          date: b.date || new Date().toISOString().slice(0, 10),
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
          await db.updateSurgery(item.matchedExistingId, patch);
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
      const b = item.raw || {};
      if (item.matchedExistingId) {
        const patch = {};
        const expReimb = parseCurrencyNumber(b.expectedReimbursement);
        const writeOff = parseCurrencyNumber(b.writeOff);
        const supCost = parseCurrencyNumber(b.suppliesCost);
        const impCost = parseCurrencyNumber(b.implantsCost);
        const medCost = parseCurrencyNumber(b.medicationsCost);
        const trCost = parseCurrencyNumber(b.trayCost);
        const labCost = parseCurrencyNumber(b.actualLaborCost);
        const rmCost = parseCurrencyNumber(b.actualRoomCost);
        const probono = parseOptionalBoolean(b.isProbono);

        if (expReimb != null && expReimb > 0) patch.expected_reimbursement = expReimb;
        if (writeOff != null) patch.write_off = writeOff;
        if (probono != null) patch.is_probono = probono;
        if (supCost != null && supCost > 0) patch.supplies_cost = supCost;
        if (impCost != null && impCost > 0) patch.implants_cost = impCost;
        if (medCost != null && medCost > 0) patch.medications_cost = medCost;
        if (trCost != null && trCost > 0) patch.tray_cost = trCost;
        if (labCost != null && labCost > 0) patch.actual_labor_cost = labCost;
        if (rmCost != null && rmCost > 0) patch.actual_room_cost = rmCost;
        if (b.priorAuthStatus) patch.prior_auth_status = upper(b.priorAuthStatus);
        if (item.resolvedPayer?.id != null) patch.primary_payer_id = item.resolvedPayer.id;

        if (Object.keys(patch).length > 0) {
          await db.updateSurgery(item.matchedExistingId, patch);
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

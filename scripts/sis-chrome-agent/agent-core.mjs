/**
 * scripts/sis-chrome-agent/agent-core.mjs
 * Pure helpers (no top-level Playwright import) + dynamic-import Playwright driver
 * for date-wise SIS Complete inspection using a persistent local Chrome profile.
 *
 * Security & Compliance:
 *   - Never stores SIS passwords or credentials.
 *   - Never bypasses login, SSO, MFA, or CAPTCHA gates.
 *   - Always seals batch outputs as schema_version "6.0-batch" / status "PARTIAL_UNCERTIFIED".
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_DAYS_INTERACTIVE = 31;
export const MAX_BLOCK_SCHEDULE_DAYS = 31;
export const MAX_SAFE_VISUAL_REF_ID = 60;
export const MAX_VISION_B64_CHARS = 260000;
export const FORBIDDEN_CLICK_PATTERN = /\b(create|new case|add case|add|save|delete|remove|submit|post|void|cancel|logout|sign out|log out|edit|update|approve|charge|bill|pay|refund|reset|confirm|override|finalize|complete|unlock|lock|archive|purge|transfer|merge)\b/i;

export const TRACKER_LABELS = Object.freeze({
  financial_clearance: ['Financial Clearance'],
  coding_queue: ['Cases to Code'],
  charge_queue: ['Charge Entry'],
  insurance_billing: ['Insurance Billing'],
  patient_statements: ['Patient Statements'],
  reconciliation: ['Balance/Reconciliation', 'Balance / Reconciliation'],
  inventory_queue: ['Inventory Reconciliation'],
  rcm: ['Revenue Cycle Management'],
  remittance: ['Remittance Posting'],
  case_requests: ['Case Requests'],
  rfi: ['RFI'],
  block_schedule: ['Block Schedule']
});

export const VALID_TRACKERS = Object.freeze(Object.keys(TRACKER_LABELS));

const TRACKER_ALIASES = {
  financial_clearance: 'financial_clearance',
  'financial clearance': 'financial_clearance',
  clearance: 'financial_clearance',
  coding_queue: 'coding_queue',
  'cases to code': 'coding_queue',
  coding: 'coding_queue',
  charge_queue: 'charge_queue',
  'charge entry': 'charge_queue',
  charges: 'charge_queue',
  insurance_billing: 'insurance_billing',
  'insurance billing': 'insurance_billing',
  billing: 'insurance_billing',
  patient_statements: 'patient_statements',
  'patient statements': 'patient_statements',
  statements: 'patient_statements',
  reconciliation: 'reconciliation',
  'balance/reconciliation': 'reconciliation',
  'balance reconciliation': 'reconciliation',
  'balance / reconciliation': 'reconciliation',
  inventory_queue: 'inventory_queue',
  'inventory reconciliation': 'inventory_queue',
  inventory: 'inventory_queue',
  rcm: 'rcm',
  'revenue cycle management': 'rcm',
  'revenue cycle': 'rcm',
  remittance: 'remittance',
  'remittance posting': 'remittance',
  remittances: 'remittance',
  case_requests: 'case_requests',
  'case requests': 'case_requests',
  requests: 'case_requests',
  rfi: 'rfi',
  block_schedule: 'block_schedule',
  'block schedule': 'block_schedule'
};

export function normalizeTrackerKey(input) {
  const norm = String(input || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const underscored = norm.replace(/\s+/g, '_');
  if (TRACKER_ALIASES[underscored]) return TRACKER_ALIASES[underscored];
  if (TRACKER_ALIASES[norm]) return TRACKER_ALIASES[norm];
  return null;
}

export function validateIsoDate(value) {
  const s = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const dt = new Date(`${s}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) return null;
  return s;
}

export function expandIsoDateRange(startDate, endDate = null, maxDays = MAX_DAYS_INTERACTIVE) {
  const start = validateIsoDate(startDate);
  if (!start) throw new Error('INVALID_START_DATE');
  const end = endDate ? validateIsoDate(endDate) : start;
  if (!end) throw new Error('INVALID_END_DATE');
  if (end < start) throw new Error('INVALID_DATE_RANGE');

  const dates = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86400000) {
    if (dates.length >= maxDays) throw new Error(`DATE_RANGE_EXCEEDS_${maxDays}_DAYS`);
    dates.push(new Date(t).toISOString().slice(0, 10));
  }
  return dates;
}

export function validateSisOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') throw new Error('MISSING_SIS_ORIGIN');
  const parsed = new URL(rawUrl);
  if (
    parsed.protocol !== 'https:' ||
    !/(^|\.)siscomplete\.cloud$/i.test(parsed.hostname) ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('INVALID_SIS_ORIGIN');
  }
  return parsed.origin;
}

export function validateLoopbackHost(host) {
  const h = String(host || '127.0.0.1').trim();
  if (h !== '127.0.0.1' && h !== 'localhost') {
    throw new Error('AGENT_HOST_MUST_BE_LOOPBACK');
  }
  return h;
}

export function isOriginAllowed(origin, allowedOrigins = []) {
  if (!origin || origin === '*') return false;
  return allowedOrigins.includes(origin);
}

export function computeSha256Hex(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function buildStagingBatchEnvelope({
  connectorId,
  facilityId,
  facilityDisplayName,
  startDate,
  endDate,
  dayResults = [],
  cases = []
}) {
  const batchId = crypto.randomUUID();
  const base = {
    schema_version: '6.0-batch',
    status: 'PARTIAL_UNCERTIFIED',
    connector_id: connectorId || '00000000-0000-0000-0000-000000000000',
    facility_id: facilityId || '00000000-0000-0000-0000-000000000000',
    facility_display_name: facilityDisplayName || 'Unknown Facility',
    batch_id: batchId,
    date_range: { startDate, endDate },
    extracted_at: new Date().toISOString(),
    day_results: dayResults,
    records: [
      {
        schema_version: '6.0-staging',
        source: 'schedule_grid',
        status: 'PARTIAL_UNCERTIFIED',
        row_count: cases.length,
        rows: cases.map((c, idx) => ({
          ordinal: idx + 1,
          values: {
            date: c.date,
            title: c.title,
            appointment_id: c.appointmentId || null
          }
        }))
      }
    ]
  };
  return {
    ...base,
    sha256: computeSha256Hex(base)
  };
}

export function buildRawPayload({ facilityName, facilityId, origin, startDate, endDate, dayResults, cases }) {
  return {
    source: 'sis_local_playwright_agent',
    extractedAt: new Date().toISOString(),
    facility: facilityName || '',
    facilityId: facilityId || null,
    origin: origin || '',
    dateRange: { startDate, endDate },
    dayResults,
    cases,
    rawTables: cases.length > 0
      ? [{
        headers: ['date', 'title', 'appointment_id'],
        rows: cases.map((c) => [c.date, c.title, c.appointmentId || ''])
      }]
      : []
  };
}

export function loadAgentConfig(configPath) {
  const resolved = path.resolve(configPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}. Copy config.example.json to config.json and edit it.`);
  }
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return {
    ...raw,
    sisOrigin: validateSisOrigin(raw.sisOrigin),
    host: validateLoopbackHost(raw.host || '127.0.0.1'),
    port: Number(raw.port || 47821),
    allowedOrigins: Array.isArray(raw.allowedOrigins) ? raw.allowedOrigins : [],
    userDataDir: path.resolve(path.dirname(resolved), raw.userDataDir || './.chrome-profile'),
    outputDir: path.resolve(path.dirname(resolved), raw.outputDir || './output'),
    maxDaysPerInteractiveCheck: Math.min(
      MAX_DAYS_INTERACTIVE,
      Math.max(1, Number(raw.maxDaysPerInteractiveCheck || MAX_DAYS_INTERACTIVE))
    )
  };
}

async function loadPlaywright() {
  try {
    const pw = await import('playwright');
    return pw;
  } catch {
    throw new Error('Playwright is not installed. Run: npm install playwright && npx playwright install chromium');
  }
}

async function detectAuthGateOnPage(page, expectedOrigin) {
  const url = page.url();
  if (!url || !url.startsWith(expectedOrigin)) {
    return { gated: true, reason: 'OFF_ORIGIN_LOGIN', message: 'Browser is not on the bound SIS origin. Please sign in manually.' };
  }
  if (/\/(login|signin|sign-in|sso|mfa|verify|auth)\b/i.test(url)) {
    return { gated: true, reason: 'LOGIN_ROUTE', message: 'SIS login or verification route detected. Please sign in manually.' };
  }
  const check = await page.evaluate(() => {
    const hasPassword = [...document.querySelectorAll('input[type="password"]')].some(
      (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
    );
    const hasCaptcha = Boolean(
      document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, .cf-turnstile')
    );
    const sample = String(document.body?.innerText || '').slice(0, 2500);
    const hasMfa = /\b(multi-factor|two-factor|2fa|verification code|enter (?:your )?(?:otp|code)|authenticator app)\b/i.test(sample);
    return { hasPassword, hasCaptcha, hasMfa };
  });
  if (check.hasCaptcha) {
    return { gated: true, reason: 'CAPTCHA_REQUIRED', message: 'CAPTCHA detected. Complete it manually via `npm run login`.' };
  }
  if (check.hasMfa) {
    return { gated: true, reason: 'MFA_REQUIRED', message: 'MFA prompt detected. Complete it manually via `npm run login`.' };
  }
  if (check.hasPassword) {
    return { gated: true, reason: 'LOGIN_REQUIRED', message: 'SIS login screen detected. Sign in manually via `npm run login`.' };
  }
  return { gated: false };
}

async function readGridDateFromPage(page) {
  return page.evaluate(() => {
    const fullMonths = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const abbrMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const toIso = (raw) => {
      const text = String(raw || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 200) return null;
      let y = 0; let m = 0; let d = 0;
      let match = text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
      if (match) { m = fullMonths.indexOf(match[1].toLowerCase()) + 1; d = Number(match[2]); y = Number(match[3]); }
      else {
        match = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
        if (match) { m = abbrMonths.indexOf(match[1].toLowerCase().slice(0, 3)) + 1; d = Number(match[2]); y = Number(match[3]); }
        else {
          match = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
          if (match) { y = Number(match[1]); m = Number(match[2]); d = Number(match[3]); }
          else {
            match = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
            if (match) { m = Number(match[1]); d = Number(match[2]); y = Number(match[3]); }
          }
        }
      }
      if (!y || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };
    const selectors = ['#crDatePicker .date-picker-display', '#crDatePicker', '[id*="DatePicker"]', '[class*="date-picker-display"]', '[class*="date-picker"]', '.fc-toolbar-title', '[data-test-id*="date"]'];
    let iso = null;
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        for (const v of [el.textContent, el.innerText, el.value, el.getAttribute?.('title'), el.getAttribute?.('aria-label')]) {
          const parsed = toIso(v);
          if (parsed) { iso = parsed; break; }
        }
        if (iso) break;
      }
      if (iso) break;
    }
    if (!iso) {
      const hits = [];
      for (const e of document.querySelectorAll('body *')) {
        if (!e.getClientRects().length) continue;
        if (e.closest('.fc-timegrid-event,.case-event,table,[role="gridcell"],[role="dialog"],.modal')) continue;
        const txt = (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 160) continue;
        const parsed = toIso(txt);
        if (parsed) hits.push({ iso: parsed, size: txt.length });
      }
      hits.sort((a, b) => a.size - b.size);
      iso = hits[0]?.iso || null;
    }
    return {
      iso,
      grid: Boolean(document.querySelector('#crDatePicker,.fc-timegrid,.fc-timegrid-event,.case-event,[class*="date-picker"]'))
    };
  });
}

async function alignPageToDate(page, targetIso) {
  const seen = new Set();
  for (let n = 0; n < 90; n++) {
    const cur = await readGridDateFromPage(page);
    if (!cur.iso) throw new Error('SIS Schedule Grid date picker is not visible.');
    if (cur.iso === targetIso) return cur;
    const selector = cur.iso > targetIso ? '#crIconLeft' : '#crIconAddDay';
    const key = `${cur.iso}|${selector}`;
    if (seen.has(key)) throw new Error(`SIS cannot select ${targetIso}: repeated ${cur.iso}`);
    seen.add(key);
    await page.click(selector, { timeout: 5000 });
    await page.waitForTimeout(900);
  }
  throw new Error(`Could not align SIS Schedule Grid to ${targetIso}`);
}

async function extractGridRowsFromPage(page, iso) {
  return page.evaluate((dateIso) => {
    const roomByResId = new Map();
    const colHeaders = [];
    for (const hdr of document.querySelectorAll('th[data-resource-id],.fc-col-header-cell[data-resource-id],.fc-resource,[data-resource-id]')) {
      if (!hdr.getClientRects().length || hdr.matches('.fc-timegrid-event,.case-event,.fc-event')) continue;
      if (hdr.querySelector('.fc-timegrid-event,.case-event')) continue;
      const rid = hdr.getAttribute('data-resource-id') || '';
      const lbl = String(hdr.innerText || hdr.textContent || '').replace(/\s+/g, ' ').trim();
      const roomMatch = lbl.match(/\b((?:OR|Suite|Room)\s*\d+[A-Za-z]?)\b/i);
      const cleanLbl = roomMatch ? roomMatch[1].replace(/\s+/g, ' ').toUpperCase() : (lbl.length <= 24 ? lbl : '');
      if (rid && cleanLbl && !roomByResId.has(rid)) roomByResId.set(rid, cleanLbl);
      if (roomMatch) {
        const rect = hdr.getBoundingClientRect();
        if (rect.width > 20) colHeaders.push({ label: cleanLbl, left: rect.left, right: rect.right });
      }
    }
    const inferRoom = (el) => {
      const resNode = el.closest('[data-resource-id]');
      if (resNode) {
        const rid = resNode.getAttribute('data-resource-id') || '';
        if (roomByResId.has(rid)) return roomByResId.get(rid);
        const direct = rid.match(/(?:^|\b)(?:or|room|suite)[-_ ]?(\d+)/i);
        if (direct) return `OR ${direct[1]}`;
      }
      const r = el.getBoundingClientRect();
      const mid = (r.left + r.right) / 2;
      const hit = colHeaders.find((c) => mid >= c.left - 4 && mid <= c.right + 4);
      return hit ? hit.label : '';
    };
    const parseTime = (el) => {
      const timeEl = el.querySelector('.fc-event-time,[class*="event-time"]');
      const raw = String(timeEl?.textContent || el.getAttribute('data-start') || '').trim();
      const m = raw.match(/(\d{1,2}:\d{2})\s*(AM|PM)?/i);
      if (!m) return null;
      const [hStr, minStr] = m[1].split(':');
      let h = Number(hStr);
      const ap = (m[2] || '').toUpperCase();
      if (ap === 'PM' && h < 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      return `${String(h).padStart(2, '0')}:${minStr}`;
    };

    const selectors = '.fc-timegrid-event,.fc-daygrid-event,.fc-event,.case-event,[data-event-id],[data-appointment-id]';
    const candidates = [...new Set(document.querySelectorAll(selectors))].filter(
      (el) => el.getClientRects().length && el.getAttribute('aria-hidden') !== 'true'
    );
    const leaf = candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
    return leaf
      .map((el, i) => {
        const rawNode = el.querySelector('#schedule-event-title,.fc-event-title') || el;
        const lines = String(rawNode.innerText || rawNode.textContent || '')
          .split(/\r?\n/)
          .map((x) => x.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        const title = lines.join(' | ').slice(0, 800);
        const mrn = lines.find((x) => /^\d{2,12}$/.test(x)) || '';
        const nonMeta = lines.filter((x) => x !== mrn && !/^(male|female|other|m|f|u|unknown)$/i.test(x));
        const patientName = (nonMeta[0] || '').replace(/\s+\d{1,3}\s*(?:yrs?|y\/o|years?)\b.*$/i, '').trim();
        const procedure = nonMeta.length >= 2 ? nonMeta[1] : '';
        const surgeon = nonMeta.length >= 3 ? nonMeta[2] : '';
        return {
          date: dateIso,
          title,
          orRoom: inferRoom(el),
          startTime: parseTime(el),
          mrn,
          patientName,
          procedure,
          surgeon,
          status: /\b(cancelled|canceled|void)\b/i.test(title) ? 'Cancelled' : 'Scheduled',
          position: i,
          appointmentId:
            el.getAttribute('data-event-id') ||
            el.getAttribute('data-id') ||
            el.getAttribute('data-appointment-id') ||
            el.dataset?.appointmentId ||
            null
        };
      })
      .filter((x) => x.title && !/^(OR CLOSED|CLOSED|BLOCKED)$/i.test(x.title));
  }, iso);
}

export async function openPersistentSisContext(config, { headless = Boolean(config.headless) } = {}) {
  const { chromium } = await loadPlaywright();
  fs.mkdirSync(config.userDataDir, { recursive: true });
  return chromium.launchPersistentContext(config.userDataDir, {
    headless,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 }
  });
}

export async function openSisDateWithPlaywright(config, date) {
  const validDate = validateIsoDate(date);
  if (!validDate) throw new Error('INVALID_DATE');
  const context = await openPersistentSisContext(config, { headless: false });
  const page = context.pages()[0] || await context.newPage();
  await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const gate = await detectAuthGateOnPage(page, config.sisOrigin);
  if (gate.gated) {
    return { ok: false, authRequired: true, reason: gate.reason, error: gate.message };
  }
  const aligned = await alignPageToDate(page, validDate);
  return { ok: true, data: { targetDate: validDate, currentDate: aligned.iso, aligned: aligned.iso === validDate } };
}

export async function extractSisDateRangeWithPlaywright(config, startDate, endDate = null, { saveBatch = false } = {}) {
  const dates = expandIsoDateRange(startDate, endDate, config.maxDaysPerInteractiveCheck || MAX_DAYS_INTERACTIVE);
  const context = await openPersistentSisContext(config, { headless: Boolean(config.headless) });
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);
    const gate = await detectAuthGateOnPage(page, config.sisOrigin);
    if (gate.gated) {
      return { ok: false, authRequired: true, reason: gate.reason, error: gate.message };
    }

    const dayResults = [];
    const cases = [];
    for (const iso of dates) {
      try {
        await alignPageToDate(page, iso);
        await page.waitForTimeout(1800);
        const rows = await extractGridRowsFromPage(page, iso);
        dayResults.push({ date: iso, kind: rows.length > 0 ? 'rows' : 'unverified_empty', rowCount: rows.length });
        cases.push(...rows);
      } catch (err) {
        dayResults.push({ date: iso, kind: 'unavailable', rowCount: 0, reason: String(err?.message || err) });
      }
    }

    const rawPayload = buildRawPayload({
      facilityName: config.facilityName,
      facilityId: config.facilityId,
      origin: config.sisOrigin,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      dayResults,
      cases
    });

    let batchFile = null;
    if (saveBatch) {
      const envelope = buildStagingBatchEnvelope({
        connectorId: config.connectorId,
        facilityId: config.facilityId,
        facilityDisplayName: config.facilityName,
        startDate: dates[0],
        endDate: dates[dates.length - 1],
        dayResults,
        cases
      });
      fs.mkdirSync(config.outputDir, { recursive: true });
      batchFile = path.join(config.outputDir, `sis-batch-${dates[0]}-to-${dates[dates.length - 1]}.json`);
      fs.writeFileSync(batchFile, JSON.stringify(envelope, null, 2), 'utf8');
    }

    return {
      ok: true,
      data: {
        startDate: dates[0],
        endDate: dates[dates.length - 1],
        dayResults,
        rawPayload,
        ...(batchFile ? { batchFile } : {})
      }
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function extractBlockScheduleFromPage(page, fallbackIso = null) {
  return page.evaluate((fbIso) => {
    const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    const visible = (el) => {
      try {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
      } catch {
        return false;
      }
    };
    const path = String(location.pathname || '');
    const onRoute = /\/blockschedule\b/i.test(path);
    const blockEventsRaw = [...document.querySelectorAll('a.fc-timegrid-event.block-event')].filter(visible);
    const fallbackEventsRaw = onRoute
      ? [...document.querySelectorAll('a.fc-timegrid-event:not(.case-event)')].filter(visible)
      : [];
    const eventEls = blockEventsRaw.length > 0 ? blockEventsRaw : fallbackEventsRaw;
    const laneEls = [...document.querySelectorAll('.fc-timegrid-slot-lane[data-time]')].filter(visible);
    const isBlockSchedulePage = onRoute || blockEventsRaw.length > 0;
    const loading = [...document.querySelectorAll('.loading, .spinner, [aria-busy="true"], .p-blockui, .ngx-spinner-overlay')].some(visible);

    const fullMonths = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const abbrMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const toIso = (raw) => {
      const text = clean(raw);
      if (!text || text.length > 200) return null;
      let y = 0; let m = 0; let d = 0;
      let match = text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
      if (match) { m = fullMonths.indexOf(match[1].toLowerCase()) + 1; d = Number(match[2]); y = Number(match[3]); }
      else {
        match = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
        if (match) { m = abbrMonths.indexOf(match[1].toLowerCase().slice(0, 3)) + 1; d = Number(match[2]); y = Number(match[3]); }
        else {
          match = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
          if (match) { y = Number(match[1]); m = Number(match[2]); d = Number(match[3]); }
          else {
            match = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
            if (match) { m = Number(match[1]); d = Number(match[2]); y = Number(match[3]); }
          }
        }
      }
      if (!y || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };

    const headerMap = new Map();
    const rooms = [];
    let headerDateIso = null;
    for (const th of document.querySelectorAll('th[data-resource-id]')) {
      const rid = th.getAttribute('data-resource-id');
      const label = clean(th.innerText || th.textContent);
      if (rid && label) {
        headerMap.set(rid, label);
        if (!rooms.includes(label)) rooms.push(label);
      }
      if (!headerDateIso) headerDateIso = toIso(th.getAttribute('data-date'));
    }

    const pickerEl = document.querySelector('#crDatePicker .date-picker-display') || document.querySelector('#crDatePicker');
    const inputEl = document.querySelector('sis-date-calendar#scheduleGridDate input');
    const dateIso = toIso(pickerEl?.innerText || pickerEl?.textContent) || toIso(inputEl?.value) || headerDateIso || toIso(fbIso);

    const parseTimeMins = (t) => {
      const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      if (!m) return null;
      return Number(m[1]) * 60 + Number(m[2]);
    };
    const formatMins = (total) => {
      const clamped = Math.max(0, Math.min(24 * 60, Math.round(total)));
      return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
    };

    const laneRows = laneEls
      .map((el) => {
        const mins = parseTimeMins(el.getAttribute('data-time'));
        if (mins == null) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, mins };
      })
      .filter(Boolean)
      .sort((a, b) => a.top - b.top);

    const stepCounts = new Map();
    for (let i = 1; i < laneRows.length; i++) {
      const diff = laneRows[i].mins - laneRows[i - 1].mins;
      if (diff > 0 && diff <= 120) stepCounts.set(diff, (stepCounts.get(diff) || 0) + 1);
    }
    let slotStepMins = 15;
    let bestStepCount = 0;
    for (const [diff, cnt] of stepCounts.entries()) {
      if (cnt > bestStepCount) { bestStepCount = cnt; slotStepMins = diff; }
    }

    const ticks = laneRows.map((l) => ({ y: l.top, mins: l.mins }));
    if (laneRows.length > 0) {
      const last = laneRows[laneRows.length - 1];
      ticks.push({ y: last.bottom, mins: last.mins + slotStepMins });
    }

    const nearestTickMins = (y) => {
      if (!ticks.length) return null;
      let best = ticks[0];
      let bestDist = Math.abs(ticks[0].y - y);
      for (let i = 1; i < ticks.length; i++) {
        const d = Math.abs(ticks[i].y - y);
        if (d < bestDist) { bestDist = d; best = ticks[i]; }
      }
      return best.mins;
    };

    const nonSurgeonBlockRe = /\b(vacation|vac\b|pto|out\s+of\s+office|ooo|off\s+duty|day\s+off|closed|holiday|maintenance|released|release|open\s*time|open\s*block|unavailable|cancelled|canceled|no\s+block|blocked|hold|meeting|conference|admin|cleaning)\b/i;
    const blocks = [];
    for (let idx = 0; idx < eventEls.length; idx++) {
      const el = eventEls[idx];
      const titleNode = el.querySelector('#schedule-event-title, .fc-event-title, .fc-event-main') || el;
      const ownerName = clean(titleNode.innerText || titleNode.textContent);
      if (!ownerName || nonSurgeonBlockRe.test(ownerName) || /\b(?:off|out)\s*$/i.test(ownerName)) continue;

      const td = el.closest('td[data-resource-id]');
      const rid = td?.getAttribute('data-resource-id') || '';
      const roomName = (rid && headerMap.get(rid)) || '';
      const blkDate = toIso(td?.getAttribute('data-date')) || dateIso;
      if (!blkDate || !roomName) continue;

      const rect = el.getBoundingClientRect();
      let startMins = nearestTickMins(rect.top);
      let endMins = nearestTickMins(rect.bottom);
      if (startMins == null || endMins == null) continue;
      if (endMins <= startMins) endMins = startMins + slotStepMins;

      const startTime = formatMins(startMins);
      const endTime = formatMins(endMins);
      blocks.push({
        id: `sis-blk-${blkDate}-${roomName.replace(/\s+/g, '')}-${startTime.replace(':', '')}-${idx}`,
        date: blkDate,
        roomName,
        ownerName,
        startTime,
        endTime,
        durationMinutes: endMins - startMins,
        status: 'Active'
      });
    }

    return { isBlockSchedulePage, dateIso, rooms, laneCount: laneRows.length, loading, blocks };
  }, fallbackIso);
}

export async function extractSisBlockScheduleWithPlaywright(config, startDate, endDate = null, { saveBatch = false } = {}) {
  const dates = expandIsoDateRange(startDate, endDate, MAX_BLOCK_SCHEDULE_DAYS);
  const context = await openPersistentSisContext(config, { headless: Boolean(config.headless) });
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);
    const gate = await detectAuthGateOnPage(page, config.sisOrigin);
    if (gate.gated) {
      return { ok: false, authRequired: true, reason: gate.reason, error: gate.message };
    }

    let probe = await extractBlockScheduleFromPage(page, null);
    if (!probe.isBlockSchedulePage) {
      const clicked = await page.evaluate((allowedLabels) => {
        const norm = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        const wanted = (allowedLabels || []).map(norm).filter(Boolean);
        const nodes = [...document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, nav a, nav button, aside a, aside button, a, button')];
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0 || r.left >= 360) continue;
          const text = norm(el.innerText || el.textContent || '');
          if (wanted.some((lbl) => text === lbl)) {
            el.scrollIntoView({ block: 'center' });
            el.click();
            return true;
          }
        }
        return false;
      }, TRACKER_LABELS.block_schedule);
      if (!clicked) {
        return { ok: false, error: 'Could not locate "Block Schedule" in the SIS left sidebar.' };
      }
      await page.waitForTimeout(1600);
    }

    let currentIso = (await readGridDateFromPage(page))?.iso || null;
    if (currentIso && currentIso !== dates[0]) {
      try {
        const aligned = await alignPageToDate(page, dates[0]);
        currentIso = aligned?.iso || (await readGridDateFromPage(page))?.iso || currentIso;
      } catch {
        currentIso = (await readGridDateFromPage(page))?.iso || currentIso;
      }
    }

    const dayResults = [];
    const blocks = [];
    const seenKeys = new Set();
    const seenDates = new Set();

    for (let i = 0; i < dates.length; i++) {
      const iso = dates[i];
      if (currentIso && iso < currentIso) {
        dayResults.push({ date: iso, kind: 'skipped_closed', rowCount: 0, reason: `SIS calendar advanced past ${iso} to ${currentIso}` });
        continue;
      }
      if (currentIso !== iso) {
        if (currentIso && currentIso < iso) {
          const prevIso = currentIso;
          const nextOk = await page.evaluate(() => {
            const btn = document.querySelector('#crIconAddDay');
            if (!btn || !btn.getClientRects().length) return false;
            btn.click();
            return true;
          });
          if (!nextOk) {
            dayResults.push({ date: iso, kind: 'unavailable', rowCount: 0, reason: 'SIS next-day arrow #crIconAddDay unavailable' });
            continue;
          }
          const deadline = Date.now() + 7000;
          while (Date.now() < deadline) {
            await page.waitForTimeout(250);
            const g = await readGridDateFromPage(page);
            if (g?.iso && g.iso !== prevIso) { currentIso = g.iso; break; }
          }
          if (currentIso === prevIso) {
            dayResults.push({ date: iso, kind: 'unavailable', rowCount: 0, reason: `SIS calendar stayed on ${prevIso}` });
            continue;
          }
        } else {
          try {
            const aligned = await alignPageToDate(page, iso);
            currentIso = aligned?.iso || currentIso;
          } catch (err) {
            dayResults.push({ date: iso, kind: 'unavailable', rowCount: 0, reason: String(err?.message || err) });
            continue;
          }
        }
      }

      if (currentIso > iso) {
        dayResults.push({ date: iso, kind: 'skipped_closed', rowCount: 0, reason: `SIS calendar skipped to ${currentIso}` });
        continue;
      }
      if (seenDates.has(iso)) continue;
      seenDates.add(iso);

      await page.waitForTimeout(450);
      probe = await extractBlockScheduleFromPage(page, iso);
      let added = 0;
      for (const blk of probe.blocks || []) {
        const k = `${blk.date}|${blk.roomName}|${blk.ownerName}|${blk.startTime}|${blk.endTime}`.toLowerCase();
        if (seenKeys.has(k)) continue;
        seenKeys.add(k);
        blocks.push(blk);
        added += 1;
      }
      dayResults.push({ date: iso, kind: added > 0 ? 'blocks' : 'empty', rowCount: added });
    }

    const rawPayload = {
      source: 'sis_local_playwright_block_schedule',
      detectedTracker: 'BLOCK_SCHEDULE',
      extractedAt: new Date().toISOString(),
      facility: config.facilityName,
      facilityId: config.facilityId,
      origin: config.sisOrigin,
      dateRange: { startDate: dates[0], endDate: dates[dates.length - 1] },
      dayResults,
      blocks
    };

    let batchFile = null;
    if (saveBatch) {
      fs.mkdirSync(config.outputDir, { recursive: true });
      batchFile = path.join(config.outputDir, `sis-blocks-${dates[0]}-to-${dates[dates.length - 1]}.json`);
      fs.writeFileSync(batchFile, JSON.stringify(rawPayload, null, 2), 'utf8');
    }

    return {
      ok: true,
      data: {
        startDate: dates[0],
        endDate: dates[dates.length - 1],
        dateCount: dates.length,
        dayResults,
        blockCount: blocks.length,
        rawPayload,
        ...(batchFile ? { batchFile } : {})
      }
    };
  } finally {
    await context.close().catch(() => {});
  }
}

export async function captureSisTrackerWithPlaywright(config, tracker, { maxPages = 5, saveBatch = true } = {}) {
  const canonical = normalizeTrackerKey(tracker);
  if (!canonical) {
    throw new Error(`UNKNOWN_TRACKER: ${String(tracker || '')}`);
  }
  const boundedPages = Math.min(15, Math.max(1, Number(maxPages) || 5));
  const labels = TRACKER_LABELS[canonical];

  const context = await openPersistentSisContext(config, { headless: Boolean(config.headless) });
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);
    const gate = await detectAuthGateOnPage(page, config.sisOrigin);
    if (gate.gated) {
      return { ok: false, authRequired: true, reason: gate.reason, error: gate.message };
    }

    const clicked = await page.evaluate((allowedLabels) => {
      const norm = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const forbidden = /\b(create|save|delete|remove|submit|post|void|cancel|add case|new case|logout|sign out)\b/i;
      const wanted = (allowedLabels || []).map(norm).filter(Boolean);
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left < 360 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
      };
      const nodes = [...document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, .submenu-item, nav a, nav button, nav li, aside a, aside button, aside li, [role="navigation"] a, [role="navigation"] button, .sidebar a, .sidebar button, .sidebar li, ul li, a, button')];
      const matches = [];
      for (const el of nodes) {
        if (!visible(el) || el.closest('table, [role="grid"], [role="dialog"], .modal')) continue;
        const text = norm(el.innerText || el.textContent || '');
        if (!text || text.length > 80 || forbidden.test(text)) continue;
        const exact = wanted.some((lbl) => text === lbl);
        const prefix = wanted.some((lbl) => text.startsWith(lbl) && /^[\d\s|/,+()-]*$/.test(text.slice(lbl.length).trim()));
        if (exact || prefix) matches.push({ el, exact, len: text.length });
      }
      if (!matches.length) return false;
      matches.sort((a, b) => (a.exact === b.exact ? a.len - b.len : a.exact ? -1 : 1));
      matches[0].el.scrollIntoView({ block: 'center' });
      matches[0].el.click();
      return true;
    }, labels);

    if (!clicked) {
      return { ok: false, error: `Could not locate "${labels[0]}" in the SIS left sidebar.` };
    }

    await page.waitForTimeout(1800);
    const readBestTable = () => page.evaluate(() => {
      const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
      const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      const tables = [];
      for (const table of document.querySelectorAll('table')) {
        if (!visible(table)) continue;
        const allRows = [...table.rows].filter((r) => visible(r) && r.closest('table') === table);
        if (!allRows.length) continue;
        const headers = [...allRows[0].cells].map((c) => clean(c.innerText || c.textContent));
        const rows = allRows.slice(1).map((r) => [...r.cells].map((c) => clean(c.innerText || c.textContent)));
        if (headers.some(Boolean)) tables.push({ headers, rows });
      }
      if (!tables.length) {
        const grids = [...document.querySelectorAll('[role="grid"]')].filter(visible);
        for (const grid of grids) {
          const headers = [...grid.querySelectorAll('[role="columnheader"]')].filter(visible).map((c) => clean(c.innerText || c.textContent));
          const rows = [...grid.querySelectorAll('[role="row"]')].filter((r) => visible(r) && !r.querySelector('[role="columnheader"]'))
            .map((r) => [...r.querySelectorAll('[role="gridcell"], [role="cell"]')].map((c) => clean(c.innerText || c.textContent)))
            .filter((cells) => cells.length > 0);
          if (headers.length && rows.length) tables.push({ headers, rows });
        }
      }
      tables.sort((a, b) => (b.rows.length * Math.max(1, b.headers.length)) - (a.rows.length * Math.max(1, a.headers.length)));
      const best = tables[0] || { headers: [], rows: [] };
      const sigRows = best.rows.slice(0, 5).map((r) => r.join('|'));
      return { headers: best.headers, rows: best.rows, signature: `${best.headers.join('|')}#${best.rows.length}#${sigRows.join('||')}` };
    });

    const combinedRows = [];
    let combinedHeaders = [];
    const seen = new Set();
    let pagesCaptured = 0;

    for (let p = 1; p <= boundedPages; p++) {
      const tbl = await readBestTable();
      if (!combinedHeaders.length) combinedHeaders = tbl.headers;
      if (p > 1 && seen.has(tbl.signature)) break;
      if (tbl.signature) seen.add(tbl.signature);
      if (tbl.rows.length > 0) {
        combinedRows.push(...tbl.rows);
        pagesCaptured += 1;
      } else {
        break;
      }
      if (p < boundedPages) {
        const advanced = await page.evaluate(() => {
          const selectors = '.p-paginator-next, .pagination button, .pagination a, [class*="paginat"] button, button[aria-label*="next" i]';
          for (const el of document.querySelectorAll(selectors)) {
            if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('p-disabled')) continue;
            const txt = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText].filter(Boolean).join(' ').toLowerCase();
            if (/\b(save|submit|create|delete|prev|previous|first|last)\b/.test(txt)) continue;
            if (el.classList.contains('p-paginator-next') || /\bnext\b/.test(txt)) {
              el.click();
              return true;
            }
          }
          return false;
        });
        if (!advanced) break;
        await page.waitForTimeout(1200);
      }
    }

    const rawPayload = {
      source: 'sis_local_playwright_tracker',
      tracker: canonical,
      extractedAt: new Date().toISOString(),
      facility: config.facilityName || '',
      facilityId: config.facilityId || null,
      origin: config.sisOrigin,
      pagesCaptured,
      rawTables: combinedHeaders.length ? [{ headers: combinedHeaders, rows: combinedRows }] : []
    };

    let batchFile = null;
    if (saveBatch) {
      const today = new Date().toISOString().slice(0, 10);
      const batchId = crypto.randomUUID();
      const base = {
        schema_version: '6.0-batch',
        status: 'PARTIAL_UNCERTIFIED',
        connector_id: config.connectorId || '00000000-0000-0000-0000-000000000000',
        facility_id: config.facilityId || '00000000-0000-0000-0000-000000000000',
        facility_display_name: config.facilityName || 'Unknown Facility',
        batch_id: batchId,
        extracted_at: new Date().toISOString(),
        records: [{
          schema_version: '6.0-staging',
          source: canonical,
          status: 'PARTIAL_UNCERTIFIED',
          row_count: combinedRows.length,
          rows: combinedRows.map((cells, idx) => ({
            ordinal: idx + 1,
            values: Object.fromEntries(combinedHeaders.map((h, i) => [h, cells[i] ?? null]))
          }))
        }]
      };
      const envelope = { ...base, sha256: computeSha256Hex(base) };
      fs.mkdirSync(config.outputDir, { recursive: true });
      batchFile = path.join(config.outputDir, `sis-tracker-${canonical}-${today}.json`);
      fs.writeFileSync(batchFile, JSON.stringify(envelope, null, 2), 'utf8');
    }

    return {
      ok: true,
      data: {
        tracker: canonical,
        pagesCaptured,
        rowCount: combinedRows.length,
        rawPayload,
        ...(batchFile ? { batchFile } : {})
      }
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function scanZeroPhiVisualOnPage(page) {
  return page.evaluate(({ maxSafeElements, forbiddenSource }) => {
    const forbidden = new RegExp(forbiddenSource, 'i');
    const vw = window.innerWidth || document.documentElement.clientWidth || 1;
    const vh = window.innerHeight || document.documentElement.clientHeight || 1;

    for (const old of document.querySelectorAll('[data-asc-ref]')) {
      old.removeAttribute('data-asc-ref');
      old.removeAttribute('data-asc-kind');
    }

    const scrub = (raw, maxLen = 80) => {
      let s = String(raw || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (!s) return '';
      s = s
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
        .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[SSN]')
        .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, '[PHONE]')
        .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, '[DATE]')
        .replace(/\b\d{5,12}\b/g, '[ID]')
        .replace(/\b[A-Z][a-zA-Z'-]+,\s*[A-Z][a-zA-Z'-]+\s+\d{1,3}\s*(?:yrs?|y\/o|years?)\b/gi, '[PATIENT]')
        .replace(/\b\d{1,3}\s*(?:yrs?|y\/o|years?)\b/gi, '[AGE]');
      return s.slice(0, maxLen);
    };

    const looksLikePatientLabel = (raw) => {
      const s = String(raw || '').trim();
      if (!s) return false;
      if (/\b\d{1,3}\s*(?:yrs?|y\/o|years?)\b/i.test(s)) return true;
      if (/^[A-Za-z'-]+,\s+[A-Za-z'-]+/.test(s) && /\d/.test(s)) return true;
      if (/\bmrn\b|\bdob\b|\bssn\b/i.test(s)) return true;
      return false;
    };

    const isVisible = (el) => {
      try {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
      } catch {
        return false;
      }
    };

    const clipRect = (r) => {
      const x1 = Math.max(0, Math.floor(r.left));
      const y1 = Math.max(0, Math.floor(r.top));
      const x2 = Math.min(vw, Math.ceil(r.right));
      const y2 = Math.min(vh, Math.ceil(r.bottom));
      if (x2 - x1 < 4 || y2 - y1 < 4) return null;
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };

    const routePath = String(location.pathname || '/').replace(/\/\d+/g, '/[ID]').slice(0, 120);
    let activeHeading = '';
    for (const h of document.querySelectorAll('h1, h2, .page-title, .header-title')) {
      if (!isVisible(h)) continue;
      const txt = scrub(h.innerText || h.textContent, 80);
      if (txt) { activeHeading = txt; break; }
    }
    const activeTabs = [];
    for (const t of document.querySelectorAll('[role="tab"][aria-selected="true"], .nav-tabs .active, .p-tabview-selected')) {
      if (activeTabs.length >= 6 || !isVisible(t)) continue;
      const lbl = scrub(t.innerText || t.textContent, 50);
      if (lbl && !activeTabs.includes(lbl)) activeTabs.push(lbl);
    }
    const openModals = [];
    for (const m of document.querySelectorAll('[role="dialog"], .modal.show, .p-dialog')) {
      if (openModals.length >= 4 || !isVisible(m)) continue;
      const t = m.querySelector('.modal-title, .p-dialog-title, h1, h2, h3, [class*="title" i]');
      openModals.push(scrub(t ? (t.innerText || t.textContent) : 'Dialog', 60) || 'Dialog');
    }

    const tableSummaries = [];
    for (const tbl of document.querySelectorAll('table')) {
      if (tableSummaries.length >= 5 || !isVisible(tbl)) continue;
      const allRows = [...tbl.rows].filter((r) => r.closest('table') === tbl);
      if (!allRows.length) continue;
      const headers = [...allRows[0].cells].slice(0, 14).map((c) => scrub(c.innerText || c.textContent, 40)).filter(Boolean);
      const rowCount = tbl.tBodies?.length
        ? [...tbl.tBodies].reduce((acc, tb) => acc + tb.rows.length, 0)
        : Math.max(0, allRows.length - 1);
      if (headers.length || rowCount > 0) tableSummaries.push({ headers, rowCount });
    }

    const phiMaskSelectors = [
      'table tbody', '[role="grid"] [role="row"]:not(:has([role="columnheader"]))',
      '.fc-timegrid-event', '.fc-daygrid-event', '.case-event', '.fc-event', '.case-details-div',
      '.patient-header', '.patient-info', '.patient-banner',
      '[class*="patient" i]', '[class*="facesheet" i]', '[class*="ledger" i]',
      '[class*="invoice" i]', '[class*="mrn" i]', '[class*="dob" i]',
      '[class*="chart" i]', '[class*="claim" i]',
      'input', 'textarea', 'select', 'iframe', 'embed', 'object',
      '[role="dialog"] .modal-body', '.p-dialog-content', '.mat-dialog-content'
    ];
    const phiMaskRects = [];
    const seenMask = new Set();
    const pushMask = (r) => {
      const c = clipRect(r);
      if (!c) return;
      const k = `${c.x}:${c.y}:${c.w}:${c.h}`;
      if (seenMask.has(k)) return;
      seenMask.add(k);
      phiMaskRects.push(c);
    };
    for (const el of document.querySelectorAll(phiMaskSelectors.join(','))) {
      if (isVisible(el)) pushMask(el.getBoundingClientRect());
    }
    for (const harness of document.querySelectorAll('.fc-view-harness')) {
      if (!isVisible(harness)) continue;
      for (const child of harness.querySelectorAll('a, button, div[class*="event"], td[data-date], .fc-timegrid-col-events')) {
        if (!child.closest('.fc-col-header') && isVisible(child)) {
          if (String(child.innerText || '').trim().length > 0 || child.classList.contains('fc-timegrid-col-events')) {
            pushMask(child.getBoundingClientRect());
          }
        }
      }
    }

    for (const icon of document.querySelectorAll('i#iconFacesheet')) {
      if (!isVisible(icon)) continue;
      let node = icon.closest('li') || icon;
      for (let i = 0; i < 18 && node && node !== document.body; i++, node = node.parentElement) {
        const txt = String(node.innerText || '');
        if (/Case Details/i.test(txt) && /Patient Name/i.test(txt)) {
          if (isVisible(node)) pushMask(node.getBoundingClientRect());
          break;
        }
      }
    }

    const resourceRoomMap = {};
    for (const hdr of document.querySelectorAll('th[data-resource-id], .fc-col-header-cell[data-resource-id]')) {
      const rid = hdr.getAttribute('data-resource-id');
      if (!rid) continue;
      const rawHdr = String(hdr.innerText || hdr.textContent || '').replace(/\s+/g, ' ').trim();
      const roomMatch = rawHdr.match(/\b(OR\s*\d+|Suite\s*\d+|Room\s*\d+)\b/i);
      resourceRoomMap[rid] = roomMatch ? roomMatch[1].replace(/\s+/g, ' ').toUpperCase() : scrub(rawHdr.split('\n')[0], 20) || 'OR ?';
    }

    const safeElements = [];
    const seenEls = new Set();
    let refId = 1;
    const addSafeEl = (el, { role, label, region, kind, rect, cardIndex = null, elementId = null, allowOffscreen = false }) => {
      if (safeElements.length >= maxSafeElements || !el || seenEls.has(el)) return;
      const c = rect || clipRect(el.getBoundingClientRect());
      if (!c && !allowOffscreen) return;
      seenEls.add(el);
      el.setAttribute('data-asc-ref', String(refId));
      el.setAttribute('data-asc-kind', kind);
      safeElements.push({
        refId,
        role: scrub(role, 24) || 'button',
        label: scrub(label, 64),
        region,
        kind,
        ...(cardIndex !== null ? { cardIndex } : {}),
        ...(elementId ? { elementId } : {}),
        rect: c || null
      });
      refId += 1;
    };

    const isRendered = (el) => {
      try {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width >= 2 && r.height >= 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
      } catch {
        return false;
      }
    };

    for (const el of document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, .submenu-item, a, button, li, [role="menuitem"], .sidebar a, .sidebar button, .side-nav a, .left-menu a')) {
      if (safeElements.length >= maxSafeElements) break;
      if (seenEls.has(el) || !isVisible(el)) continue;
      if (el.disabled || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') continue;
      const r = el.getBoundingClientRect();
      if (r.left >= 360) continue;
      if (el.tagName === 'LI' && el.querySelector('a, button')) continue;
      if (el.closest('table, [role="grid"], [role="dialog"], .modal, .fc-timegrid-event, .case-event, .fc-event, form')) continue;
      const rawLabel = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent]
        .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (!rawLabel || rawLabel.length > 64 || forbidden.test(rawLabel) || looksLikePatientLabel(rawLabel)) continue;
      const role = (el.getAttribute('role') || (el.tagName === 'A' ? 'link' : 'button')).toLowerCase();
      addSafeEl(el, { role, label: rawLabel, region: 'sidebar', kind: 'nav', rect: clipRect(r) });
    }

    const prevDayBtn = document.querySelector('#crIconLeft');
    if (prevDayBtn && isVisible(prevDayBtn) && !prevDayBtn.disabled) {
      addSafeEl(prevDayBtn, { role: 'button', label: 'Previous Day (<)', region: 'toolbar', kind: 'date_nav', elementId: '#crIconLeft' });
    }
    const nextDayBtn = document.querySelector('#crIconAddDay');
    if (nextDayBtn && isVisible(nextDayBtn) && !nextDayBtn.disabled) {
      addSafeEl(nextDayBtn, { role: 'button', label: 'Next Day (>)', region: 'toolbar', kind: 'date_nav', elementId: '#crIconAddDay' });
    }

    for (const icon of document.querySelectorAll('i#iconFacesheet')) {
      if (safeElements.length >= maxSafeElements || !isVisible(icon)) continue;
      addSafeEl(icon.closest('label') || icon, { role: 'button', label: 'Open Facesheet (Read-Only)', region: 'modal', kind: 'facesheet_open' });
    }

    let cardEls = [...document.querySelectorAll('.fc-timegrid-event.case-event')].filter(isRendered);
    if (!cardEls.length) cardEls = [...document.querySelectorAll('.fc-timegrid-event, .case-event')].filter(isRendered);
    const roomsSet = new Set();
    let cardIdx = 0;
    for (const card of cardEls) {
      if (safeElements.length >= maxSafeElements) break;
      const col = card.closest('[data-resource-id]');
      const rid = col?.getAttribute('data-resource-id') || '';
      const orRoom = (rid && resourceRoomMap[rid]) || 'OR ?';
      if (orRoom !== 'OR ?') roomsSet.add(orRoom);
      const timeRaw = String(card.querySelector('.fc-event-time')?.innerText || '').trim();
      const tm = timeRaw.match(/\b(\d{1,2}:\d{2}(?:\s*[AP]M)?)\b/i);
      const st = tm ? tm[1].toUpperCase() : '';
      addSafeEl(card, {
        role: 'surgery_card',
        label: `Surgery Card #${cardIdx + 1} (${orRoom}${st ? ', ' + st : ''})`,
        region: 'schedule_grid',
        kind: 'surgery_card',
        cardIndex: cardIdx,
        allowOffscreen: true
      });
      cardIdx += 1;
    }

    const scheduleGridSummary = (cardEls.length > 0 || document.querySelector('#crDatePicker, .fc-timegrid'))
      ? { surgeryCardCount: cardEls.length, rooms: Array.from(roomsSet).slice(0, 20) }
      : null;

    const safeSelectors = [
      'nav a', 'nav button', 'nav li', 'aside a', 'aside button', 'aside li',
      '[role="navigation"] a', '[role="navigation"] button',
      '[role="tab"]', '.nav-tabs a', '.nav-tabs button', '.p-tabview-nav a',
      '.nav-link', '.mat-tab-label', '.mdc-tab', '[class*="tab-item" i]', '[class*="case-tab" i]',
      '.p-paginator button', '.pagination button', '.pagination a',
      '#crDatePicker button', '.fc-toolbar button', 'header button', '.toolbar button',
      '[role="dialog"] button', '.modal button', 'button[aria-label]', 'button[title]', 'a[role="button"]'
    ];
    for (const el of document.querySelectorAll(safeSelectors.join(','))) {
      if (safeElements.length >= maxSafeElements) break;
      if (seenEls.has(el) || !isVisible(el)) continue;
      if (el.disabled || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') continue;
      if (el.tagName === 'LI' && el.querySelector('a, button')) continue;
      if (el.closest('table tbody, [role="gridcell"], .fc-timegrid-event, .fc-daygrid-event, .case-event, .fc-event, form, .case-details-div')) continue;
      const inDialogFooter = Boolean(el.closest('.modal-footer, .p-dialog-footer, .modal-header, .p-dialog-header'));
      if (el.closest('[role="dialog"] .modal-body, .p-dialog-content, .mat-dialog-content') && !inDialogFooter) continue;
      const rawLabel = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent]
        .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (!rawLabel || rawLabel.length > 90 || forbidden.test(rawLabel) || looksLikePatientLabel(rawLabel)) continue;
      const rect = clipRect(el.getBoundingClientRect());
      if (!rect) continue;
      const role = (el.getAttribute('role') || (el.tagName === 'A' ? 'link' : 'button')).toLowerCase();
      const region = el.closest('[role="dialog"], .modal, .p-dialog') ? 'modal'
        : el.closest('aside, nav, [role="navigation"], .sidebar, .side-nav, .left-menu') ? 'sidebar'
          : el.closest('header') ? 'header'
            : el.closest('.toolbar, .fc-toolbar, .p-paginator, .pagination, #crDatePicker') ? 'toolbar' : 'main';
      addSafeEl(el, { role, label: rawLabel, region, kind: 'control', rect });
    }

    return { ok: true, routePath, activeHeading, activeTabs, openModals, tableSummaries, scheduleGridSummary, safeElements, phiMaskRects };
  }, { maxSafeElements: MAX_SAFE_VISUAL_REF_ID, forbiddenSource: FORBIDDEN_CLICK_PATTERN.source });
}

async function extractVisibleDataOnPage(page, config, dateIso) {
  // 1. Open Case Details popup
  const cd = await page.evaluate(() => {
    const visible = (e) => { try { return !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; } catch { return false; } };
    const clean = (v) => String(v ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    let root = null; let raw = '';
    for (const icon of document.querySelectorAll('i#iconFacesheet')) {
      if (!visible(icon)) continue;
      let node = icon.closest('li') || icon;
      for (let i = 0; i < 18 && node && node !== document.body; i++, node = node.parentElement) {
        const t = String(node.innerText || '').replace(/\u00a0/g, ' ');
        if (/Case Details/i.test(t) && /Patient Name/i.test(t)) { root = node; raw = t; break; }
      }
      if (root) break;
    }
    if (!root) return null;
    const lines = raw.split(/\r?\n/).map(clean).filter(Boolean);
    const labels = ['Patient Name', 'MRN', 'Physician', 'Ref. Physician', 'Ref Physician', 'Anes. Type', 'Anes Type', 'Procedure', 'Start Time', 'Duration', 'Deposit', 'OR', 'Room', 'Location', 'Insurance', 'Primary Ins.', 'Primary Insurance', 'Payer', 'Status'];
    const isLabel = (x) => labels.some((l) => new RegExp('^' + l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?$', 'i').test(x));
    const valueAfter = (names) => {
      for (const name of names) {
        const re = new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?\\s*(.*)$', 'i');
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(re); if (!m) continue;
          if (clean(m[1])) return clean(m[1]);
          for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
            if (isLabel(lines[j])) break;
            if (clean(lines[j])) return clean(lines[j]);
          }
        }
      }
      return '';
    };
    const durationRaw = valueAfter(['Duration']);
    const hm = durationRaw.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![a-z])(?:\s*(?:,|and)?\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z]))?/i);
    const dm = durationRaw.match(/(\d+(?:\.\d+)?)\s*(?:Minutes?|Mins?|Min|m)(?![a-z])/i);
    const durationMinutes = hm ? Math.round(Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0)) : (dm ? Math.round(Number(dm[1])) : null);
    const orTimeBooked = durationMinutes == null ? '' : durationMinutes % 60 === 0 ? `${durationMinutes / 60}HRS` : `${durationMinutes}MINS`;
    return {
      patientName: valueAfter(['Patient Name']),
      mrn: valueAfter(['MRN']).match(/\d{2,12}/)?.[0] || '',
      physician: valueAfter(['Physician']),
      refPhysician: valueAfter(['Ref. Physician', 'Ref Physician']),
      anesthesia: valueAfter(['Anes. Type', 'Anes Type']),
      procedure: valueAfter(['Procedure']),
      startTime: valueAfter(['Start Time']),
      durationMinutes, orTimeBooked,
      deposit: valueAfter(['Deposit']),
      orRoom: valueAfter(['OR', 'Room', 'Location']),
      primaryInsurance: valueAfter(['Primary Insurance', 'Primary Ins.', 'Insurance', 'Payer']),
      caseStatus: valueAfter(['Status'])
    };
  });
  if (cd) {
    return {
      kind: 'case_details',
      rowCount: 1,
      rawPayload: {
        source: 'sis_local_playwright_visual_case_details',
        extractedAt: new Date().toISOString(),
        facility: config.facilityName || '',
        facilityId: config.facilityId || null,
        origin: config.sisOrigin,
        ...(dateIso ? { dateRange: { startDate: dateIso, endDate: dateIso } } : {}),
        cases: [{
          date: dateIso || '', orRoom: cd.orRoom, startTime: cd.startTime || null,
          durationMinutes: cd.durationMinutes, orTimeBooked: cd.orTimeBooked, mrn: cd.mrn,
          patientName: cd.patientName, surgeonName: cd.physician, refPhysician: cd.refPhysician,
          procedureName: cd.procedure, anesthesia: cd.anesthesia, primaryInsurance: cd.primaryInsurance,
          deposit: cd.deposit, status: cd.caseStatus || 'Scheduled'
        }]
      },
      extractedCaseSummary: {
        date: dateIso || null, orRoom: cd.orRoom, startTime: cd.startTime || null,
        durationMinutes: cd.durationMinutes, orTimeBooked: cd.orTimeBooked,
        surgeon: cd.physician, procedure: cd.procedure, anesthesia: cd.anesthesia,
        primaryInsurance: cd.primaryInsurance, deposit: cd.deposit,
        caseStatus: cd.caseStatus || 'Scheduled',
        hasPatientName: Boolean(cd.patientName), hasMrn: Boolean(cd.mrn), facesheetAvailable: true
      }
    };
  }

  // 2. Visible Schedule Grid
  if (dateIso) {
    const gridRows = await extractGridRowsFromPage(page, dateIso).catch(() => []);
    if (Array.isArray(gridRows) && gridRows.length > 0) {
      return {
        kind: 'schedule_grid',
        rowCount: gridRows.length,
        rawPayload: {
          source: 'sis_local_playwright_visual_schedule_grid',
          extractedAt: new Date().toISOString(),
          facility: config.facilityName || '',
          facilityId: config.facilityId || null,
          origin: config.sisOrigin,
          dateRange: { startDate: dateIso, endDate: dateIso },
          cases: gridRows
        },
        extractedCaseSummary: null
      };
    }
  }

  // 3. Visible Tracker / Multi-Table View (e.g., Inventory: Implants, Supplies, Medications)
  const allTables = await page.evaluate(() => {
    const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
    const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    const findTableTitle = (el) => {
      try {
        const prev = el.previousElementSibling;
        if (prev && /h1|h2|h3|h4|h5|div|span|p/i.test(prev.tagName)) {
          const t = clean(prev.innerText || prev.textContent).slice(0, 60);
          if (t && t.length <= 50) return t;
        }
        const card = el.closest('section, .card, .panel, .p-panel, [class*="section" i]');
        const h = card?.querySelector('h1, h2, h3, h4, .card-title, .panel-title, .p-panel-title');
        if (h) return clean(h.innerText || h.textContent).slice(0, 60);
      } catch {
        // ignore
      }
      return '';
    };
    const tables = [];
    for (const table of document.querySelectorAll('table')) {
      if (!visible(table)) continue;
      const allRows = [...table.rows].filter((r) => visible(r) && r.closest('table') === table);
      if (!allRows.length) continue;
      const headers = [...allRows[0].cells].map((c) => clean(c.innerText || c.textContent));
      const rows = allRows.slice(1).map((r) => [...r.cells].map((c) => clean(c.innerText || c.textContent)));
      if (headers.some(Boolean) && rows.length > 0) tables.push({ title: findTableTitle(table), headers, rows });
    }
    tables.sort((a, b) => (b.rows.length * Math.max(1, b.headers.length)) - (a.rows.length * Math.max(1, a.headers.length)));
    return tables.slice(0, 5);
  });
  if (Array.isArray(allTables) && allTables.length > 0) {
    const totalRows = allTables.reduce((acc, t) => acc + t.rows.length, 0);
    return {
      kind: allTables.length > 1 ? 'multi_table' : 'tracker_table',
      rowCount: totalRows,
      rawPayload: {
        source: 'sis_local_playwright_visual_extract',
        extractedAt: new Date().toISOString(),
        facility: config.facilityName || '',
        facilityId: config.facilityId || null,
        origin: config.sisOrigin,
        rawTables: allTables.map((t) => ({ title: t.title || '', headers: t.headers, rows: t.rows }))
      },
      extractedCaseSummary: null
    };
  }
  return null;
}

export async function inspectSisVisualWithPlaywright(config, { includeScreenshot = true, extractVisibleData = false } = {}) {
  const context = await openPersistentSisContext(config, { headless: Boolean(config.headless) });
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1200);
    const gate = await detectAuthGateOnPage(page, config.sisOrigin);
    if (gate.gated) {
      return { ok: false, authRequired: true, reason: gate.reason, error: gate.message };
    }

    const scan = await scanZeroPhiVisualOnPage(page);
    const dateInfo = await readGridDateFromPage(page).catch(() => null);
    let redactedImage = null;

    if (includeScreenshot && scan?.ok && Array.isArray(scan.phiMaskRects)) {
      const overlayId = '__asc_sha_redaction_overlay';
      try {
        const applied = await page.evaluate(({ id, masks, refs }) => {
          document.getElementById(id)?.remove();
          const container = document.createElement('div');
          container.id = id;
          container.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
          for (const r of masks) {
            const box = document.createElement('div');
            box.style.cssText = `position:fixed;left:${Math.max(0, r.x - 4)}px;top:${Math.max(0, r.y - 4)}px;width:${r.w + 8}px;height:${r.h + 8}px;background:#0f172a;display:flex;align-items:center;justify-content:center;color:#94a3b8;font:bold 11px sans-serif;`;
            if (r.w >= 90 && r.h >= 26) box.textContent = 'PHI REDACTED';
            container.appendChild(box);
          }
          for (const el of refs) {
            const r = el.rect;
            if (!r) continue;
            const ring = document.createElement('div');
            ring.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;border:2px solid #0d9488;box-sizing:border-box;`;
            container.appendChild(ring);
            const badge = document.createElement('div');
            badge.textContent = String(el.refId);
            badge.style.cssText = `position:fixed;left:${r.x}px;top:${Math.max(0, r.y - 16)}px;min-width:18px;height:16px;padding:0 4px;background:#0d9488;color:#ffffff;font:bold 10px/16px sans-serif;text-align:center;`;
            container.appendChild(badge);
          }
          document.documentElement.appendChild(container);
          return { ok: true, maskedCount: masks.length };
        }, { id: overlayId, masks: scan.phiMaskRects, refs: scan.safeElements || [] });

        if (applied?.ok) {
          const buf = await page.screenshot({ type: 'jpeg', quality: 60, fullPage: false });
          const b64 = buf.toString('base64');
          if (b64.length <= MAX_VISION_B64_CHARS) {
            redactedImage = {
              mimeType: 'image/jpeg',
              data: b64,
              redactedBoxCount: Number(applied.maskedCount || 0)
            };
          }
        }
      } catch {
        redactedImage = null;
      } finally {
        await page.evaluate((id) => document.getElementById(id)?.remove(), overlayId).catch(() => {});
      }
    }

    const extraction = extractVisibleData
      ? await extractVisibleDataOnPage(page, config, dateInfo?.iso || null)
      : null;

    return {
      ok: true,
      data: {
        routePath: scan.routePath,
        activeHeading: scan.activeHeading,
        dateIso: dateInfo?.iso || null,
        activeTabs: scan.activeTabs || [],
        openModals: scan.openModals || [],
        tableSummaries: scan.tableSummaries || [],
        scheduleGridSummary: scan.scheduleGridSummary ? { ...scan.scheduleGridSummary, dateIso: dateInfo?.iso || null } : null,
        extractedCaseSummary: extraction?.extractedCaseSummary || null,
        extractionKind: extraction?.kind || null,
        safeElements: (scan.safeElements || []).map(({ refId, role, label, region, kind }) => ({ refId, role, label, region, kind: kind || 'control' })),
        redactedImage,
        ...(extraction?.rawPayload ? { rawPayload: extraction.rawPayload, rowCount: extraction.rowCount } : {})
      }
    };
  } finally {
    await context.close().catch(() => {});
  }
}

export async function clickSisSafeElementWithPlaywright(config, { refId, labelHint = '', extractAfterClick } = {}) {
  const numRef = Number(refId);
  if (!Number.isInteger(numRef) || numRef < 1 || numRef > MAX_SAFE_VISUAL_REF_ID) {
    return { ok: false, error: `refId must be an integer between 1 and ${MAX_SAFE_VISUAL_REF_ID}.` };
  }
  const cleanHint = String(labelHint || '').trim();
  if (cleanHint && FORBIDDEN_CLICK_PATTERN.test(cleanHint)) {
    return { ok: false, error: `Blocked by read-only policy: refusing to click "${cleanHint.slice(0, 40)}".` };
  }

  const context = await openPersistentSisContext(config, { headless: Boolean(config.headless) });
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1200);
    const gate = await detectAuthGateOnPage(page, config.sisOrigin);
    if (gate.gated) {
      return { ok: false, authRequired: true, reason: gate.reason, error: gate.message };
    }

    const beforeScan = await scanZeroPhiVisualOnPage(page);
    const refMeta = (beforeScan.safeElements || []).find((e) => e.refId === numRef) || { kind: 'control', label: '' };
    const clickRes = await page.evaluate(({ targetRef, meta, forbiddenSource }) => {
      const forbidden = new RegExp(forbiddenSource, 'i');
      const norm = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const isRendered = (node) => {
        try {
          if (!node) return false;
          const r = node.getBoundingClientRect();
          const cs = getComputedStyle(node);
          return r.width >= 2 && r.height >= 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
        } catch {
          return false;
        }
      };
      let el = document.querySelector(`[data-asc-ref="${targetRef}"]`);
      const kind = meta?.kind || el?.getAttribute('data-asc-kind') || 'control';
      if (!el) {
        if (kind === 'surgery_card' && Number.isInteger(meta?.cardIndex)) {
          let cards = [...document.querySelectorAll('.fc-timegrid-event.case-event')].filter(isRendered);
          if (!cards.length) cards = [...document.querySelectorAll('.fc-timegrid-event, .case-event')].filter(isRendered);
          el = cards[meta.cardIndex] || null;
        } else if (kind === 'date_nav' && (meta?.elementId === '#crIconLeft' || meta?.elementId === '#crIconAddDay')) {
          el = document.querySelector(meta.elementId);
        } else if (kind === 'facesheet_open') {
          const icon = [...document.querySelectorAll('i#iconFacesheet')].find(isRendered);
          el = icon ? (icon.closest('label') || icon) : null;
        } else if (kind === 'nav' && meta?.label) {
          const wanted = norm(meta.label);
          for (const n of document.querySelectorAll('sis-desktop-sidebar div.desktop-nav-button, sis-desktop-sidebar .desktop-nav-button, .desktop-nav-button, .submenu-item, a, button, li')) {
            if (!isRendered(n)) continue;
            if (n.getBoundingClientRect().left >= 360 || n.closest('table, [role="grid"], [role="dialog"], .modal, .fc-timegrid-event, .case-event, form')) continue;
            const txt = norm([n.getAttribute('aria-label'), n.getAttribute('title'), n.innerText, n.textContent].filter(Boolean).join(' '));
            if (txt && !forbidden.test(txt) && (txt === wanted || txt.startsWith(wanted))) { el = n; break; }
          }
        }
      }
      if (!el) return { ok: false, error: 'ELEMENT_NOT_FOUND' };
      if (el.disabled || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
        return { ok: false, error: 'ELEMENT_DISABLED' };
      }
      if (kind === 'surgery_card') {
        if (!el.matches('.fc-timegrid-event, .case-event')) return { ok: false, error: 'SURGERY_CARD_MISMATCH' };
        el.scrollIntoView({ block: 'center' });
        el.click();
        return { ok: true, clickedLabel: meta?.label || 'Surgery Card', kind };
      }
      if (kind === 'facesheet_open') {
        if (!el.matches('#iconFacesheet') && !el.querySelector('#iconFacesheet')) return { ok: false, error: 'FACESHEET_TARGET_MISMATCH' };
        el.click();
        return { ok: true, clickedLabel: 'Open Facesheet (Read-Only)', kind };
      }
      if (kind === 'date_nav') {
        if (!el.matches('#crIconLeft, #crIconAddDay')) return { ok: false, error: 'DATE_NAV_MISMATCH' };
        el.click();
        return { ok: true, clickedLabel: el.id === 'crIconLeft' ? 'Previous Day (<)' : 'Next Day (>)', kind };
      }
      if (el.closest('table tbody, [role="gridcell"], .fc-timegrid-event, .fc-daygrid-event, .case-event, .fc-event, form, .case-details-div')) {
        return { ok: false, error: 'ELEMENT_IN_PHI_OR_FORM_REGION' };
      }
      const liveText = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.textContent]
        .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (!liveText || forbidden.test(liveText)) {
        return { ok: false, error: 'BLOCKED_FORBIDDEN_ACTION' };
      }
      el.scrollIntoView({ block: 'center' });
      el.click();
      return { ok: true, clickedLabel: liveText.slice(0, 64), kind };
    }, { targetRef: numRef, meta: refMeta, forbiddenSource: FORBIDDEN_CLICK_PATTERN.source });

    if (!clickRes?.ok) {
      return { ok: false, error: `Could not safely click [${numRef}]: ${clickRes?.error || 'UNKNOWN'}` };
    }

    await page.waitForTimeout(900);
    const afterScan = await scanZeroPhiVisualOnPage(page);
    const dateInfo = await readGridDateFromPage(page).catch(() => null);
    const shouldExtract = extractAfterClick !== false && (
      extractAfterClick === true ||
      refMeta.kind === 'surgery_card' ||
      refMeta.kind === 'date_nav' ||
      /schedule\s*grid/i.test(refMeta.label || '')
    );
    const extraction = shouldExtract
      ? await extractVisibleDataOnPage(page, config, dateInfo?.iso || null)
      : null;

    return {
      ok: true,
      data: {
        clickedRefId: numRef,
        clickedLabel: refMeta.label || clickRes.clickedLabel || `Ref ${numRef}`,
        extractionKind: extraction?.kind || null,
        afterSnapshot: afterScan?.ok
          ? {
            routePath: afterScan.routePath,
            activeHeading: afterScan.activeHeading,
            dateIso: dateInfo?.iso || null,
            activeTabs: afterScan.activeTabs || [],
            openModals: afterScan.openModals || [],
            tableSummaries: afterScan.tableSummaries || [],
            scheduleGridSummary: afterScan.scheduleGridSummary ? { ...afterScan.scheduleGridSummary, dateIso: dateInfo?.iso || null } : null,
            extractedCaseSummary: extraction?.extractedCaseSummary || null,
            safeElements: (afterScan.safeElements || []).map(({ refId: r, role, label, region, kind }) => ({ refId: r, role, label, region, kind: kind || 'control' }))
          }
          : null,
        ...(extraction?.rawPayload ? { rawPayload: extraction.rawPayload, rowCount: extraction.rowCount } : {})
      }
    };
  } finally {
    await context.close().catch(() => {});
  }
}

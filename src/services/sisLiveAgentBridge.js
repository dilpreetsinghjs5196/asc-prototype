/**
 * src/services/sisLiveAgentBridge.js
 * Browser-side orchestrator for Assistant SHA <-> SIS Complete date-wise checks.
 *
 * Transport priority:
 *   1. Unified Connector v6.5 Chrome Extension bridge (postMessage <-> asc_bridge.js)
 *   2. Local Playwright Chrome Agent companion (http://127.0.0.1:<port>, bearer token)
 *   3. Cloud-staged fallback (sisStagingService.listCloudStagedBatches)
 *
 * Strict Zero-PHI Guarantee:
 *   Raw schedule rows stay local in the browser / sessionStorage for human review.
 *   Only `buildDeidentifiedSisDiffSummary()` (allowlist counts & non-PHI metadata)
 *   is ever returned to Gemini Text Chat or Live AI Voice.
 */
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import { listCloudStagedBatches } from './sisStagingService.js';

export const MAX_INTERACTIVE_SIS_DAYS = 31;
export const MAX_BLOCK_SCHEDULE_DAYS = 31;
export const EXTENSION_PING_TIMEOUT_MS = 5000;
export const MAX_SAFE_VISUAL_REF_ID = 80;
export const MAX_VISION_IMAGE_B64_CHARS = 300000;
export const SIS_STAGED_STORAGE_KEY = 'asc_sis_staged_payload';
export const SIS_STAGED_BLOCKS_KEY = 'asc_sis_staged_blocks_payload';
export const LOCAL_AGENT_CONFIG_KEY = 'asc_sis_local_agent_config';
export const FORBIDDEN_SIS_CLICK_PATTERN = /\b(create|new case|add case|add|save|delete|remove|submit|post|void|cancel|logout|sign out|log out|edit|update|approve|charge|bill|pay|refund|reset|confirm|override|finalize|complete|unlock|lock|archive|purge|transfer|merge)\b/i;

export const VALID_SIS_TRACKERS = Object.freeze([
  'financial_clearance',
  'coding_queue',
  'charge_queue',
  'insurance_billing',
  'patient_statements',
  'reconciliation',
  'inventory_queue',
  'rcm',
  'remittance',
  'case_requests',
  'rfi',
  'block_schedule'
]);

const SIS_TRACKER_ALIASES = {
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

export function normalizeSisTrackerKey(input) {
  const norm = String(input || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const underscored = norm.replace(/\s+/g, '_');
  if (SIS_TRACKER_ALIASES[underscored]) return SIS_TRACKER_ALIASES[underscored];
  if (SIS_TRACKER_ALIASES[norm]) return SIS_TRACKER_ALIASES[norm];
  return null;
}

export const SAFE_DIFF_FIELDS = Object.freeze([
  'startDate',
  'endDate',
  'dateCount',
  'source',
  'status',
  'authRequired',
  'message',
  'tracker',
  'pagesCaptured',
  'running',
  'done',
  'total',
  'completeCount',
  'pendingInvoiceCount',
  'needsReviewCount',
  'failedCount',
  'stopRequested',
  'totalExtracted',
  'blocksCount',
  'casesCount',
  'preferenceCardsCount',
  'billingCount',
  'newCount',
  'updateCount',
  'matchedCount',
  'conflictCount',
  'cleanMatchCount',
  'exceptionCount',
  'highExceptionCount',
  'byCode',
  'alignmentSummary',
  'days',
  'stagedBatchesCount',
  'sourcesChecked',
  'error',
  'offlineFallback',
  'verificationReport',
  'visualSnapshot',
  'blockScheduleSummary'
]);

const FORBIDDEN_PHI_KEYS = new Set([
  'patientname',
  'patient_name',
  'patient',
  'patients',
  'firstname',
  'first_name',
  'lastname',
  'last_name',
  'mrn',
  'dob',
  'dateofbirth',
  'date_of_birth',
  'ssn',
  'phone',
  'email',
  'address',
  'rawtext',
  'raw_text',
  'rawhtml',
  'raw_html',
  'rawtables',
  'raw_tables',
  'rows',
  'title',
  'appointmentid',
  'appointment_id',
  'cases',
  'blocks',
  'billingandclearance',
  'preferencecards',
  'details',
  'invoice',
  'policynumber',
  'insurance_policy_number',
  'insurance_group_number',
  'phimaskrects',
  'phi_mask_rects',
  'redactedimage',
  'redacted_image',
  '_visionimage'
]);

function makeRequestId(prefix = 'sis') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function validateIsoDate(value) {
  const s = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const dt = new Date(`${s}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) return null;
  return s;
}

export function normalizeSisDateRange(startDate, endDate = null) {
  const start = validateIsoDate(startDate);
  if (!start) {
    return { ok: false, error: 'A valid startDate in YYYY-MM-DD format is required.' };
  }
  const end = endDate ? validateIsoDate(endDate) : start;
  if (!end) {
    return { ok: false, error: 'endDate must be a valid YYYY-MM-DD date.' };
  }
  if (end < start) {
    return { ok: false, error: 'endDate cannot be earlier than startDate.' };
  }

  const dates = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86400000) {
    if (dates.length >= MAX_INTERACTIVE_SIS_DAYS) {
      return {
        ok: false,
        error: `Date range exceeds the ${MAX_INTERACTIVE_SIS_DAYS}-day interactive limit. Narrow the range or run a scheduled batch in the local agent CLI.`
      };
    }
    dates.push(new Date(t).toISOString().slice(0, 10));
  }

  return { ok: true, startDate: start, endDate: end, dates, dateCount: dates.length };
}

function isLoopbackUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
}

export function getLocalAgentConfig() {
  if (typeof localStorage === 'undefined') {
    return { baseUrl: 'http://127.0.0.1:47821', token: '', enabled: false };
  }
  try {
    const raw = localStorage.getItem(LOCAL_AGENT_CONFIG_KEY);
    if (!raw) return { baseUrl: 'http://127.0.0.1:47821', token: '', enabled: false };
    const parsed = JSON.parse(raw);
    const baseUrl = String(parsed?.baseUrl || '').trim().replace(/\/+$/, '');
    if (!isLoopbackUrl(baseUrl)) {
      return { baseUrl: 'http://127.0.0.1:47821', token: '', enabled: false };
    }
    return {
      baseUrl,
      token: String(parsed?.token || ''),
      enabled: Boolean(parsed?.enabled)
    };
  } catch {
    return { baseUrl: 'http://127.0.0.1:47821', token: '', enabled: false };
  }
}

export function setLocalAgentConfig({ baseUrl, token = '', enabled = true } = {}) {
  const cleanedUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!isLoopbackUrl(cleanedUrl)) {
    throw new Error('Local Playwright agent baseUrl must use http://127.0.0.1 or http://localhost only.');
  }
  const next = {
    baseUrl: cleanedUrl,
    token: String(token || '').trim(),
    enabled: Boolean(enabled)
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_AGENT_CONFIG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

function sendExtensionMessage({ messageType, responseType, action, payload, timeoutMs = 15000 }) {
  if (typeof window === 'undefined' || typeof window.postMessage !== 'function') {
    return Promise.resolve({ ok: false, error: 'Browser window unavailable', transportError: true });
  }
  const requestId = makeRequestId('asc-sis');

  return new Promise((resolve) => {
    let settled = false;
    let nonOkReply = null;
    let graceTimer = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (graceTimer) window.clearTimeout(graceTimer);
      window.removeEventListener('message', onMessage);
      resolve(value);
    };

    const onMessage = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== responseType) return;
      // Ignore legacy v1.0 untagged PONGs so they can never race ahead of v6.5.
      if (data.bridgeKind === 'v1_legacy') return;
      if (data.requestId !== requestId) return;

      const normalized = {
        ok: Boolean(data.ok),
        authRequired: Boolean(data.authRequired),
        version: data.version || null,
        capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
        data: data.data ?? null,
        error: data.error || null
      };

      if (responseType === 'ASC_SIS_EXTENSION_PONG' && !normalized.ok) {
        nonOkReply = normalized;
        if (!graceTimer) {
          graceTimer = window.setTimeout(() => finish(nonOkReply), 450);
        }
        return;
      }

      finish(normalized);
    };

    const timer = window.setTimeout(() => {
      if (nonOkReply) {
        finish(nonOkReply);
        return;
      }
      const bridgeVer = typeof document !== 'undefined'
        ? document?.documentElement?.dataset?.ascSisBridgeVersion || null
        : null;
      const originLabel = window.location?.origin || 'this origin';
      const diagError = bridgeVer
        ? `ASCANALYST v${bridgeVer} bridge is loaded on this tab, but the extension background worker did not respond. Reload the ASCANALYST v6.5 extension in chrome://extensions, refresh this tab (Ctrl+R), and disable any legacy v1.0.0 extension if conflicting.`
        : `v6.5 Chrome Extension content script is not active on this tab (${originLabel}). Ensure ASCANALYST SIS Unified Connector v6.5 is enabled and reloaded in chrome://extensions, refresh this tab (Ctrl+R), and disable any legacy v1.0.0 extension if conflicting.`;
      finish({
        ok: false,
        transportError: true,
        error: diagError
      });
    }, timeoutMs);

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        type: messageType,
        requestId,
        ...(action ? { action } : {}),
        ...(payload ? { payload } : {})
      },
      window.location.origin
    );
  });
}

async function callLocalAgent(path, { method = 'GET', body = null, timeoutMs = 20000 } = {}) {
  const cfg = getLocalAgentConfig();
  if (!cfg.enabled || !isLoopbackUrl(cfg.baseUrl)) {
    return { ok: false, transportError: true, error: 'Local Playwright agent is not enabled.' };
  }
  if (typeof fetch !== 'function') {
    return { ok: false, transportError: true, error: 'fetch unavailable.' };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.token) {
    headers.Authorization = `Bearer ${cfg.token}`;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(`${cfg.baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      cache: 'no-store',
      signal: controller?.signal
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        authRequired: Boolean(json?.authRequired),
        transportError: res.status === 0,
        error: json?.error || `Local agent HTTP ${res.status}`
      };
    }
    return {
      ok: Boolean(json?.ok !== false),
      authRequired: Boolean(json?.authRequired),
      data: json?.data ?? json,
      error: json?.error || null
    };
  } catch (err) {
    return {
      ok: false,
      transportError: true,
      error: err?.name === 'AbortError'
        ? 'Local Playwright agent request timed out.'
        : `Local Playwright agent unreachable (${err?.message || 'offline'}).`
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function pingExtensionForCapability(
  requiredCapability = null,
  { deep = false, timeoutMs = EXTENSION_PING_TIMEOUT_MS } = {}
) {
  let extPing = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    extPing = await sendExtensionMessage({
      messageType: 'ASC_SIS_EXTENSION_PING',
      responseType: 'ASC_SIS_EXTENSION_PONG',
      payload: { fast: !deep, deep },
      timeoutMs
    });
    if (extPing?.ok || !extPing?.transportError || extPing?.authRequired) {
      break;
    }
  }
  if (extPing?.ok) {
    if (!requiredCapability || extPing.capabilities?.includes(requiredCapability)) {
      return { ready: true, actionableError: null, extPing };
    }
    return {
      ready: false,
      actionableError: `ASCANALYST v6.5 Chrome Extension is connected, but needs Reload in chrome://extensions, a tab refresh (Ctrl+R), and disabling any legacy v1.0.0 extension if conflicting to enable ${requiredCapability}.`,
      extPing
    };
  }
  if (extPing?.error) {
    return { ready: false, actionableError: extPing.error, extPing };
  }
  return { ready: false, actionableError: null, extPing };
}

function combineConnectorErrors(extError, localError, fallbackMessage) {
  const parts = [];
  if (extError) parts.push(String(extError).trim());
  if (getLocalAgentConfig().enabled && localError) {
    const localText = String(localError).trim();
    if (localText && !parts.includes(localText)) {
      parts.push(`Local agent: ${localText}`);
    }
  }
  return parts.length > 0 ? parts.join(' | ') : fallbackMessage;
}

export async function pingSisLiveBridge({ timeoutMs = EXTENSION_PING_TIMEOUT_MS, deep = true } = {}) {
  const [ext, local] = await Promise.all([
    sendExtensionMessage({
      messageType: 'ASC_SIS_EXTENSION_PING',
      responseType: 'ASC_SIS_EXTENSION_PONG',
      payload: { fast: !deep, deep },
      timeoutMs
    }),
    callLocalAgent('/health', { method: 'GET', timeoutMs })
  ]);

  return {
    extension: {
      connected: Boolean(ext?.ok && ext?.capabilities?.includes('EXTRACT_DATE_GRID')),
      installed: !ext?.transportError,
      version: ext?.version || null,
      bound: Boolean(ext?.data?.bound),
      facility: ext?.data?.facility || null,
      tabConnected: Boolean(ext?.data?.tabConnected),
      gridIso: ext?.data?.gridIso || null,
      authRequired: Boolean(ext?.data?.authRequired),
      error: ext?.ok ? null : (ext?.error || null)
    },
    localAgent: {
      connected: Boolean(local?.ok),
      enabled: getLocalAgentConfig().enabled,
      profileReady: Boolean(local?.data?.profileReady),
      busy: Boolean(local?.data?.busy),
      error: local?.ok ? null : (local?.error || null)
    }
  };
}

export async function requestSisPortalOpenDate(date, { timeoutMs = 20000 } = {}) {
  const validDate = validateIsoDate(date);
  if (!validDate) {
    return { ok: false, source: 'validation', error: 'A valid YYYY-MM-DD date is required.' };
  }

  // 1. Try Unified Connector v6.5 Chrome extension first
  const ping = await pingExtensionForCapability('OPEN_SIS_DATE');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'OPEN_SIS_DATE',
      payload: { date: validDate },
      timeoutMs
    });
    return {
      ok: Boolean(res?.ok),
      authRequired: Boolean(res?.authRequired),
      source: 'chrome_extension_v6_5',
      data: res?.data ?? null,
      error: res?.error || null
    };
  }

  // 2. Fallback to Local Playwright Chrome agent
  const local = await callLocalAgent('/api/sis/open-date', {
    method: 'POST',
    body: { date: validDate },
    timeoutMs
  });
  if (!local?.transportError) {
    return {
      ok: Boolean(local?.ok),
      authRequired: Boolean(local?.authRequired),
      source: 'local_playwright_agent',
      data: local?.data ?? null,
      error: local?.error || null
    };
  }

  return {
    ok: false,
    source: 'none',
    authRequired: false,
    error: combineConnectorErrors(
      ping.actionableError,
      local?.error,
      'Neither the ASCANALYST v6.5 Chrome Extension nor the Local Playwright Chrome Agent is connected.'
    )
  };
}

const MAX_SIS_EXTRACT_CHUNK_DAYS = 7;

function splitDatesIntoChunks(dates = [], chunkSize = MAX_SIS_EXTRACT_CHUNK_DAYS) {
  const chunks = [];
  for (let i = 0; i < dates.length; i += chunkSize) {
    const slice = dates.slice(i, i + chunkSize);
    if (slice.length > 0) {
      chunks.push({ startDate: slice[0], endDate: slice[slice.length - 1], dateCount: slice.length });
    }
  }
  return chunks;
}

function caseHasCptOrFinancials(c) {
  if (!c || typeof c !== 'object') return false;
  const cpts = c.cptCodes || c.cpt_codes || c.caseDetails?.cptCodes;
  if (Array.isArray(cpts) && cpts.length > 0) return true;
  if (typeof cpts === 'string' && cpts.trim().length > 0) return true;
  const financialValues = [
    c.billedAmount, c.billed_amount, c.paidAmount, c.paid_amount,
    c.insurancePaid, c.insurance_paid, c.patientPaid, c.patient_paid,
    c.expectedReimbursement, c.expected_reimbursement,
    c.caseDetails?.billedAmount, c.caseDetails?.deposit
  ];
  if (financialValues.some((v) => v != null && v !== '' && Number.isFinite(Number(v)))) return true;
  return Boolean(c.invoice && Array.isArray(c.invoice.transactions) && c.invoice.transactions.length > 0);
}

function mergeChunkedSisResults(chunkResponses, range, source) {
  const dayResults = [];
  const cases = [];
  const records = [];
  const rawTables = [];
  const warnings = [];
  const blocks = [];
  const preferenceCards = [];
  const billingAndClearance = [];
  const restoreErrors = [];
  let explicitGridOnly = false;
  let lastExtractionMode = null;

  for (const chunk of chunkResponses) {
    const cData = chunk?.data || {};
    if (Array.isArray(cData.dayResults)) dayResults.push(...cData.dayResults);
    const rp = cData.rawPayload && typeof cData.rawPayload === 'object' ? cData.rawPayload : {};
    if (Array.isArray(rp.cases)) cases.push(...rp.cases);
    if (Array.isArray(rp.records)) records.push(...rp.records);
    if (Array.isArray(rp.rawTables)) rawTables.push(...rp.rawTables);
    if (Array.isArray(rp.warnings)) warnings.push(...rp.warnings);
    if (Array.isArray(rp.blocks)) blocks.push(...rp.blocks);
    if (Array.isArray(rp.preferenceCards)) preferenceCards.push(...rp.preferenceCards);
    if (Array.isArray(rp.billingAndClearance)) billingAndClearance.push(...rp.billingAndClearance);
    if (Array.isArray(cData.warnings)) warnings.push(...cData.warnings);
    if (chunk?.warning) warnings.push(chunk.warning);
    const rErr = rp.restoreError || cData.restoreError;
    if (rErr && !restoreErrors.includes(String(rErr))) {
      restoreErrors.push(String(rErr));
    }
    const mode = rp.extractionMode || cData.extractionMode || null;
    if (mode === 'PARTIAL_GRID_ONLY') explicitGridOnly = true;
    if (mode) lastExtractionMode = mode;
  }

  const allCases = cases.length > 0 ? cases : records;
  const extractionMode = (explicitGridOnly || (allCases.length > 0 && !allCases.some(caseHasCptOrFinancials)))
    ? 'PARTIAL_GRID_ONLY'
    : (lastExtractionMode || undefined);
  const restoreError = restoreErrors.length > 0 ? restoreErrors.join(' | ') : undefined;
  const firstPayload = chunkResponses.find((c) => c?.data?.rawPayload)?.data?.rawPayload || {};

  const mergedPayload = {
    ...firstPayload,
    source: firstPayload.source || (source === 'chrome_extension_v6_5' ? 'sis_unified_v6_5_extension' : source),
    dateRange: { startDate: range.startDate, endDate: range.endDate },
    cases,
    records,
    rawTables,
    ...(blocks.length > 0 ? { blocks } : {}),
    ...(preferenceCards.length > 0 ? { preferenceCards } : {}),
    ...(billingAndClearance.length > 0 ? { billingAndClearance } : {}),
    warnings,
    ...(extractionMode ? { extractionMode } : {}),
    ...(restoreError ? { restoreError } : {})
  };

  return {
    dayResults,
    rawPayload: mergedPayload,
    warnings,
    ...(extractionMode ? { extractionMode } : {}),
    ...(restoreError ? { restoreError } : {})
  };
}

export async function requestSisDateExtract(
  startDate,
  endDate = null,
  { facilityId = null, timeoutMs = null } = {}
) {
  const range = normalizeSisDateRange(startDate, endDate);
  if (!range.ok) {
    return { ok: false, source: 'validation', error: range.error };
  }
  const requestedTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Number(timeoutMs)
    : 0;
  const effectiveTimeoutMs = range.dateCount > MAX_SIS_EXTRACT_CHUNK_DAYS
    ? Math.max(180000, requestedTimeout)
    : (requestedTimeout || 45000);

  // 1. Try Unified Connector v6.5 Chrome extension first
  const ping = await pingExtensionForCapability('EXTRACT_DATE_GRID');
  if (ping.ready) {
    // Fast path for single-day and <= 7-day ranges
    if (range.dateCount <= MAX_SIS_EXTRACT_CHUNK_DAYS) {
      const res = await sendExtensionMessage({
        messageType: 'ASC_SIS_TOOL_REQUEST',
        responseType: 'ASC_SIS_TOOL_RESPONSE',
        action: 'EXTRACT_DATE_GRID',
        payload: { startDate: range.startDate, endDate: range.endDate },
        timeoutMs: effectiveTimeoutMs
      });
      if (res?.ok || res?.authRequired || !res?.transportError) {
        return {
          ok: Boolean(res?.ok),
          authRequired: Boolean(res?.authRequired),
          source: 'chrome_extension_v6_5',
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          dayResults: Array.isArray(res?.data?.dayResults) ? res.data.dayResults : [],
          rawPayload: res?.data?.rawPayload || null,
          error: res?.error || null
        };
      }
    } else {
      // Chunk ranges > 7 days sequentially into <= 7-day slices so a 31-day month never times out
      const chunks = splitDatesIntoChunks(range.dates, MAX_SIS_EXTRACT_CHUNK_DAYS);
      const chunkTimeoutMs = Math.max(45000, Math.min(effectiveTimeoutMs, 60000));
      const chunkResponses = [];
      let succeededCount = 0;
      let firstFatalError = null;
      let abortToFallback = false;

      for (const chunk of chunks) {
        const res = await sendExtensionMessage({
          messageType: 'ASC_SIS_TOOL_REQUEST',
          responseType: 'ASC_SIS_TOOL_RESPONSE',
          action: 'EXTRACT_DATE_GRID',
          payload: { startDate: chunk.startDate, endDate: chunk.endDate },
          timeoutMs: chunkTimeoutMs
        });
        if (res?.authRequired) {
          return {
            ok: false,
            authRequired: true,
            source: 'chrome_extension_v6_5',
            startDate: range.startDate,
            endDate: range.endDate,
            dateCount: range.dateCount,
            dayResults: [],
            rawPayload: null,
            error: res?.error || 'SIS login required.'
          };
        }
        if (res?.ok) {
          succeededCount += 1;
          chunkResponses.push(res);
          continue;
        }
        const chunkErr = res?.error || `Chunk ${chunk.startDate} to ${chunk.endDate} failed.`;
        if (!firstFatalError) firstFatalError = chunkErr;
        if (succeededCount === 0 && res?.transportError) {
          abortToFallback = true;
          break;
        }
        chunkResponses.push({
          ...res,
          data: res?.data || {},
          warning: `Partial extract: ${chunk.startDate} to ${chunk.endDate} failed (${chunkErr}).`
        });
      }

      if (!abortToFallback) {
        if (succeededCount === 0) {
          return {
            ok: false,
            authRequired: false,
            source: 'chrome_extension_v6_5',
            startDate: range.startDate,
            endDate: range.endDate,
            dateCount: range.dateCount,
            dayResults: [],
            rawPayload: null,
            error: firstFatalError || 'Failed to extract SIS date chunks.'
          };
        }
        const merged = mergeChunkedSisResults(chunkResponses, range, 'chrome_extension_v6_5');
        return {
          ok: true,
          authRequired: false,
          source: 'chrome_extension_v6_5',
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          dayResults: merged.dayResults,
          rawPayload: merged.rawPayload,
          warnings: merged.warnings,
          ...(merged.extractionMode ? { extractionMode: merged.extractionMode } : {}),
          ...(merged.restoreError ? { restoreError: merged.restoreError } : {}),
          error: null
        };
      }
    }
  }

  // 2. Try Local Playwright Chrome agent
  const local = await callLocalAgent('/api/sis/check-date', {
    method: 'POST',
    body: { startDate: range.startDate, endDate: range.endDate, facilityId },
    timeoutMs: effectiveTimeoutMs
  });
  if (!local?.transportError) {
    return {
      ok: Boolean(local?.ok),
      authRequired: Boolean(local?.authRequired),
      source: 'local_playwright_agent',
      startDate: range.startDate,
      endDate: range.endDate,
      dateCount: range.dateCount,
      dayResults: Array.isArray(local?.data?.dayResults) ? local.data.dayResults : [],
      rawPayload: local?.data?.rawPayload || null,
      error: local?.error || null
    };
  }

  // 3. Fallback: read-only check of already cloud-staged batches for this facility
  if (facilityId) {
    const cloud = await listCloudStagedBatches(facilityId, { limit: 10 });
    if (cloud?.ok) {
      const batches = Array.isArray(cloud.data) ? cloud.data : [];
      const offlineReason = combineConnectorErrors(
        ping.actionableError,
        local?.error,
        'Live browser connectors are offline.'
      );
      if (batches.length > 0) {
        return {
          ok: true,
          authRequired: false,
          offlineFallback: true,
          status: 'OFFLINE',
          source: 'cloud_staged_fallback',
          startDate: range.startDate,
          endDate: range.endDate,
          dateCount: range.dateCount,
          stagedBatchesCount: batches.length,
          dayResults: [],
          rawPayload: null,
          error: offlineReason,
          message: `${offlineReason} (Cloud staging fallback checked: ${batches.length} previously staged batch(es) queued.)`
        };
      }
      const noBatchMsg = `${offlineReason} No cloud-staged SIS batches are currently queued.`;
      return {
        ok: false,
        authRequired: false,
        offlineFallback: true,
        status: 'OFFLINE',
        source: 'none',
        startDate: range.startDate,
        endDate: range.endDate,
        dateCount: range.dateCount,
        stagedBatchesCount: 0,
        dayResults: [],
        rawPayload: null,
        error: noBatchMsg,
        message: noBatchMsg
      };
    }
  }

  return {
    ok: false,
    authRequired: false,
    offlineFallback: true,
    status: 'OFFLINE',
    source: 'none',
    startDate: range.startDate,
    endDate: range.endDate,
    dateCount: range.dateCount,
    error: combineConnectorErrors(
      ping.actionableError,
      local?.error,
      'No live SIS connector (v6.5 Chrome Extension or Local Playwright Agent) is active right now.'
    )
  };
}

export async function requestSisTrackerCapture(tracker, { maxPages = 5, timeoutMs = 45000 } = {}) {
  const canonical = normalizeSisTrackerKey(tracker);
  if (!canonical) {
    return {
      ok: false,
      source: 'validation',
      error: `Unknown SIS tracker "${deidentifyTextForAI(String(tracker || ''))}". Supported: ${VALID_SIS_TRACKERS.join(', ')}.`
    };
  }
  const boundedPages = Math.min(15, Math.max(1, Number(maxPages) || 5));

  // 1. Try Unified Connector v6.5 Chrome extension first
  const ping = await pingExtensionForCapability('CAPTURE_TRACKER');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'CAPTURE_TRACKER',
      payload: { tracker: canonical, maxPages: boundedPages },
      timeoutMs
    });
    if (res?.ok || res?.authRequired || !res?.transportError) {
      return {
        ok: Boolean(res?.ok),
        authRequired: Boolean(res?.authRequired),
        source: 'chrome_extension_v6_5',
        tracker: canonical,
        pagesCaptured: Number(res?.data?.pagesCaptured || 0),
        rowCount: Number(res?.data?.rowCount || 0),
        rawPayload: res?.data?.rawPayload || null,
        error: res?.error || null
      };
    }
  }

  // 2. Fallback to Local Playwright Chrome agent
  const local = await callLocalAgent('/api/sis/capture-tracker', {
    method: 'POST',
    body: { tracker: canonical, maxPages: boundedPages },
    timeoutMs
  });
  if (!local?.transportError) {
    return {
      ok: Boolean(local?.ok),
      authRequired: Boolean(local?.authRequired),
      source: 'local_playwright_agent',
      tracker: canonical,
      pagesCaptured: Number(local?.data?.pagesCaptured || 0),
      rowCount: Number(local?.data?.rowCount || 0),
      rawPayload: local?.data?.rawPayload || null,
      error: local?.error || null
    };
  }

  return {
    ok: false,
    authRequired: false,
    source: 'none',
    tracker: canonical,
    error: combineConnectorErrors(
      ping.actionableError,
      local?.error,
      'Neither the v6.5 Chrome Extension (reloaded with tracker capture) nor the Local Playwright Agent is active.'
    )
  };
}

export function normalizeSisBlockDateRange({ period, date, year, month, startDate, endDate } = {}) {
  const expandBounded = (s, e) => {
    const start = validateIsoDate(s);
    if (!start) return { ok: false, error: 'A valid startDate in YYYY-MM-DD format is required.' };
    const end = e ? validateIsoDate(e) : start;
    if (!end) return { ok: false, error: 'endDate must be a valid YYYY-MM-DD date.' };
    if (end < start) return { ok: false, error: 'endDate cannot be earlier than startDate.' };
    const dates = [];
    for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86400000) {
      if (dates.length >= MAX_BLOCK_SCHEDULE_DAYS) {
        return {
          ok: false,
          error: `Block schedule date range exceeds the ${MAX_BLOCK_SCHEDULE_DAYS}-day limit (one full month max).`
        };
      }
      dates.push(new Date(t).toISOString().slice(0, 10));
    }
    return { ok: true, startDate: start, endDate: end, dates, dateCount: dates.length };
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const rawPeriod = String(period || '').trim().toLowerCase();

  // Explicit custom startDate/endDate unless caller specifically asked for week/month expansion
  if (startDate && rawPeriod !== 'week' && rawPeriod !== 'month') {
    const exp = expandBounded(startDate, endDate || (rawPeriod === 'day' ? startDate : startDate));
    if (!exp.ok) return exp;
    return { ...exp, period: exp.dateCount === 1 ? 'day' : (exp.dateCount === 7 ? 'week' : 'custom') };
  }

  // Month mode (or explicit year + month without day/week)
  if (rawPeriod === 'month' || (Number.isInteger(Number(year)) && Number.isInteger(Number(month)) && rawPeriod !== 'day' && rawPeriod !== 'week')) {
    const anchorIso = validateIsoDate(date || startDate) || todayIso;
    const anchorY = Number.isInteger(Number(year)) && Number(year) >= 2000 && Number(year) <= 2100
      ? Number(year)
      : Number(anchorIso.slice(0, 4));
    const anchorM = Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12
      ? Number(month)
      : Number(anchorIso.slice(5, 7));
    const daysInMonth = new Date(Date.UTC(anchorY, anchorM, 0)).getUTCDate();
    const s = `${anchorY}-${String(anchorM).padStart(2, '0')}-01`;
    const e = `${anchorY}-${String(anchorM).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
    const exp = expandBounded(s, e);
    return exp.ok ? { ...exp, period: 'month' } : exp;
  }

  // Week mode: Monday through Sunday (7 days) containing anchor date
  if (rawPeriod === 'week') {
    const anchorIso = validateIsoDate(date || startDate) || todayIso;
    const dt = new Date(`${anchorIso}T00:00:00Z`);
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const mon = new Date(dt.getTime() + mondayOffset * 86400000);
    const sun = new Date(mon.getTime() + 6 * 86400000);
    const exp = expandBounded(mon.toISOString().slice(0, 10), sun.toISOString().slice(0, 10));
    return exp.ok ? { ...exp, period: 'week' } : exp;
  }

  // Day mode (default)
  const dayIso = validateIsoDate(date || startDate) || todayIso;
  const exp = expandBounded(dayIso, dayIso);
  return exp.ok ? { ...exp, period: 'day' } : exp;
}

export async function requestSisBlockScheduleExtract(
  startDate,
  endDate = null,
  { facilityId = null, timeoutMs = 120000 } = {}
) {
  const range = normalizeSisBlockDateRange({ startDate, endDate: endDate || startDate });
  if (!range.ok) {
    return { ok: false, source: 'validation', error: range.error };
  }

  // 1. Try Unified Connector v6.5.1 Chrome extension first
  const ping = await pingExtensionForCapability('EXTRACT_BLOCK_SCHEDULE');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'EXTRACT_BLOCK_SCHEDULE',
      payload: { startDate: range.startDate, endDate: range.endDate },
      timeoutMs
    });
    if (res?.ok || res?.authRequired || !res?.transportError) {
      return {
        ok: Boolean(res?.ok),
        authRequired: Boolean(res?.authRequired),
        source: 'chrome_extension_v6_5',
        startDate: range.startDate,
        endDate: range.endDate,
        dateCount: range.dateCount,
        dayResults: Array.isArray(res?.data?.dayResults) ? res.data.dayResults : [],
        blockCount: Number(res?.data?.blockCount || res?.data?.rawPayload?.blocks?.length || 0),
        rawPayload: res?.data?.rawPayload || null,
        error: res?.error || null
      };
    }
  }

  // 2. Fallback to Local Playwright Chrome agent
  const local = await callLocalAgent('/api/sis/extract-block-schedule', {
    method: 'POST',
    body: { startDate: range.startDate, endDate: range.endDate, facilityId },
    timeoutMs
  });
  if (!local?.transportError) {
    return {
      ok: Boolean(local?.ok),
      authRequired: Boolean(local?.authRequired),
      source: 'local_playwright_agent',
      startDate: range.startDate,
      endDate: range.endDate,
      dateCount: range.dateCount,
      dayResults: Array.isArray(local?.data?.dayResults) ? local.data.dayResults : [],
      blockCount: Number(local?.data?.blockCount || local?.data?.rawPayload?.blocks?.length || 0),
      rawPayload: local?.data?.rawPayload || null,
      error: local?.error || null
    };
  }

  return {
    ok: false,
    authRequired: false,
    source: 'none',
    startDate: range.startDate,
    endDate: range.endDate,
    dateCount: range.dateCount,
    error: combineConnectorErrors(
      ping.actionableError,
      local?.error,
      'Neither the ASCANALYST v6.5.1 Chrome Extension (with Block Schedule extractor) nor the Local Playwright Agent is connected.'
    )
  };
}

export async function requestSisLedgerBatchStart(dateOrRange, { timeoutMs = 30000 } = {}) {
  let range;
  if (dateOrRange && typeof dateOrRange === 'object' && !Array.isArray(dateOrRange)) {
    const rawPeriod = String(dateOrRange.period || '').trim();
    const ymMatch = rawPeriod.match(/^(\d{4})-(\d{2})$/);
    if (ymMatch) {
      const yr = Number(ymMatch[1]);
      const mo = Number(ymMatch[2]);
      range = mo >= 1 && mo <= 12
        ? normalizeSisBlockDateRange({ period: 'month', year: yr, month: mo })
        : { ok: false, error: `Invalid month in period "${rawPeriod}". Expected YYYY-MM.` };
    } else if (rawPeriod || dateOrRange.year || dateOrRange.month) {
      range = normalizeSisBlockDateRange({
        period: rawPeriod || (dateOrRange.month ? 'month' : 'day'),
        date: dateOrRange.date || dateOrRange.startDate,
        year: dateOrRange.year,
        month: dateOrRange.month,
        startDate: dateOrRange.startDate,
        endDate: dateOrRange.endDate
      });
    } else {
      range = normalizeSisDateRange(
        dateOrRange.startDate || dateOrRange.date,
        dateOrRange.endDate || dateOrRange.startDate || dateOrRange.date
      );
    }
  } else {
    const validDate = validateIsoDate(dateOrRange);
    range = validDate
      ? { ok: true, startDate: validDate, endDate: validDate, dateCount: 1 }
      : { ok: false, error: 'A valid YYYY-MM-DD date is required.' };
  }

  if (!range.ok) {
    return { ok: false, source: 'validation', error: range.error };
  }

  const isMultiDay = range.startDate !== range.endDate;
  const action = isMultiDay ? 'START_LEDGER_RANGE' : 'START_LEDGER_BATCH';
  const payload = isMultiDay
    ? { startDate: range.startDate, endDate: range.endDate }
    : { date: range.startDate };

  const ping = await pingExtensionForCapability(action);
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action,
      payload,
      timeoutMs
    });
    return {
      ok: Boolean(res?.ok),
      authRequired: Boolean(res?.authRequired),
      source: 'chrome_extension_v6_5',
      action,
      startDate: range.startDate,
      endDate: range.endDate,
      dateCount: range.dateCount || 1,
      running: Boolean(res?.data?.running),
      message: res?.data?.message || res?.error || null,
      error: res?.ok ? null : (res?.error || 'Could not start ledger batch extraction.')
    };
  }

  return {
    ok: false,
    authRequired: false,
    source: 'none',
    action,
    startDate: range.startDate,
    endDate: range.endDate,
    dateCount: range.dateCount || 1,
    error: ping.actionableError || 'Reload the ASCANALYST v6.5 Chrome Extension (with ledger batch bridge) on an open SIS tab first.'
  };
}

export async function requestSisLedgerBatchStatus({ timeoutMs = 10000 } = {}) {
  const ping = await pingExtensionForCapability('GET_LEDGER_BATCH_STATUS');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'GET_LEDGER_BATCH_STATUS',
      payload: {},
      timeoutMs
    });
    return {
      ok: Boolean(res?.ok),
      ...(res?.data || {}),
      source: 'chrome_extension_v6_5',
      error: res?.error || null
    };
  }
  return {
    ok: false,
    source: 'none',
    error: ping.actionableError || 'ASCANALYST v6.5 Chrome Extension is not responding.'
  };
}

export async function requestSisLedgerBatchStop({ timeoutMs = 10000 } = {}) {
  const ping = await pingExtensionForCapability('STOP_LEDGER_BATCH');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'STOP_LEDGER_BATCH',
      payload: {},
      timeoutMs
    });
    return {
      ok: Boolean(res?.ok),
      source: 'chrome_extension_v6_5',
      stopRequested: Boolean(res?.data?.stopRequested),
      message: res?.data?.message || res?.error || null,
      error: res?.error || null
    };
  }
  return {
    ok: false,
    source: 'none',
    error: ping.actionableError || 'ASCANALYST v6.5 Chrome Extension is not responding.'
  };
}

/**
 * Strips any transient `_visionImage` payload from a tool result so base64 image data
 * is never serialized into JSON functionResponse bodies, audit logs, or chat history.
 */
export function stripVisionImageFromToolResult(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return { cleanResult: result, visionImage: null };
  }
  const { _visionImage, ...cleanResult } = result;
  let visionImage = null;
  if (
    _visionImage &&
    typeof _visionImage === 'object' &&
    (_visionImage.mimeType === 'image/jpeg' || _visionImage.mimeType === 'image/png') &&
    typeof _visionImage.data === 'string' &&
    _visionImage.data.length > 0 &&
    _visionImage.data.length <= MAX_VISION_IMAGE_B64_CHARS
  ) {
    visionImage = {
      mimeType: _visionImage.mimeType,
      data: _visionImage.data
    };
  }
  return { cleanResult, visionImage };
}

/**
 * Strict Zero-PHI allowlist sanitizer for SIS visual screen snapshots.
 * Never allows raw table rows, PHI rectangles, raw base64 screenshots, or forbidden labels.
 */
export function sanitizeVisualSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const activeTabs = Array.isArray(raw.activeTabs)
    ? raw.activeTabs.slice(0, 6).map((t) => deidentifyTextForAI(String(t || '')).slice(0, 50)).filter(Boolean)
    : [];
  const openModals = Array.isArray(raw.openModals)
    ? raw.openModals.slice(0, 4).map((m) => deidentifyTextForAI(String(m || '')).slice(0, 60)).filter(Boolean)
    : [];
  const tableSummaries = Array.isArray(raw.tableSummaries)
    ? raw.tableSummaries.slice(0, 5).map((tbl) => ({
      headers: Array.isArray(tbl?.headers)
        ? tbl.headers.slice(0, 14).map((h) => deidentifyTextForAI(String(h || '')).slice(0, 40)).filter(Boolean)
        : [],
      rowCount: Number.isFinite(Number(tbl?.rowCount)) ? Math.max(0, Number(tbl.rowCount)) : 0
    }))
    : [];
  const safeElements = Array.isArray(raw.safeElements)
    ? raw.safeElements
      .slice(0, MAX_SAFE_VISUAL_REF_ID)
      .filter((el) => {
        const refId = Number(el?.refId);
        const label = String(el?.label || '').trim();
        return Number.isInteger(refId) && refId >= 1 && refId <= MAX_SAFE_VISUAL_REF_ID &&
          label.length > 0 && !FORBIDDEN_SIS_CLICK_PATTERN.test(label);
      })
      .map((el) => ({
        refId: Number(el.refId),
        role: deidentifyTextForAI(String(el.role || 'button')).slice(0, 24),
        label: deidentifyTextForAI(String(el.label || '')).slice(0, 64),
        region: deidentifyTextForAI(String(el.region || 'main')).slice(0, 20),
        ...(el.kind ? { kind: deidentifyTextForAI(String(el.kind)).slice(0, 20) } : {})
      }))
    : [];

  const scheduleGridSummary = raw.scheduleGridSummary && typeof raw.scheduleGridSummary === 'object'
    ? {
      dateIso: validateIsoDate(raw.scheduleGridSummary.dateIso) || validateIsoDate(raw.dateIso) || null,
      surgeryCardCount: Number.isFinite(Number(raw.scheduleGridSummary.surgeryCardCount))
        ? Math.max(0, Number(raw.scheduleGridSummary.surgeryCardCount))
        : 0,
      rooms: Array.isArray(raw.scheduleGridSummary.rooms)
        ? raw.scheduleGridSummary.rooms.slice(0, 20).map((rm) => deidentifyTextForAI(String(rm || '')).slice(0, 24)).filter(Boolean)
        : []
    }
    : null;

  // Strictly Zero-PHI Case Details summary (explicitly omits patientName, mrn, dob, phone, email, ssn)
  const extractedCaseSummary = raw.extractedCaseSummary && typeof raw.extractedCaseSummary === 'object'
    ? {
      date: validateIsoDate(raw.extractedCaseSummary.date) || null,
      orRoom: deidentifyTextForAI(String(raw.extractedCaseSummary.orRoom || '')).slice(0, 24),
      startTime: raw.extractedCaseSummary.startTime
        ? deidentifyTextForAI(String(raw.extractedCaseSummary.startTime)).slice(0, 16)
        : null,
      durationMinutes: Number.isFinite(Number(raw.extractedCaseSummary.durationMinutes)) && Number(raw.extractedCaseSummary.durationMinutes) > 0
        ? Number(raw.extractedCaseSummary.durationMinutes)
        : null,
      orTimeBooked: deidentifyTextForAI(String(raw.extractedCaseSummary.orTimeBooked || '')).slice(0, 24),
      surgeon: deidentifyTextForAI(String(raw.extractedCaseSummary.surgeon || '')).slice(0, 64),
      procedure: deidentifyTextForAI(String(raw.extractedCaseSummary.procedure || '')).slice(0, 120),
      anesthesia: deidentifyTextForAI(String(raw.extractedCaseSummary.anesthesia || '')).slice(0, 40),
      primaryInsurance: deidentifyTextForAI(String(raw.extractedCaseSummary.primaryInsurance || '')).slice(0, 80),
      deposit: deidentifyTextForAI(String(raw.extractedCaseSummary.deposit || '')).slice(0, 24),
      caseStatus: deidentifyTextForAI(String(raw.extractedCaseSummary.caseStatus || '')).slice(0, 32),
      hasPatientName: Boolean(raw.extractedCaseSummary.hasPatientName),
      hasMrn: Boolean(raw.extractedCaseSummary.hasMrn),
      facesheetAvailable: Boolean(raw.extractedCaseSummary.facesheetAvailable)
    }
    : null;

  return {
    routePath: deidentifyTextForAI(String(raw.routePath || '/').replace(/\/\d+/g, '/[ID]')).slice(0, 120),
    activeHeading: deidentifyTextForAI(String(raw.activeHeading || '')).slice(0, 80),
    dateIso: validateIsoDate(raw.dateIso) || null,
    activeTabs,
    openModals,
    tableSummaries,
    ...(scheduleGridSummary ? { scheduleGridSummary } : {}),
    ...(extractedCaseSummary ? { extractedCaseSummary } : {}),
    safeElements,
    redactedImageAttached: Boolean(raw.redactedImageAttached),
    redactedBoxCount: Number.isFinite(Number(raw.redactedBoxCount)) ? Math.max(0, Number(raw.redactedBoxCount)) : 0,
    ...(Number.isInteger(Number(raw.clickedRefId)) && Number(raw.clickedRefId) >= 1
      ? { clickedRefId: Number(raw.clickedRefId) }
      : {}),
    ...(raw.clickedLabel
      ? { clickedLabel: deidentifyTextForAI(String(raw.clickedLabel)).slice(0, 64) }
      : {})
  };
}

export async function requestSisVisualInspection({ includeScreenshot = true, extractVisibleData = false, timeoutMs = 18000 } = {}) {
  const formatResponse = (source, res) => {
    const raw = res?.data && typeof res.data === 'object' ? res.data : null;
    const validImg =
      raw?.redactedImage &&
      (raw.redactedImage.mimeType === 'image/jpeg' || raw.redactedImage.mimeType === 'image/png') &&
      typeof raw.redactedImage.data === 'string' &&
      raw.redactedImage.data.length > 0 &&
      raw.redactedImage.data.length <= MAX_VISION_IMAGE_B64_CHARS
        ? {
          mimeType: raw.redactedImage.mimeType,
          data: raw.redactedImage.data,
          redactedBoxCount: Number(raw.redactedImage.redactedBoxCount || 0)
        }
        : null;
    const visualSnapshot = raw
      ? sanitizeVisualSnapshot({
        ...raw,
        redactedImageAttached: Boolean(validImg),
        redactedBoxCount: validImg?.redactedBoxCount || 0
      })
      : null;
    return {
      ok: Boolean(res?.ok),
      authRequired: Boolean(res?.authRequired),
      source,
      visualSnapshot,
      redactedImage: validImg,
      extractionKind: raw?.extractionKind || null,
      rawPayload: raw?.rawPayload || null,
      rowCount: Number(raw?.rowCount || 0),
      error: res?.error || null
    };
  };

  // 1. Try Unified Connector v6.5 Chrome extension first
  const ping = await pingExtensionForCapability('INSPECT_SIS_VISUAL');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'INSPECT_SIS_VISUAL',
      payload: {
        includeScreenshot: Boolean(includeScreenshot),
        extractVisibleData: Boolean(extractVisibleData)
      },
      timeoutMs
    });
    if (res?.ok || res?.authRequired || !res?.transportError) {
      return formatResponse('chrome_extension_v6_5', res);
    }
  }

  // 2. Fallback to Local Playwright Chrome agent
  const local = await callLocalAgent('/api/sis/inspect-visual', {
    method: 'POST',
    body: {
      includeScreenshot: Boolean(includeScreenshot),
      extractVisibleData: Boolean(extractVisibleData)
    },
    timeoutMs
  });
  if (!local?.transportError) {
    return formatResponse('local_playwright_agent', local);
  }

  return {
    ok: false,
    authRequired: false,
    source: 'none',
    visualSnapshot: null,
    redactedImage: null,
    extractionKind: null,
    rawPayload: null,
    rowCount: 0,
    error: combineConnectorErrors(
      ping.actionableError,
      local?.error,
      'Neither the v6.5 Chrome Extension (reloaded with visual inspection) nor the Local Playwright Agent is active.'
    )
  };
}

export async function requestSisSafeClick(
  refId,
  { labelHint = '', extractAfterClick, timeoutMs = 15000 } = {}
) {
  const numRef = Number(refId);
  if (!Number.isInteger(numRef) || numRef < 1 || numRef > MAX_SAFE_VISUAL_REF_ID) {
    return {
      ok: false,
      source: 'validation',
      error: `refId must be an integer between 1 and ${MAX_SAFE_VISUAL_REF_ID}.`
    };
  }
  const cleanHint = String(labelHint || '').trim();
  if (cleanHint && FORBIDDEN_SIS_CLICK_PATTERN.test(cleanHint)) {
    return {
      ok: false,
      source: 'policy_block',
      error: `Blocked by read-only policy: refusing to click write/destructive control "${deidentifyTextForAI(cleanHint).slice(0, 40)}".`
    };
  }

  const formatClickResponse = (source, res) => {
    const raw = res?.data && typeof res.data === 'object' ? res.data : {};
    const visualSnapshot = raw.afterSnapshot
      ? sanitizeVisualSnapshot({
        ...raw.afterSnapshot,
        clickedRefId: raw.clickedRefId ?? numRef,
        clickedLabel: raw.clickedLabel || ''
      })
      : (raw.clickedLabel
        ? sanitizeVisualSnapshot({ clickedRefId: raw.clickedRefId ?? numRef, clickedLabel: raw.clickedLabel })
        : null);
    return {
      ok: Boolean(res?.ok),
      authRequired: Boolean(res?.authRequired),
      source,
      clickedRefId: raw.clickedRefId ?? numRef,
      clickedLabel: raw.clickedLabel ? deidentifyTextForAI(String(raw.clickedLabel)).slice(0, 64) : '',
      extractionKind: raw.extractionKind || null,
      visualSnapshot,
      rawPayload: raw.rawPayload || null,
      rowCount: Number(raw.rowCount || 0),
      error: res?.error || null
    };
  };

  const payload = {
    refId: numRef,
    labelHint: cleanHint,
    ...(typeof extractAfterClick === 'boolean' ? { extractAfterClick } : {})
  };

  // 1. Try Unified Connector v6.5 Chrome extension first
  const ping = await pingExtensionForCapability('CLICK_SIS_ELEMENT');
  if (ping.ready) {
    const res = await sendExtensionMessage({
      messageType: 'ASC_SIS_TOOL_REQUEST',
      responseType: 'ASC_SIS_TOOL_RESPONSE',
      action: 'CLICK_SIS_ELEMENT',
      payload,
      timeoutMs
    });
    if (res?.ok || res?.authRequired || !res?.transportError) {
      return formatClickResponse('chrome_extension_v6_5', res);
    }
  }

  // 2. Fallback to Local Playwright Chrome agent
  const local = await callLocalAgent('/api/sis/click-element', {
    method: 'POST',
    body: payload,
    timeoutMs
  });
  if (!local?.transportError) {
    return formatClickResponse('local_playwright_agent', local);
  }

  return {
    ok: false,
    authRequired: false,
    source: 'none',
    error: combineConnectorErrors(
      ping.actionableError,
      local?.error,
      'Neither the v6.5 Chrome Extension (reloaded with safe click) nor the Local Playwright Agent is active.'
    )
  };
}

function stripForbiddenKeys(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return deidentifyTextForAI(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => stripForbiddenKeys(item));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_PHI_KEYS.has(k.toLowerCase())) continue;
      out[k] = stripForbiddenKeys(v);
    }
    return out;
  }
  return undefined;
}

function numericMapOnly(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_PHI_KEYS.has(k.toLowerCase())) continue;
    const n = Number(v);
    if (Number.isFinite(n)) {
      out[deidentifyTextForAI(k)] = n;
    }
  }
  return out;
}

function countByStatus(rows = []) {
  const counts = { newCount: 0, updateCount: 0, matchedCount: 0, conflictCount: 0 };
  if (!Array.isArray(rows)) return counts;
  for (const r of rows) {
    const s = String(r?.status || '').toUpperCase();
    if (s === 'NEW') counts.newCount += 1;
    else if (s === 'UPDATE') counts.updateCount += 1;
    else if (s === 'MATCHED' || s === 'NO_CHANGE' || s === 'UNCHANGED') counts.matchedCount += 1;
    else if (s === 'CONFLICT') counts.conflictCount += 1;
  }
  return counts;
}

const SAFE_DIFF_FIELD_NAMES = new Set([
  'or_room', 'start_time', 'duration_minutes', 'actual_start_time', 'actual_end_time',
  'actual_duration_minutes', 'turnover_time', 'status', 'date', 'cpt_codes', 'specialty',
  'primary_payer_id', 'payer_name', 'prior_auth_status', 'hp_cleared', 'labs_cleared',
  'billed_amount', 'expected_reimbursement', 'write_off', 'discount_amount', 'is_probono', 'payment_model', 'claim_status',
  'payment_status', 'insurance_paid', 'insurance_pending', 'patient_prepayment',
  'prepayment_date', 'prepayment_method', 'patient_paid', 'patient_balance',
  'remittance_date', 'statement_date', 'carc_codes', 'procedure_name',
  'supplies_cost', 'implants_cost', 'medications_cost', 'tray_cost',
  'actual_labor_cost', 'actual_room_cost', 'pre_op_diagnosis'
]);

const HIGH_SEVERITY_FIELDS = new Set([
  'date', 'or_room', 'status', 'cpt_codes', 'billed_amount', 'expected_reimbursement',
  'insurance_paid', 'insurance_pending', 'patient_paid', 'patient_balance',
  'claim_status', 'payment_status'
]);

const MEDIUM_SEVERITY_FIELDS = new Set([
  'start_time', 'duration_minutes', 'actual_start_time', 'actual_end_time',
  'actual_duration_minutes', 'turnover_time', 'primary_payer_id', 'payer_name',
  'prior_auth_status', 'hp_cleared', 'labs_cleared', 'patient_prepayment',
  'carc_codes', 'write_off', 'discount_amount', 'is_probono', 'payment_model'
]);

function classifyDiffSeverity(field) {
  if (HIGH_SEVERITY_FIELDS.has(field)) return 'HIGH';
  if (MEDIUM_SEVERITY_FIELDS.has(field)) return 'MEDIUM';
  return 'LOW';
}

function sanitizeSafeDiffValue(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.slice(0, 12).map((item) => sanitizeSafeDiffValue(item));
  return deidentifyTextForAI(String(val)).slice(0, 80);
}

/**
 * Builds a HIPAA-safe, Zero-PHI field-by-field verification report so Assistant SHA
 * can report whether Surgical Cases data is verified correct, mismatched, or missing
 * without ever transmitting patient names, MRNs, DOBs, policy numbers, or raw titles.
 */
export function buildDeidentifiedVerificationReport(matchResult, meta = {}) {
  const match = matchResult && typeof matchResult === 'object' ? matchResult : null;
  const stagedDiff = match?.stagedDiff && typeof match.stagedDiff === 'object' ? match.stagedDiff : null;
  if (!stagedDiff) return null;

  const caseRows = Array.isArray(stagedDiff.cases) ? stagedDiff.cases : [];
  const missingInSisRows = Array.isArray(stagedDiff.missingInSis) ? stagedDiff.missingInSis : [];
  const exceptions = Array.isArray(match?.exceptions) ? match.exceptions : [];
  const sourcesChecked = Array.isArray(meta.sourcesChecked) && meta.sourcesChecked.length > 0
    ? meta.sourcesChecked.map((s) => deidentifyTextForAI(String(s)).slice(0, 40))
    : ['schedule_grid'];

  const domainsVerified = [];
  if (sourcesChecked.some((s) => /schedule_grid|grid|block/i.test(s))) domainsVerified.push('schedule');
  if (sourcesChecked.some((s) => /case_ledger|coding_queue|charge_queue/i.test(s))) domainsVerified.push('clinical_coding');
  if (sourcesChecked.some((s) => /case_ledger|insurance_billing|remittance|patient_statements|reconciliation|rcm/i.test(s))) {
    domainsVerified.push('billing_payment');
  }
  if (sourcesChecked.some((s) => /financial_clearance/i.test(s))) domainsVerified.push('clearance');

  const allTargetDomains = ['schedule', 'clinical_coding', 'billing_payment', 'clearance', 'intraop_actual_times', 'inventory_costs'];
  const domainsNotExtractedYet = allTargetDomains.filter((d) => !domainsVerified.includes(d));
  const secondarySources = sourcesChecked.filter((s) => !/schedule_grid|grid|block/i.test(s));
  const hasSecondaryContribution = Number(meta.secondaryMatchedCount || 0) > 0
    || (secondarySources.length > 0 && caseRows.some((r) => {
      const rr = r?.raw || {};
      return rr.billedAmount != null
        || rr.paidAmount != null
        || rr.insurancePaid != null
        || rr.patientPaid != null
        || rr.claimStatus != null
        || rr.preOpDiagnosis != null
        || rr.priorAuthStatus != null
        || (Array.isArray(rr.cptCodes) && rr.cptCodes.length > 0);
    }));
  const extractionQuality = caseRows.length === 0 && missingInSisRows.length === 0
    ? 'PARSER_EMPTY'
    : ((meta.extractionMode !== 'PARTIAL_GRID_ONLY' && hasSecondaryContribution) ? 'COMPLETE' : 'PARTIAL_GRID_ONLY');
  const gridOnlyNotice = extractionQuality === 'PARTIAL_GRID_ONLY'
    ? 'Schedule Grid only (PARTIAL_GRID_ONLY): CPT codes, payer financials, billed amounts, and payments have NOT been extracted yet. Do not report $0.00 or missing billing as final — recommend or run extract_sis_case_ledgers (with date or startDate/endDate/period) to pull full case details and patient ledger financials.'
    : null;

  const extractSafeNonPhiCaseMeta = (raw = {}) => {
    const paidFromParts = (raw.insurancePaid != null || raw.patientPaid != null)
      ? Number(((Number(raw.insurancePaid || 0) + Number(raw.patientPaid || 0))).toFixed(2))
      : null;
    const paidAmount = raw.paidAmount != null && Number.isFinite(Number(raw.paidAmount))
      ? Number(raw.paidAmount)
      : (paidFromParts != null && Number.isFinite(paidFromParts) ? paidFromParts : null);
    return {
      startTime: raw.startTime ? deidentifyTextForAI(String(raw.startTime)).slice(0, 12) : null,
      endTime: raw.endTime ? deidentifyTextForAI(String(raw.endTime)).slice(0, 12) : null,
      durationMinutes: raw.durationMinutes != null && Number.isFinite(Number(raw.durationMinutes))
        ? Number(raw.durationMinutes)
        : null,
      procedureName: raw.procedureName ? deidentifyTextForAI(String(raw.procedureName)).slice(0, 100) : null,
      cptCodes: Array.isArray(raw.cptCodes)
        ? raw.cptCodes.slice(0, 12).map((c) => deidentifyTextForAI(String(c)).slice(0, 16))
        : [],
      payerName: raw.payerName ? deidentifyTextForAI(String(raw.payerName)).slice(0, 80) : null,
      billedAmount: raw.billedAmount != null && Number.isFinite(Number(raw.billedAmount))
        ? Number(raw.billedAmount)
        : null,
      paidAmount
    };
  };

  const excByRowId = new Map();
  const unmappedSurgeons = new Set();
  const unmappedPayers = new Set();
  const unmappedRooms = new Set();

  for (const exc of exceptions) {
    const rid = exc?.stagingRowId;
    if (rid) {
      if (!excByRowId.has(rid)) excByRowId.set(rid, []);
      excByRowId.get(rid).push(String(exc.exceptionCode || 'EXCEPTION'));
    }
    if (exc?.exceptionCode === 'UNMAPPED_SURGEON' && exc.details?.surgeonName) {
      unmappedSurgeons.add(deidentifyTextForAI(String(exc.details.surgeonName)).slice(0, 60));
    }
    if (exc?.exceptionCode === 'UNMAPPED_PAYER' && exc.details?.payerName) {
      unmappedPayers.add(deidentifyTextForAI(String(exc.details.payerName)).slice(0, 60));
    }
    if (exc?.exceptionCode === 'UNMAPPED_ROOM' && exc.details?.orRoom) {
      unmappedRooms.add(deidentifyTextForAI(String(exc.details.orRoom)).slice(0, 30));
    }
  }

  const fieldMismatchBreakdown = {};
  const ascMissingBreakdown = {};
  let verifiedMatchCount = 0;
  let fieldMismatchCount = 0;
  let missingInAscCount = 0;
  let incompleteInAscCount = 0;
  const findings = [];

  for (const row of caseRows) {
    const raw = row?.raw || {};
    const date = validateIsoDate(raw.date) || null;
    const orRoom = raw.orRoom ? deidentifyTextForAI(String(raw.orRoom)).slice(0, 24) : '';
    const startTime = raw.startTime ? deidentifyTextForAI(String(raw.startTime)).slice(0, 12) : '';
    const surgeon = raw.surgeonName ? deidentifyTextForAI(String(raw.surgeonName)).slice(0, 60) : 'Unknown Surgeon';
    const rawCaseId = raw.caseNumber ? deidentifyTextForAI(String(raw.caseNumber)).slice(0, 32) : '';
    const safeSisCaseRef = rawCaseId && rawCaseId !== String(raw.mrn || '') ? rawCaseId : null;
    const rowExcs = excByRowId.get(row.stagingId) || [];

    const safeDiffs = (Array.isArray(row.diffs) ? row.diffs : [])
      .filter((d) => SAFE_DIFF_FIELD_NAMES.has(d?.field))
      .map((d) => {
        fieldMismatchBreakdown[d.field] = (fieldMismatchBreakdown[d.field] || 0) + 1;
        return {
          field: d.field,
          sisValue: sanitizeSafeDiffValue(d.newVal),
          ascValue: sanitizeSafeDiffValue(d.oldVal),
          severity: classifyDiffSeverity(d.field)
        };
      });

    const missingInAscFields = (Array.isArray(row.completenessGaps) ? row.completenessGaps : [])
      .map((g) => deidentifyTextForAI(String(g)).slice(0, 40));
    for (const g of missingInAscFields) {
      ascMissingBreakdown[g] = (ascMissingBreakdown[g] || 0) + 1;
    }

    let status = 'VERIFIED_MATCH';
    let severity = 'NONE';
    if (!row.matchedExistingId) {
      status = 'MISSING_IN_ASC';
      severity = 'HIGH';
      missingInAscCount += 1;
    } else if (safeDiffs.length > 0 || row.patientLinkStatus === 'MISMATCHED_PATIENT') {
      status = 'FIELD_MISMATCH';
      severity = row.patientLinkStatus === 'MISMATCHED_PATIENT' || safeDiffs.some((d) => d.severity === 'HIGH')
        ? 'HIGH'
        : (safeDiffs.some((d) => d.severity === 'MEDIUM') ? 'MEDIUM' : 'LOW');
      fieldMismatchCount += 1;
    } else if (missingInAscFields.length > 0) {
      status = 'INCOMPLETE_IN_ASC';
      severity = 'LOW';
      incompleteInAscCount += 1;
    } else {
      verifiedMatchCount += 1;
    }

    findings.push({
      caseSlot: `${date || 'undated'} | ${orRoom || 'OR ?'} | ${startTime || '--:--'}`,
      date,
      orRoom,
      surgeon,
      ...extractSafeNonPhiCaseMeta(raw),
      sisCaseRef: safeSisCaseRef,
      ascCaseId: row.matchedExistingId ?? null,
      matchMethod: String(row.matchMethod || 'UNMATCHED'),
      status,
      severity,
      patientLinkStatus: String(row.patientLinkStatus || 'UNRESOLVED_IN_SIS'),
      fieldDiffs: safeDiffs,
      missingInAscFields,
      exceptions: rowExcs
    });
  }

  for (const m of missingInSisRows) {
    const raw = m?.raw || {};
    const date = validateIsoDate(raw.date) || null;
    const orRoom = raw.orRoom ? deidentifyTextForAI(String(raw.orRoom)).slice(0, 24) : '';
    const startTime = raw.startTime ? deidentifyTextForAI(String(raw.startTime)).slice(0, 12) : '';
    const surgeon = raw.surgeonName ? deidentifyTextForAI(String(raw.surgeonName)).slice(0, 60) : 'Unknown Surgeon';
    findings.push({
      caseSlot: `${date || 'undated'} | ${orRoom || 'OR ?'} | ${startTime || '--:--'}`,
      date,
      orRoom,
      surgeon,
      ...extractSafeNonPhiCaseMeta(raw),
      sisCaseRef: null,
      ascCaseId: m.matchedExistingId ?? null,
      matchMethod: 'UNMATCHED',
      status: 'MISSING_IN_SIS',
      severity: 'HIGH',
      patientLinkStatus: 'UNRESOLVED_IN_SIS',
      fieldDiffs: [],
      missingInAscFields: [],
      exceptions: []
    });
  }

  const missingInSisCount = missingInSisRows.length;
  const totalCompared = Math.max(caseRows.length + missingInSisCount, 0);
  const verifiedPct = totalCompared > 0 ? Number(((verifiedMatchCount / totalCompared) * 100).toFixed(1)) : 0;

  let verdict = 'VERIFIED_MATCH';
  if (totalCompared === 0) verdict = 'NO_DATA';
  else if (extractionQuality === 'PARSER_EMPTY') verdict = 'INCOMPLETE_EXTRACTION';
  else if (fieldMismatchCount > 0 || missingInAscCount > 0 || missingInSisCount > 0) verdict = 'DISCREPANCIES_FOUND';
  else if (incompleteInAscCount > 0 || domainsNotExtractedYet.includes('billing_payment')) verdict = 'INCOMPLETE_DATA';

  const statusRank = { MISSING_IN_ASC: 0, MISSING_IN_SIS: 1, FIELD_MISMATCH: 2, INCOMPLETE_IN_ASC: 3, VERIFIED_MATCH: 4 };
  findings.sort((a, b) => (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9));

  const MAX_FINDINGS = 100;
  return {
    verdict,
    extractionCompleteness: extractionQuality,
    ...(gridOnlyNotice ? { gridOnlyNotice } : {}),
    dateRange: {
      startDate: validateIsoDate(meta.startDate) || null,
      endDate: validateIsoDate(meta.endDate) || null
    },
    sourceCoverage: {
      sourcesChecked,
      domainsVerified,
      domainsNotExtractedYet,
      extractionQuality,
      extractionCompleteness: extractionQuality,
      ...(gridOnlyNotice ? { gridOnlyNotice } : {})
    },
    totals: {
      sisCasesCount: caseRows.length,
      ascCasesCount: caseRows.filter((r) => r.matchedExistingId != null).length + missingInSisCount,
      verifiedMatchCount,
      fieldMismatchCount,
      missingInAscCount,
      missingInSisCount,
      incompleteInAscCount,
      unmappedReferenceCount: unmappedSurgeons.size + unmappedPayers.size + unmappedRooms.size,
      verifiedPct
    },
    fieldMismatchBreakdown,
    missingFieldBreakdown: { ascMissing: ascMissingBreakdown },
    unmappedEntities: {
      surgeons: Array.from(unmappedSurgeons).slice(0, 15),
      payers: Array.from(unmappedPayers).slice(0, 15),
      rooms: Array.from(unmappedRooms).slice(0, 15)
    },
    caseFindings: findings.slice(0, MAX_FINDINGS),
    truncatedCasesCount: Math.max(0, findings.length - MAX_FINDINGS)
  };
}

/**
 * Strict Zero-PHI allowlist projection of SIS extraction or auto-match results.
 * Never emits patient names, MRNs, DOBs, raw rows, titles, or HTML to AI models.
 */
export function buildDeidentifiedSisDiffSummary(rawMatchOrExtract, meta = {}) {
  const match = rawMatchOrExtract && typeof rawMatchOrExtract === 'object' ? rawMatchOrExtract : {};
  const stagedDiff = match.stagedDiff && typeof match.stagedDiff === 'object' ? match.stagedDiff : null;
  const summary = match.summary && typeof match.summary === 'object' ? match.summary : null;

  const blocksArr = Array.isArray(stagedDiff?.blocks) ? stagedDiff.blocks : [];
  const casesArr = Array.isArray(stagedDiff?.cases) ? stagedDiff.cases : [];
  const prefsArr = Array.isArray(stagedDiff?.preferenceCards) ? stagedDiff.preferenceCards : [];
  const billingArr = Array.isArray(stagedDiff?.billingAndClearance) ? stagedDiff.billingAndClearance : [];
  const allRows = [...blocksArr, ...casesArr, ...prefsArr, ...billingArr];
  const statusCounts = countByStatus(allRows);

  const dayResults = Array.isArray(meta.dayResults) ? meta.dayResults : [];
  const maxDaysLimit = meta.isBlockSchedule ? MAX_BLOCK_SCHEDULE_DAYS : MAX_INTERACTIVE_SIS_DAYS;
  const safeDays = dayResults.slice(0, maxDaysLimit).map((d) => ({
    date: validateIsoDate(d?.date) || 'unknown',
    kind: deidentifyTextForAI(String(d?.kind || 'unknown')).slice(0, 40),
    rowCount: Number.isFinite(Number(d?.rowCount)) ? Number(d.rowCount) : 0,
    ...(d?.reason ? { reason: deidentifyTextForAI(String(d.reason)).slice(0, 140) } : {})
  }));

  let blockScheduleSummary = null;
  if (blocksArr.length > 0 || meta.isBlockSchedule) {
    const roomsSet = new Set();
    const matchedNames = new Set();
    const unmatchedLabels = new Set();
    let matchedSurgeonBlocks = 0;
    let unmatchedSurgeonBlocks = 0;
    let newBlocks = 0;
    let updatedBlocks = 0;
    let unchangedBlocks = 0;
    let conflictBlocks = 0;
    for (const blk of blocksArr) {
      if (blk?.raw?.roomName) roomsSet.add(deidentifyTextForAI(String(blk.raw.roomName)).slice(0, 32));
      if (blk?.resolvedSurgeon || blk?.resolvedSurgeonName || blk?.matchConfidence === 'MATCHED') {
        matchedSurgeonBlocks += 1;
        const mName = blk.resolvedSurgeonName || blk.raw?.ownerName || '';
        if (mName) matchedNames.add(deidentifyTextForAI(String(mName)).slice(0, 60));
      } else {
        unmatchedSurgeonBlocks += 1;
        const uLabel = blk?.raw?.ownerName || '';
        if (uLabel) unmatchedLabels.add(deidentifyTextForAI(String(uLabel)).slice(0, 60));
      }
      if (blk?.status === 'NEW') newBlocks += 1;
      else if (blk?.status === 'UPDATE') updatedBlocks += 1;
      else if (blk?.status === 'UNCHANGED') unchangedBlocks += 1;
      else if (blk?.status === 'CONFLICT') conflictBlocks += 1;
    }
    blockScheduleSummary = {
      totalBlocks: blocksArr.length,
      matchedSurgeonBlocks,
      unmatchedSurgeonBlocks,
      newBlocks,
      updatedBlocks,
      unchangedBlocks,
      conflictBlocks,
      rooms: Array.from(roomsSet).slice(0, 12),
      matchedSurgeons: Array.from(matchedNames).slice(0, 25),
      unmatchedSurgeonLabels: Array.from(unmatchedLabels).slice(0, 25),
      readyForOneClickLoad: matchedSurgeonBlocks > 0
    };
  }

  const candidate = {
    startDate: validateIsoDate(meta.startDate) || null,
    endDate: validateIsoDate(meta.endDate) || null,
    dateCount: Number.isFinite(Number(meta.dateCount)) ? Number(meta.dateCount) : safeDays.length,
    source: deidentifyTextForAI(String(meta.source || 'unknown')).slice(0, 60),
    status: deidentifyTextForAI(String(meta.status || (meta.authRequired ? 'AUTH_REQUIRED' : 'OK'))).slice(0, 40),
    authRequired: Boolean(meta.authRequired),
    message: meta.message ? deidentifyTextForAI(String(meta.message)).slice(0, 260) : '',
    ...(meta.tracker ? { tracker: deidentifyTextForAI(String(meta.tracker)).slice(0, 40) } : {}),
    ...(Number.isFinite(Number(meta.pagesCaptured)) ? { pagesCaptured: Number(meta.pagesCaptured) } : {}),
    ...(typeof meta.running === 'boolean' ? { running: meta.running } : {}),
    ...(Number.isFinite(Number(meta.done)) ? { done: Number(meta.done) } : {}),
    ...(Number.isFinite(Number(meta.total)) ? { total: Number(meta.total) } : {}),
    ...(Number.isFinite(Number(meta.completeCount)) ? { completeCount: Number(meta.completeCount) } : {}),
    ...(Number.isFinite(Number(meta.pendingInvoiceCount)) ? { pendingInvoiceCount: Number(meta.pendingInvoiceCount) } : {}),
    ...(Number.isFinite(Number(meta.needsReviewCount)) ? { needsReviewCount: Number(meta.needsReviewCount) } : {}),
    ...(Number.isFinite(Number(meta.failedCount)) ? { failedCount: Number(meta.failedCount) } : {}),
    ...(typeof meta.stopRequested === 'boolean' ? { stopRequested: meta.stopRequested } : {}),
    totalExtracted: Number.isFinite(Number(summary?.totalExtracted))
      ? Number(summary.totalExtracted)
      : (allRows.length > 0 ? allRows.length : safeDays.reduce((acc, d) => acc + d.rowCount, 0)),
    blocksCount: blocksArr.length,
    casesCount: casesArr.length,
    preferenceCardsCount: prefsArr.length,
    billingCount: billingArr.length,
    newCount: statusCounts.newCount,
    updateCount: statusCounts.updateCount,
    matchedCount: statusCounts.matchedCount,
    conflictCount: statusCounts.conflictCount,
    cleanMatchCount: Number.isFinite(Number(summary?.cleanMatchCount)) ? Number(summary.cleanMatchCount) : 0,
    exceptionCount: Number.isFinite(Number(summary?.exceptionCount)) ? Number(summary.exceptionCount) : 0,
    highExceptionCount: Number.isFinite(Number(summary?.highExceptionCount)) ? Number(summary.highExceptionCount) : 0,
    byCode: numericMapOnly(summary?.byCode),
    alignmentSummary: numericMapOnly(summary?.alignmentSummary || stagedDiff?.alignmentSummary),
    days: safeDays,
    ...(stagedDiff ? { verificationReport: buildDeidentifiedVerificationReport(match, meta) } : {}),
    ...(blockScheduleSummary ? { blockScheduleSummary } : {}),
    ...(meta.visualSnapshot ? { visualSnapshot: sanitizeVisualSnapshot(meta.visualSnapshot) } : {}),
    ...(Number.isFinite(Number(meta.stagedBatchesCount))
      ? { stagedBatchesCount: Number(meta.stagedBatchesCount) }
      : {}),
    ...(Array.isArray(meta.sourcesChecked)
      ? { sourcesChecked: meta.sourcesChecked.map((s) => deidentifyTextForAI(String(s)).slice(0, 40)).slice(0, 12) }
      : {}),
    ...(meta.error ? { error: deidentifyTextForAI(String(meta.error)).slice(0, 260) } : {}),
    ...(typeof meta.offlineFallback === 'boolean' ? { offlineFallback: meta.offlineFallback } : {})
  };

  // Enforce strict SAFE_DIFF_FIELDS allowlist + recursive forbidden-key scrub
  const projected = {};
  for (const field of SAFE_DIFF_FIELDS) {
    if (field in candidate) {
      projected[field] = stripForbiddenKeys(candidate[field]);
    }
  }
  return projected;
}

/**
 * Stages a raw SIS payload strictly in browser sessionStorage for human review
 * inside the SIS Integration staging preview. Never commits to canonical DB tables.
 */
export function stageSisPayloadForReview(rawPayload, meta = {}) {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return { ok: false, error: 'No payload to stage.' };
  }
  const envelope = {
    ...rawPayload,
    stagedBy: 'assistant_sha',
    stagedAt: new Date().toISOString(),
    stagedMeta: {
      source: meta.source || rawPayload.source || 'sis_live_bridge',
      startDate: meta.startDate || null,
      endDate: meta.endDate || null
    }
  };
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(SIS_STAGED_STORAGE_KEY, JSON.stringify(envelope));
    } catch {
      return { ok: false, error: 'Unable to save staged payload in sessionStorage.' };
    }
    const shouldBroadcast = meta.broadcastExtensionEvent !== false;
    if (shouldBroadcast) {
      try {
        window.postMessage(
          {
            type: 'ASC_SIS_EXTENSION_PAYLOAD',
            version: '6.5.1',
            skipAutoNavigate: Boolean(meta.skipAutoNavigate),
            payload: envelope
          },
          window.location.origin
        );
      } catch {
        // ignore postMessage errors
      }
    }
  }
  return { ok: true, key: SIS_STAGED_STORAGE_KEY };
}

/**
 * Stage extracted SIS Block Schedule rows specifically for 1-click loading
 * inside ORBlockSchedule (Block Calendar). Also mirrors into the general
 * SIS Integration staging preview.
 */
export function stageSisBlocksForCalendar(rawPayload, meta = {}) {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return { ok: false, error: 'No block schedule payload to stage.' };
  }
  const envelope = {
    ...rawPayload,
    stagedBy: meta.stagedBy || 'assistant_sha',
    stagedAt: new Date().toISOString(),
    stagedMeta: {
      source: meta.source || rawPayload.source || 'sis_block_schedule',
      period: meta.period || 'month',
      startDate: meta.startDate || rawPayload.dateRange?.startDate || null,
      endDate: meta.endDate || rawPayload.dateRange?.endDate || null,
      facilityId: meta.facilityId || rawPayload.facilityId || null
    }
  };
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(SIS_STAGED_BLOCKS_KEY, JSON.stringify(envelope));
    } catch {
      return { ok: false, error: 'Unable to save staged block schedule in sessionStorage.' };
    }
    try {
      window.dispatchEvent(new CustomEvent('asc_sis_blocks_staged', { detail: envelope }));
    } catch {
      // ignore event dispatch errors
    }
  }
  stageSisPayloadForReview(rawPayload, { ...meta, broadcastExtensionEvent: false, skipAutoNavigate: true });
  return { ok: true, key: SIS_STAGED_BLOCKS_KEY, envelope };
}

export function readStagedSisBlocksForCalendar() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SIS_STAGED_BLOCKS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearStagedSisBlocksForCalendar() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SIS_STAGED_BLOCKS_KEY);
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new CustomEvent('asc_sis_blocks_staged', { detail: null }));
  } catch {
    // ignore
  }
}

export const SIS_STAGED_CASES_KEY = 'asc_sis_staged_cases_payload';

/**
 * Stage extracted SIS Surgical Cases specifically for 1-click review & loading
 * inside SurgeryScheduler (Surgical Cases). Also mirrors into the general
 * SIS Integration staging preview.
 */
export function stageSisCasesForScheduler(rawPayload, meta = {}) {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return { ok: false, error: 'No surgical cases payload to stage.' };
  }
  const envelope = {
    ...rawPayload,
    stagedBy: meta.stagedBy || 'assistant_sha',
    stagedAt: new Date().toISOString(),
    stagedMeta: {
      source: meta.source || rawPayload.source || 'sis_schedule_grid',
      period: meta.period || 'month',
      startDate: meta.startDate || rawPayload.dateRange?.startDate || null,
      endDate: meta.endDate || rawPayload.dateRange?.endDate || null,
      facilityId: meta.facilityId || rawPayload.facilityId || null
    }
  };
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(SIS_STAGED_CASES_KEY, JSON.stringify(envelope));
    } catch {
      return { ok: false, error: 'Unable to save staged surgical cases in sessionStorage.' };
    }
    try {
      window.dispatchEvent(new CustomEvent('asc_sis_cases_staged', { detail: envelope }));
    } catch {
      // ignore event dispatch errors
    }
  }
  stageSisPayloadForReview(rawPayload, { ...meta, broadcastExtensionEvent: false, skipAutoNavigate: true });
  return { ok: true, key: SIS_STAGED_CASES_KEY, envelope };
}

export function readStagedSisCasesForScheduler() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SIS_STAGED_CASES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearStagedSisCasesForScheduler() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SIS_STAGED_CASES_KEY);
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new CustomEvent('asc_sis_cases_staged', { detail: null }));
  } catch {
    // ignore
  }
}

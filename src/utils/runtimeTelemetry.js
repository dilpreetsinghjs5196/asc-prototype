/**
 * src/utils/runtimeTelemetry.js
 * Lightweight, zero-PHI runtime error capture and DOM screen snapshot utility
 * for Assistant SHA diagnostics and application awareness.
 */
import { deidentifyTextForAI } from './phiMasking.js';

const MAX_BUFFER_SIZE = 50;
const MAX_SNAPSHOT_CHARS = 4500;
const MAX_MESSAGE_CHARS = 500;
const MAX_STACK_CHARS = 1500;
const MAX_STACK_PREVIEW_CHARS = 320;

let telemetryInstalled = false;
let errorBuffer = [];
let recordCounter = 0;

function sanitizeString(value, maxLen = 400) {
  if (value == null) return '';
  const collapsed = String(value).replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const redacted = deidentifyTextForAI(collapsed);
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted;
}

function sanitizeMultiline(value, maxLen = MAX_STACK_CHARS) {
  if (value == null) return '';
  const raw = String(value).trim();
  if (!raw) return '';
  const redacted = deidentifyTextForAI(raw);
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted;
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined;
  const out = {};
  const entries = Object.entries(meta).slice(0, 12);
  for (const [k, v] of entries) {
    const key = sanitizeString(k, 40);
    if (!key) continue;
    if (typeof v === 'number' || typeof v === 'boolean' || v == null) {
      out[key] = v;
    } else if (typeof v === 'string') {
      out[key] = sanitizeString(v, 200);
    } else {
      out[key] = sanitizeString(JSON.stringify(v), 200);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function currentRouteFallback() {
  if (typeof window === 'undefined') return '';
  try {
    return `${window.location?.pathname || ''}${window.location?.hash || ''}`;
  } catch {
    return '';
  }
}

/**
 * Record a sanitized runtime error in the bounded in-memory ring buffer.
 */
export function recordRuntimeError({
  source = 'runtime',
  message = 'Unknown runtime error',
  stack = '',
  componentStack = '',
  route = '',
  meta
} = {}) {
  recordCounter += 1;
  const cleanStack = sanitizeMultiline(stack, MAX_STACK_CHARS);
  const cleanComponentStack = sanitizeMultiline(componentStack, 800);
  const previewSource = cleanStack || cleanComponentStack;
  const stackPreview = previewSource
    ? previewSource.split('\n').slice(0, 4).join('\n').slice(0, MAX_STACK_PREVIEW_CHARS)
    : '';

  const entry = {
    id: `err-${Date.now()}-${recordCounter}`,
    timestamp: new Date().toISOString(),
    source: sanitizeString(source, 60) || 'runtime',
    route: sanitizeString(route || currentRouteFallback(), 160),
    message: sanitizeString(message, MAX_MESSAGE_CHARS) || 'Unknown runtime error',
    stackPreview,
    ...(cleanStack ? { stack: cleanStack } : {}),
    ...(cleanComponentStack ? { componentStack: cleanComponentStack } : {}),
    ...(meta ? { meta: sanitizeMeta(meta) } : {})
  };

  errorBuffer.push(entry);
  if (errorBuffer.length > MAX_BUFFER_SIZE) {
    errorBuffer = errorBuffer.slice(errorBuffer.length - MAX_BUFFER_SIZE);
  }
  return entry;
}

/**
 * Idempotently install global window error and unhandledrejection listeners.
 * Safe no-op in non-browser environments (Node/SSR).
 */
export function installRuntimeTelemetry() {
  if (telemetryInstalled || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return false;
  }

  window.addEventListener('error', (event) => {
    try {
      recordRuntimeError({
        source: 'window.error',
        message: event?.message || event?.error?.message || 'Uncaught window error',
        stack: event?.error?.stack || '',
        meta: {
          filename: event?.filename || '',
          lineno: event?.lineno ?? null,
          colno: event?.colno ?? null
        }
      });
    } catch {
      // Telemetry must never break the application
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    try {
      const reason = event?.reason;
      const msg = reason?.message
        ? String(reason.message)
        : (typeof reason === 'string' ? reason : 'Unhandled promise rejection');
      recordRuntimeError({
        source: 'unhandledrejection',
        message: msg,
        stack: reason?.stack || ''
      });
    } catch {
      // Telemetry must never break the application
    }
  });

  telemetryInstalled = true;
  return true;
}

/**
 * Return up to `limit` newest runtime diagnostic entries.
 */
export function getRecentRuntimeDiagnostics(limit = 10) {
  const safeLimit = Math.max(0, Math.min(Number(limit) || 10, MAX_BUFFER_SIZE));
  if (safeLimit === 0 || errorBuffer.length === 0) return [];
  return errorBuffer
    .slice(-safeLimit)
    .reverse()
    .map(({ id, timestamp, source, route, message, stackPreview }) => ({
      id,
      timestamp,
      source,
      route,
      message,
      stackPreview
    }));
}

/**
 * Clear all recorded runtime diagnostics.
 */
export function clearRuntimeDiagnostics() {
  errorBuffer = [];
}

function isVisibleElement(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return true;
  try {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  } catch {
    return true;
  }
}

function extractHeading(root) {
  const headings = root.querySelectorAll('h1, h2');
  for (const h of headings) {
    if (!isVisibleElement(h)) continue;
    const text = sanitizeString(h.textContent, 140);
    if (text) return text;
  }
  return '';
}

function extractBreadcrumb(root) {
  const el = root.querySelector('.breadcrumb, [aria-label*="breadcrumb" i], .page-breadcrumb');
  return el ? sanitizeString(el.textContent, 180) : '';
}

function extractActiveTabs(root) {
  const seen = new Set();
  const out = [];
  const candidates = root.querySelectorAll(
    '[role="tab"][aria-selected="true"], .tab-btn.active, .subtab.active, .workspace-tab.active, button.active[data-tab]'
  );
  for (const el of candidates) {
    if (out.length >= 8) break;
    if (!isVisibleElement(el)) continue;
    const label = sanitizeString(el.textContent, 60);
    if (label && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      out.push(label);
    }
  }
  return out;
}

function extractKpis(root) {
  const out = [];
  const seen = new Set();
  const cards = root.querySelectorAll(
    '.kpi-card, .stat-card, .metric-card, [class*="kpi-card"], [class*="stat-card"], [class*="summary-card"]'
  );
  for (const card of cards) {
    if (out.length >= 10) break;
    if (!isVisibleElement(card)) continue;
    const labelEl = card.querySelector('.kpi-label, .stat-label, .metric-label, .kpi-title, .stat-title, [class*="label"], [class*="title"], h3, h4, span');
    const valueEl = card.querySelector('.kpi-value, .stat-value, .metric-value, [class*="value"], strong, b');
    let label = labelEl ? sanitizeString(labelEl.textContent, 80) : '';
    let value = valueEl ? sanitizeString(valueEl.textContent, 60) : '';

    if (!label && !value) continue;
    if (label === value) {
      const parts = sanitizeString(card.textContent, 140).split(/\s{2,}/).filter(Boolean);
      if (parts.length >= 2) {
        [label, value] = parts;
      } else {
        continue;
      }
    }
    const key = `${label}|${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: label || 'Metric', value: value || '—' });
  }
  return out;
}

function extractTables(root) {
  const out = [];
  const tables = root.querySelectorAll('table');
  for (const table of tables) {
    if (out.length >= 4) break;
    if (!isVisibleElement(table)) continue;
    const headers = [];
    const ths = table.querySelectorAll('thead th, tr:first-child th');
    for (const th of ths) {
      if (headers.length >= 10) break;
      const text = sanitizeString(th.textContent, 50);
      if (text) headers.push(text);
    }
    const tbodyRows = table.querySelectorAll('tbody tr').length;
    const rowCount = tbodyRows > 0 ? tbodyRows : Math.max(0, table.querySelectorAll('tr').length - (headers.length > 0 ? 1 : 0));
    out.push({ headers, rowCount });
  }
  return out;
}

function extractAlerts(root) {
  const out = [];
  const seen = new Set();
  const nodes = root.querySelectorAll(
    '[role="alert"], .alert, .error-banner, .warning-banner, .toast, [class*="error-state"], [class*="empty-state"]'
  );
  for (const node of nodes) {
    if (out.length >= 5) break;
    if (!isVisibleElement(node)) continue;
    const text = sanitizeString(node.textContent, 180);
    if (text && !seen.has(text)) {
      seen.add(text);
      out.push(text);
    }
  }
  return out;
}

function enforceSnapshotSizeCap(snapshot) {
  let serialized = JSON.stringify(snapshot);
  if (serialized.length <= MAX_SNAPSHOT_CHARS) return snapshot;

  const trimmed = {
    ...snapshot,
    activeTabs: [...snapshot.activeTabs],
    kpis: [...snapshot.kpis],
    tables: snapshot.tables.map((t) => ({ ...t, headers: [...t.headers] })),
    alerts: [...snapshot.alerts]
  };

  while (serialized.length > MAX_SNAPSHOT_CHARS && trimmed.alerts.length > 0) {
    trimmed.alerts.pop();
    serialized = JSON.stringify(trimmed);
  }
  while (serialized.length > MAX_SNAPSHOT_CHARS && trimmed.tables.length > 2) {
    trimmed.tables.pop();
    serialized = JSON.stringify(trimmed);
  }
  while (serialized.length > MAX_SNAPSHOT_CHARS && trimmed.kpis.length > 4) {
    trimmed.kpis.pop();
    serialized = JSON.stringify(trimmed);
  }
  while (serialized.length > MAX_SNAPSHOT_CHARS && trimmed.tables.length > 0) {
    trimmed.tables.pop();
    serialized = JSON.stringify(trimmed);
  }
  while (serialized.length > MAX_SNAPSHOT_CHARS && trimmed.kpis.length > 0) {
    trimmed.kpis.pop();
    serialized = JSON.stringify(trimmed);
  }
  while (serialized.length > MAX_SNAPSHOT_CHARS && trimmed.activeTabs.length > 2) {
    trimmed.activeTabs.pop();
    serialized = JSON.stringify(trimmed);
  }
  return trimmed;
}

function findVisibleModalRoot() {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
    return null;
  }
  const selectors = [
    '.mcm-dialog',
    '.or-util-modal-container',
    '[role="dialog"][aria-modal="true"]',
    '[role="dialog"]',
    '.modal-content'
  ];
  for (const sel of selectors) {
    const nodes = document.querySelectorAll(sel);
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const node = nodes[i];
      if (!node || !isVisibleElement(node)) continue;
      // Ignore the Assistant SHA sidebar or tiny inline dropdown popovers
      if (node.closest('.chatbot-sidebar, .chatbot-container, .assistant-sha-sidebar')) continue;
      const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
      if (rect && rect.width < 220 && rect.height < 120) continue;
      const aria = String(node.getAttribute?.('aria-label') || '');
      if (/include surgeons in calculations/i.test(aria)) continue;
      return node;
    }
  }
  return null;
}

/**
 * Safely read and redact the currently open KPI calculation or detail modal (Zero-PHI).
 * Returns null when no modal is open.
 */
export function getActiveModalSnapshot() {
  const modal = findVisibleModalRoot();
  if (!modal) return null;

  try {
    const titleEl = modal.querySelector('#mcm-modal-title, .mcm-title, .or-util-modal-title, h2, h3');
    const valueEl = modal.querySelector('.mcm-value-number, [class*="modal-value"]');
    const subtitleEl = modal.querySelector('.mcm-value-sub');
    const defEl = modal.querySelector('.mcm-definition');
    const formulaEl = modal.querySelector('.mcm-formula-expr, .or-room-formula-box');

    const badges = [];
    for (const el of modal.querySelectorAll('.mcm-badge')) {
      const t = sanitizeString(el.textContent, 80);
      if (t && badges.length < 4) badges.push(t);
    }

    const steps = [];
    for (const card of modal.querySelectorAll('.mcm-step-card, .or-room-stat-card')) {
      if (steps.length >= 10) break;
      const lblEl = card.querySelector('.mcm-step-label, span');
      const valEl = card.querySelector('.mcm-step-value, strong');
      const dtlEl = card.querySelector('.mcm-step-detail');
      const label = lblEl ? sanitizeString(lblEl.textContent, 80) : '';
      const value = valEl ? sanitizeString(valEl.textContent, 120) : '';
      const detail = dtlEl ? sanitizeString(dtlEl.textContent, 160) : '';
      if (label || value) {
        steps.push({ label: label || 'Metric', value: value || '—', ...(detail ? { detail } : {}) });
      }
    }

    const breakdownRows = [];
    const rowNodes = modal.querySelectorAll('.mcm-breakdown-row');
    if (rowNodes.length > 0) {
      for (const r of rowNodes) {
        if (breakdownRows.length >= 15) break;
        const nameEl = r.querySelector('.mcm-breakdown-name');
        const metaEl = r.querySelector('.mcm-breakdown-meta');
        const valEl = r.querySelector('.mcm-breakdown-right');
        const label = nameEl ? sanitizeString(nameEl.textContent, 100) : '';
        const meta = metaEl ? sanitizeString(metaEl.textContent, 140) : '';
        const value = valEl ? sanitizeString(valEl.textContent, 60) : '';
        if (label || value) {
          breakdownRows.push({ label, ...(meta ? { meta } : {}), value });
        }
      }
    } else {
      for (const tr of modal.querySelectorAll('table tbody tr')) {
        if (breakdownRows.length >= 15) break;
        const cells = Array.from(tr.querySelectorAll('td')).map((td) => sanitizeString(td.textContent, 60)).filter(Boolean);
        if (cells.length > 0) {
          breakdownRows.push({ label: cells[0], value: cells.slice(1).join(' | ') });
        }
      }
    }

    const assumptions = [];
    for (const li of modal.querySelectorAll('.mcm-assumptions li')) {
      if (assumptions.length >= 6) break;
      const t = sanitizeString(li.textContent, 200);
      if (t) assumptions.push(t);
    }

    const out = {
      title: titleEl ? sanitizeString(titleEl.textContent, 120) : 'Open Modal',
      ...(badges.length > 0 ? { badges } : {}),
      ...(valueEl ? { headlineValue: sanitizeString(valueEl.textContent, 60) } : {}),
      ...(subtitleEl ? { subtitle: sanitizeString(subtitleEl.textContent, 180) } : {}),
      ...(defEl ? { definition: sanitizeString(defEl.textContent, 260) } : {}),
      ...(formulaEl ? { formula: sanitizeString(formulaEl.textContent, 300) } : {}),
      ...(steps.length > 0 ? { steps } : {}),
      ...(breakdownRows.length > 0 ? { breakdownRows } : {}),
      ...(assumptions.length > 0 ? { assumptions } : {})
    };

    if (!out.headlineValue && steps.length === 0 && breakdownRows.length === 0) {
      out.summaryText = sanitizeString(modal.textContent, 1200);
    }
    return out;
  } catch {
    return null;
  }
}

function collectClickableKpiCards() {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
    return [];
  }
  const root = document.querySelector('.main-content') || document;
  const seen = new Set();
  const cards = [];
  const nodes = root.querySelectorAll(
    '.kpi-card-clickable, .dashboard-card-clickable, .or-util-row-clickable, .kpi-card[role="button"], .metric-card[role="button"], .kpi-card, .metric-card, [aria-label^="Inspect " i]'
  );

  for (const el of nodes) {
    if (seen.has(el) || !isVisibleElement(el)) continue;
    if (el.closest('.chatbot-sidebar, .chatbot-container, .assistant-sha-sidebar, .mcm-backdrop')) continue;
    seen.add(el);

    const aria = sanitizeString(el.getAttribute?.('aria-label') || '', 120);
    const labelEl = el.querySelector('.kpi-label, .metric-title, .card-title, .room-subname, th');
    const valueEl = el.querySelector('.kpi-value, .metric-value');
    const label = sanitizeString(
      (labelEl?.textContent || aria.replace(/^inspect\s+/i, '').replace(/\s+calculation$/i, '') || el.textContent || ''),
      90
    );
    const value = valueEl ? sanitizeString(valueEl.textContent, 60) : '';
    const clickable = Boolean(
      el.matches('.kpi-card-clickable, .dashboard-card-clickable, .or-util-row-clickable, [role="button"], button, a') ||
      el.getAttribute?.('tabindex') === '0' ||
      typeof el.onclick === 'function'
    );
    if (!label && !aria) continue;
    cards.push({ el, label, value, aria, clickable, rawText: sanitizeString(el.textContent, 220) });
  }
  return cards;
}

function closeActiveModalDom() {
  const modal = findVisibleModalRoot();
  if (!modal) return false;
  const closeBtn = modal.querySelector('.mcm-close-btn, .or-util-modal-close, [aria-label*="close" i]');
  if (closeBtn && typeof closeBtn.click === 'function') {
    closeBtn.click();
    return true;
  }
  try {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Click a visible KPI card (or OR row) on screen, wait for React to render its
 * calculation modal, and return the redacted Zero-PHI modal snapshot.
 */
export async function clickAndInspectKpiCard(cardQuery = '', { action = 'click_and_read', keepOpen = true } = {}) {
  if (typeof document === 'undefined') {
    return { ok: false, error: 'DOM is unavailable in this environment.', availableCards: [] };
  }

  if (action === 'close_modal' || /^close$/i.test(String(cardQuery || '').trim())) {
    const closed = closeActiveModalDom();
    return {
      ok: closed,
      action: 'close_modal',
      summary: closed ? 'Closed the open KPI calculation modal.' : 'No KPI calculation modal is currently open.'
    };
  }

  if (action === 'read_open_modal') {
    const modal = getActiveModalSnapshot();
    if (!modal) {
      const available = collectClickableKpiCards().slice(0, 20).map((c) => ({ label: c.label, value: c.value, clickable: c.clickable }));
      return { ok: false, error: 'No modal is currently open on screen.', availableCards: available };
    }
    return { ok: true, action: 'read_open_modal', modal };
  }

  const allCards = collectClickableKpiCards();
  const availableCards = allCards.slice(0, 24).map((c) => ({ label: c.label, value: c.value, clickable: c.clickable }));

  if (action === 'list_cards' || !String(cardQuery || '').trim()) {
    return { ok: true, action: 'list_cards', availableCards };
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s/%]/g, ' ').replace(/\s+/g, ' ').trim();
  const qNorm = norm(cardQuery);
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 2);

  let best = null;
  let bestScore = -1;
  for (const card of allCards) {
    const labelNorm = norm(card.label);
    const ariaNorm = norm(card.aria);
    const textNorm = norm(card.rawText);
    let score = 0;

    if (labelNorm === qNorm || ariaNorm === `inspect ${qNorm} calculation`) score += 100;
    else if (labelNorm.includes(qNorm) || ariaNorm.includes(qNorm)) score += 60;
    else if (qTokens.length > 0 && qTokens.every((t) => labelNorm.includes(t) || ariaNorm.includes(t))) score += 45;
    else if (qTokens.length > 0 && qTokens.every((t) => textNorm.includes(t))) score += 25;
    else {
      const hits = qTokens.filter((t) => labelNorm.includes(t) || ariaNorm.includes(t) || textNorm.includes(t)).length;
      if (hits > 0) score += hits * 8;
    }

    if (score === 0) continue;
    if (card.clickable) score += 10;
    if (labelNorm.length < 40) score += 3;

    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }

  if (!best) {
    return {
      ok: false,
      error: `No KPI card matching "${sanitizeString(cardQuery, 80)}" is visible on the current page.`,
      availableCards
    };
  }

  // Click the card so the user sees the modal open live on screen
  try {
    if (typeof best.el.scrollIntoView === 'function') {
      best.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (typeof best.el.click === 'function') {
      best.el.click();
    }
  } catch (err) {
    return {
      ok: false,
      error: `Could not click KPI card "${best.label}": ${sanitizeString(err?.message || 'click failed', 120)}`,
      availableCards
    };
  }

  await new Promise((resolve) => setTimeout(resolve, 140));
  const modal = getActiveModalSnapshot();

  if (keepOpen === false && modal) {
    closeActiveModalDom();
  }

  return {
    ok: true,
    action: 'click_and_read',
    clickedCard: { label: best.label, value: best.value, clickable: best.clickable },
    modal,
    availableCards
  };
}

/**
 * Safely read and redact visible summary metadata inside `.main-content`.
 * Returns null if `document` or `.main-content` is unavailable.
 */
export function getDomScreenSnapshot() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') {
    return null;
  }

  const root = document.querySelector('.main-content');
  if (!root) return null;

  try {
    const activeModal = getActiveModalSnapshot();
    const snapshot = {
      heading: extractHeading(root),
      breadcrumb: extractBreadcrumb(root),
      activeTabs: extractActiveTabs(root),
      kpis: extractKpis(root),
      tables: extractTables(root),
      alerts: extractAlerts(root),
      ...(activeModal ? { activeModal } : {})
    };
    return enforceSnapshotSizeCap(snapshot);
  } catch {
    return null;
  }
}

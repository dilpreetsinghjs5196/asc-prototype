/**
 * Accessible, Zero-Purple visual highlight helpers for Assistant SHA.
 * Highlights KPI cards, charts, tables, headings, or active calculation modals
 * while Assistant SHA speaks about or explains them — and clears automatically
 * when speech finishes, is interrupted, or the session stops.
 */

let autoClearTimer = null;
const HIGHLIGHT_CLASS = 'sha-speaking-highlight';
const HIGHLIGHT_ATTR = 'data-sha-highlight';
const HIGHLIGHT_LABEL_ATTR = 'data-sha-highlight-label';

const CLEAR_SAFETY_MS = 25000;

export function clearAssistantHighlights() {
  if (autoClearTimer) {
    clearTimeout(autoClearTimer);
    autoClearTimer = null;
  }
  if (typeof document === 'undefined') return 0;
  const nodes = document.querySelectorAll(`.${HIGHLIGHT_CLASS}, [${HIGHLIGHT_ATTR}="true"]`);
  nodes.forEach((el) => {
    el.classList.remove(HIGHLIGHT_CLASS);
    el.removeAttribute(HIGHLIGHT_ATTR);
    el.removeAttribute(HIGHLIGHT_LABEL_ATTR);
  });
  return nodes.length;
}

export function highlightElement(el, { label = 'SHA Explaining', scroll = true, timeoutMs = CLEAR_SAFETY_MS } = {}) {
  if (!el || typeof document === 'undefined' || !el.classList) return false;
  // Never highlight inside the Assistant SHA sidebar itself
  if (typeof el.closest === 'function' && el.closest('.assistant-sha-sidebar, .chatbot-container')) {
    return false;
  }
  clearAssistantHighlights();
  el.classList.add(HIGHLIGHT_CLASS);
  el.setAttribute(HIGHLIGHT_ATTR, 'true');
  el.setAttribute(HIGHLIGHT_LABEL_ATTR, String(label || 'SHA Explaining').slice(0, 28));

  if (scroll && typeof el.scrollIntoView === 'function') {
    try {
      const rect = el.getBoundingClientRect();
      const inView = rect.top >= 0 && rect.bottom <= (window.innerHeight || 900);
      if (!inView) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch {
      /* ignore scroll errors in non-layout environments */
    }
  }

  autoClearTimer = setTimeout(() => {
    clearAssistantHighlights();
  }, Math.max(2000, Number(timeoutMs) || CLEAR_SAFETY_MS));
  return true;
}

const KEYWORD_STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'with', 'from', 'this', 'that', 'your', 'our', 'about',
  'have', 'has', 'was', 'were', 'here', 'there', 'into', 'over', 'more', 'less', 'also',
  'case', 'cases', 'data', 'show', 'showing', 'look', 'looking', 'percent', 'total'
]);

/**
 * Finds and highlights the best visible card, modal, heading, or table matching `query`.
 */
export function highlightTargetByQuery(query = '', options = {}) {
  if (typeof document === 'undefined') return null;
  const raw = String(query || '').trim().toLowerCase();
  if (!raw) return null;

  // Prefer active modal if user/SHA is currently explaining a modal
  const modal = document.querySelector(
    '.mcm-dialog, .or-util-modal-container, [role="dialog"][aria-modal="true"], .modal-content'
  );
  if (modal && !modal.closest('.assistant-sha-sidebar, .chatbot-container')) {
    const style = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(modal) : null;
    if (!style || (style.display !== 'none' && style.visibility !== 'hidden')) {
      highlightElement(modal, { label: options.label || 'SHA Explaining Modal', scroll: false });
      return modal;
    }
  }

  const tokens = raw
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !KEYWORD_STOP_WORDS.has(t));
  if (tokens.length === 0) return null;

  const candidates = Array.from(
    document.querySelectorAll(
      '.kpi-card, .metric-card, .dashboard-card, .stat-card, .or-util-card, .chart-card, .table-responsive, .content-card, section h2, h1.header-title'
    )
  ).filter((el) => {
    if (el.closest('.assistant-sha-sidebar, .chatbot-container')) return false;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    return !rect || (rect.width > 0 && rect.height > 0);
  });

  let best = null;
  let bestScore = 0;
  for (const el of candidates) {
    const labelText = `${el.getAttribute('aria-label') || ''} ${el.querySelector?.('h1,h2,h3,.kpi-label,.card-title,.kpi-title')?.textContent || ''} ${String(el.textContent || '').slice(0, 180)}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (labelText.includes(tok)) {
        score += el.matches?.('.kpi-card, .metric-card, .dashboard-card') ? 2 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best && bestScore >= 2) {
    highlightElement(best, { label: options.label || 'SHA Highlight', scroll: options.scroll !== false });
    return best;
  }
  return null;
}

export function highlightActiveModal(label = 'SHA Explaining') {
  if (typeof document === 'undefined') return null;
  const modal = document.querySelector(
    '.mcm-dialog, .or-util-modal-container, [role="dialog"][aria-modal="true"], .modal-content'
  );
  if (!modal || modal.closest('.assistant-sha-sidebar, .chatbot-container')) return null;
  highlightElement(modal, { label, scroll: false });
  return modal;
}

export function highlightTimeframeControl(label = 'Period Updated') {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector('.header-actions, .time-filter-group, .timeframe-selector');
  if (!el) return null;
  highlightElement(el, { label, scroll: false, timeoutMs: 4500 });
  return el;
}

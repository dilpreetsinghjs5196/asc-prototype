import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { lookupGlossaryTerm, matchGlossaryTermFromText } from '../data/ascGlossary';
import './GlobalGlossaryTooltipManager.css';

const CANDIDATE_SELECTOR = [
  'th',
  'td',
  'dt',
  'label',
  'summary',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  '.kpi-label',
  '.kpi-title',
  '.kpi-name',
  '.metric-title',
  '.metric-card[title]',
  '.card-title',
  '.stat-label',
  '.moa-kpi-label',
  '.moa-driver-name',
  '[class*="kpi-label"]',
  '[class*="kpi-title"]',
  '[class*="kpi-name"]',
  '[class*="metric-label"]',
  '[class*="metric-title"]',
  '[class*="tcard-label"]',
  '[class*="stat-title"]',
  '[class*="stat-label"]',
  '[class*="summary-label"]',
  '[class*="fstat-label"]',
  '[class*="card-title"]',
  '[class*="cell-title"]',
  '[class*="header-title"]',
  '[class*="badge"]',
  '[class*="tag"]',
  '[class*="pill"]',
  '[class*="status"]',
  '[title]',
  'span',
  'strong'
].join(', ');

const SKIP_CLOSEST_SELECTOR = [
  '.asc-term-wrap',
  '.asc-term-trigger',
  '.asc-global-popover',
  '.asc-term-popover',
  '.sidebar',
  '.btn',
  '.btn-header',
  '.btn-primary',
  '.btn-secondary',
  '.action-btn',
  'input',
  'textarea',
  'select',
  'option',
  'svg',
  '.recharts-wrapper',
  '.mcm-backdrop'
].join(', ');

/**
 * Global, React-safe glossary annotator and floating portal tooltip renderer.
 * Only sets `data-asc-term` attributes on matching leaf/heading elements inside `.main-content`
 * (never mutates React child text nodes), ensuring zero React reconciliation conflicts across all 124+ modules.
 */
export default function GlobalGlossaryTooltipManager({ activeTab }) {
  const [hovered, setHovered] = useState(null);
  const frameRef = useRef(null);

  const annotateVisibleTerms = useCallback(() => {
    const container = document.querySelector('.main-content');
    if (!container) return;

    const elements = container.querySelectorAll(CANDIDATE_SELECTOR);
    elements.forEach((el) => {
      if (el.closest(SKIP_CLOSEST_SELECTOR)) return;

      // Skip multi-child container wrappers (ignoring inline SVG/term icons) unless they hold an explicit native title tooltip
      const tag = el.tagName;
      const nonIconChildren = Array.from(el.children).filter(
        (child) => child.tagName?.toLowerCase() !== 'svg' && !child.classList?.contains('asc-term-icon')
      );
      if (nonIconChildren.length > 1 && !el.hasAttribute('title')) return;
      if ((tag === 'DIV' || tag === 'SPAN' || tag === 'TD' || tag === 'TH' || tag === 'LABEL') && nonIconChildren.length > 0 && !el.hasAttribute('title') && el.querySelector('[class*="badge"], [class*="tag"], [class*="pill"], span, strong')) return;

      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length < 2 || text.length > 120) return;

      // Skip pure numeric strings or currency amounts
      if (/^[$€£+-]?[\d,.%\s/:-]+$/.test(text)) return;

      const matched = matchGlossaryTermFromText(text);
      if (matched) {
        if (el.getAttribute('data-asc-term') !== matched.key) {
          el.setAttribute('data-asc-term', matched.key);
        }
        // Promote conflicting native browser title attribute into clean portal definition if present
        const nativeTitle = el.getAttribute('title');
        if (nativeTitle && !el.getAttribute('data-asc-native-note')) {
          el.setAttribute('data-asc-native-note', nativeTitle);
          el.removeAttribute('title');
        }
        el.removeAttribute('title');
      } else if (el.hasAttribute('title')) {
        const nativeTitle = el.getAttribute('title');
        if (nativeTitle && nativeTitle.length > 18 && nativeTitle.length < 240 && !el.closest('.btn, .action-btn')) {
          el.setAttribute('data-asc-term', text.slice(0, 64));
          el.setAttribute('data-asc-native-note', nativeTitle);
          el.removeAttribute('title');
        }
      } else if (el.hasAttribute('data-asc-term') && !el.hasAttribute('data-asc-native-note')) {
        el.removeAttribute('data-asc-term');
      }
    });

    // De-duplicate nested annotations: keep innermost leaf/badge trigger so parent hover never flickers
    container.querySelectorAll('[data-asc-term]').forEach((parent) => {
      if (parent.querySelector('[data-asc-term]')) {
        parent.removeAttribute('data-asc-term');
        parent.removeAttribute('data-asc-native-note');
      }
    });
  }, []);

  useEffect(() => {
    const scheduleScan = () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = requestAnimationFrame(annotateVisibleTerms);
    };

    scheduleScan();

    const container = document.querySelector('.main-content');
    let observer = null;
    if (container && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver((mutations) => {
        const hasRelevantChange = mutations.some(
          (m) =>
            m.type === 'characterData' ||
            (m.type === 'childList' && (m.addedNodes.length > 0 || m.removedNodes.length > 0))
        );
        if (hasRelevantChange) scheduleScan();
      });
      observer.observe(container, { childList: true, subtree: true, characterData: true });
    }

    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      observer?.disconnect();
    };
  }, [activeTab, annotateVisibleTerms]);

  const showForTarget = useCallback((target) => {
    const annotated = target?.closest?.('[data-asc-term]');
    if (!annotated || annotated.closest('.asc-term-wrap')) return;

    const termKey = annotated.getAttribute('data-asc-term');
    const customNote = annotated.getAttribute('data-asc-native-note');
    const glossaryEntry = lookupGlossaryTerm(termKey);

    if (!glossaryEntry && !customNote) return;

    const rect = annotated.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    if (rect.bottom < -40 || rect.top > window.innerHeight + 40 || rect.right < -40 || rect.left > window.innerWidth + 40) {
      setHovered(null);
      return;
    }

    const width = Math.min(300, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
    const clampedTop = Math.max(12, Math.min(rect.top, window.innerHeight - 12));
    const clampedBottom = Math.max(12, Math.min(rect.bottom, window.innerHeight - 12));
    const placeBelow = clampedTop < 175;

    setHovered({
      element: annotated,
      title: glossaryEntry?.title || termKey,
      definition: glossaryEntry?.definition || customNote,
      formula: glossaryEntry?.formula || null,
      benchmark: glossaryEntry?.benchmark || null,
      style: {
        left: `${left}px`,
        width: `${width}px`,
        top: placeBelow ? `${Math.min(clampedBottom + 8, window.innerHeight - 140)}px` : 'auto',
        bottom: placeBelow ? 'auto' : `${Math.max(12, window.innerHeight - clampedTop + 8)}px`
      }
    });
  }, []);

  useEffect(() => {
    const handleMouseOver = (e) => {
      const annotated = e.target?.closest?.('[data-asc-term]');
      if (!annotated || annotated.closest('.asc-term-wrap')) {
        setHovered(null);
        return;
      }
      showForTarget(e.target);
    };
    const handleMouseOut = (e) => {
      const current = e.target?.closest?.('[data-asc-term]');
      if (!current) return;
      const related = e.relatedTarget?.closest?.('[data-asc-term]');
      if (related === current) return;
      setHovered((prev) => (prev?.element === current ? null : prev));
    };
    const handleFocusIn = (e) => showForTarget(e.target);
    const handleFocusOut = () => setHovered(null);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setHovered(null);
    };
    const handleScroll = () => setHovered(null);

    document.addEventListener('mouseover', handleMouseOver);
    document.addEventListener('mouseout', handleMouseOut);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      document.removeEventListener('mouseover', handleMouseOver);
      document.removeEventListener('mouseout', handleMouseOut);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [showForTarget]);

  if (!hovered || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="tooltip"
      className="asc-global-popover"
      style={hovered.style}
    >
      <div className="asc-global-popover-title">{hovered.title}</div>
      <p className="asc-global-popover-def">{hovered.definition}</p>
      {hovered.formula && (
        <div className="asc-global-popover-formula">
          <strong>Formula:</strong> {hovered.formula}
        </div>
      )}
      {hovered.benchmark && (
        <div className="asc-global-popover-bench">
          <strong>Benchmark:</strong> {hovered.benchmark}
        </div>
      )}
    </div>,
    document.body
  );
}

import React, { useState, useId, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { lookupGlossaryTerm } from '../data/ascGlossary';
import { getMetricDefinition } from '../utils/metricDefinitionRegistry';
import './TermTooltip.css';

/**
 * Accessible hover/focus glossary tooltip for ASC metrics & terminology.
 * Renders via a fixed-position portal so card/table `overflow: hidden` never clips the popover.
 */
export default function TermTooltip({
  term,
  definition,
  formula,
  benchmark,
  children,
  align = 'center',
  showIcon = true,
  className = ''
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const tooltipId = useId();
  const glossaryEntry = lookupGlossaryTerm(term);
  const metricDef = getMetricDefinition(term);

  const resolvedTitle = glossaryEntry?.title || metricDef?.term || term;
  const resolvedDef = definition || metricDef?.plainEnglishMeaning || glossaryEntry?.definition;
  const resolvedFormula = formula || metricDef?.calculationFormula || glossaryEntry?.formula;
  const resolvedBench = benchmark || metricDef?.benchmarkOrTarget || glossaryEntry?.benchmark;
  const resolvedDataSource = metricDef?.dataSource;
  const resolvedLimitations = metricDef?.limitations;
  const resolvedValueType = metricDef?.valueType;

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popoverWidth = Math.min(290, window.innerWidth - 24);
    let left = rect.left + rect.width / 2 - popoverWidth / 2;
    if (align === 'left') left = rect.left;
    if (align === 'right') left = rect.right - popoverWidth;
    left = Math.max(12, Math.min(left, window.innerWidth - popoverWidth - 12));

    const placeBelow = rect.top < 175;
    setCoords({
      left,
      width: popoverWidth,
      top: placeBelow ? rect.bottom + 8 : undefined,
      bottom: placeBelow ? undefined : window.innerHeight - rect.top + 8
    });
  }, [align]);

  const show = () => {
    updatePosition();
    setOpen(true);
  };

  const hide = () => {
    setOpen(false);
  };

  if (!resolvedDef) {
    return <span className={className}>{children || term}</span>;
  }

  const popoverNode = open && coords && typeof document !== 'undefined'
    ? createPortal(
      <div
        id={tooltipId}
        role="tooltip"
        className="asc-term-popover asc-term-popover-portal"
        style={{
          position: 'fixed',
          left: `${coords.left}px`,
          width: `${coords.width}px`,
          top: coords.top !== undefined ? `${coords.top}px` : 'auto',
          bottom: coords.bottom !== undefined ? `${coords.bottom}px` : 'auto'
        }}
      >
        <div className="asc-term-popover-title">
          <span>{resolvedTitle}</span>
          {resolvedValueType && (
            <span style={{
              fontSize: '0.65rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              padding: '1px 6px',
              borderRadius: '999px',
              marginLeft: '6px',
              color: resolvedValueType === 'actual' ? '#0f766e' : (resolvedValueType === 'forecast' ? '#334155' : '#0369a1'),
              background: resolvedValueType === 'actual' ? 'rgba(15, 118, 110, 0.12)' : (resolvedValueType === 'forecast' ? '#e2e8f0' : 'rgba(2, 132, 199, 0.12)')
            }}>
              {resolvedValueType}
            </span>
          )}
        </div>
        <p className="asc-term-popover-def">{resolvedDef}</p>
        {resolvedFormula && (
          <div className="asc-term-popover-formula">
            <strong>Formula:</strong> {resolvedFormula}
          </div>
        )}
        {resolvedBench && (
          <div className="asc-term-popover-bench">
            <strong>Benchmark:</strong> {resolvedBench}
          </div>
        )}
        {resolvedDataSource && (
          <div className="asc-term-popover-source">
            <strong>Source:</strong> {resolvedDataSource}
          </div>
        )}
        {resolvedLimitations && (
          <div className="asc-term-popover-limitations">
            <strong>Limitations:</strong> {resolvedLimitations}
          </div>
        )}
      </div>,
      document.body
    )
    : null;

  return (
    <span
      className={`asc-term-wrap ${className}`.trim()}
      onMouseEnter={show}
      onMouseLeave={hide}
      onClick={(e) => {
        if (e.target.closest?.('.asc-term-trigger')) {
          e.stopPropagation();
          if (open) {
            hide();
          } else {
            show();
          }
        }
      }}
    >
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        className="asc-term-trigger"
        onFocus={show}
        onBlur={hide}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            hide();
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (open) hide();
            else show();
          }
        }}
      >
        <span>{children || term}</span>
        {showIcon && (
          <span className="asc-term-icon" title={`What is ${resolvedTitle}?`}>
            <HelpCircle size={12} aria-hidden="true" />
          </span>
        )}
      </span>
      {popoverNode}
    </span>
  );
}

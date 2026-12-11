import React, { useEffect } from 'react';
import { X, Calculator, ArrowRight, CheckCircle2, Info } from 'lucide-react';
import './MetricCalculationModal.css';

/**
 * Interactive drill-down modal explaining exactly how an Executive Dashboard or
 * Executive Summary KPI, chart, insight, or scorecard metric is calculated from live case data.
 */
export default function MetricCalculationModal({ metric, onClose, onNavigate }) {
  useEffect(() => {
    if (!metric) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [metric, onClose]);

  if (!metric) return null;

  const statusTone = metric.status === 'good'
    ? 'mcm-badge-good'
    : metric.status === 'warn'
      ? 'mcm-badge-warn'
      : metric.status === 'bad'
        ? 'mcm-badge-bad'
        : 'mcm-badge-neutral';

  return (
    <div
      className="mcm-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="mcm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcm-modal-title"
      >
        <div className="mcm-header">
          <div>
            <div className="mcm-badge-row">
              <span className="mcm-badge mcm-badge-teal">
                <Calculator size={12} /> {metric.category || 'Live Calculation Breakdown'}
              </span>
              {metric.statusLabel && (
                <span className={`mcm-badge ${statusTone}`}>
                  <CheckCircle2 size={12} /> {metric.statusLabel}
                </span>
              )}
            </div>
            <h2 id="mcm-modal-title" className="mcm-title">{metric.title}</h2>
            <div className="mcm-headline-value">
              <span className="mcm-value-number">{metric.value}</span>
              {metric.subtitle && <span className="mcm-value-sub">{metric.subtitle}</span>}
            </div>
          </div>

          <button
            type="button"
            className="mcm-close-btn"
            onClick={onClose}
            aria-label="Close calculation breakdown"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mcm-body">
          {metric.definition && (
            <section>
              <h3 className="mcm-section-title">
                <Info size={13} /> Plain-Language Definition
              </h3>
              <p className="mcm-definition">{metric.definition}</p>
            </section>
          )}

          {metric.formula && (
            <section className="mcm-formula-box">
              <div className="mcm-formula-label">Exact Mathematical Formula</div>
              <div className="mcm-formula-expr">{metric.formula}</div>
            </section>
          )}

          {Array.isArray(metric.steps) && metric.steps.length > 0 && (
            <section>
              <h3 className="mcm-section-title">
                <Calculator size={13} /> Live Inputs &amp; Step-by-Step Math
              </h3>
              <div className="mcm-steps-grid">
                {metric.steps.map((step, idx) => (
                  <div key={`${step.label}-${idx}`} className="mcm-step-card">
                    <div className="mcm-step-label">{step.label}</div>
                    <div className="mcm-step-value">{step.value}</div>
                    {step.detail && <div className="mcm-step-detail">{step.detail}</div>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {Array.isArray(metric.breakdownRows) && metric.breakdownRows.length > 0 && (
            <section>
              <h3 className="mcm-section-title">
                {metric.breakdownTitle || 'Contributing Breakdown'}
              </h3>
              <div className="mcm-breakdown-list">
                {metric.breakdownRows.map((row, idx) => {
                  const content = (
                    <>
                      <div className="mcm-breakdown-main">
                        <span className="mcm-breakdown-name">{row.label}</span>
                        {row.meta && <span className="mcm-breakdown-meta">{row.meta}</span>}
                      </div>
                      <div className="mcm-breakdown-right">
                        <span>{row.value}</span>
                        {row.tabTarget && onNavigate && <ArrowRight size={14} />}
                      </div>
                    </>
                  );

                  if (row.tabTarget && onNavigate) {
                    return (
                      <button
                        key={`${row.label}-${idx}`}
                        type="button"
                        className="mcm-breakdown-row mcm-breakdown-row-btn"
                        onClick={() => {
                          onNavigate(row.tabTarget, row.subTabTarget);
                          onClose?.();
                        }}
                      >
                        {content}
                      </button>
                    );
                  }

                  return (
                    <div key={`${row.label}-${idx}`} className="mcm-breakdown-row">
                      {content}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {Array.isArray(metric.assumptions) && metric.assumptions.length > 0 && (
            <section>
              <h3 className="mcm-section-title">Scope, Filters &amp; Cost Assumptions</h3>
              <ul className="mcm-assumptions">
                {metric.assumptions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="mcm-footer">
          <span className="mcm-footer-note">
            Calculated live from filtered ASC surgical case logs
          </span>
          <div className="mcm-footer-actions">
            <button type="button" className="mcm-btn-secondary" onClick={onClose}>
              Close
            </button>
            {metric.actionTab && onNavigate && (
              <button
                type="button"
                className="mcm-btn-primary"
                onClick={() => {
                  onNavigate(metric.actionTab, metric.actionSubTab);
                  onClose?.();
                }}
              >
                {metric.actionLabel || 'Open Deep Module'} <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

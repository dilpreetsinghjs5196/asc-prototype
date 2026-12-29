import React, { useEffect, useState } from 'react';
import { X, Calculator, ArrowRight, CheckCircle2, Info, Users } from 'lucide-react';
import './MetricCalculationModal.css';

const formatSignedCompactCurrency = (val) => {
  const num = Number(val) || 0;
  const abs = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return num < 0 ? `-$${abs}` : `$${abs}`;
};

/**
 * Interactive drill-down modal explaining exactly how an Executive Dashboard or
 * Executive Summary KPI, chart, insight, or scorecard metric is calculated from live case data.
 */
export default function MetricCalculationModal({ metric, onClose, onNavigate, surgeonFilter = null }) {
  const [showZeroCaseSurgeons, setShowZeroCaseSurgeons] = useState(false);

  useEffect(() => {
    setShowZeroCaseSurgeons(false);
  }, [metric?.id]);

  useEffect(() => {
    if (!metric) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [metric, onClose]);

  if (!metric) return null;

  const filterOptions = Array.isArray(surgeonFilter?.options) ? surgeonFilter.options : [];
  const activePeriodOptions = filterOptions.filter((o) => o.caseCount > 0 || !o.included);
  const zeroCaseCount = filterOptions.length - activePeriodOptions.length;
  const visibleOptions = (showZeroCaseSurgeons || activePeriodOptions.length === 0)
    ? filterOptions
    : activePeriodOptions;
  const totalDisplayed = activePeriodOptions.length || filterOptions.length;
  const includedInActive = activePeriodOptions.length > 0
    ? activePeriodOptions.filter((o) => o.included).length
    : filterOptions.filter((o) => o.included).length;
  const anyVisibleIncluded = visibleOptions.some((o) => o.included);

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

          {surgeonFilter && filterOptions.length > 0 && (
            <section className="mcm-surgeon-filter-box" aria-label="Surgeon Calculation Filter">
              <div className="mcm-surgeon-filter-header">
                <div className="mcm-surgeon-filter-title-wrap">
                  <h3 className="mcm-section-title" style={{ margin: 0 }}>
                    <Users size={13} /> Surgeon Calculation Filter
                  </h3>
                  <span className={`mcm-badge ${surgeonFilter.excludedCount > 0 ? 'mcm-badge-warn' : 'mcm-badge-teal'}`}>
                    {includedInActive} of {totalDisplayed} included
                  </span>
                </div>
                <div className="mcm-surgeon-filter-actions">
                  <button
                    type="button"
                    className="mcm-filter-action-btn"
                    disabled={surgeonFilter.excludedCount === 0}
                    onClick={() => surgeonFilter.onIncludeAll?.()}
                  >
                    Include All
                  </button>
                  <button
                    type="button"
                    className="mcm-filter-action-btn"
                    disabled={!anyVisibleIncluded}
                    onClick={() => surgeonFilter.onExcludeAll?.(visibleOptions)}
                  >
                    Exclude All
                  </button>
                  {zeroCaseCount > 0 && activePeriodOptions.length > 0 && (
                    <button
                      type="button"
                      className="mcm-filter-action-btn mcm-filter-toggle-btn"
                      onClick={() => setShowZeroCaseSurgeons((prev) => !prev)}
                    >
                      {showZeroCaseSurgeons ? 'Hide 0-case' : `+ Show ${zeroCaseCount} with 0 cases`}
                    </button>
                  )}
                </div>
              </div>
              <div className="mcm-surgeon-grid">
                {visibleOptions.map((opt) => (
                  <label
                    key={opt.key}
                    className={`mcm-surgeon-chip ${opt.included ? 'is-included' : 'is-excluded'}`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(opt.included)}
                      onChange={() => surgeonFilter.onToggle?.(opt)}
                    />
                    <span className="mcm-surgeon-chip-content">
                      <span className="mcm-surgeon-chip-top">
                        <span className="mcm-surgeon-chip-name">{opt.name}</span>
                        {!opt.included && <span className="mcm-surgeon-excluded-pill">Excluded</span>}
                      </span>
                      <span className="mcm-surgeon-chip-meta">
                        {opt.caseCount > 0
                          ? `${opt.caseCount} case${opt.caseCount === 1 ? '' : 's'} · ${formatSignedCompactCurrency(opt.avgContribution)}/case`
                          : '0 cases'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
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

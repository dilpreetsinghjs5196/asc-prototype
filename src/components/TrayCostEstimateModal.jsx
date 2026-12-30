import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldCheck,
  Sparkles,
  Database
} from 'lucide-react';
import { estimateCptTrayCosts } from '../services/trayCostEstimateService';
import './TrayCostEstimateModal.css';

const formatUsd = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
};

const normalizeCode = (item) =>
  String(item?.cptCode || item?.cpt_code || item?.code || '').trim();

const normalizeDescription = (item) =>
  String(item?.description || item?.procedure_description || item?.short_description || '').trim();

const normalizeSpecialty = (item) =>
  String(item?.specialty || item?.category || '').trim();

const normalizeCaseCount = (item) => {
  const raw = item?.caseCount ?? item?.case_count ?? item?.affectedCaseCount ?? item?.count;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const isValidEstimate = (est) => {
  if (!est) return false;
  const val = Number(est.trayCost);
  return Number.isFinite(val) && val >= 0;
};

const renderConfidencePill = (confidence) => {
  const level = String(confidence || '').toUpperCase();
  if (level === 'HIGH') {
    return (
      <span className="tce-pill tce-conf-high" title="High confidence benchmark">
        <CheckCircle2 size={12} aria-hidden="true" />
        HIGH
      </span>
    );
  }
  if (level === 'MEDIUM') {
    return (
      <span className="tce-pill tce-conf-medium" title="Medium confidence benchmark">
        <AlertCircle size={12} aria-hidden="true" />
        MEDIUM
      </span>
    );
  }
  if (level === 'LOW') {
    return (
      <span className="tce-pill tce-conf-low" title="Low confidence benchmark — verify locally">
        <AlertTriangle size={12} aria-hidden="true" />
        LOW
      </span>
    );
  }
  return <span className="tce-muted">—</span>;
};

const renderBreakdownItem = (item, idx) => {
  if (typeof item === 'string') {
    return <li key={idx}>{item}</li>;
  }
  if (item && typeof item === 'object') {
    const label = item.item || item.name || item.label || item.component || 'Item';
    const cost = item.cost ?? item.amount ?? item.estimatedCost ?? item.price;
    const notes = item.notes || item.detail || item.description || '';
    return (
      <li key={idx}>
        <span>{label}</span>
        {cost !== undefined && cost !== null && cost !== '' && Number.isFinite(Number(cost)) && (
          <>
            {' — '}
            <span className="tce-item-cost">{formatUsd(cost)}</span>
          </>
        )}
        {notes ? <span className="tce-muted"> ({notes})</span> : null}
      </li>
    );
  }
  return null;
};

const DISCLAIMER_TEXT =
  'National ASC benchmark estimate only — review before saving; not an invoice or accounting actual. Only CPT code, description, and specialty are sent to Gemini (Zero-PHI).';

export default function TrayCostEstimateModal({
  isOpen,
  onClose,
  title = 'Tray Cost Estimates (Zero-PHI)',
  subtitle = 'Review catalog matches and Gemini benchmark estimates before applying.',
  summary = null,
  catalogMatches = [],
  missingCpts = [],
  mode = 'bulk',
  facilityId = null,
  actor = null,
  onApply,
  preloadedEstimates = null
}) {
  const [estimatesByCode, setEstimatesByCode] = useState({});
  const [selectedCodes, setSelectedCodes] = useState(new Set());
  const [expandedCodes, setExpandedCodes] = useState(new Set());
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState([]);
  const [hasRunEstimate, setHasRunEstimate] = useState(false);

  const normalizedCatalogRows = useMemo(() => {
    const seen = new Set();
    return (Array.isArray(catalogMatches) ? catalogMatches : [])
      .map((item) => {
        const cptCode = normalizeCode(item);
        const trayCost = Number(item?.trayCost ?? item?.tray_cost ?? 0);
        return {
          key: `catalog:${cptCode}`,
          cptCode,
          description: normalizeDescription(item),
          specialty: normalizeSpecialty(item),
          caseCount: normalizeCaseCount(item),
          source: 'CATALOG',
          trayCost: Number.isFinite(trayCost) ? trayCost : 0,
          raw: item
        };
      })
      .filter((r) => {
        if (!r.cptCode || seen.has(r.cptCode)) return false;
        seen.add(r.cptCode);
        return true;
      });
  }, [catalogMatches]);

  const normalizedMissingRows = useMemo(() => {
    const catalogCodes = new Set(normalizedCatalogRows.map((r) => r.cptCode));
    const seen = new Set();
    return (Array.isArray(missingCpts) ? missingCpts : [])
      .map((item) => {
        const cptCode = normalizeCode(item);
        return {
          key: `ai:${cptCode}`,
          cptCode,
          description: normalizeDescription(item),
          specialty: normalizeSpecialty(item),
          caseCount: normalizeCaseCount(item),
          source: 'AI_ESTIMATED',
          raw: item
        };
      })
      .filter((r) => {
        if (!r.cptCode || seen.has(r.cptCode)) return false;
        if (mode !== 'catalog' && catalogCodes.has(r.cptCode)) return false;
        seen.add(r.cptCode);
        return true;
      });
  }, [missingCpts, normalizedCatalogRows, mode]);

  useEffect(() => {
    if (!isOpen) return;

    const initialMap = {};
    if (Array.isArray(preloadedEstimates)) {
      preloadedEstimates.forEach((est) => {
        const code = normalizeCode(est);
        if (code && isValidEstimate(est)) {
          initialMap[code] = est;
        }
      });
    } else if (preloadedEstimates && typeof preloadedEstimates === 'object') {
      Object.entries(preloadedEstimates).forEach(([k, est]) => {
        const code = normalizeCode(est) || String(k).trim();
        if (code && isValidEstimate(est)) {
          initialMap[code] = est;
        }
      });
    }

    const preChecked = new Set();
    normalizedCatalogRows.forEach((r) => {
      if (r.trayCost > 0) preChecked.add(r.cptCode);
    });
    normalizedMissingRows.forEach((r) => {
      if (isValidEstimate(initialMap[r.cptCode])) {
        preChecked.add(r.cptCode);
      }
    });

    setEstimatesByCode(initialMap);
    setSelectedCodes(preChecked);
    setExpandedCodes(new Set());
    setLoading(false);
    setApplying(false);
    setError('');
    setWarnings([]);
    setHasRunEstimate(Object.keys(initialMap).length > 0);
  }, [isOpen, preloadedEstimates, normalizedCatalogRows, normalizedMissingRows]);

  const handleClose = useCallback(() => {
    if (applying) return;
    if (typeof onClose === 'function') onClose();
  }, [applying, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  const displayRows = useMemo(() => {
    const catRows = normalizedCatalogRows.map((row) => ({
      ...row,
      selectable: row.trayCost > 0,
      estimate: null
    }));
    const aiRows = normalizedMissingRows.map((row) => {
      const est = estimatesByCode[row.cptCode] || null;
      return {
        ...row,
        trayCost: est ? Number(est.trayCost) : null,
        selectable: isValidEstimate(est),
        estimate: est
      };
    });
    return [...catRows, ...aiRows];
  }, [normalizedCatalogRows, normalizedMissingRows, estimatesByCode]);

  const selectableCodes = useMemo(
    () => displayRows.filter((r) => r.selectable).map((r) => r.cptCode),
    [displayRows]
  );

  const selectedCount = useMemo(
    () => selectableCodes.filter((code) => selectedCodes.has(code)).length,
    [selectableCodes, selectedCodes]
  );

  const allSelected = selectableCodes.length > 0 && selectedCount === selectableCodes.length;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedCodes(new Set());
    } else {
      setSelectedCodes(new Set(selectableCodes));
    }
  };

  const toggleCode = (code) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleExpand = (code) => {
    setExpandedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleRunGemini = async () => {
    if (normalizedMissingRows.length === 0 || loading) return;
    setLoading(true);
    setError('');
    setWarnings([]);

    try {
      const payload = normalizedMissingRows.map((row) => ({
        cptCode: row.cptCode,
        description: row.description,
        specialty: row.specialty
      }));

      const result = await estimateCptTrayCosts(payload, { facilityId });
      const estList = Array.isArray(result?.estimates) ? result.estimates : [];
      const errList = Array.isArray(result?.errors) ? result.errors.filter(Boolean) : [];
      const nextMap = { ...estimatesByCode };
      const nextSelected = new Set(selectedCodes);

      estList.forEach((est) => {
        const code = normalizeCode(est);
        if (!code || !isValidEstimate(est)) return;
        nextMap[code] = {
          ...est,
          cptCode: code,
          source: est.source || 'AI_ESTIMATED'
        };
        nextSelected.add(code);
      });

      setEstimatesByCode(nextMap);
      setSelectedCodes(nextSelected);
      setWarnings(Array.isArray(result?.warnings) ? result.warnings.filter(Boolean) : []);
      setHasRunEstimate(true);

      if (errList.length > 0 && estList.length === 0) {
        setError(
          `Unable to fetch Gemini tray cost estimates: ${errList.join(' | ')}. Ensure the gemini-proxy Edge Function is deployed and configured with GEMINI_API_KEY. No placeholder numbers were substituted.`
        );
      } else if (errList.length > 0) {
        setError(`Some batches failed: ${errList.join(' | ')}`);
      } else if (estList.length === 0) {
        setError(
          'Gemini did not return any valid tray cost estimates for the selected CPT codes. Please verify the Edge Function deployment and try again.'
        );
      }
    } catch (err) {
      const msg = err?.message || String(err || 'Failed to estimate tray costs.');
      setError(
        `Unable to fetch Gemini tray cost estimates: ${msg}. Ensure the Gemini tray-cost Edge Function is deployed and configured with GEMINI_API_KEY. No placeholder numbers were substituted.`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (selectedCount === 0 || loading || applying) return;
    const selectedRows = displayRows.filter((r) => r.selectable && selectedCodes.has(r.cptCode));
    const catalogRows = selectedRows.filter((r) => r.source === 'CATALOG');
    const aiRows = selectedRows.filter((r) => r.source === 'AI_ESTIMATED');

    setApplying(true);
    setError('');
    try {
      if (typeof onApply === 'function') {
        await onApply({
          selectedRows,
          catalogRows,
          aiRows,
          estimatesByCode,
          actor
        });
      }
      if (typeof onClose === 'function') onClose();
    } catch (err) {
      setError(err?.message || 'Failed to apply selected tray costs.');
    } finally {
      setApplying(false);
    }
  };

  if (!isOpen) return null;

  const actualKeptCount = summary?.actualKeptCount;
  const hasManualOverrideWarning = Boolean(summary?.existingManualCost > 0);
  const showCatalogSummary = mode !== 'catalog' || normalizedCatalogRows.length > 0;
  const showSummaryGrid =
    actualKeptCount !== undefined || showCatalogSummary || normalizedMissingRows.length > 0;

  return (
    <div
      className="tce-overlay"
      onClick={handleClose}
      role="presentation"
    >
      <div
        className="tce-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tce-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="tce-header">
          <div className="tce-header-left">
            <div className="tce-icon-badge" aria-hidden="true">
              <Sparkles size={19} />
            </div>
            <div>
              <h3 id="tce-modal-title" className="tce-title">{title}</h3>
              {subtitle && <p className="tce-subtitle">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            className="tce-close-btn"
            onClick={handleClose}
            aria-label="Close tray cost estimate dialog"
            disabled={applying}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="tce-body">
          {/* Mandatory Amber Disclaimer */}
          <div className="tce-disclaimer" role="note">
            <AlertTriangle size={16} className="tce-disclaimer-icon" aria-hidden="true" />
            <div>
              {DISCLAIMER_TEXT}
              <span className="tce-disclaimer-meta">
                <ShieldCheck size={13} aria-hidden="true" /> Zero-PHI
              </span>
            </div>
          </div>

          {/* Single-case manual cost override warning */}
          {hasManualOverrideWarning && (
            <div className="tce-override-warning" role="alert">
              <AlertCircle size={16} className="tce-disclaimer-icon" aria-hidden="true" />
              <div>
                This case already has a recorded tray cost of{' '}
                <strong>{formatUsd(summary.existingManualCost)}</strong>. Applying an estimate will
                replace that value only after you click <strong>Apply Selected</strong> below.
              </div>
            </div>
          )}

          {/* Summary KPI Strip */}
          {showSummaryGrid && (
            <div className="tce-summary-grid">
              {actualKeptCount !== undefined && (
                <div className="tce-summary-card">
                  <span className="tce-summary-label">Actual / Manual Kept</span>
                  <span className="tce-summary-value">{actualKeptCount}</span>
                </div>
              )}
              {showCatalogSummary && (
                <div className="tce-summary-card is-teal">
                  <span className="tce-summary-label">Catalog Matches</span>
                  <span className="tce-summary-value">{normalizedCatalogRows.length}</span>
                </div>
              )}
              <div className="tce-summary-card is-amber">
                <span className="tce-summary-label">Missing / AI Queue</span>
                <span className="tce-summary-value">{normalizedMissingRows.length}</span>
              </div>
              <div className="tce-summary-card">
                <span className="tce-summary-label">Selected to Apply</span>
                <span className="tce-summary-value">{selectedCount}</span>
              </div>
            </div>
          )}

          {/* Action Bar */}
          <div className="tce-action-bar">
            <div className="tce-action-hint">
              {normalizedMissingRows.length > 0 ? (
                <span>
                  {normalizedMissingRows.length} unique CPT{' '}
                  {normalizedMissingRows.length === 1 ? 'code needs' : 'codes need'} a tray cost estimate.
                </span>
              ) : (
                <span>All CPT codes already have catalog tray costs available.</span>
              )}
            </div>
            {normalizedMissingRows.length > 0 && (
              <button
                type="button"
                className="tce-btn-estimate"
                onClick={handleRunGemini}
                disabled={loading || applying}
                aria-busy={loading}
              >
                {loading ? (
                  <>
                    <Loader2 size={15} className="tce-spin" aria-hidden="true" />
                    Estimating with Gemini…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} aria-hidden="true" />
                    {hasRunEstimate ? 'Re-estimate with Gemini (Zero-PHI)' : 'Estimate with Gemini (Zero-PHI)'}
                  </>
                )}
              </button>
            )}
          </div>

          {/* Errors & Warnings */}
          {error && (
            <div className="tce-error-banner" role="alert">
              <AlertTriangle size={16} className="tce-disclaimer-icon" aria-hidden="true" />
              <div>{error}</div>
            </div>
          )}

          {warnings.length > 0 && (
            <ul className="tce-warning-list">
              {warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}

          {/* Results Table */}
          {displayRows.length === 0 ? (
            <div className="tce-empty">
              No CPT codes are missing a tray cost in the current selection.
            </div>
          ) : (
            <div className="tce-table-wrap">
              <table className="tce-table">
                <thead>
                  <tr>
                    <th className="tce-col-check">
                      <input
                        type="checkbox"
                        className="tce-checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        disabled={selectableCodes.length === 0 || loading || applying}
                        aria-label="Select all available tray cost rows"
                      />
                    </th>
                    <th>CPT Code &amp; Description</th>
                    <th>Source</th>
                    <th className="num">Proposed Tray Cost</th>
                    <th className="num">Low–High Range</th>
                    <th>Confidence</th>
                    <th className="tce-col-expand" aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((row) => {
                    const isChecked = row.selectable && selectedCodes.has(row.cptCode);
                    const isExpanded = expandedCodes.has(row.cptCode);
                    const est = row.estimate;
                    const hasDetail = Boolean(
                      est &&
                        (est.rationale ||
                          (Array.isArray(est.items) && est.items.length > 0) ||
                          est.suppliesCost ||
                          est.medicationsCost ||
                          est.implantsCost)
                    );

                    return (
                      <React.Fragment key={row.key}>
                        <tr className="tce-row">
                          <td className="tce-col-check">
                            <input
                              type="checkbox"
                              className="tce-checkbox"
                              checked={isChecked}
                              onChange={() => toggleCode(row.cptCode)}
                              disabled={!row.selectable || loading || applying}
                              aria-label={`Select CPT ${row.cptCode}`}
                            />
                          </td>
                          <td>
                            <div className="tce-cpt-code">{row.cptCode}</div>
                            {row.description && (
                              <div className="tce-cpt-desc">{row.description}</div>
                            )}
                            {(row.specialty || row.caseCount !== null) && (
                              <div className="tce-cpt-meta">
                                {row.specialty && <span>{row.specialty}</span>}
                                {row.caseCount !== null && (
                                  <span className="tce-case-count">
                                    {row.caseCount} {row.caseCount === 1 ? 'case' : 'cases'}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td>
                            {row.source === 'CATALOG' ? (
                              <span className="tce-pill tce-pill-catalog">
                                <Database size={11} aria-hidden="true" />
                                Catalog
                              </span>
                            ) : est ? (
                              <span className="tce-pill tce-pill-ai">
                                <Sparkles size={11} aria-hidden="true" />
                                AI Est.
                              </span>
                            ) : (
                              <span className="tce-pill tce-pill-pending">Pending</span>
                            )}
                          </td>
                          <td className="num">
                            {row.trayCost !== null ? (
                              <span className="tce-cost-primary">{formatUsd(row.trayCost)}</span>
                            ) : (
                              <span className="tce-muted">—</span>
                            )}
                          </td>
                          <td className="num">
                            {est &&
                            Number.isFinite(Number(est.lowEstimate)) &&
                            Number.isFinite(Number(est.highEstimate)) ? (
                              <span className="tce-cost-range">
                                {formatUsd(est.lowEstimate)} – {formatUsd(est.highEstimate)}
                              </span>
                            ) : (
                              <span className="tce-muted">—</span>
                            )}
                          </td>
                          <td>{est ? renderConfidencePill(est.confidence) : <span className="tce-muted">—</span>}</td>
                          <td className="tce-col-expand">
                            {hasDetail ? (
                              <button
                                type="button"
                                className="tce-expand-btn"
                                onClick={() => toggleExpand(row.cptCode)}
                                aria-expanded={isExpanded}
                                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} rationale and breakdown for CPT ${row.cptCode}`}
                              >
                                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                        {hasDetail && isExpanded && (
                          <tr className="tce-detail-row">
                            <td colSpan={7}>
                              <div className="tce-detail-grid">
                                <div>
                                  <h4 className="tce-detail-section-title">Rationale</h4>
                                  <p className="tce-rationale">
                                    {est.rationale || 'No additional rationale provided.'}
                                  </p>
                                  {(Number(est.suppliesCost) > 0 ||
                                    Number(est.medicationsCost) > 0 ||
                                    Number(est.implantsCost) > 0) && (
                                    <div className="tce-subcosts">
                                      {Number(est.suppliesCost) > 0 && (
                                        <span>Ref. Supplies: {formatUsd(est.suppliesCost)}</span>
                                      )}
                                      {Number(est.medicationsCost) > 0 && (
                                        <span>Ref. Meds: {formatUsd(est.medicationsCost)}</span>
                                      )}
                                      {Number(est.implantsCost) > 0 && (
                                        <span>Ref. Implants: {formatUsd(est.implantsCost)}</span>
                                      )}
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <h4 className="tce-detail-section-title">Itemized Breakdown</h4>
                                  {Array.isArray(est.items) && est.items.length > 0 ? (
                                    <ul className="tce-items-list">
                                      {est.items.map((item, idx) => renderBreakdownItem(item, idx))}
                                    </ul>
                                  ) : (
                                    <p className="tce-rationale tce-muted">
                                      No itemized breakdown returned.
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="tce-footer">
          <div className="tce-footer-note">
            {mode === 'catalog'
              ? 'Selected estimates update the facility OT Extra Cost catalog only.'
              : 'Manual / non-zero tray costs are never silently overwritten.'}
          </div>
          <div className="tce-footer-actions">
            <button
              type="button"
              className="tce-btn-cancel"
              onClick={handleClose}
              disabled={applying}
            >
              Cancel
            </button>
            <button
              type="button"
              className="tce-btn-apply"
              onClick={handleApply}
              disabled={selectedCount === 0 || loading || applying}
              aria-busy={applying}
            >
              {applying ? (
                <>
                  <Loader2 size={14} className="tce-spin" aria-hidden="true" />
                  Applying…
                </>
              ) : (
                `Apply Selected (${selectedCount})`
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

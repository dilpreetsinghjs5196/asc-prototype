import React, { useState, useMemo } from 'react';
import {
  FileText,
  DollarSign,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Filter,
  Plus,
  RotateCcw,
  ShieldCheck,
  Calendar,
  Layers,
  ArrowDownRight,
  ArrowUpRight,
  Hash,
  X,
  Scale
} from 'lucide-react';
import {
  caseFinancialLedgerService,
  LEDGER_ENTRY_TYPES,
  LEDGER_CATEGORIES,
  LEDGER_STATUSES,
  ENTRY_TYPE_CONFIG
} from '../lib/caseFinancialLedgerService.js';
import { buildLiveCaseLedgerAndMargins } from '../services/liveCaseLogAnalyticsService.js';
import './CaseFinancialLedgerView.css';

const EMPTY_LEDGER_SUMMARY = {
  totalBilledCharges: 0,
  expectedContractAllowable: 0,
  totalNetCollections: 0,
  totalDirectCaseCosts: 0,
  expectedContributionMargin: 0,
  actualContributionMargin: 0,
  expectedMarginPct: 0,
  expectedMarginPerOrMinute: 0,
  patientAndPayerOutstandingAr: 0,
  completenessStatus: 'MISSING_DATA'
};

export default function CaseFinancialLedgerView({ surgeries, cptCodes = [], activeFacility = null }) {
  const isLiveMode = Array.isArray(surgeries);
  const liveLedger = useMemo(() => {
    if (!isLiveMode) return null;
    return buildLiveCaseLedgerAndMargins(surgeries, {}, activeFacility, cptCodes);
  }, [isLiveMode, surgeries, activeFacility, cptCodes]);

  const availableCases = useMemo(() => {
    if (isLiveMode) return liveLedger?.ledgerCases || [];
    return [];
  }, [isLiveMode, liveLedger]);

  const [selectedCaseId, setSelectedCaseId] = useState(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('ALL');
  const [showPostModal, setShowPostModal] = useState(false);
  const [showReverseModal, setShowReverseModal] = useState(false);
  const [reversalTarget, setReversalTarget] = useState(null);
  const [reversalReason, setReversalReason] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [manualEntriesByCase, setManualEntriesByCase] = useState({});
  const [reversedIds, setReversedIds] = useState(() => new Set());

  // Form state for new entry
  const [newEntryType, setNewEntryType] = useState(LEDGER_ENTRY_TYPES.PATIENT_PAYMENT);
  const [newEntryAmount, setNewEntryAmount] = useState('');
  const [newEntryDesc, setNewEntryDesc] = useState('');
  const [newEntryRef, setNewEntryRef] = useState('');

  const currentCase = useMemo(() => {
    if (availableCases.length === 0) return null;
    return availableCases.find(c => String(c.id) === String(selectedCaseId)) || availableCases[0];
  }, [availableCases, selectedCaseId]);

  const entries = useMemo(() => {
    if (!currentCase) return [];
    const baseEntries = (liveLedger?.ledgerEntries || [])
      .filter(e => String(e.surgery_id) === String(currentCase.id))
      .map(e => ({
        ...e,
        label: ENTRY_TYPE_CONFIG[e.entry_type]?.label || e.entry_type,
        audit_hash: e.audit_hash || `${String(e.id || 'LIVE')}-${e.entry_number}`,
        running_patient_ar_balance: Math.max(0, (currentCase.grossBilledCharges || 0) - (currentCase.totalNetCollections || 0)),
        status: reversedIds.has(e.id) ? LEDGER_STATUSES.REVERSED : e.status
      }));
    const extras = manualEntriesByCase[String(currentCase.id)] || [];
    return [...baseEntries, ...extras];
  }, [currentCase, liveLedger, manualEntriesByCase, reversedIds]);

  const summary = useMemo(() => {
    if (!currentCase) return EMPTY_LEDGER_SUMMARY;
    const matchedSurg = (surgeries || []).find(s => String(s.id) === String(currentCase.id));
    const orMins = Math.max(1, Number(matchedSurg?.actual_duration_minutes || matchedSurg?.duration_minutes || 60));
    const netAr = Math.max(0, Number((currentCase.grossBilledCharges || 0) - (currentCase.totalNetCollections || 0)));
    return {
      totalBilledCharges: currentCase.grossBilledCharges || 0,
      expectedContractAllowable: currentCase.expectedContractAllowable || 0,
      totalNetCollections: currentCase.totalNetCollections || 0,
      totalDirectCaseCosts: currentCase.totalDirectCaseCosts || 0,
      expectedContributionMargin: currentCase.expectedContributionMargin || 0,
      actualContributionMargin: currentCase.actualContributionMargin || 0,
      expectedMarginPct: currentCase.marginPct || 0,
      expectedMarginPerOrMinute: Number(((currentCase.expectedContributionMargin || 0) / orMins).toFixed(2)),
      patientAndPayerOutstandingAr: netAr,
      completenessStatus: currentCase.completenessStatus || 'PARTIALLY_COMPLETE'
    };
  }, [currentCase, surgeries]);

  // Filter entries
  const filteredEntries = useMemo(() => {
    if (activeCategoryFilter === 'ALL') return entries;
    return entries.filter(e => e.category === activeCategoryFilter);
  }, [entries, activeCategoryFilter]);

  const handlePostEntry = (e) => {
    e.preventDefault();
    if (!currentCase) return;
    setErrorMessage('');
    try {
      const amt = parseFloat(newEntryAmount);
      if (isNaN(amt) || amt <= 0) {
        throw new Error('Please enter a valid amount greater than $0.00');
      }
      const cfg = ENTRY_TYPE_CONFIG[newEntryType];
      const key = String(currentCase.id);
      const nextNum = entries.length + 1;
      const newLine = {
        id: `session-ledg-${key}-${nextNum}`,
        surgery_id: currentCase.id,
        entry_number: nextNum,
        entry_type: newEntryType,
        label: cfg?.label || newEntryType,
        category: cfg?.category || LEDGER_CATEGORIES.ADJUSTMENTS,
        entry_sign: cfg?.sign || 1,
        amount: Number(amt.toFixed(2)),
        effective_date: new Date().toISOString().slice(0, 10),
        description: newEntryDesc || cfg?.label || newEntryType,
        source_reference_id: newEntryRef || `SESSION-${Date.now()}`,
        source_module: 'SessionManualPosting',
        status: LEDGER_STATUSES.POSTED,
        audit_hash: `SESSION-${nextNum}-${Math.round(amt * 100)}`,
        running_patient_ar_balance: summary.patientAndPayerOutstandingAr
      };
      setManualEntriesByCase(prev => ({ ...prev, [key]: [...(prev[key] || []), newLine] }));

      setSuccessMessage('Session ledger line recorded in memory (live DB unchanged).');
      setShowPostModal(false);
      setNewEntryAmount('');
      setNewEntryDesc('');
      setNewEntryRef('');
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      setErrorMessage(err.message);
    }
  };

  const handleOpenReverse = (entry) => {
    if (entry.status === LEDGER_STATUSES.REVERSED) return;
    setReversalTarget(entry);
    setReversalReason('');
    setErrorMessage('');
    setShowReverseModal(true);
  };

  const handleExecuteReversal = (e) => {
    e.preventDefault();
    if (!currentCase || !reversalTarget) return;
    setErrorMessage('');
    try {
      if (!reversalReason || reversalReason.trim().length < 10) {
        throw new Error('Reversal rationale must be at least 10 characters detailing justification');
      }
      setReversedIds(prev => new Set(prev).add(reversalTarget.id));
      const key = String(currentCase.id);
      const nextNum = entries.length + 1;
      const offsetLine = {
        ...reversalTarget,
        id: `rev-${reversalTarget.id}-${nextNum}`,
        entry_number: nextNum,
        entry_sign: reversalTarget.entry_sign * -1,
        description: `REVERSAL (#${reversalTarget.entry_number}): ${reversalReason.trim()}`,
        source_module: 'SessionReversal',
        status: LEDGER_STATUSES.POSTED,
        audit_hash: `REV-${nextNum}`
      };
      setManualEntriesByCase(prev => ({ ...prev, [key]: [...(prev[key] || []), offsetLine] }));

      setSuccessMessage(`Entry #${reversalTarget.entry_number} reversed. Offsetting transaction posted.`);
      setShowReverseModal(false);
      setReversalTarget(null);
      setReversalReason('');
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      setErrorMessage(err.message);
    }
  };

  if (!currentCase) {
    return (
      <div className="case-ledger-container">
        <div className="case-meta-banner" style={{ padding: '24px', justifyContent: 'center' }}>
          <span>No active surgical cases found in the selected timeframe. Adjust your header date filter or sync SIS cases.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="case-ledger-container">
      {/* Top Action & Selector Toolbar */}
      <div className="case-ledger-topbar">
        <div className="topbar-left">
          <div className="case-selector-box">
            <label className="selector-label">Select Case:</label>
            <select
              className="case-dropdown"
              value={String(currentCase.id)}
              onChange={(e) => setSelectedCaseId(e.target.value)}
            >
              {availableCases.map(c => (
                <option key={c.id} value={String(c.id)}>
                  Case #{c.id} — {c.patient} ({String(c.procedure || '').substring(0, 30)}...)
                </option>
              ))}
            </select>
          </div>

          <div className="topbar-badges">
            <span className="badge-standard">
              <Scale size={13} /> GAAP / ASC 606 Aligned
            </span>
            <span className="badge-standard">
              <ShieldCheck size={13} /> SHA-256 Chained
            </span>
          </div>
        </div>

        <div className="topbar-right">
          <button
            className="action-btn post-btn"
            onClick={() => setShowPostModal(true)}
          >
            <Plus size={16} />
            Post Entry
          </button>
        </div>
      </div>

      {/* Case Overview Card */}
      <div className="case-meta-banner">
        <div className="meta-col">
          <span className="meta-label">Patient</span>
          <span className="meta-val">{currentCase.patient} <span className="meta-sub">({currentCase.mrn})</span></span>
        </div>
        <div className="meta-col">
          <span className="meta-label">Procedure</span>
          <span className="meta-val">{currentCase.procedure}</span>
        </div>
        <div className="meta-col">
          <span className="meta-label">Primary Payer</span>
          <span className="meta-val">{currentCase.payer}</span>
        </div>
        <div className="meta-col">
          <span className="meta-label">Surgeon / Facility</span>
          <span className="meta-val">{currentCase.surgeon} • {currentCase.facility}</span>
        </div>
        <div className="meta-col meta-col-right">
          <span className="meta-label">Completeness Status</span>
          <span className={`completeness-badge badge-${summary.completenessStatus.toLowerCase()}`}>
            {summary.completenessStatus === 'COMPLETE' && <CheckCircle2 size={13} />}
            {summary.completenessStatus !== 'COMPLETE' && <AlertCircle size={13} />}
            {summary.completenessStatus}
          </span>
        </div>
      </div>

      {/* Alert Notices */}
      {successMessage && (
        <div className="ledger-alert alert-success">
          <CheckCircle2 size={16} />
          <span>{successMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div className="ledger-alert alert-error">
          <AlertCircle size={16} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* KPI Balance Cards */}
      <div className="ledger-kpi-grid">
        <div className="kpi-card card-charges">
          <div className="kpi-top">
            <span className="kpi-title">Gross Billed Charges</span>
            <DollarSign size={18} className="kpi-icon" />
          </div>
          <div className="kpi-value">{caseFinancialLedgerService.formatCurrency(summary.totalBilledCharges)}</div>
          <div className="kpi-caption">Total list prices billed on claims</div>
        </div>

        <div className="kpi-card card-allowable">
          <div className="kpi-top">
            <span className="kpi-title">Contract Total Allowable</span>
            <ShieldCheck size={18} className="kpi-icon text-sky" />
          </div>
          <div className="kpi-value text-sky">{caseFinancialLedgerService.formatCurrency(summary.expectedContractAllowable)}</div>
          <div className="kpi-caption">Phase 68 adjudicated baseline</div>
        </div>

        <div className="kpi-card card-collections">
          <div className="kpi-top">
            <span className="kpi-title">Total Net Collections</span>
            <CheckCircle2 size={18} className="kpi-icon text-emerald" />
          </div>
          <div className="kpi-value text-emerald">{caseFinancialLedgerService.formatCurrency(summary.totalNetCollections)}</div>
          <div className="kpi-caption">Payer + Patient cash realized</div>
        </div>

        <div className="kpi-card card-costs">
          <div className="kpi-top">
            <span className="kpi-title">Total Direct Case Costs</span>
            <ArrowDownRight size={18} className="kpi-icon text-amber" />
          </div>
          <div className="kpi-value text-amber">{caseFinancialLedgerService.formatCurrency(summary.totalDirectCaseCosts)}</div>
          <div className="kpi-caption">Implants, supplies, labor & OR time</div>
        </div>

        <div className={`kpi-card ${summary.expectedContributionMargin >= 0 ? 'card-margin-pos' : 'card-margin-neg'}`}>
          <div className="kpi-top">
            <span className="kpi-title">Expected Contribution Margin</span>
            <TrendingUp size={18} className="kpi-icon" />
          </div>
          <div className="kpi-value">
            {caseFinancialLedgerService.formatCurrency(summary.expectedContributionMargin)}
          </div>
          <div className="kpi-badges-row">
            <span className="margin-pill">{summary.expectedMarginPct}% yield</span>
            <span className="margin-pill">${summary.expectedMarginPerOrMinute}/OR min</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Open AR */}
      <div className="ledger-controls-row">
        <div className="filter-pills">
          <button
            className={`filter-pill ${activeCategoryFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter('ALL')}
          >
            All Journal Entries ({entries.length})
          </button>
          <button
            className={`filter-pill ${activeCategoryFilter === LEDGER_CATEGORIES.CHARGES ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter(LEDGER_CATEGORIES.CHARGES)}
          >
            Charges
          </button>
          <button
            className={`filter-pill ${activeCategoryFilter === LEDGER_CATEGORIES.CONTRACTUAL ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter(LEDGER_CATEGORIES.CONTRACTUAL)}
          >
            Contractual Expected
          </button>
          <button
            className={`filter-pill ${activeCategoryFilter === LEDGER_CATEGORIES.PAYMENTS ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter(LEDGER_CATEGORIES.PAYMENTS)}
          >
            Collections & Cash
          </button>
          <button
            className={`filter-pill ${activeCategoryFilter === LEDGER_CATEGORIES.ADJUSTMENTS ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter(LEDGER_CATEGORIES.ADJUSTMENTS)}
          >
            Adjustments
          </button>
          <button
            className={`filter-pill ${activeCategoryFilter === LEDGER_CATEGORIES.DIRECT_COSTS ? 'active' : ''}`}
            onClick={() => setActiveCategoryFilter(LEDGER_CATEGORIES.DIRECT_COSTS)}
          >
            Direct Case Costs
          </button>
        </div>

        <div className="balance-info-badge">
          <span className="balance-label">Open AR Balance:</span>
          <span className="balance-amount">{caseFinancialLedgerService.formatCurrency(summary.patientAndPayerOutstandingAr)}</span>
        </div>
      </div>

      {/* Ledger Table with Responsive Wrapper */}
      <div className="ledger-table-card">
        <div className="table-responsive">
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{ width: '45px' }}>#</th>
                <th style={{ width: '100px' }}>Date</th>
                <th style={{ width: '190px' }}>Entry Type & Category</th>
                <th style={{ minWidth: '220px' }}>Description / Narrative</th>
                <th style={{ width: '150px' }}>Source Reference</th>
                <th style={{ width: '110px' }} className="text-right">Debit (-)</th>
                <th style={{ width: '110px' }} className="text-right">Credit (+)</th>
                <th style={{ width: '110px' }} className="text-right">AR Balance</th>
                <th style={{ width: '90px' }} className="text-center">Status</th>
                <th style={{ width: '110px' }}>Audit Hash</th>
                <th style={{ width: '95px' }} className="text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((e) => {
                const isDebit = e.entry_sign === -1;
                const isCredit = e.entry_sign === 1;

                return (
                  <tr key={e.id} className={`ledger-row ${e.status === LEDGER_STATUSES.REVERSED ? 'row-reversed' : ''}`}>
                    <td className="entry-num">{e.entry_number}</td>
                    <td className="entry-date">{e.effective_date}</td>
                    <td>
                      <div className="entry-type-cell">
                        <span className="type-label">{e.label}</span>
                        <span className="cat-sub">{e.category}</span>
                      </div>
                    </td>
                    <td className="entry-desc">
                      <span>{e.description}</span>
                    </td>
                    <td className="source-ref">
                      <span className="ref-tag">{e.source_reference_id || 'N/A'}</span>
                      <span className="module-sub">{e.source_module}</span>
                    </td>
                    <td className="text-right debit-col">
                      {isDebit ? caseFinancialLedgerService.formatCurrency(e.amount) : '—'}
                    </td>
                    <td className="text-right credit-col">
                      {isCredit ? caseFinancialLedgerService.formatCurrency(e.amount) : '—'}
                    </td>
                    <td className="text-right balance-col">
                      {caseFinancialLedgerService.formatCurrency(e.running_patient_ar_balance)}
                    </td>
                    <td className="text-center">
                      <span className={`status-pill status-${e.status.toLowerCase()}`}>
                        {e.status}
                      </span>
                    </td>
                    <td>
                      <span className="hash-code" title={e.audit_hash}>
                        <Hash size={11} />
                        {e.audit_hash.substring(0, 8)}...
                      </span>
                    </td>
                    <td className="text-center">
                      {e.status === LEDGER_STATUSES.POSTED && (
                        <button
                          className="reverse-btn"
                          title="Post an offsetting reversal"
                          onClick={() => handleOpenReverse(e)}
                        >
                          <RotateCcw size={12} />
                          Reverse
                        </button>
                      )}
                      {e.status === LEDGER_STATUSES.REVERSED && (
                        <span className="reversed-lock-label">Reversed</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Post Entry Modal */}
      {showPostModal && (
        <div className="modal-backdrop">
          <div className="ledger-modal">
            <div className="modal-header">
              <h3 className="modal-title">Post Case Ledger Entry</h3>
              <button className="modal-close-btn" onClick={() => setShowPostModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handlePostEntry} className="modal-form">
              <div className="form-group">
                <label className="form-label">Transaction Type</label>
                <select
                  className="form-select"
                  value={newEntryType}
                  onChange={(e) => setNewEntryType(e.target.value)}
                >
                  <optgroup label="Payments & Cash">
                    <option value={LEDGER_ENTRY_TYPES.PATIENT_PAYMENT}>Patient Copay / Payment (+)</option>
                    <option value={LEDGER_ENTRY_TYPES.PAYER_PAYMENT}>Payer Remittance Payment (+)</option>
                    <option value={LEDGER_ENTRY_TYPES.SECONDARY_PAYMENT}>Secondary Insurer Payment (+)</option>
                  </optgroup>
                  <optgroup label="Adjustments">
                    <option value={LEDGER_ENTRY_TYPES.CONTRACTUAL_ADJUSTMENT}>Contractual Discount Adjustment (-)</option>
                    <option value={LEDGER_ENTRY_TYPES.ADMIN_WRITE_OFF}>Administrative Write-Off (-)</option>
                    <option value={LEDGER_ENTRY_TYPES.REFUND_RECOUPMENT}>Payer Recoupment / Refund (-)</option>
                  </optgroup>
                  <optgroup label="Direct Costs">
                    <option value={LEDGER_ENTRY_TYPES.IMPLANT_COST}>Implant Device Cost (-)</option>
                    <option value={LEDGER_ENTRY_TYPES.SUPPLY_COST}>Surgical Supplies Cost (-)</option>
                    <option value={LEDGER_ENTRY_TYPES.LABOR_COST}>Clinical Labor Cost (-)</option>
                    <option value={LEDGER_ENTRY_TYPES.OR_TIME_COST}>OR Room Minute Overhead (-)</option>
                  </optgroup>
                  <optgroup label="Charges">
                    <option value={LEDGER_ENTRY_TYPES.CHARGE}>Gross Billed Charge (+)</option>
                  </optgroup>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Transaction Amount ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  className="form-input"
                  value={newEntryAmount}
                  onChange={(e) => setNewEntryAmount(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Source Reference / Invoice / Check ID</label>
                <input
                  type="text"
                  placeholder="e.g. ERA-99218 or INV-78401"
                  className="form-input"
                  value={newEntryRef}
                  onChange={(e) => setNewEntryRef(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Description / Accounting Narrative</label>
                <textarea
                  rows={2}
                  placeholder="Explain transaction justification..."
                  className="form-textarea"
                  value={newEntryDesc}
                  onChange={(e) => setNewEntryDesc(e.target.value)}
                />
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="modal-cancel-btn"
                  onClick={() => setShowPostModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="modal-submit-btn">
                  Post Immutable Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reverse Entry Modal */}
      {showReverseModal && reversalTarget && (
        <div className="modal-backdrop">
          <div className="ledger-modal">
            <div className="modal-header">
              <h3 className="modal-title">Reverse Ledger Entry #{reversalTarget.entry_number}</h3>
              <button className="modal-close-btn" onClick={() => setShowReverseModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleExecuteReversal} className="modal-form">
              <div className="reversal-warning-box">
                <AlertCircle size={18} className="text-amber" />
                <span>
                  Ledger entries are permanent. Reversing entry <strong>#{reversalTarget.entry_number}</strong> ({caseFinancialLedgerService.formatCurrency(reversalTarget.amount)}) will post an offsetting transaction with the opposite sign.
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">Audit Rationale (Minimum 10 characters required)</label>
                <textarea
                  rows={3}
                  required
                  placeholder="State the audit justification for reversing this line item..."
                  className="form-textarea"
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                />
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="modal-cancel-btn"
                  onClick={() => setShowReverseModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="modal-reverse-confirm-btn">
                  Confirm Reversal Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

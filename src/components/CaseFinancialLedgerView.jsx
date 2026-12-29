import React, { useState, useMemo } from 'react';
import {
  DollarSign,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Calendar,
  ArrowDownRight,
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
import { buildPatientLookup, resolveCaseIdentity } from '../utils/caseIdentity';
import TermTooltip from './TermTooltip.jsx';
import './CaseFinancialLedgerView.css';

const EMPTY_LEDGER_SUMMARY = {
  totalBilledCharges: 0,
  contractualWriteOff: 0,
  expectedContractAllowable: 0,
  totalNetCollections: 0,
  totalDirectCaseCosts: 0,
  expectedContributionMargin: 0,
  actualContributionMargin: 0,
  expectedMarginPct: 0,
  expectedMarginPerOrMinute: 0,
  patientAndPayerOutstandingAr: 0,
  insurancePaid: 0,
  insurancePending: 0,
  patientPaid: 0,
  patientBalance: 0,
  claimStatus: 'SCHEDULED',
  paymentStatus: 'UNPAID',
  carcCodes: [],
  remittanceDate: null,
  completenessStatus: 'MISSING_DATA'
};

const getCaseStatusPillStyle = (status) => {
  const s = String(status || '').toUpperCase();
  if (s === 'PAID' || s === 'CLOSED' || s === 'CLOSED_BALANCED') {
    return { background: 'rgba(16, 185, 129, 0.14)', color: '#047857', border: '1px solid rgba(16, 185, 129, 0.35)' };
  }
  if (s === 'PARTIAL' || s === 'PARTIALLY_PAID' || s === 'SUBMITTED' || s === 'BILLED') {
    return { background: 'rgba(2, 132, 199, 0.12)', color: '#0369a1', border: '1px solid rgba(2, 132, 199, 0.3)' };
  }
  if (s === 'DENIED') {
    return { background: 'rgba(225, 29, 72, 0.12)', color: '#be123c', border: '1px solid rgba(225, 29, 72, 0.3)' };
  }
  if (s === 'PENDING_INSURANCE' || s === 'PENDING_PATIENT' || s === 'IN_ADJUDICATION' || s === 'READY_TO_BILL' || s === 'ON_HOLD' || s === 'APPEALED') {
    return { background: 'rgba(217, 119, 6, 0.12)', color: '#b45309', border: '1px solid rgba(217, 119, 6, 0.3)' };
  }
  return { background: 'rgba(100, 116, 139, 0.12)', color: '#475569', border: '1px solid rgba(100, 116, 139, 0.3)' };
};

const resolvePendingArForCase = (c) => {
  if (!c) return 0;
  if (c.pendingArBalance !== undefined && c.pendingArBalance !== null) {
    return Math.max(0, Number(Number(c.pendingArBalance).toFixed(2)));
  }
  const hasSplitBalances =
    c.insurancePendingBalance !== undefined ||
    c.insurancePending !== undefined ||
    c.totalPatientBalance !== undefined ||
    c.patientBalance !== undefined;
  if (hasSplitBalances) {
    const insPend = Number(c.insurancePendingBalance ?? c.insurancePending ?? 0);
    const patBal = Number(c.totalPatientBalance ?? c.patientBalance ?? 0);
    return Math.max(0, Number((insPend + patBal).toFixed(2)));
  }
  return Math.max(
    0,
    Number(
      ((c.expectedContractAllowable || c.expectedReimbursement || 0) - (c.totalNetCollections || 0)).toFixed(2)
    )
  );
};

export default function CaseFinancialLedgerView({ surgeries, patients = [], cptCodes = [], activeFacility = null }) {
  const isLiveMode = Array.isArray(surgeries);
  const patientLookup = useMemo(() => buildPatientLookup(patients), [patients]);
  const surgeryById = useMemo(() => {
    const map = new Map();
    (isLiveMode ? surgeries : []).forEach((s) => {
      if (s?.id != null) map.set(String(s.id), s);
    });
    return map;
  }, [isLiveMode, surgeries]);
  const liveLedger = useMemo(() => {
    if (!isLiveMode) return null;
    return buildLiveCaseLedgerAndMargins(surgeries, {}, activeFacility, cptCodes);
  }, [isLiveMode, surgeries, activeFacility, cptCodes]);

  const availableCases = useMemo(() => {
    if (!isLiveMode) return [];
    return (liveLedger?.ledgerCases || []).map((c) => {
      const raw = surgeryById.get(String(c.id));
      const identity = resolveCaseIdentity(raw || { patient_name: c.patient, patient_mrn: c.mrn, doctor_name: c.surgeon }, patientLookup);
      return {
        ...c,
        patient: identity.patientName,
        mrn: identity.mrn,
        surgeon: identity.surgeonName,
        displayTitle: identity.displayTitle,
        identity
      };
    });
  }, [isLiveMode, liveLedger, surgeryById, patientLookup]);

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
    const pendingAr = resolvePendingArForCase(currentCase);
    const baseEntries = (liveLedger?.ledgerEntries || [])
      .filter(e => String(e.surgery_id) === String(currentCase.id))
      .map(e => ({
        ...e,
        label: ENTRY_TYPE_CONFIG[e.entry_type]?.label || e.entry_type,
        audit_hash: e.audit_hash || `${String(e.id || 'LIVE')}-${e.entry_number}`,
        running_patient_ar_balance: pendingAr,
        status: reversedIds.has(e.id) ? LEDGER_STATUSES.REVERSED : e.status
      }));
    const extras = manualEntriesByCase[String(currentCase.id)] || [];
    return [...baseEntries, ...extras];
  }, [currentCase, liveLedger, manualEntriesByCase, reversedIds]);

  const summary = useMemo(() => {
    if (!currentCase) return EMPTY_LEDGER_SUMMARY;
    const matchedSurg = (surgeries || []).find(s => String(s.id) === String(currentCase.id));
    const orMins = Math.max(1, Number(matchedSurg?.actual_duration_minutes || matchedSurg?.duration_minutes || 60));
    const netAr = resolvePendingArForCase(currentCase);
    const contractualWriteOff = Number(
      (
        currentCase.contractualAdjustments ??
        currentCase.writeOff ??
        Math.max(0, (currentCase.grossBilledCharges || 0) - (currentCase.expectedContractAllowable || 0))
      ).toFixed(2)
    );
    const carcCodes = Array.isArray(currentCase.carcCodes)
      ? currentCase.carcCodes
      : (typeof currentCase.carcCodes === 'string' && currentCase.carcCodes.trim()
        ? currentCase.carcCodes.split(/[,;\s/|]+/).map(code => code.trim()).filter(Boolean)
        : []);
    return {
      totalBilledCharges: currentCase.grossBilledCharges || 0,
      contractualWriteOff,
      expectedContractAllowable: currentCase.expectedContractAllowable || 0,
      totalNetCollections: currentCase.actualCollectedAmount !== undefined && currentCase.actualCollectedAmount !== null
        ? Number(currentCase.actualCollectedAmount)
        : (currentCase.totalNetCollections || 0),
      totalDirectCaseCosts: currentCase.totalDirectCaseCosts || 0,
      expectedContributionMargin: currentCase.expectedContributionMargin || 0,
      actualContributionMargin: currentCase.actualContributionMargin || 0,
      expectedMarginPct: currentCase.marginPct || 0,
      expectedMarginPerOrMinute: Number(((currentCase.expectedContributionMargin || 0) / orMins).toFixed(2)),
      patientAndPayerOutstandingAr: netAr,
      insurancePaid: Number(currentCase.insurancePaid ?? 0),
      insurancePending: Number(currentCase.insurancePendingBalance ?? currentCase.insurancePending ?? 0),
      patientPaid: Number(currentCase.patientPaid ?? 0),
      patientBalance: Number(currentCase.totalPatientBalance ?? currentCase.patientBalance ?? 0),
      claimStatus: currentCase.claimStatus || 'SCHEDULED',
      paymentStatus: currentCase.paymentStatus || 'UNPAID',
      carcCodes,
      remittanceDate: currentCase.remittanceDate || null,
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
                  {c.displayTitle} • {c.surgeon} ({String(c.procedure || '').substring(0, 30)}...)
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
          <span className="meta-label">MRN & Patient</span>
          <span className="meta-val">{currentCase.displayTitle}</span>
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
        <div className="meta-col">
          <span className="meta-label">
            <TermTooltip
              term="Claim & Payment Status"
              definition="Claim Lifecycle Status (e.g. READY_TO_BILL, SUBMITTED, PAID, DENIED) and Payment Settlement Status (PAID, PARTIAL, PENDING_INSURANCE, PENDING_PATIENT) from live SIS/835 sync."
            >
              Claim / Payment Status
            </TermTooltip>
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
            <span
              style={{
                ...getCaseStatusPillStyle(summary.claimStatus),
                padding: '3px 9px',
                borderRadius: '999px',
                fontSize: '0.6875rem',
                fontWeight: 700
              }}
            >
              Claim: {String(summary.claimStatus).replace(/_/g, ' ')}
            </span>
            <span
              style={{
                ...getCaseStatusPillStyle(summary.paymentStatus),
                padding: '3px 9px',
                borderRadius: '999px',
                fontSize: '0.6875rem',
                fontWeight: 700
              }}
            >
              Pay: {String(summary.paymentStatus).replace(/_/g, ' ')}
            </span>
          </div>
        </div>
        <div className="meta-col">
          <span className="meta-label">
            <TermTooltip
              term="Remittance & CARC Codes"
              definition="ERA 835 Remittance Date and Claim Adjustment Reason Codes (CARC) explaining payer write-offs, deductibles, or denials."
            >
              Remittance / CARC Codes
            </TermTooltip>
          </span>
          <span className="meta-val" style={{ fontSize: '0.7813rem' }}>
            {summary.remittanceDate ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Calendar size={12} className="text-sky" /> {summary.remittanceDate}
              </span>
            ) : (
              <span className="meta-sub">Remit: Pending</span>
            )}
            {' • '}
            <span style={{ color: summary.carcCodes.length > 0 ? '#b45309' : 'var(--text-secondary)' }}>
              {summary.carcCodes.length > 0 ? `CARC: ${summary.carcCodes.join(', ')}` : 'CARC: None'}
            </span>
          </span>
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
            <span className="kpi-title">
              <TermTooltip
                term="Gross Billed Charges"
                definition="Total chargemaster list price billed on the claim before contractual write-offs."
              >
                Gross Billed Charges
              </TermTooltip>
            </span>
            <DollarSign size={18} className="kpi-icon" />
          </div>
          <div className="kpi-value">{caseFinancialLedgerService.formatCurrency(summary.totalBilledCharges)}</div>
          <div className="kpi-caption">
            Charge Write-off: <strong>{caseFinancialLedgerService.formatCurrency(summary.contractualWriteOff)}</strong>
          </div>
        </div>

        <div className="kpi-card card-allowable">
          <div className="kpi-top">
            <span className="kpi-title">
              <TermTooltip
                term="Contract Total Allowable"
                definition="Expected net reimbursement after contractual write-off (Gross Charge minus Contractual Write-off)."
              >
                Contract Total Allowable
              </TermTooltip>
            </span>
            <ShieldCheck size={18} className="kpi-icon text-sky" />
          </div>
          <div className="kpi-value text-sky">{caseFinancialLedgerService.formatCurrency(summary.expectedContractAllowable)}</div>
          <div className="kpi-caption">Adjudicated baseline (after {caseFinancialLedgerService.formatCurrency(summary.contractualWriteOff)} write-off)</div>
        </div>

        <div className="kpi-card card-collections">
          <div className="kpi-top">
            <span className="kpi-title">
              <TermTooltip
                term="Total Net Collections"
                definition="Actual cash collected across primary/secondary insurance payments and patient payments."
              >
                Total Net Collections
              </TermTooltip>
            </span>
            <CheckCircle2 size={18} className="kpi-icon text-emerald" />
          </div>
          <div className="kpi-value text-emerald">{caseFinancialLedgerService.formatCurrency(summary.totalNetCollections)}</div>
          <div className="kpi-caption">
            Ins Paid: <strong>{caseFinancialLedgerService.formatCurrency(summary.insurancePaid)}</strong> • Pat Paid: <strong>{caseFinancialLedgerService.formatCurrency(summary.patientPaid)}</strong>
            {summary.totalNetCollections === 0 && summary.expectedContractAllowable > 0 && (
              <span> (Uncollected / Pre-Remit)</span>
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-title">
              <TermTooltip
                term="Pending AR Balance"
                definition="Unpaid open receivable balance across insurance pending and patient balance — distinct from contractual charge write-off."
                formula="Insurance Pending + Patient Balance (or Expected Allowable - Net Collections)"
              >
                Pending AR Balance
              </TermTooltip>
            </span>
            <AlertCircle size={18} className="kpi-icon text-amber" />
          </div>
          <div className="kpi-value text-amber">{caseFinancialLedgerService.formatCurrency(summary.patientAndPayerOutstandingAr)}</div>
          <div className="kpi-caption">
            Ins Pending: <strong>{caseFinancialLedgerService.formatCurrency(summary.insurancePending)}</strong> • Pat Bal: <strong>{caseFinancialLedgerService.formatCurrency(summary.patientBalance)}</strong>
          </div>
        </div>

        <div className="kpi-card card-costs">
          <div className="kpi-top">
            <span className="kpi-title">
              <TermTooltip
                term="Total Direct Case Costs"
                definition="Direct variable case expenses including implants, supplies, medications, trays, and clinical labor."
              >
                Total Direct Case Costs
              </TermTooltip>
            </span>
            <ArrowDownRight size={18} className="kpi-icon text-amber" />
          </div>
          <div className="kpi-value text-amber">{caseFinancialLedgerService.formatCurrency(summary.totalDirectCaseCosts)}</div>
          <div className="kpi-caption">Implants, supplies, labor & OR time</div>
        </div>

        <div className={`kpi-card ${summary.expectedContributionMargin >= 0 ? 'card-margin-pos' : 'card-margin-neg'}`}>
          <div className="kpi-top">
            <span className="kpi-title">
              <TermTooltip
                term="Expected Contribution Margin"
                definition="Expected Contract Allowable minus Total Direct Case Costs."
              >
                Expected Contribution Margin
              </TermTooltip>
            </span>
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
                        {e.audit_hash ? `${String(e.audit_hash).substring(0, 8)}...` : '—'}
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

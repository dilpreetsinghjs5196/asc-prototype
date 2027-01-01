import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  DollarSign,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  Search,
  X,
  Download,
  Eye,
  RefreshCw,
  Send,
  ShieldAlert,
  Receipt
} from 'lucide-react';
import {
  claimsService,
  CLAIM_LIFECYCLE_STATUSES,
  CLAIM_STATUS_CONFIG,
  BILLING_FORMATS,
  ASC_REVENUE_CODES
} from '../lib/claimsService';
import { buildLiveRcmViewPayloads } from '../services/liveCaseLogAnalyticsService';
import { db } from '../lib/supabase';
import './ClaimsModelView.css';
import { secureLegacyCsvExport } from '../utils/secureExport';

const PAYMENT_STATUS_BADGE = {
  PAID: { label: 'Paid', cls: 'badge-emerald' },
  PARTIAL: { label: 'Partial', cls: 'badge-amber' },
  DENIED: { label: 'Denied', cls: 'badge-rose' },
  WRITEOFF: { label: 'Write-Off', cls: 'badge-slate' },
  PENDING_INSURANCE: { label: 'Pending Ins', cls: 'badge-sky' },
  PENDING_PATIENT: { label: 'Pending Pt', cls: 'badge-amber' },
  PENDING: { label: 'Pending', cls: 'badge-slate' }
};

export default function ClaimsModelView({
  surgeries = null,
  patients = [],
  cptCodes = [],
  payerContracts = [],
  staffList = [],
  activeFacility = null,
  onBillingUpdated = null
}) {
  const isLiveMode = Array.isArray(surgeries);
  const baseSampleData = useMemo(() => claimsService.getBaselineSampleData(), []);
  const livePayloads = useMemo(() => (
    isLiveMode ? buildLiveRcmViewPayloads(surgeries, patients, cptCodes, payerContracts, staffList) : null
  ), [isLiveMode, surgeries, patients, cptCodes, payerContracts, staffList]);
  const [activeTab, setActiveTab] = useState('all_claims');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [selectedPayer, setSelectedPayer] = useState('ALL');
  const [selectedFormat, setSelectedFormat] = useState('ALL');
  const [selectedClaim, setSelectedClaim] = useState(null);
  const [syncError, setSyncError] = useState(null);
  const [syncNotice, setSyncNotice] = useState(null);
  const [updatingClaimId, setUpdatingClaimId] = useState(null);

  const claims = isLiveMode ? (livePayloads?.claimsModel || []) : baseSampleData.claims;
  const auditHistory = isLiveMode ? [] : baseSampleData.auditHistory;

  const getClaimPaymentMeta = (c) => {
    const insurancePaid = Number(c.insurancePaidAmount ?? c.totalPaidAmount ?? 0);
    const patientBalance = Number(c.totalPatientBalance ?? 0);
    const insurancePending = Number(
      c.insurancePendingBalance ?? Math.max(0, Number(c.outstandingArBalance || 0) - patientBalance)
    );
    const patientPaid = Number(c.patientPaidAmount ?? 0);
    const patientPrepayment = Number(c.patientPrepaymentAmount ?? 0);
    const prepaymentDate = c.prepaymentDate ? String(c.prepaymentDate).slice(0, 10) : '';
    const prepaymentMethod = c.prepaymentMethod || '';
    const paymentStatus = c.payment_status || (
      c.rcmStatus === 'PAID' ? 'PAID' :
      c.rcmStatus === 'PARTIALLY_PAID' ? 'PARTIAL' :
      c.rcmStatus === 'DENIED' ? 'DENIED' : 'PENDING'
    );
    const carcCodes = c.carcCodes ? String(c.carcCodes).trim() : '';
    const remittanceDate = c.remittanceDate ? String(c.remittanceDate).slice(0, 10) : '';
    return {
      insurancePaid,
      insurancePending,
      patientPaid,
      patientPrepayment,
      prepaymentDate,
      prepaymentMethod,
      patientBalance,
      paymentStatus,
      carcCodes,
      remittanceDate
    };
  };

  const handleClaimStatusUpdate = async (claim, targetStatus) => {
    if (!isLiveMode || !claim?.surgeryId) return;
    setSyncError(null);
    setSyncNotice(null);
    setUpdatingClaimId(claim.id);
    try {
      const updated = await db.updateSurgeryBillingAndPayment(claim.surgeryId, {
        claim_status: targetStatus,
        facility_id: activeFacility?.id
      });
      const resolvedStatus = updated?.claim_status || targetStatus;
      const rcmMap = {
        SUBMITTED: 'IN_ADJUDICATION',
        BILLED: 'IN_ADJUDICATION',
        ON_HOLD: 'SCRUB_FAILED',
        APPEALED: 'APPEALED',
        READY_TO_BILL: 'READY_TO_TRANSMIT',
        PAID: 'PAID',
        DENIED: 'DENIED'
      };
      onBillingUpdated?.(claim.surgeryId, {
        claim_status: resolvedStatus,
        ...(updated || {})
      });
      if (selectedClaim && selectedClaim.id === claim.id) {
        setSelectedClaim(prev => prev ? {
          ...prev,
          claim_status: resolvedStatus,
          rcmStatus: rcmMap[resolvedStatus] || prev.rcmStatus
        } : prev);
      }
      setSyncNotice(`Claim ${claim.patientControlNumber} synced to status "${resolvedStatus}".`);
    } catch (err) {
      const msg = err?.message || 'Unable to update claim status.';
      const isRls = /row-level security|permission|policy|42501|unauthorized|forbidden/i.test(msg);
      setSyncError(
        isRls
          ? `Supabase RLS blocked claim update for ${claim.patientControlNumber} (${msg}). Sign in as a facility admin or authorized biller.`
          : `Failed to sync claim ${claim.patientControlNumber}: ${msg}`
      );
    } finally {
      setUpdatingClaimId(null);
    }
  };

  // Flattened Claim Lines for Tab 2
  const allClaimLines = useMemo(() => {
    return claims.flatMap(c => 
      c.lines.map(l => ({
        ...l,
        claimControlNumber: c.patientControlNumber,
        patientName: c.patientName,
        payerName: c.primaryPayerName,
        claimStatus: c.rcmStatus
      }))
    );
  }, [claims]);

  // Unique Payers for Filter
  const uniquePayers = useMemo(() => {
    const set = new Set(claims.map(c => c.primaryPayerName));
    return Array.from(set);
  }, [claims]);

  useEffect(() => {
    if (selectedPayer !== 'ALL' && !uniquePayers.includes(selectedPayer)) {
      setSelectedPayer('ALL');
    }
  }, [uniquePayers, selectedPayer]);

  // Filtered Claims
  const filteredClaims = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return claims.filter(c => {
      const matchesSearch = !q ||
        (c.patientControlNumber || '').toLowerCase().includes(q) ||
        (c.patientName || '').toLowerCase().includes(q) ||
        (c.procedureName || '').toLowerCase().includes(q) ||
        (c.primaryPayerName || '').toLowerCase().includes(q) ||
        (c.surgeonName || '').toLowerCase().includes(q) ||
        (Array.isArray(c.lines) && c.lines.some(l => String(l.cptCode || '').toLowerCase().includes(q))) ||
        (c.clearinghouseClaimId && c.clearinghouseClaimId.toLowerCase().includes(q)) ||
        (c.payerClaimControlNumber && c.payerClaimControlNumber.toLowerCase().includes(q));

      const matchesStatus = selectedStatus === 'ALL' || c.rcmStatus === selectedStatus;
      const matchesPayer = selectedPayer === 'ALL' || c.primaryPayerName === selectedPayer;
      const matchesFormat = selectedFormat === 'ALL' || c.billingFormat === selectedFormat;

      return matchesSearch && matchesStatus && matchesPayer && matchesFormat;
    }).sort((a, b) => {
      const aFin = Number(a.totalGrossCharge || 0) + Number(a.totalAllowedAmount || 0) + Number(a.totalPaidAmount || 0) + Number(a.outstandingArBalance || 0);
      const bFin = Number(b.totalGrossCharge || 0) + Number(b.totalAllowedAmount || 0) + Number(b.totalPaidAmount || 0) + Number(b.outstandingArBalance || 0);
      const aHasFin = aFin > 0 ? 1 : 0;
      const bHasFin = bFin > 0 ? 1 : 0;
      if (aHasFin !== bHasFin) return bHasFin - aHasFin;
      const dateCmp = String(b.dateOfService || '').localeCompare(String(a.dateOfService || ''));
      if (dateCmp !== 0) return dateCmp;
      return bFin - aFin;
    });
  }, [claims, searchTerm, selectedStatus, selectedPayer, selectedFormat]);

  // Executive KPIs (reactive to active filters)
  const kpis = useMemo(() => {
    return claimsService.calculateFacilityRcmKpis(filteredClaims);
  }, [filteredClaims]);

  // Filtered Lines for Tab 2
  const filteredLines = useMemo(() => {
    return allClaimLines.filter(l => {
      const matchesSearch = !searchTerm.trim() ||
        l.claimControlNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.cptCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.procedureDescription.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.patientName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (l.revenueCode && l.revenueCode.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesStatus = selectedStatus === 'ALL' || l.claimStatus === selectedStatus;
      const matchesPayer = selectedPayer === 'ALL' || l.payerName === selectedPayer;

      return matchesSearch && matchesStatus && matchesPayer;
    });
  }, [allClaimLines, searchTerm, selectedStatus, selectedPayer]);

  // Lifecycle Stage Counts for Visual Pipeline
  const pipelineStats = useMemo(() => {
    const stats = {
      preSubmission: { count: 0, amount: 0 },
      transmission: { count: 0, amount: 0 },
      adjudication: { count: 0, amount: 0 },
      paid: { count: 0, amount: 0 },
      denied: { count: 0, amount: 0 }
    };

    filteredClaims.forEach(c => {
      const gross = Number(c.totalGrossCharge || 0);
      const stage = CLAIM_STATUS_CONFIG[c.rcmStatus]?.stage;

      if (stage === 'PRE_SUBMISSION') {
        stats.preSubmission.count += 1;
        stats.preSubmission.amount += gross;
      } else if (stage === 'TRANSMISSION') {
        stats.transmission.count += 1;
        stats.transmission.amount += gross;
      } else if (stage === 'ADJUDICATION') {
        stats.adjudication.count += 1;
        stats.adjudication.amount += gross;
      } else if (stage === 'RESOLVED' && c.rcmStatus === CLAIM_LIFECYCLE_STATUSES.PAID) {
        stats.paid.count += 1;
        stats.paid.amount += Number(c.totalPaidAmount || 0);
      } else if (stage === 'DENIAL_APPEAL') {
        stats.denied.count += 1;
        stats.denied.amount += Number(c.outstandingArBalance || gross);
      }
    });

    return stats;
  }, [filteredClaims]);

  // Export CSV Handler
  const handleExportCsv = () => {
    const headers = [
      'Patient Control #',
      'Patient Name',
      'MRN',
      'DOS',
      'Procedure',
      'Payer',
      'Format',
      'RCM Status',
      'Gross Billed ($)',
      'Allowed ($)',
      'Paid ($)',
      'Insurance Paid ($)',
      'Insurance Pending ($)',
      'Patient Prepayment ($)',
      'Patient Paid ($)',
      'Patient Balance ($)',
      'Payment Status',
      'CARC Codes',
      'Remittance Date',
      'Contractual Write-Off ($)',
      'Outstanding AR ($)',
      'Clearinghouse Trace ID',
      'Payer ICN'
    ];

    const rows = filteredClaims.map(c => {
      const meta = getClaimPaymentMeta(c);
      return [
        `"${c.patientControlNumber}"`,
        `"${c.patientName}"`,
        c.patientMrn,
        c.dateOfService,
        `"${c.procedureName}"`,
        `"${c.primaryPayerName}"`,
        c.billingFormat,
        c.rcmStatus,
        c.totalGrossCharge,
        c.totalAllowedAmount,
        c.totalPaidAmount,
        meta.insurancePaid,
        meta.insurancePending,
        meta.patientPrepayment,
        meta.patientPaid,
        meta.patientBalance,
        meta.paymentStatus,
        `"${meta.carcCodes || ''}"`,
        `"${meta.remittanceDate || ''}"`,
        c.totalContractualAdjustment,
        c.outstandingArBalance,
        c.clearinghouseClaimId || 'N/A',
        c.payerClaimControlNumber || 'N/A'
      ];
    });

    // Server-authorized, audited, PHI-minimised export (src/utils/secureExport.js).
    secureLegacyCsvExport({ fileName: `claims_rcm_ledger_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, tableName: 'ClaimsModelView' });
  };

  return (
    <div className="claims-container">
      {/* Top Header Toolbar */}
      <div className="claims-topbar">
        <div className="topbar-left">
          <div className="header-icon-badge">
            <FileText size={22} className="text-emerald-600" />
          </div>
          <div>
            <h1 className="claims-title">Claims Management & RCM Lifecycle</h1>
            <p className="claims-subtitle">
              {isLiveMode
                ? `Live Claim Cohort (${claims.length} cases) • ${livePayloads?.has835Feed ? '835 / Payment Synced' : 'Pre-Bill Mode (No 835 Feed)'}`
                : 'UB-04 Institutional & CMS-1500 Adjudication, Clearinghouse Provenance & AR Ledger'}
            </p>
          </div>
        </div>

        <div className="topbar-right">
          <button onClick={handleExportCsv} className="action-btn export-btn" title="Export Claims to CSV">
            <Download size={15} className="text-emerald-600" />
            <span>Export Claims CSV</span>
          </button>
        </div>
      </div>

      {syncError && (
        <div
          role="alert"
          style={{
            background: 'rgba(244, 63, 94, 0.12)',
            border: '1px solid rgba(244, 63, 94, 0.4)',
            color: '#f43f5e',
            borderRadius: '8px',
            padding: '10px 14px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '0.8125rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} />
            <span>{syncError}</span>
          </div>
          <button type="button" onClick={() => setSyncError(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {syncNotice && (
        <div
          style={{
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            color: '#059669',
            borderRadius: '8px',
            padding: '10px 14px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '0.8125rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} />
            <span>{syncNotice}</span>
          </div>
          <button type="button" onClick={() => setSyncNotice(null)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI Cards Banner */}
      <div className="kpi-banner-grid">
        {/* KPI 1: Active Outstanding AR */}
        <div className="kpi-card highlight-card">
          <div className="kpi-header">
            <span className="kpi-label">Active Outstanding AR</span>
            <DollarSign size={16} className="text-sky-600" />
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value text-sky-600">
              ${kpis.totalActiveAr.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="kpi-meta-row mt-2">
            <span className="kpi-badge badge-sky">Billed: ${Number(kpis.totalBilledAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span className="kpi-subtext">{filteredClaims.length} of {claims.length} Claims</span>
          </div>
        </div>

        {/* KPI 2: Clean Claim Submission Rate */}
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Clean Claim Rate</span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value text-emerald-600">{kpis.cleanClaimRate}%</span>
          </div>
          <div className="kpi-meta-row">
            <span className="kpi-badge badge-emerald">Zero Scrub Edits</span>
            <span className="kpi-subtext">First-Pass Yield</span>
          </div>
        </div>

        {/* KPI 3: Pending Payer Adjudication */}
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">In Payer Adjudication</span>
            <Clock size={16} className="text-amber-600" />
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value text-amber-600">
              ${kpis.pendingAdjudicationAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="kpi-meta-row">
            <span className="kpi-badge badge-amber">277CA Acked</span>
            <span className="kpi-subtext">Awaiting 835 Remittance</span>
          </div>
        </div>

        {/* KPI 4: Denied / At-Risk AR */}
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Denied / At-Risk AR</span>
            <AlertCircle size={16} className="text-rose-600" />
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value text-rose-600">
              ${kpis.deniedAtRiskAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="kpi-meta-row">
            <span className="kpi-badge badge-rose">Action Required</span>
            <span className="kpi-subtext">CARC Denial Review</span>
          </div>
        </div>
      </div>

      {/* Visual RCM Lifecycle Pipeline Ribbon */}
      <div className="lifecycle-pipeline-card">
        <div className="pipeline-title-row">
          <span className="pipeline-title">Claim Lifecycle Velocity Pipeline</span>
          <span className="pipeline-sub">Real-Time Distribution Across RCM Adjudication Stages</span>
        </div>
        <div className="pipeline-grid">
          <div className="pipeline-stage">
            <div className="stage-header">
              <span className="stage-name">1. Pre-Submission</span>
              <span className="stage-count">{pipelineStats.preSubmission.count}</span>
            </div>
            <div className="stage-bar"><div className="stage-fill fill-slate" style={{ width: '100%' }}></div></div>
            <div className="stage-amt">${Number(pipelineStats.preSubmission.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>

          <div className="pipeline-stage">
            <div className="stage-header">
              <span className="stage-name">2. Transmission</span>
              <span className="stage-count">{pipelineStats.transmission.count}</span>
            </div>
            <div className="stage-bar"><div className="stage-fill fill-sky" style={{ width: '100%' }}></div></div>
            <div className="stage-amt">${Number(pipelineStats.transmission.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>

          <div className="pipeline-stage">
            <div className="stage-header">
              <span className="stage-name">3. Adjudication</span>
              <span className="stage-count">{pipelineStats.adjudication.count}</span>
            </div>
            <div className="stage-bar"><div className="stage-fill fill-amber" style={{ width: '100%' }}></div></div>
            <div className="stage-amt">${Number(pipelineStats.adjudication.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>

          <div className="pipeline-stage">
            <div className="stage-header">
              <span className="stage-name">4. Paid & Settled</span>
              <span className="stage-count">{pipelineStats.paid.count}</span>
            </div>
            <div className="stage-bar"><div className="stage-fill fill-emerald" style={{ width: '100%' }}></div></div>
            <div className="stage-amt">${Number(pipelineStats.paid.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>

          <div className="pipeline-stage">
            <div className="stage-header">
              <span className="stage-name">5. Denied / Appeals</span>
              <span className="stage-count">{pipelineStats.denied.count}</span>
            </div>
            <div className="stage-bar"><div className="stage-fill fill-rose" style={{ width: '100%' }}></div></div>
            <div className="stage-amt">${Number(pipelineStats.denied.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>
        </div>
      </div>

      {/* Tab Navigation Strip (Row 1) */}
      <div className="claims-tabs-bar">
        <div className="tab-navigation">
          <button
            className={`tab-btn ${activeTab === 'all_claims' ? 'active' : ''}`}
            onClick={() => { setActiveTab('all_claims'); setSelectedStatus('ALL'); }}
          >
            <FileText size={15} />
            <span>All Claims Master ({claims.length})</span>
          </button>
          <button
            className={`tab-btn ${activeTab === 'claim_lines' ? 'active' : ''}`}
            onClick={() => { setActiveTab('claim_lines'); setSelectedStatus('ALL'); }}
          >
            <Layers size={15} />
            <span>Claim Lines & Charges ({allClaimLines.length})</span>
          </button>
          <button
            className={`tab-btn ${activeTab === 'adjudication' ? 'active' : ''}`}
            onClick={() => { setActiveTab('adjudication'); setSelectedStatus('ALL'); }}
          >
            <Clock size={15} />
            <span>Adjudication & AR Pipeline</span>
          </button>
          <button
            className={`tab-btn ${activeTab === 'audit_logs' ? 'active' : ''}`}
            onClick={() => { setActiveTab('audit_logs'); setSelectedStatus('ALL'); }}
          >
            <Receipt size={15} />
            <span>Clearinghouse EDI Audit ({auditHistory.length})</span>
          </button>
        </div>
      </div>

      {/* Dedicated Search & Filter Toolbar (Row 2) */}
      <div className="claims-toolbar">
        <div className="toolbar-left-controls">
          <div className="claims-search-box">
            <Search size={15} className="search-icon" />
            <input
              type="text"
              placeholder={
                activeTab === 'all_claims'
                  ? 'Search by Control #, Patient, CPT, Payer, Trace ID...'
                  : activeTab === 'claim_lines'
                  ? 'Search by CPT, Rev Code, Procedure, Patient...'
                  : 'Search claims or audit history...'
              }
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="claims-search-input"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="claims-clear-btn"
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="claims-dropdown-filter">
            <label className="filter-label">Status:</label>
            <select
              value={selectedStatus}
              onChange={e => setSelectedStatus(e.target.value)}
              className="claims-select"
            >
              <option value="ALL">All Statuses</option>
              {Object.values(CLAIM_LIFECYCLE_STATUSES).map(s => (
                <option key={s} value={s}>{CLAIM_STATUS_CONFIG[s]?.shortLabel || s}</option>
              ))}
            </select>
          </div>

          <div className="claims-dropdown-filter">
            <label className="filter-label">Payer:</label>
            <select
              value={selectedPayer}
              onChange={e => setSelectedPayer(e.target.value)}
              className="claims-select"
            >
              <option value="ALL">All Payers</option>
              {uniquePayers.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          {(searchTerm || selectedStatus !== 'ALL' || selectedPayer !== 'ALL' || selectedFormat !== 'ALL') && (
            <button
              type="button"
              onClick={() => { setSearchTerm(''); setSelectedStatus('ALL'); setSelectedPayer('ALL'); setSelectedFormat('ALL'); }}
              className="claims-reset-btn"
              title="Reset all filters"
            >
              Clear Filters
            </button>
          )}
        </div>

        <div className="toolbar-right-controls">
          <span className="results-badge">
            Showing <strong className="text-emerald-600 font-mono">{
              activeTab === 'all_claims' ? filteredClaims.length :
              activeTab === 'claim_lines' ? filteredLines.length :
              auditHistory.length
            }</strong> records
          </span>
        </div>
      </div>

      {/* TAB 1: ALL CLAIMS MASTER */}
      {activeTab === 'all_claims' && (
        <div className="table-responsive">
          <table className="claims-table">
            <thead>
              <tr>
                <th style={{ width: '140px' }}>Patient Control #</th>
                <th style={{ width: '170px' }}>Patient & DOS</th>
                <th style={{ width: '180px' }}>Procedure & Surgeon</th>
                <th style={{ width: '165px' }}>Payer & Format</th>
                <th style={{ width: '140px', textAlign: 'center' }}>Claim & Pay Status</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Billed / Allowed</th>
                <th style={{ width: '135px', textAlign: 'right' }}>Ins Paid / Pending</th>
                <th style={{ width: '135px', textAlign: 'right' }}>Pt Paid / Balance</th>
                <th style={{ width: '130px', textAlign: 'center' }}>CARC & Remit Date</th>
                <th style={{ width: '150px', textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredClaims.length === 0 ? (
                <tr>
                  <td colSpan={10} className="empty-table-cell">
                    <AlertCircle className="w-8 h-8 text-slate-500 mb-2" />
                    <div>No claims match the active search or filter criteria.</div>
                  </td>
                </tr>
              ) : (
                filteredClaims.map(c => {
                  const statusCfg = CLAIM_STATUS_CONFIG[c.rcmStatus] || {};
                  const meta = getClaimPaymentMeta(c);
                  const payCfg = PAYMENT_STATUS_BADGE[meta.paymentStatus] || PAYMENT_STATUS_BADGE.PENDING;
                  const isUpdating = updatingClaimId === c.id;
                  return (
                    <tr key={c.id} className="hover-row" onClick={() => setSelectedClaim(c)}>
                      <td>
                        <div className="font-mono font-semibold text-sky-600">{c.patientControlNumber}</div>
                        <div className="text-xs text-[var(--text-secondary)] mt-0.5">{c.claimFrequencyType === '1' ? 'Original (1)' : 'Case Claim'}</div>
                      </td>
                      <td>
                        <div className="font-medium text-[var(--text-primary)]">{c.patientName}</div>
                        <div className="text-xs text-[var(--text-secondary)]">{c.patientMrn} • DOS: {c.dateOfService}</div>
                      </td>
                      <td>
                        <div className="font-medium text-[var(--text-secondary)] text-truncate" title={c.procedureName}>
                          {c.procedureName}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">{c.surgeonName || 'Assigned Surgeon'}</div>
                      </td>
                      <td>
                        <div className="font-medium text-[var(--text-secondary)]">{c.primaryPayerName}</div>
                        <div className="text-xs text-[var(--text-secondary)] font-mono">
                          {c.billingFormat === BILLING_FORMATS.UB04_INSTITUTIONAL ? 'UB-04 (837I)' : 'CMS-1500 (837P)'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                          <span className={`kpi-badge ${statusCfg.badgeClass || 'badge-slate'}`}>
                            {statusCfg.label || c.rcmStatus}
                          </span>
                          <span className={`kpi-badge ${payCfg.cls}`}>
                            Pay: {payCfg.label}
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} className="font-mono">
                        <div className="text-[var(--text-primary)] font-semibold">
                          ${Number(c.totalGrossCharge || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          Allow: ${Number(c.totalAllowedAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} className="font-mono">
                        <div className="text-emerald-600 font-semibold">
                          ${meta.insurancePaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        <div className={`text-xs ${meta.insurancePending > 0 ? 'text-amber-600 font-semibold' : 'text-[var(--text-secondary)]'}`}>
                          Pend: ${meta.insurancePending.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} className="font-mono">
                        <div className="text-sky-600 font-semibold">
                          ${meta.patientPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        {meta.patientPrepayment > 0 && (
                          <div className="text-xs text-emerald-700 font-semibold">
                            Prepay: ${meta.patientPrepayment.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </div>
                        )}
                        <div className={`text-xs ${meta.patientBalance > 0 ? 'text-rose-600 font-semibold' : 'text-[var(--text-secondary)]'}`}>
                          Bal: ${meta.patientBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div className="font-mono text-xs text-[var(--text-primary)]">
                          {meta.carcCodes || '—'}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {meta.remittanceDate || 'Awaiting 835'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => setSelectedClaim(c)}
                            className="claims-inspect-btn"
                            title="Inspect Claim & Lines"
                          >
                            <Eye size={13} style={{ color: '#0284c7' }} />
                            <span>Inspect</span>
                          </button>
                          {isLiveMode && c.surgeryId && (
                            <select
                              aria-label={`Update status for ${c.patientControlNumber}`}
                              className="claims-select"
                              style={{ fontSize: '0.75rem', padding: '4px 6px', minWidth: '92px' }}
                              value=""
                              disabled={isUpdating}
                              onChange={(e) => {
                                if (e.target.value) handleClaimStatusUpdate(c, e.target.value);
                              }}
                            >
                              <option value="">{isUpdating ? 'Syncing...' : 'Sync Status...'}</option>
                              <option value="SUBMITTED">Mark Submitted</option>
                              <option value="ON_HOLD">Hold Claim</option>
                              <option value="APPEALED">Mark Appealed</option>
                              <option value="READY_TO_BILL">Ready to Bill</option>
                            </select>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: CLAIM LINES & CHARGE BREAKDOWN */}
      {activeTab === 'claim_lines' && (
        <div className="table-responsive">
          <table className="claims-table">
            <thead>
              <tr>
                <th style={{ width: '130px' }}>Claim Ref</th>
                <th style={{ width: '70px', textAlign: 'center' }}>Line #</th>
                <th style={{ width: '110px' }}>Rev Code</th>
                <th style={{ width: '110px' }}>CPT / HCPCS</th>
                <th style={{ width: '90px', textAlign: 'center' }}>Modifiers</th>
                <th style={{ width: '220px' }}>Procedure Description</th>
                <th style={{ width: '110px', textAlign: 'right' }}>Gross Charge</th>
                <th style={{ width: '110px', textAlign: 'right' }}>Allowed</th>
                <th style={{ width: '110px', textAlign: 'right' }}>Paid</th>
                <th style={{ width: '120px', textAlign: 'right' }}>Contractual Adj</th>
                <th style={{ width: '120px', textAlign: 'center' }}>Line Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredLines.length === 0 ? (
                <tr>
                  <td colSpan={11} className="empty-table-cell">
                    <AlertCircle className="w-8 h-8 text-slate-500 mb-2" />
                    <div>No claim service lines match the search criteria.</div>
                  </td>
                </tr>
              ) : (
                filteredLines.map(l => (
                  <tr key={l.id} className="hover-row">
                    <td className="font-mono text-sky-600 font-semibold">{l.claimControlNumber}</td>
                    <td style={{ textAlign: 'center' }} className="font-mono">{l.lineNumber}</td>
                    <td>
                      <span className="font-mono text-amber-600 font-semibold">{l.revenueCode || '0490'}</span>
                      <div className="text-2xs text-[var(--text-secondary)]">
                        {ASC_REVENUE_CODES[l.revenueCode]?.name.slice(0, 20) || 'ASC Surgical'}
                      </div>
                    </td>
                    <td className="font-mono text-[var(--text-primary)] font-bold">{l.cptCode}</td>
                    <td style={{ textAlign: 'center' }}>
                      {l.modifiers && l.modifiers.length > 0 ? (
                        <div className="tag-group">
                          {l.modifiers.map(m => (
                            <span key={m} className="mod-tag">{m}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="text-[var(--text-secondary)] text-truncate" title={l.procedureDescription}>
                      {l.procedureDescription}
                    </td>
                    <td style={{ textAlign: 'right' }} className="font-mono text-[var(--text-primary)] font-semibold">
                      ${Number(l.grossCharge ?? l.billedCharge ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'right' }} className="font-mono text-[var(--text-secondary)]">
                      ${Number(l.allowedAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'right' }} className="font-mono text-emerald-600 font-semibold">
                      ${Number(l.paidAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'right' }} className="font-mono text-[var(--text-secondary)]">
                      ${Number(l.contractualAdjustment ?? Math.max(0, Number(l.grossCharge ?? l.billedCharge ?? 0) - Number(l.allowedAmount || 0))).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`kpi-badge ${
                        (l.lineRcmStatus || l.claimStatus) === 'ADJUDICATED_PAID' || l.claimStatus === 'PAID' ? 'badge-emerald' :
                        (l.lineRcmStatus || l.claimStatus) === 'ADJUDICATED_DENIED' || l.claimStatus === 'DENIED' ? 'badge-rose' :
                        (l.lineRcmStatus || l.claimStatus) === 'SUBMITTED' ? 'badge-sky' : 'badge-slate'
                      }`}>
                        {l.lineRcmStatus || l.claimStatus || 'PENDING'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: ADJUDICATION & AR PIPELINE */}
      {activeTab === 'adjudication' && (
        <div className="table-responsive">
          <table className="claims-table">
            <thead>
              <tr>
                <th style={{ width: '150px' }}>Patient Control #</th>
                <th style={{ width: '160px' }}>Primary Payer</th>
                <th style={{ width: '180px' }}>Clearinghouse Trace ID</th>
                <th style={{ width: '180px' }}>Payer ICN / DCN</th>
                <th style={{ width: '140px' }}>Initial Submitted</th>
                <th style={{ width: '140px', textAlign: 'center' }}>Adjudication Status</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Billed Amount</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Outstanding AR</th>
                <th style={{ width: '110px', textAlign: 'center' }}>Yield Pct</th>
              </tr>
            </thead>
            <tbody>
              {filteredClaims.map(c => {
                const statusCfg = CLAIM_STATUS_CONFIG[c.rcmStatus] || {};
                const yieldPct = c.totalGrossCharge > 0 ? Math.round((c.totalPaidAmount / c.totalGrossCharge) * 100) : 0;
                return (
                  <tr key={c.id} className="hover-row" onClick={() => setSelectedClaim(c)}>
                    <td className="font-mono font-semibold text-sky-600">{c.patientControlNumber}</td>
                    <td className="text-[var(--text-secondary)] font-medium">{c.primaryPayerName}</td>
                    <td className="font-mono text-[var(--text-secondary)]">{c.clearinghouseClaimId || 'Pending Batch'}</td>
                    <td className="font-mono text-[var(--text-secondary)]">{c.payerClaimControlNumber || 'Awaiting 277CA'}</td>
                    <td className="text-[var(--text-secondary)] text-xs">{c.initialSubmittedAt ? new Date(c.initialSubmittedAt).toLocaleDateString() : 'Unsubmitted'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`kpi-badge ${statusCfg.badgeClass || 'badge-slate'}`}>
                        {statusCfg.label || c.rcmStatus}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }} className="font-mono text-[var(--text-primary)]">
                      ${c.totalGrossCharge.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'right' }} className="font-mono font-bold text-amber-600">
                      ${c.outstandingArBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'center' }} className="font-mono">
                      <span className={`yield-pill ${yieldPct >= 35 ? 'pill-emerald' : yieldPct > 0 ? 'pill-amber' : 'pill-slate'}`}>
                        {yieldPct}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: CLEARINGHOUSE EDI AUDIT LOG */}
      {activeTab === 'audit_logs' && (
        <div className="table-responsive">
          <table className="claims-table">
            <thead>
              <tr>
                <th style={{ width: '170px' }}>Timestamp</th>
                <th style={{ width: '140px' }}>Claim Ref</th>
                <th style={{ width: '180px' }}>Transition Event</th>
                <th style={{ width: '140px' }}>From Status</th>
                <th style={{ width: '140px' }}>To Status</th>
                <th style={{ width: '110px', textAlign: 'center' }}>Actor Role</th>
                <th>Audit Notes & Provenance</th>
              </tr>
            </thead>
            <tbody>
              {auditHistory.map(a => (
                <tr key={a.id} className="hover-row">
                  <td className="font-mono text-xs text-[var(--text-secondary)]">{new Date(a.timestamp).toLocaleString()}</td>
                  <td className="font-mono text-sky-600 font-semibold">{a.claimId}</td>
                  <td className="font-mono font-semibold text-emerald-600">{a.transitionEvent}</td>
                  <td>
                    <span className="kpi-badge badge-slate">{a.fromStatus}</span>
                  </td>
                  <td>
                    <span className="kpi-badge badge-sky">{a.toStatus}</span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <span className="role-tag">{a.actorRole}</span>
                  </td>
                  <td className="text-[var(--text-secondary)] text-xs">{a.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* CLAIM DETAIL INSPECTOR MODAL */}
      {selectedClaim && (
        <div className="modal-backdrop" onClick={() => setSelectedClaim(null)}>
          <div className="claim-modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-left">
                <FileText size={20} className="text-emerald-600" />
                <div>
                  <h3 className="modal-title">
                    Claim Detail: <span className="font-mono text-sky-600">{selectedClaim.patientControlNumber}</span>
                  </h3>
                  <p className="modal-subtitle">
                    {selectedClaim.procedureName} • {selectedClaim.patientName} ({selectedClaim.patientMrn})
                  </p>
                </div>
              </div>
              <button onClick={() => setSelectedClaim(null)} className="modal-close-btn" title="Close">
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {(() => {
                const modalMeta = getClaimPaymentMeta(selectedClaim);
                const payBadge = PAYMENT_STATUS_BADGE[modalMeta.paymentStatus] || PAYMENT_STATUS_BADGE.PENDING;
                const isUpdating = updatingClaimId === selectedClaim.id;
                return (
                  <>
                    {/* Claim Overview Metadata Grid */}
                    <div className="claim-meta-grid">
                      <div className="meta-item">
                        <span className="meta-label">Primary Payer</span>
                        <span className="meta-val font-semibold text-[var(--text-primary)]">{selectedClaim.primaryPayerName}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Billing Format</span>
                        <span className="meta-val font-mono text-sky-600">
                          {selectedClaim.billingFormat === BILLING_FORMATS.UB04_INSTITUTIONAL ? 'UB-04 (837I Facility)' : 'CMS-1500 (837P)'}
                        </span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">RCM Status</span>
                        <span className={`kpi-badge ${CLAIM_STATUS_CONFIG[selectedClaim.rcmStatus]?.badgeClass || 'badge-slate'}`}>
                          {CLAIM_STATUS_CONFIG[selectedClaim.rcmStatus]?.label || selectedClaim.rcmStatus}
                        </span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Payment Status</span>
                        <span className={`kpi-badge ${payBadge.cls}`}>{payBadge.label}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Remittance Date</span>
                        <span className="meta-val font-mono text-[var(--text-secondary)]">{modalMeta.remittanceDate || 'Awaiting 835'}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">CARC Codes</span>
                        <span className="meta-val font-mono text-[var(--text-secondary)]">{modalMeta.carcCodes || 'None Recorded'}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Clearinghouse Trace</span>
                        <span className="meta-val font-mono text-[var(--text-secondary)]">{selectedClaim.clearinghouseClaimId || 'Unassigned'}</span>
                      </div>
                      <div className="meta-item">
                        <span className="meta-label">Payer ICN / DCN</span>
                        <span className="meta-val font-mono text-[var(--text-secondary)]">{selectedClaim.payerClaimControlNumber || 'Pending'}</span>
                      </div>
                    </div>

                    {/* Financial Balance Summary Ribbon */}
                    <div className="claim-financial-strip">
                      <div className="fin-box">
                        <span className="fin-lbl">Gross Billed</span>
                        <span className="fin-num font-mono text-[var(--text-primary)]">${Number(selectedClaim.totalGrossCharge || 0).toFixed(2)}</span>
                      </div>
                      <div className="fin-box">
                        <span className="fin-lbl">Allowed</span>
                        <span className="fin-num font-mono text-[var(--text-secondary)]">${Number(selectedClaim.totalAllowedAmount || 0).toFixed(2)}</span>
                      </div>
                      <div className="fin-box">
                        <span className="fin-lbl">Insurance Paid</span>
                        <span className="fin-num font-mono text-emerald-600 font-bold">${modalMeta.insurancePaid.toFixed(2)}</span>
                      </div>
                      <div className="fin-box">
                        <span className="fin-lbl">Insurance Pending</span>
                        <span className="fin-num font-mono text-amber-600">${modalMeta.insurancePending.toFixed(2)}</span>
                      </div>
                      <div className="fin-box">
                        <span className="fin-lbl">Patient Paid</span>
                        <span className="fin-num font-mono text-sky-600">${modalMeta.patientPaid.toFixed(2)}</span>
                        {modalMeta.patientPrepayment > 0 && (
                          <span className="text-xs text-emerald-700 font-semibold">
                            Incl. ${modalMeta.patientPrepayment.toFixed(2)} Prepay
                          </span>
                        )}
                      </div>
                      <div className="fin-box">
                        <span className="fin-lbl">Patient Balance</span>
                        <span className="fin-num font-mono text-rose-600">${modalMeta.patientBalance.toFixed(2)}</span>
                      </div>
                      <div className="fin-box">
                        <span className="fin-lbl">Contractual Adj</span>
                        <span className="fin-num font-mono text-[var(--text-secondary)]">${Number(selectedClaim.totalContractualAdjustment || 0).toFixed(2)}</span>
                      </div>
                      <div className="fin-box highlight-fin">
                        <span className="fin-lbl">Outstanding AR</span>
                        <span className="fin-num font-mono text-amber-600 font-bold">${Number(selectedClaim.outstandingArBalance || 0).toFixed(2)}</span>
                      </div>
                    </div>

                    {isLiveMode && selectedClaim.surgeryId && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginTop: '12px', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border-card)', background: 'var(--bg-main)' }}>
                        <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)', marginRight: '4px' }}>
                          Claim Workflow Actions:
                        </span>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleClaimStatusUpdate(selectedClaim, 'SUBMITTED')}
                          className="action-btn export-btn"
                          style={{ padding: '5px 10px', fontSize: '0.8125rem' }}
                        >
                          <Send size={12} />
                          <span>Mark Submitted</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleClaimStatusUpdate(selectedClaim, 'ON_HOLD')}
                          className="action-btn modal-btn"
                          style={{ padding: '5px 10px', fontSize: '0.8125rem' }}
                        >
                          <ShieldAlert size={12} />
                          <span>Hold</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleClaimStatusUpdate(selectedClaim, 'APPEALED')}
                          className="action-btn modal-btn"
                          style={{ padding: '5px 10px', fontSize: '0.8125rem' }}
                        >
                          <RefreshCw size={12} />
                          <span>Mark Appealed</span>
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Itemized Claim Service Lines */}
              <h4 className="section-title mt-4 mb-2">Itemized Claim Lines ({selectedClaim.lines.length})</h4>
              <div className="table-responsive modal-table-wrap">
                <table className="claims-table compact-table">
                  <thead>
                    <tr>
                      <th style={{ width: '50px' }}>#</th>
                      <th style={{ width: '80px' }}>Rev Code</th>
                      <th style={{ width: '90px' }}>CPT</th>
                      <th style={{ width: '80px' }}>Mods</th>
                      <th>Procedure Description</th>
                      <th style={{ width: '100px', textAlign: 'right' }}>Charge</th>
                      <th style={{ width: '100px', textAlign: 'right' }}>Allowed</th>
                      <th style={{ width: '100px', textAlign: 'right' }}>Paid</th>
                      <th style={{ width: '100px', textAlign: 'right' }}>Coinsurance</th>
                      <th style={{ width: '100px', textAlign: 'center' }}>Line Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedClaim.lines.map(l => (
                      <tr key={l.id}>
                        <td className="font-mono text-[var(--text-secondary)]">{l.lineNumber}</td>
                        <td className="font-mono text-amber-600 font-semibold">{l.revenueCode || '0490'}</td>
                        <td className="font-mono font-bold text-[var(--text-primary)]">{l.cptCode}</td>
                        <td className="font-mono text-xs">{l.modifiers?.join(',') || '—'}</td>
                        <td className="text-[var(--text-secondary)] text-xs">{l.procedureDescription}</td>
                        <td style={{ textAlign: 'right' }} className="font-mono text-[var(--text-primary)]">${Number(l.grossCharge ?? l.billedCharge ?? 0).toFixed(2)}</td>
                        <td style={{ textAlign: 'right' }} className="font-mono text-[var(--text-secondary)]">${Number(l.allowedAmount || 0).toFixed(2)}</td>
                        <td style={{ textAlign: 'right' }} className="font-mono text-emerald-600 font-semibold">${Number(l.paidAmount || 0).toFixed(2)}</td>
                        <td style={{ textAlign: 'right' }} className="font-mono text-amber-600">${Number(l.patientCoinsurance || 0).toFixed(2)}</td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="kpi-badge badge-sky text-2xs">{l.lineRcmStatus || selectedClaim.rcmStatus}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-footer">
              <button onClick={() => setSelectedClaim(null)} className="action-btn modal-btn">
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


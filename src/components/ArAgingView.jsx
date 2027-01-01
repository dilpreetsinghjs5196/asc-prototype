import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  Clock,
  DollarSign,
  AlertTriangle,
  Search,
  Download,
  PhoneCall,
  FileText,
  Layers,
  X
} from 'lucide-react';
import {
  AGING_BUCKETS,
  FINANCIAL_CLASSES,
  WORK_QUEUE_DEFINITIONS,
  TOUCH_ACTION_TYPES,
  classifyAgingBucket,
  calculateArKpis,
  getBaselineArClaims
} from '../lib/arAgingService';
import { buildLiveRcmViewPayloads } from '../services/liveCaseLogAnalyticsService';
import './ArAgingView.css';
import { secureLegacyCsvExport } from '../utils/secureExport';

export default function ArAgingView({
  surgeries = null,
  patients = [],
  cptCodes = [],
  payerContracts = [],
  staffList = [],
  activeFacility = null,
  onBillingUpdated: _onBillingUpdated = null
}) {
  const isLiveMode = Array.isArray(surgeries);
  const livePayloads = useMemo(() => (
    isLiveMode ? buildLiveRcmViewPayloads(surgeries, patients, cptCodes, payerContracts, staffList) : null
  ), [isLiveMode, surgeries, patients, cptCodes, payerContracts, staffList]);
  const [activeTab, setActiveTab] = useState('matrix'); // 'matrix' | 'queues' | 'payer_class' | 'touches'
  const [agingBasis, setAgingBasis] = useState('DOS'); // 'DOS' | 'BILL_DATE'
  const [localClaimsList, setClaimsList] = useState(() => (isLiveMode ? [] : getBaselineArClaims()));
  const claimsList = isLiveMode ? (livePayloads?.arAgingClaims || []) : localClaimsList;
  const [searchQuery, setSearchQuery] = useState('');
  const [financialClassFilter, setFinancialClassFilter] = useState('ALL');
  const [selectedBucketFilter, setSelectedBucketFilter] = useState('ALL');
  const [selectedQueueFilter, setSelectedQueueFilter] = useState('ALL');

  // Touch Logging Modal State
  const [touchModalClaim, setTouchModalClaim] = useState(null);
  const [touchActionType, setTouchActionType] = useState('PAYER_CALL');
  const [touchContactPerson, setTouchContactPerson] = useState('');
  const [touchReferenceNumber, setTouchReferenceNumber] = useState('');
  const [touchPromisedAmount, setTouchPromisedAmount] = useState('');
  const [touchPromisedDate, setTouchPromisedDate] = useState('');
  const [touchFollowUpDate, setTouchFollowUpDate] = useState('');
  const [touchOutcomeNotes, setTouchOutcomeNotes] = useState('');

  // Collector Touch History State
  const [touchHistory, setTouchHistory] = useState(() => (isLiveMode ? [] : [
    {
      id: 'tch-001',
      claimNumber: 'CLM-2026-0088',
      payerName: 'UnitedHealthcare Commercial',
      actionType: 'PAYER_CALL',
      actionBy: 'Collector Sarah Jenkins',
      contactPerson: 'Examiner Mark (ID: UHC-8819)',
      referenceNumber: 'REF-9920144',
      promisedAmount: 0.00,
      promisedDate: null,
      followUpDate: '2026-11-12',
      outcomeNotes: 'Rep confirmed medical review in progress for CPT 49505 unbundling check.',
      timestamp: '2026-10-19T14:20:00Z'
    },
    {
      id: 'tch-002',
      claimNumber: 'CLM-2026-0144',
      payerName: 'Aetna Open Choice PPO',
      actionType: 'APPEAL_PACKET_SENT',
      actionBy: 'Billing Lead David Rossi',
      contactPerson: 'Appeals Intake Dept',
      referenceNumber: 'CERT-MAIL-7020-1192',
      promisedAmount: 7200.00,
      promisedDate: '2026-11-28',
      followUpDate: '2026-11-20',
      outcomeNotes: 'Level 1 Appeal sent via certified mail with operative note & prior auth proof.',
      timestamp: '2026-10-15T11:45:00Z'
    },
    {
      id: 'tch-003',
      claimNumber: 'CLM-2026-0199',
      payerName: 'Travelers Workers Compensation',
      actionType: 'PAYER_CALL',
      actionBy: 'Collector Sarah Jenkins',
      contactPerson: 'Adjuster Karen Mills',
      referenceNumber: 'WC-CLM-55910',
      promisedAmount: 4100.00,
      promisedDate: '2026-11-15',
      followUpDate: '2026-11-16',
      outcomeNotes: 'New adjuster assigned; re-faxed first report of injury & surgical transcript.',
      timestamp: '2026-10-09T09:30:00Z'
    }
  ]));

  // Filtered Claims for Aging Matrix
  const filteredMatrixClaims = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return claimsList.filter(item => {
      const matchesSearch = !q ||
        (item.claimNumber || '').toLowerCase().includes(q) ||
        (item.patientName || '').toLowerCase().includes(q) ||
        (item.primaryPayerName || '').toLowerCase().includes(q);

      const matchesClass = financialClassFilter === 'ALL' || item.financialClass === financialClassFilter;

      const days = agingBasis === 'BILL_DATE' ? item.agingDaysBill : item.agingDaysDos;
      const bucket = classifyAgingBucket(days);
      const matchesBucket = selectedBucketFilter === 'ALL' || bucket.id === selectedBucketFilter;

      return matchesSearch && matchesClass && matchesBucket;
    });
  }, [claimsList, searchQuery, financialClassFilter, selectedBucketFilter, agingBasis]);

  // Executive KPI Calculation (reactive to active filters)
  const kpis = useMemo(() => {
    return calculateArKpis(filteredMatrixClaims, 15000.00, agingBasis);
  }, [filteredMatrixClaims, agingBasis]);

  // Split Insurance Pending vs Patient Responsibility across buckets and portfolio
  const splitBreakdown = useMemo(() => {
    let totalInsurancePending = 0;
    let totalPatientBalance = 0;
    let remittanceSyncedCount = 0;
    let dosEstimateCount = 0;
    const buckets = {
      '0_30': { insurancePending: 0, patientBalance: 0 },
      '31_60': { insurancePending: 0, patientBalance: 0 },
      '61_90': { insurancePending: 0, patientBalance: 0 },
      '91_120': { insurancePending: 0, patientBalance: 0 },
      '121_150': { insurancePending: 0, patientBalance: 0 },
      '150_PLUS': { insurancePending: 0, patientBalance: 0 }
    };

    filteredMatrixClaims.forEach((c) => {
      const ptBal = Number(c.patientBalance ?? 0);
      const insPend = Number(
        c.insurancePendingBalance ?? Math.max(0, Number(c.outstandingArBalance || 0) - ptBal)
      );
      totalInsurancePending += insPend;
      totalPatientBalance += ptBal;
      if (c.rcmStatus === 'REMITTANCE_SYNCED') remittanceSyncedCount += 1;
      else dosEstimateCount += 1;

      const days = agingBasis === 'BILL_DATE'
        ? (Number(c.agingDaysBill) || 0)
        : (Number(c.agingDaysDos) || 0);
      const bucket = classifyAgingBucket(days);
      if (buckets[bucket.id]) {
        buckets[bucket.id].insurancePending += insPend;
        buckets[bucket.id].patientBalance += ptBal;
      }
    });

    return {
      totalInsurancePending: Number(totalInsurancePending.toFixed(2)),
      totalPatientBalance: Number(totalPatientBalance.toFixed(2)),
      remittanceSyncedCount,
      dosEstimateCount,
      buckets
    };
  }, [filteredMatrixClaims, agingBasis]);

  const handleExportCsv = () => {
    const headers = [
      'Claim #',
      'Patient Name',
      'DOS',
      'Payer',
      'Financial Class',
      'Aging Days',
      'Outstanding AR ($)',
      'Insurance Pending ($)',
      'Patient Balance ($)',
      'Data Source'
    ];
    const rows = filteredMatrixClaims.map((c) => {
      const days = agingBasis === 'BILL_DATE' ? c.agingDaysBill : c.agingDaysDos;
      const ptBal = Number(c.patientBalance ?? 0);
      const insPend = Number(c.insurancePendingBalance ?? Math.max(0, Number(c.outstandingArBalance || 0) - ptBal));
      const srcLabel = c.rcmStatus === 'REMITTANCE_SYNCED' ? 'Remittance Synced' : 'DOS-Based Estimate';
      return [
        `"${c.claimNumber}"`,
        `"${c.patientName}"`,
        `"${c.surgeryDate || c.dateOfService || ''}"`,
        `"${c.primaryPayerName}"`,
        `"${c.financialClass}"`,
        days,
        Number(c.outstandingArBalance || 0).toFixed(2),
        insPend.toFixed(2),
        ptBal.toFixed(2),
        `"${srcLabel}"`
      ];
    });
    // Server-authorized, audited, PHI-minimised export (src/utils/secureExport.js).
    secureLegacyCsvExport({ fileName: `ar_aging_ledger_${agingBasis.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, tableName: 'ArAgingView' });
  };

  // Filtered Claims for Collector Work Queues
  const filteredQueueClaims = useMemo(() => {
    return claimsList
      .filter(item => {
        if (selectedQueueFilter === 'ALL') return true;
        if (selectedQueueFilter === 'HIGH_DOLLAR') return item.outstandingArBalance >= 5000.00;
        if (selectedQueueFilter === 'AGING_90_PLUS') {
          const days = agingBasis === 'BILL_DATE' ? item.agingDaysBill : item.agingDaysDos;
          return days >= 91;
        }
        if (selectedQueueFilter === 'COMMERCIAL_ESCALATION') {
          const days = agingBasis === 'BILL_DATE' ? item.agingDaysBill : item.agingDaysDos;
          return item.financialClass === 'COMMERCIAL' && days >= 45;
        }
        if (selectedQueueFilter === 'DENIED_UNRESOLVED') return item.rcmStatus === 'DENIED';
        if (selectedQueueFilter === 'UNTOUCHED_14D') return item.daysUntouched >= 14;
        return true;
      })
      .sort((a, b) => (b.priorityScore || 0) - (a.priorityScore || 0));
  }, [claimsList, selectedQueueFilter, agingBasis]);

  // Handle Touch Logging Submission
  const handleTouchSubmit = (e) => {
    e.preventDefault();
    if (!touchModalClaim) return;

    const newTouch = {
      id: `tch-${Date.now()}`,
      claimNumber: touchModalClaim.claimNumber,
      payerName: touchModalClaim.primaryPayerName,
      actionType: touchActionType,
      actionBy: 'Current User',
      contactPerson: touchContactPerson || 'Payer Representative',
      referenceNumber: touchReferenceNumber || `REF-${Math.floor(100000 + Math.random() * 900000)}`,
      promisedAmount: parseFloat(touchPromisedAmount) || 0.00,
      promisedDate: touchPromisedDate || null,
      followUpDate: touchFollowUpDate || null,
      outcomeNotes: touchOutcomeNotes || 'Collector touch logged successfully.',
      timestamp: new Date().toISOString()
    };

    // Update touch history
    setTouchHistory(prev => [newTouch, ...prev]);

    // Update claim state (reset untouched days, bump touch count)
    setClaimsList(prev => prev.map(c => {
      if (c.id === touchModalClaim.id) {
        return {
          ...c,
          daysUntouched: 0,
          touchCount: (c.touchCount || 0) + 1,
          lastTouchDate: new Date().toISOString().split('T')[0],
          lastTouchAction: touchActionType,
          lastTouchNotes: touchOutcomeNotes
        };
      }
      return c;
    }));

    // Close modal & reset fields
    setTouchModalClaim(null);
    setTouchContactPerson('');
    setTouchReferenceNumber('');
    setTouchPromisedAmount('');
    setTouchPromisedDate('');
    setTouchFollowUpDate('');
    setTouchOutcomeNotes('');
  };

  return (
    <div
      className="ar-aging-container"
      style={{
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-primary)',
        minHeight: 'calc(100vh - 70px)',
        borderRadius: '12px',
        padding: '8px 4px 32px',
        boxSizing: 'border-box'
      }}
    >
      {/* 1. Executive Topbar */}
      <div
        className="ar-aging-topbar"
        style={{
          backgroundColor: 'var(--bg-main)',
          padding: '16px 20px',
          borderRadius: '12px',
          border: '1px solid var(--border-card)',
          marginBottom: '16px',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)'
        }}
      >
        <div className="ar-aging-topbar-left">
          <div className="ar-aging-header-icon-badge">
            <TrendingUp size={22} className="text-sky" />
          </div>
          <div>
            <h1
              className="ar-aging-title"
              style={{
                color: 'var(--text-primary)',
                fontSize: '1.35rem',
                fontWeight: 700,
                margin: '0 0 4px 0',
                display: 'block',
                visibility: 'visible',
                opacity: 1
              }}
            >
              Accounts Receivable (AR) Aging & Collector Work Queues
            </h1>
            <p
              className="ar-aging-subtitle"
              style={{
                color: 'var(--text-secondary)',
                fontSize: '0.875rem',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap'
              }}
            >
              <span>
                GAAP aging distribution, dual DOS &amp; Bill Date schedules, Days Sales Outstanding (DSO) &amp; priority work queues
                {activeFacility?.name ? ` • ${activeFacility.name}` : ''}
              </span>
              {isLiveMode && (
                <span
                  className={`ar-badge ${
                    livePayloads?.has835Feed || splitBreakdown.remittanceSyncedCount > 0
                      ? 'bg-emerald-950/40 text-emerald-600 border-emerald-800'
                      : 'bg-amber-950/40 text-amber-600 border-amber-800'
                  }`}
                >
                  {livePayloads?.has835Feed || splitBreakdown.remittanceSyncedCount > 0
                    ? `Remittance Synced (${splitBreakdown.remittanceSyncedCount} synced / ${splitBreakdown.dosEstimateCount} estimate)`
                    : 'DOS-Based Estimate'}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="ar-aging-topbar-right">
          {/* Dual Aging Basis Toggle */}
          <div className="ar-basis-toggle">
            <button
              className={`ar-basis-btn ${agingBasis === 'DOS' ? 'active' : ''}`}
              onClick={() => setAgingBasis('DOS')}
            >
              Date of Service (DOS)
            </button>
            <button
              className={`ar-basis-btn ${agingBasis === 'BILL_DATE' ? 'active' : ''}`}
              onClick={() => setAgingBasis('BILL_DATE')}
            >
              Bill / Submission Date
            </button>
          </div>

          <button
            className="ar-btn ar-btn-secondary"
            onClick={handleExportCsv}
          >
            <Download size={14} />
            Export AR Ledger
          </button>
        </div>
      </div>

      {/* Revenue Recovery & RCM Executive Dashboard (All Live AR Data) */}
      {(() => {
        const fmtMoney = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
        const totalAr = Math.max(0, Number(kpis.totalArBalance || 0));
        const insPending = Math.max(0, Number(splitBreakdown.totalInsurancePending || 0));
        const ptResp = Math.max(0, Number(splitBreakdown.totalPatientBalance || 0));
        const totalArSafe = Math.max(1, totalAr);
        const bucketDefs = [
          { key: '0-30', label: '0–30d', color: '#059669' },
          { key: '31-60', label: '31–60d', color: '#0284c7' },
          { key: '61-90', label: '61–90d', color: '#d97706' },
          { key: '91-120', label: '91–120d', color: '#ea580c' },
          { key: '121+', label: '>120d', color: '#dc2626' }
        ];
        const bucketSums = { '0-30': 0, '31-60': 0, '61-90': 0, '91-120': 0, '121+': 0 };
        const payerMap = new Map();
        for (const c of claimsList) {
          const days = agingBasis === 'BILL_DATE' ? Number(c.agingDaysBill || 0) : Number(c.agingDaysDos || 0);
          const bal = Math.max(0, Number(c.outstandingArBalance || 0));
          if (days <= 30) bucketSums['0-30'] += bal;
          else if (days <= 60) bucketSums['31-60'] += bal;
          else if (days <= 90) bucketSums['61-90'] += bal;
          else if (days <= 120) bucketSums['91-120'] += bal;
          else bucketSums['121+'] += bal;
          const pName = String(c.primaryPayerName || 'Unknown Payer').trim();
          payerMap.set(pName, (payerMap.get(pName) || 0) + bal);
        }
        const bucketMax = Math.max(1, ...Object.values(bucketSums));
        const over90Amt = bucketSums['91-120'] + bucketSums['121+'];
        const topPayers = [...payerMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
        const topQueue = filteredQueueClaims.slice(0, 5);

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
            {/* 6-Card Executive KPI Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
              {[
                { label: 'Total Outstanding AR', val: fmtMoney(totalAr), sub: `${kpis.totalClaimsCount} open claims`, color: '#0284c7' },
                { label: 'Insurance Pending', val: fmtMoney(insPending), sub: `${Math.round((insPending / totalArSafe) * 100)}% of AR`, color: '#0284c7' },
                { label: 'Patient Responsibility', val: fmtMoney(ptResp), sub: `${Math.round((ptResp / totalArSafe) * 100)}% of AR`, color: '#0f766e' },
                { label: 'AR > 90 Days', val: fmtMoney(over90Amt), sub: `${kpis.pctArOver90Days}% of total AR`, color: kpis.benchmarkPassed ? '#059669' : '#dc2626' },
                { label: 'Active Open Claims', val: String(kpis.totalClaimsCount), sub: `${splitBreakdown.remittanceSyncedCount || 0} 835 synced`, color: '#059669' },
                { label: 'Days in AR (DSO)', val: `${kpis.daysSalesOutstanding}d`, sub: 'Target: 30–42 days', color: '#0f766e' }
              ].map((card) => (
                <div key={card.label} style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-card)',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px'
                }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{card.label}</span>
                  <span style={{ fontSize: '1.5rem', fontWeight: 800, color: card.color }}>{card.val}</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{card.sub}</span>
                </div>
              ))}
            </div>

            {/* Middle Row: Funnel + Collector Priority Work Queue + Recoverable AR Card */}
            <div className="ar-exec-grid-3">
              {/* Claims Funnel */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontWeight: 800, fontSize: '0.98rem', color: 'var(--text-primary)' }}>Claims AR Funnel</div>
                {[
                  { label: 'Total Open AR', val: fmtMoney(totalAr), pct: 100, bg: 'linear-gradient(90deg, #059669, #0f766e)' },
                  { label: 'Insurance Pending', val: fmtMoney(insPending), pct: Math.round((insPending / totalArSafe) * 100), bg: 'linear-gradient(90deg, #0d9488, #047857)' },
                  { label: 'Patient Balance', val: fmtMoney(ptResp), pct: Math.round((ptResp / totalArSafe) * 100), bg: 'linear-gradient(90deg, #0284c7, #0f766e)' }
                ].map((step) => (
                  <div key={step.label} style={{ background: step.bg, borderRadius: '10px', padding: '10px 12px', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '0.78rem', opacity: 0.9 }}>{step.label}</div>
                      <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{step.val}</div>
                    </div>
                    <span style={{ background: 'rgba(255,255,255,0.2)', padding: '2px 8px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 700 }}>
                      {step.pct}%
                    </span>
                  </div>
                ))}
              </div>

              {/* Priority Work Queue */}
              <div className="ar-exec-queue-card" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.98rem', color: 'var(--text-primary)' }}>Collector Priority Work Queue</span>
                  <button type="button" onClick={() => setActiveTab('queues')} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '999px', padding: '4px 11px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    All ({filteredQueueClaims.length})
                  </button>
                </div>
                {topQueue.length === 0 ? (
                  <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)', padding: '20px 0', textAlign: 'center' }}>No open claims in queue.</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                      <thead>
                        <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-card)', textAlign: 'left', fontSize: '0.8125rem' }}>
                          <th style={{ padding: '6px 6px' }}>Claim #</th>
                          <th style={{ padding: '6px 6px' }}>Payer</th>
                          <th style={{ padding: '6px 6px', textAlign: 'right' }}>Balance</th>
                          <th style={{ padding: '6px 6px', textAlign: 'center' }}>Age</th>
                          <th style={{ padding: '6px 6px', textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topQueue.map((c) => {
                          const age = agingBasis === 'BILL_DATE' ? Number(c.agingDaysBill || 0) : Number(c.agingDaysDos || 0);
                          return (
                            <tr key={c.id || c.claimNumber} style={{ borderBottom: '1px solid var(--border-card)' }}>
                              <td style={{ padding: '8px 6px', fontWeight: 700, color: '#0f766e', whiteSpace: 'nowrap' }}>{c.claimNumber}</td>
                              <td style={{ padding: '8px 6px', color: 'var(--text-primary)' }}>{c.primaryPayerName}</td>
                              <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700, color: '#059669', whiteSpace: 'nowrap' }}>{fmtMoney(c.outstandingArBalance)}</td>
                              <td style={{ padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                                <span style={{ padding: '2px 7px', borderRadius: '6px', fontSize: '0.76rem', fontWeight: 700, background: age > 90 ? 'rgba(220,38,38,0.14)' : 'rgba(15,118,110,0.12)', color: age > 90 ? '#dc2626' : '#0f766e' }}>
                                  {age}d
                                </span>
                              </td>
                              <td style={{ padding: '8px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <button type="button" onClick={() => setTouchModalClaim(c)} style={{ background: 'none', border: '1px solid #059669', color: '#059669', borderRadius: '6px', padding: '3px 9px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                  Take Action →
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Dark Navy Recoverable AR Card */}
              <div style={{ background: 'linear-gradient(135deg, #064e3b 0%, #0f766e 100%)', borderRadius: '14px', padding: '14px', color: '#fff', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', opacity: 0.85 }}>Total Recoverable AR</div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, lineHeight: 1.1 }}>{fmtMoney(totalAr)}</div>
                  <div style={{ fontSize: '0.78rem', opacity: 0.78 }}>Across {kpis.totalClaimsCount} open claim(s)</div>
                </div>
                <div style={{ display: 'flex', height: '8px', borderRadius: '999px', overflow: 'hidden', background: 'rgba(255,255,255,0.14)' }}>
                  {bucketDefs.map((b) => (
                    <div key={b.key} style={{ width: `${Math.round((bucketSums[b.key] / totalArSafe) * 100)}%`, background: b.color }} />
                  ))}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8125rem' }}>
                  {bucketDefs.slice(0, 4).map((b) => (
                    <div key={b.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: 0.92 }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: b.color }} />
                        {b.label} ({Math.round((bucketSums[b.key] / totalArSafe) * 100)}%)
                      </span>
                      <span style={{ fontWeight: 700 }}>{fmtMoney(bucketSums[b.key])}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Bottom Row: Aging Buckets Bar Chart + Top 5 Payers Risk */}
            <div className="ar-exec-grid-2">
              {/* Aging Buckets Bar Chart */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 800, fontSize: '0.98rem', color: 'var(--text-primary)' }}>Aging Buckets (Accounts Receivable)</span>
                  <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>DSO: <strong>{kpis.daysSalesOutstanding} days</strong></span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '10px', alignItems: 'end', height: '142px', paddingTop: '14px' }}>
                  {bucketDefs.map((b) => {
                    const amt = bucketSums[b.key];
                    const hPct = amt > 0 ? Math.max(10, Math.round((amt / bucketMax) * 100)) : 4;
                    const share = Math.round((amt / totalArSafe) * 100);
                    return (
                      <div key={b.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%', justifyContent: 'flex-end' }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>{fmtMoney(amt)}</span>
                        <div style={{ width: '100%', maxWidth: '56px', height: `${hPct}%`, background: b.color, borderRadius: '6px 6px 0 0' }} />
                        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{b.label}</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({share}%)</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Top 5 Payers by AR Balance */}
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontWeight: 800, fontSize: '0.98rem', color: 'var(--text-primary)' }}>Top 5 Payers in AR</div>
                {topPayers.length === 0 ? (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '16px 0' }}>No payer AR data available.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {topPayers.map(([payer, amt], idx) => {
                      const pct = Math.round((amt / totalArSafe) * 100);
                      const risk = pct >= 35 ? { label: 'High', bg: 'rgba(220,38,38,0.14)', color: '#dc2626' }
                        : pct >= 15 ? { label: 'Medium', bg: 'rgba(217,119,6,0.14)', color: '#d97706' }
                          : { label: 'Low', bg: 'rgba(5,150,105,0.14)', color: '#059669' };
                      return (
                        <div key={payer} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '7px 10px', borderRadius: '8px', background: 'rgba(148,163,184,0.08)', fontSize: '0.85rem' }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <span style={{ width: '20px', height: '20px', borderRadius: '50%', background: '#0f766e', color: '#fff', fontSize: '0.75rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{idx + 1}</span>
                            <span style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{payer}</span>
                          </span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <strong>{fmtMoney(amt)}</strong>
                            <span style={{ padding: '2px 7px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, background: risk.bg, color: risk.color }}>{risk.label}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 2. Executive KPI Ribbon */}
      <div className="ar-kpi-ribbon">
        {/* Card 1: Total Outstanding AR */}
        <div className="ar-kpi-card">
          <div className="ar-kpi-card-header">
            <span className="ar-kpi-label">TOTAL OUTSTANDING AR</span>
            <DollarSign size={18} className="text-sky" />
          </div>
          <div className="ar-kpi-number text-sky">
            ${kpis.totalArBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="ar-kpi-subtext" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span>{kpis.totalClaimsCount} Active open claims in AR</span>
            <span style={{ fontSize: '0.78rem' }}>
              Ins Pending: <strong>${splitBreakdown.totalInsurancePending.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> • Pt Resp: <strong>${splitBreakdown.totalPatientBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
            </span>
          </div>
        </div>

        {/* Card 2: % AR > 90 Days */}
        <div className="ar-kpi-card">
          <div className="ar-kpi-card-header">
            <span className="ar-kpi-label">% AR &gt; 90 DAYS (BENCHMARK)</span>
            <AlertTriangle size={18} className={kpis.benchmarkPassed ? 'text-emerald' : 'text-rose'} />
          </div>
          <div className={`ar-kpi-number ${kpis.benchmarkPassed ? 'text-emerald' : 'text-rose'}`}>
            {kpis.pctArOver90Days}%
          </div>
          <div className="ar-kpi-subtext">
            <span className={`ar-badge ${kpis.benchmarkPassed ? 'bg-emerald-950/40 text-emerald-600 border-emerald-800' : 'bg-rose-950/40 text-rose-600 border-rose-800'}`}>
              ASC Target: &lt; 15.0% {kpis.benchmarkPassed ? '✓ Passed' : '⚠ Exceeded'}
            </span>
          </div>
        </div>

        {/* Card 3: Days Sales Outstanding (DSO) */}
        <div className="ar-kpi-card">
          <div className="ar-kpi-card-header">
            <span className="ar-kpi-label">DAYS SALES OUTSTANDING (DSO)</span>
            <Clock size={18} className="text-sky" />
          </div>
          <div className="ar-kpi-number text-[var(--text-primary)]">
            {kpis.daysSalesOutstanding} <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--text-secondary)' }}>Days</span>
          </div>
          <div className="ar-kpi-subtext">
            <span className="ar-badge bg-sky-950/40 text-sky-600 border-sky-800">
              ASC Normal: 30–42 Days
            </span>
          </div>
        </div>

        {/* Card 4: Actionable High Priority Queue */}
        <div className="ar-kpi-card">
          <div className="ar-kpi-card-header">
            <span className="ar-kpi-label">PRIORITY WORK QUEUE</span>
            <PhoneCall size={18} className="text-amber" />
          </div>
          <div className="ar-kpi-number text-amber">
            {filteredMatrixClaims.filter(c => c.priorityScore >= 70).length}
          </div>
          <div className="ar-kpi-subtext">
            <span>Urgent claims (Priority Score ≥ 70)</span>
          </div>
        </div>
      </div>

      {/* 3. Navigation Tabs */}
      <div
        className="ar-tabs-header"
        style={{
          backgroundColor: 'var(--bg-main)',
          padding: '4px 8px',
          borderRadius: '8px',
          border: '1px solid var(--border-card)',
          marginBottom: '16px'
        }}
      >
        <button
          className={`ar-nav-tab ${activeTab === 'matrix' ? 'active' : ''}`}
          onClick={() => setActiveTab('matrix')}
        >
          <Layers size={15} />
          AR Aging Matrix ({filteredMatrixClaims.length})
        </button>

        <button
          className={`ar-nav-tab ${activeTab === 'queues' ? 'active' : ''}`}
          onClick={() => setActiveTab('queues')}
        >
          <PhoneCall size={15} />
          Collector Work Queues ({filteredQueueClaims.length})
        </button>

        <button
          className={`ar-nav-tab ${activeTab === 'payer_class' ? 'active' : ''}`}
          onClick={() => setActiveTab('payer_class')}
        >
          <DollarSign size={15} />
          Payer Financial Class Rollup
        </button>

        <button
          className={`ar-nav-tab ${activeTab === 'touches' ? 'active' : ''}`}
          onClick={() => setActiveTab('touches')}
        >
          <FileText size={15} />
          Collector Touch History ({touchHistory.length})
        </button>
      </div>

      {/* ============================================================== */}
      {/* TAB 1: AR AGING MATRIX                                         */}
      {/* ============================================================== */}
      {activeTab === 'matrix' && (
        <div>
          {/* Bucket Overview Cards */}
          <div className="ar-bucket-grid">
            {Object.values(AGING_BUCKETS).map(bucket => {
              const data = kpis.bucketBreakdown[bucket.id] || { count: 0, dollars: 0 };
              const split = splitBreakdown.buckets[bucket.id] || { insurancePending: 0, patientBalance: 0 };
              const isSelected = selectedBucketFilter === bucket.id;
              return (
                <div
                  key={bucket.id}
                  className={`ar-bucket-card ${isSelected ? 'active' : ''}`}
                  onClick={() => setSelectedBucketFilter(prev => prev === bucket.id ? 'ALL' : bucket.id)}
                >
                  <div className="ar-bucket-title">{bucket.label}</div>
                  <div className={`ar-bucket-dollars text-${bucket.colorToken}`}>
                    ${data.dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="ar-bucket-meta">
                    <span>{data.count} Claims</span>
                    <span>{kpis.totalArBalance > 0 ? ((data.dollars / kpis.totalArBalance) * 100).toFixed(0) : 0}%</span>
                  </div>
                  <div className="ar-bucket-split">
                    Ins: ${Number(split.insurancePending || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Pt: ${Number(split.patientBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Filter Toolbar */}
          <div className="ar-filter-toolbar">
            <div className="flex items-center gap-3">
              <div className="ar-search-box">
                <Search size={15} className="text-[var(--text-secondary)]" />
                <input
                  type="text"
                  placeholder="Search claim, patient, or payer..."
                  className="ar-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <select
                className="ar-select"
                value={financialClassFilter}
                onChange={(e) => setFinancialClassFilter(e.target.value)}
              >
                <option value="ALL">All Financial Classes</option>
                {Object.values(FINANCIAL_CLASSES).map(fc => (
                  <option key={fc.id} value={fc.id}>{fc.label}</option>
                ))}
              </select>

              {selectedBucketFilter !== 'ALL' && (
                <button
                  className="ar-btn ar-btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '0.8125rem' }}
                  onClick={() => setSelectedBucketFilter('ALL')}
                >
                  Reset Bucket Filter ({selectedBucketFilter}) ✕
                </button>
              )}
            </div>

            <div className="text-xs text-[var(--text-secondary)]">
              Showing <span className="text-sky font-mono font-bold">{filteredMatrixClaims.length}</span> of {claimsList.length} claims
            </div>
          </div>

          {/* Claims Aging Table */}
          <div className="ar-table-responsive">
            <table className="ar-table">
              <thead>
                <tr>
                  <th>Claim & DOS</th>
                  <th>Patient & MRN</th>
                  <th>Payer & Class</th>
                  <th>Open AR (Ins vs Pt)</th>
                  <th>Aging Schedule ({agingBasis})</th>
                  <th>Data Source</th>
                  <th>Priority Score</th>
                  <th>Last Touch</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMatrixClaims.length === 0 ? (
                  <tr>
                    <td colSpan="9" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                      No open AR claims match the selected criteria.
                    </td>
                  </tr>
                ) : (
                  filteredMatrixClaims.map(claim => {
                    const days = agingBasis === 'BILL_DATE' ? claim.agingDaysBill : claim.agingDaysDos;
                    const bucket = classifyAgingBucket(days);
                    const priorityScore = claim.priorityScore || 50.0;
                    const ptBal = Number(claim.patientBalance ?? 0);
                    const insPend = Number(claim.insurancePendingBalance ?? Math.max(0, Number(claim.outstandingArBalance || 0) - ptBal));
                    const grossCharge = Number(claim.totalGrossCharge ?? ((claim.outstandingArBalance || 0) + (claim.totalPaidAmount || 0)));
                    const isSynced = claim.rcmStatus === 'REMITTANCE_SYNCED';

                    let priorityClass = 'priority-low';
                    if (priorityScore >= 75) priorityClass = 'priority-high';
                    else if (priorityScore >= 50) priorityClass = 'priority-medium';

                    return (
                      <tr key={claim.id}>
                        <td>
                          <div className="font-bold text-sky font-mono">{claim.claimNumber}</div>
                          <div className="text-xs text-[var(--text-secondary)]">DOS: {claim.surgeryDate || claim.dateOfService || 'N/A'}</div>
                        </td>
                        <td>
                          <div className="font-semibold text-[var(--text-primary)]">{claim.patientName}</div>
                          <div className="text-xs font-mono text-[var(--text-secondary)]">{claim.patientMrn || claim.claimNumber}</div>
                        </td>
                        <td>
                          <div className="text-[var(--text-primary)]">{claim.primaryPayerName}</div>
                          <span className={`ar-badge ${FINANCIAL_CLASSES[claim.financialClass]?.badgeClass || 'bg-[var(--bg-subtab)] text-[var(--text-secondary)]'}`}>
                            {FINANCIAL_CLASSES[claim.financialClass]?.label || claim.financialClass}
                          </span>
                        </td>
                        <td>
                          <div className="text-emerald font-mono font-bold">
                            ${Number(claim.outstandingArBalance || 0).toFixed(2)}
                          </div>
                          <div className="text-xs font-mono text-[var(--text-secondary)]">
                            Ins: ${insPend.toFixed(2)} • Pt: ${ptBal.toFixed(2)}
                          </div>
                          <div className="text-xs text-slate-500 font-mono">
                            Gross/Est: ${grossCharge.toFixed(2)}
                          </div>
                        </td>
                        <td>
                          <div className="font-mono font-bold text-[var(--text-primary)]">
                            {days} Days
                          </div>
                          <span className={`ar-badge ${bucket.badgeClass}`}>
                            {bucket.label}
                          </span>
                        </td>
                        <td>
                          <span className={`ar-badge ${isSynced ? 'bg-emerald-950/40 text-emerald-600 border-emerald-800' : 'bg-amber-950/40 text-amber-600 border-amber-800'}`}>
                            {isSynced ? 'Remittance Synced' : 'DOS-Based Estimate'}
                          </span>
                        </td>
                        <td>
                          <span className={`priority-pill ${priorityClass}`}>
                            {priorityScore.toFixed(1)}
                          </span>
                        </td>
                        <td>
                          <div className="text-xs text-[var(--text-secondary)]">
                            {claim.lastTouchAction ? TOUCH_ACTION_TYPES[claim.lastTouchAction]?.label || claim.lastTouchAction : 'No Touch'}
                          </div>
                          <div className="text-xs text-slate-500">
                            {claim.lastTouchDate || 'Never'} ({claim.daysUntouched}d ago)
                          </div>
                        </td>
                        <td>
                          <button
                            className="ar-btn ar-btn-secondary"
                            style={{ padding: '5px 10px', fontSize: '0.8125rem', whiteSpace: 'nowrap' }}
                            onClick={() => setTouchModalClaim(claim)}
                          >
                            <PhoneCall size={13} />
                            Log Touch
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 2: COLLECTOR WORK QUEUES                                   */}
      {/* ============================================================== */}
      {activeTab === 'queues' && (
        <div>
          {/* Queue Filter Ribbon */}
          <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
            <button
              className={`ar-btn ${selectedQueueFilter === 'ALL' ? 'ar-btn-primary' : 'ar-btn-secondary'}`}
              onClick={() => setSelectedQueueFilter('ALL')}
            >
              All Open Claims ({claimsList.length})
            </button>
            {Object.values(WORK_QUEUE_DEFINITIONS).map(q => (
              <button
                key={q.id}
                className={`ar-btn ${selectedQueueFilter === q.id ? 'ar-btn-primary' : 'ar-btn-secondary'}`}
                onClick={() => setSelectedQueueFilter(q.id)}
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Work Queue Claims Table */}
          <div className="ar-table-responsive">
            <table className="ar-table">
              <thead>
                <tr>
                  <th>Priority</th>
                  <th>Claim & Procedure</th>
                  <th>Payer & Contact</th>
                  <th>Outstanding AR</th>
                  <th>Aging ({agingBasis})</th>
                  <th>Days Untouched</th>
                  <th>Last Outcome</th>
                  <th>Collector Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredQueueClaims.length === 0 ? (
                  <tr>
                    <td colSpan="8" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                      No claims currently queued in this category.
                    </td>
                  </tr>
                ) : (
                  filteredQueueClaims.map(claim => {
                    const days = agingBasis === 'BILL_DATE' ? claim.agingDaysBill : claim.agingDaysDos;
                    const bucket = classifyAgingBucket(days);
                    const priorityScore = claim.priorityScore || 50.0;

                    let priorityClass = 'priority-low';
                    if (priorityScore >= 75) priorityClass = 'priority-high';
                    else if (priorityScore >= 50) priorityClass = 'priority-medium';

                    return (
                      <tr key={claim.id}>
                        <td>
                          <span className={`priority-pill ${priorityClass}`}>
                            {priorityScore.toFixed(1)}
                          </span>
                        </td>
                        <td>
                          <div className="font-bold text-sky font-mono">{claim.claimNumber}</div>
                          <div className="text-xs text-[var(--text-secondary)]">{claim.procedureDescription || claim.agingBasisNote || 'Surgical Case'}</div>
                          <div className="text-xs text-slate-500">{claim.surgeonName || ''}</div>
                        </td>
                        <td>
                          <div className="font-semibold text-[var(--text-primary)]">{claim.primaryPayerName}</div>
                          <div className="text-xs text-[var(--text-secondary)]">Patient: {claim.patientName}</div>
                        </td>
                        <td>
                          <div className="text-emerald font-mono font-bold text-sm">
                            ${claim.outstandingArBalance.toFixed(2)}
                          </div>
                          <span className="ar-badge bg-[var(--bg-subtab)] text-[var(--text-secondary)]">
                            {claim.rcmStatus}
                          </span>
                        </td>
                        <td>
                          <div className="font-mono font-bold text-[var(--text-primary)]">{days} Days</div>
                          <span className={`ar-badge ${bucket.badgeClass}`}>
                            {bucket.label}
                          </span>
                        </td>
                        <td>
                          <span className={`font-mono font-semibold ${claim.daysUntouched >= 14 ? 'text-rose' : 'text-[var(--text-secondary)]'}`}>
                            {claim.daysUntouched} Days
                          </span>
                          <div className="text-xs text-slate-500">
                            Touches: {claim.touchCount || 0}
                          </div>
                        </td>
                        <td>
                          <div className="text-xs text-[var(--text-secondary)] max-w-xs truncate" title={claim.lastTouchNotes}>
                            {claim.lastTouchNotes || 'No notes logged yet.'}
                          </div>
                        </td>
                        <td>
                          <button
                            className="ar-btn ar-btn-emerald"
                            style={{ padding: '6px 12px', fontSize: '0.8125rem', whiteSpace: 'nowrap' }}
                            onClick={() => setTouchModalClaim(claim)}
                          >
                            <PhoneCall size={13} />
                            Work Claim
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 3: PAYER FINANCIAL CLASS ROLLUP                            */}
      {/* ============================================================== */}
      {activeTab === 'payer_class' && (
        <div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4">
            {Object.values(FINANCIAL_CLASSES).map(fc => {
              const data = kpis.financialClassBreakdown[fc.id] || { count: 0, dollars: 0 };
              const pct = kpis.totalArBalance > 0 ? ((data.dollars / kpis.totalArBalance) * 100).toFixed(1) : 0;
              return (
                <div key={fc.id} className="ar-kpi-card" style={{ padding: '14px' }}>
                  <div className="ar-kpi-label">{fc.label}</div>
                  <div className="ar-kpi-number text-sky mt-2">
                    ${data.dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="ar-kpi-subtext mt-1">
                    <span>{data.count} Claims ({pct}% Share)</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Breakdown Matrix by Financial Class */}
          <div className="ar-table-responsive">
            <table className="ar-table">
              <thead>
                <tr>
                  <th>Financial Class</th>
                  <th>Total Claims</th>
                  <th>Total AR Balance</th>
                  <th>% Portfolio Share</th>
                  <th>0–30d</th>
                  <th>31–60d</th>
                  <th>61–90d</th>
                  <th>&gt;90d High Risk</th>
                  <th>Status Assessment</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(FINANCIAL_CLASSES).map(fc => {
                  const data = kpis.financialClassBreakdown[fc.id] || { count: 0, dollars: 0 };
                  const pct = kpis.totalArBalance > 0 ? ((data.dollars / kpis.totalArBalance) * 100).toFixed(1) : 0;

                  // Compute bucket subsets for this class (reactive to active filters and aging basis)
                  const getDays = (c) => (agingBasis === 'BILL_DATE' ? Number(c.agingDaysBill || 0) : Number(c.agingDaysDos || 0));
                  const classClaims = filteredMatrixClaims.filter(c => c.financialClass === fc.id);
                  const b0_30 = classClaims.filter(c => getDays(c) <= 30).reduce((acc, c) => acc + c.outstandingArBalance, 0);
                  const b31_60 = classClaims.filter(c => getDays(c) > 30 && getDays(c) <= 60).reduce((acc, c) => acc + c.outstandingArBalance, 0);
                  const b61_90 = classClaims.filter(c => getDays(c) > 60 && getDays(c) <= 90).reduce((acc, c) => acc + c.outstandingArBalance, 0);
                  const bOver90 = classClaims.filter(c => getDays(c) > 90).reduce((acc, c) => acc + c.outstandingArBalance, 0);

                  return (
                    <tr key={fc.id}>
                      <td>
                        <div className="font-semibold text-[var(--text-primary)]">{fc.label}</div>
                        <div className="text-xs text-[var(--text-secondary)]">{fc.description}</div>
                      </td>
                      <td className="font-mono font-bold">{data.count}</td>
                      <td className="font-mono font-bold text-emerald">
                        ${data.dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="font-mono text-sky">{pct}%</td>
                      <td className="font-mono text-[var(--text-secondary)]">${b0_30.toFixed(2)}</td>
                      <td className="font-mono text-[var(--text-secondary)]">${b31_60.toFixed(2)}</td>
                      <td className="font-mono text-amber">${b61_90.toFixed(2)}</td>
                      <td className="font-mono text-rose font-bold">${bOver90.toFixed(2)}</td>
                      <td>
                        <span className={`ar-badge ${bOver90 > 0 ? 'bg-amber-950/40 text-amber-600 border-amber-800' : 'bg-emerald-950/40 text-emerald-600 border-emerald-800'}`}>
                          {bOver90 > 0 ? 'Action Required' : 'Compliant'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 4: COLLECTOR TOUCH HISTORY                                 */}
      {/* ============================================================== */}
      {activeTab === 'touches' && (
        <div>
          <div className="ar-table-responsive">
            <table className="ar-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Claim & Payer</th>
                  <th>Action Type</th>
                  <th>Contact & Ref #</th>
                  <th>Promise to Pay</th>
                  <th>Next Follow-up</th>
                  <th>Resolution Notes</th>
                </tr>
              </thead>
              <tbody>
                {touchHistory.map(tch => (
                  <tr key={tch.id}>
                    <td className="text-xs font-mono text-[var(--text-secondary)]">
                      {new Date(tch.timestamp).toLocaleString()}
                    </td>
                    <td>
                      <div className="font-bold text-sky font-mono">{tch.claimNumber}</div>
                      <div className="text-xs text-[var(--text-secondary)]">{tch.payerName}</div>
                    </td>
                    <td>
                      <span className="ar-badge bg-sky-950/40 text-sky-600 border-sky-800">
                        {TOUCH_ACTION_TYPES[tch.actionType]?.label || tch.actionType}
                      </span>
                      <div className="text-xs text-slate-500 mt-1">{tch.actionBy}</div>
                    </td>
                    <td>
                      <div className="text-[var(--text-primary)] text-xs font-semibold">{tch.contactPerson}</div>
                      <div className="text-xs font-mono text-[var(--text-secondary)]">{tch.referenceNumber}</div>
                    </td>
                    <td>
                      {tch.promisedAmount > 0 ? (
                        <div>
                          <div className="text-emerald font-mono font-bold text-xs">
                            ${tch.promisedAmount.toFixed(2)}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">Due: {tch.promisedDate || 'Pending'}</div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </td>
                    <td>
                      {tch.followUpDate ? (
                        <span className="ar-badge bg-amber-950/40 text-amber-600 border-amber-800">
                          {tch.followUpDate}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </td>
                    <td className="text-xs text-[var(--text-secondary)] max-w-sm">
                      {tch.outcomeNotes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: LOG COLLECTOR TOUCH                                     */}
      {/* ============================================================== */}
      {touchModalClaim && (
        <div className="ar-modal-backdrop">
          <div className="ar-modal-card">
            <div className="ar-modal-header">
              <h2 className="ar-modal-title flex items-center gap-2">
                <PhoneCall size={18} className="text-sky" />
                Log Collector Touch: {touchModalClaim.claimNumber}
              </h2>
              <button
                type="button"
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                onClick={() => setTouchModalClaim(null)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleTouchSubmit}>
              <div className="ar-modal-body">
                {/* Claim Summary Strip */}
                <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '8px', padding: '12px' }}>
                  <div className="flex justify-between items-center text-xs mb-1">
                    <span className="text-[var(--text-secondary)]">Payer:</span>
                    <span className="text-[var(--text-primary)] font-semibold">{touchModalClaim.primaryPayerName}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs mb-1">
                    <span className="text-[var(--text-secondary)]">Patient:</span>
                    <span className="text-[var(--text-primary)]">{touchModalClaim.patientName} ({touchModalClaim.patientMrn || touchModalClaim.claimNumber})</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-[var(--text-secondary)]">Outstanding AR:</span>
                    <span className="text-emerald font-mono font-bold">${Number(touchModalClaim.outstandingArBalance || 0).toFixed(2)}</span>
                  </div>
                </div>

                <div>
                  <label className="ar-form-label">Action Performed</label>
                  <select
                    className="ar-form-select"
                    value={touchActionType}
                    onChange={(e) => setTouchActionType(e.target.value)}
                  >
                    {Object.values(TOUCH_ACTION_TYPES).map(act => (
                      <option key={act.id} value={act.id}>{act.label}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="ar-form-label">Contact / Examiner Name</label>
                    <input
                      type="text"
                      className="ar-form-input"
                      placeholder="e.g. Examiner Jessica (Ext 401)"
                      value={touchContactPerson}
                      onChange={(e) => setTouchContactPerson(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="ar-form-label">Call Reference #</label>
                    <input
                      type="text"
                      className="ar-form-input"
                      placeholder="e.g. REF-881920"
                      value={touchReferenceNumber}
                      onChange={(e) => setTouchReferenceNumber(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="ar-form-label">Promise to Pay Amount ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="ar-form-input"
                      placeholder="0.00"
                      value={touchPromisedAmount}
                      onChange={(e) => setTouchPromisedAmount(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="ar-form-label">Promise Date</label>
                    <input
                      type="date"
                      className="ar-form-input"
                      value={touchPromisedDate}
                      onChange={(e) => setTouchPromisedDate(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="ar-form-label">Next Follow-Up Date</label>
                  <input
                    type="date"
                    className="ar-form-input"
                    value={touchFollowUpDate}
                    onChange={(e) => setTouchFollowUpDate(e.target.value)}
                  />
                </div>

                <div>
                  <label className="ar-form-label">Outcome Notes</label>
                  <textarea
                    rows={3}
                    className="ar-form-textarea"
                    placeholder="Enter detailed outcome from carrier contact or portal verification..."
                    value={touchOutcomeNotes}
                    onChange={(e) => setTouchOutcomeNotes(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="ar-modal-footer">
                <button
                  type="button"
                  className="ar-btn ar-btn-secondary"
                  onClick={() => setTouchModalClaim(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="ar-btn ar-btn-primary">
                  Save Activity Touch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


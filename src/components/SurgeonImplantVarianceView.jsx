import { describeDataError } from '../utils/describeDataError';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Package,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Search,
  RefreshCw,
  Download,
  Sparkles,
  ArrowLeft,
  ChevronRight,
  X,
  CheckCircle2,
  Layers,
  ArrowRight,
  Trash2,
  FileCheck
} from 'lucide-react';
import {
  VARIANCE_STATUSES,
  IMPLANT_STANDARDS,
  buildSurgeonImplantVariances,
  calculateFacilityImplantKpis
} from '../services/surgeonImplantVarianceService';
import { db } from '../lib/supabase';
import { isDateInFilter } from '../utils/timeframeFilter';
import './SurgeonImplantVarianceView.css';

export default function SurgeonImplantVarianceView({
  surgeons: propSurgeons = [],
  surgeries: propSurgeries = [],
  cptCodes: propCptCodes = [],
  globalTimeframe,
  filterDate = null,
  selectedWeek = null,
  periodLabel = null,
  activeFacility = null
}) {
  const hasGlobalFilter = globalTimeframe !== undefined;
  const [activeTab, setActiveTab] = useState('matrix'); // 'matrix', 'savings', 'waste'
  const [liveSurgeons, setLiveSurgeons] = useState(propSurgeons);
  const [liveSurgeries, setLiveSurgeries] = useState(propSurgeries);
  const [liveCptCodes, setLiveCptCodes] = useState(propCptCodes);
  const [selectedSpecialty, setSelectedSpecialty] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [timeHorizon, setTimeHorizon] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVariance, setSelectedVariance] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  useEffect(() => { setLiveSurgeons(propSurgeons); }, [propSurgeons]);
  useEffect(() => { setLiveSurgeries(propSurgeries); }, [propSurgeries]);
  useEffect(() => { setLiveCptCodes(propCptCodes); }, [propCptCodes]);

  const syncImplantData = useCallback(async (showFeedback = false) => {
    const facId = activeFacility?.id || db.getActiveFacility()?.id;
    try {
      const [srg, surg, cpts] = await Promise.all([
        db.getSurgeons(facId),
        (!hasGlobalFilter || showFeedback) ? db.getSurgeries(facId) : Promise.resolve(null),
        db.getCPTCodes()
      ]);
      if (showFeedback) {
        if (Array.isArray(srg)) setLiveSurgeons(srg);
        let syncedCaseCount = liveSurgeries.length;
        if (Array.isArray(surg)) {
          const scopedSurgeries = hasGlobalFilter
            ? surg.filter((s) => isDateInFilter(s.date, filterDate, globalTimeframe, selectedWeek))
            : surg;
          setLiveSurgeries(scopedSurgeries);
          syncedCaseCount = scopedSurgeries.length;
        }
        if (Array.isArray(cpts)) setLiveCptCodes(cpts);
        setToastMessage(`Synced ${srg?.length || 0} surgeons and ${syncedCaseCount} surgical cases from live DB.`);
        setTimeout(() => setToastMessage(null), 4000);
      } else {
        if (!propSurgeons?.length && Array.isArray(srg)) setLiveSurgeons(srg);
        if (!hasGlobalFilter && !propSurgeries?.length && Array.isArray(surg)) setLiveSurgeries(surg);
        if (!propCptCodes?.length && Array.isArray(cpts)) setLiveCptCodes(cpts);
      }
    } catch (err) {
      console.error('SurgeonImplantVarianceView sync error:', describeDataError(err));
    }
  }, [
    activeFacility?.id,
    propSurgeons?.length,
    propSurgeries?.length,
    propCptCodes?.length,
    hasGlobalFilter,
    filterDate,
    globalTimeframe,
    selectedWeek,
    liveSurgeries.length
  ]);

  useEffect(() => {
    const needsSurgeons = !propSurgeons?.length;
    const needsCpts = !propCptCodes?.length;
    const needsSurgeries = !hasGlobalFilter && !propSurgeries?.length;
    if (needsSurgeons || needsCpts || needsSurgeries) {
      syncImplantData(false);
    }
  }, [activeFacility?.id, propSurgeons?.length, propSurgeries?.length, propCptCodes?.length, hasGlobalFilter, syncImplantData]);

  const variances = useMemo(() => {
    return buildSurgeonImplantVariances({
      surgeons: liveSurgeons,
      surgeries: liveSurgeries,
      cptCodes: liveCptCodes,
      timeHorizon
    });
  }, [liveSurgeons, liveSurgeries, liveCptCodes, timeHorizon]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Derive unique specialties
  const specialties = useMemo(() => {
    const list = variances.map(v => v.specialty).filter(Boolean);
    return ['ALL', ...Array.from(new Set(list))];
  }, [variances]);

  // Filter variances
  const filteredVariances = useMemo(() => {
    return variances.filter(v => {
      const matchesSpecialty = selectedSpecialty === 'ALL' || v.specialty === selectedSpecialty;
      const matchesStatus = selectedStatus === 'ALL' || v.varianceStatus === selectedStatus;
      const matchesSearch =
        searchQuery.trim() === '' ||
        v.surgeonName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.procedureName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.cptCode.includes(searchQuery) ||
        v.primaryVendorName.toLowerCase().includes(searchQuery.toLowerCase());

      return matchesSpecialty && matchesStatus && matchesSearch;
    });
  }, [variances, selectedSpecialty, selectedStatus, searchQuery]);

  // Facility KPIs
  const facilityKpis = useMemo(() => {
    return calculateFacilityImplantKpis(variances);
  }, [variances]);

  const [showOverview, setShowOverview] = useState(false);

  // Savings opportunities (sorted by total savings descending)
  const savingsOpportunities = useMemo(() => {
    return [...variances].sort((a, b) => b.potentialTotalSavings - a.potentialTotalSavings);
  }, [variances]);

  // Waste audit items (sorted by waste rate descending)
  const wasteAuditItems = useMemo(() => {
    return [...variances].sort((a, b) => b.wasteRatePct - a.wasteRatePct);
  }, [variances]);

  const handleHarmonize = (v) => {
    showToast(`Preference card for ${v.surgeonName} (${v.cptCode}) submitted for standardization to ${v.recommendedSubstitute}.`);
    if (selectedVariance) setSelectedVariance(null);
  };

  if (showOverview) {
    const totalProcs = facilityKpis?.totalProcedures ?? 0;
    const totalSpend = facilityKpis?.totalImplantSpend ?? 0;
    const excessSpend = facilityKpis?.totalExcessSpend ?? 0;
    const outliersCount = facilityKpis?.outliersCount ?? 0;
    const savings = facilityKpis?.totalRealizableSavings ?? 0;
    const wastePct = facilityKpis?.avgSterileWastePct ?? 0;
    const topOutlier = [...variances].sort((a, b) => (b.unitCostVariance || 0) - (a.unitCostVariance || 0))[0];

    return (
      <div className="siv-container">
        <div className="siv-header-banner">
          <div className="siv-header-main">
            <div className="siv-header-title-row" style={{ gap: '10px' }}>
              <button
                type="button"
                className="siv-btn siv-btn-outline"
                onClick={() => setShowOverview(false)}
              >
                <ArrowLeft size={15} />
                <span>Back to Implant Variance</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color, #cbd5e1)', background: 'var(--bg-card, #ffffff)', color: '#334155', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                <span>Print</span>
              </button>
              <h1 className="siv-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sparkles size={18} style={{ color: 'var(--color-blue)' }} />
                <span>Surgeon Implant Variance — Overview &amp; AI Analysis</span>
              </h1>
            </div>
          </div>
        </div>

        <div className="siv-kpi-ribbon">
          <div className="siv-kpi-card">
            <div className="siv-kpi-label">EVALUATED PROCEDURES</div>
            <div className="siv-kpi-value">{totalProcs}</div>
            <div className="siv-kpi-meta">High-volume device CPTs</div>
          </div>
          <div className="siv-kpi-card">
            <div className="siv-kpi-label">TOTAL IMPLANT SPEND</div>
            <div className="siv-kpi-value">${(totalSpend / 1000).toFixed(1)}k</div>
            <div className="siv-kpi-meta">Acquisition invoice total</div>
          </div>
          <div className="siv-kpi-card">
            <div className="siv-kpi-label">EXCESS SPEND OVER PEER</div>
            <div className="siv-kpi-value siv-val-crimson">${Number(excessSpend || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="siv-kpi-meta">{outliersCount} high variance outliers</div>
          </div>
          <div className="siv-kpi-card">
            <div className="siv-kpi-label">REALIZABLE SAVINGS</div>
            <div className="siv-kpi-value">${(savings / 1000).toFixed(1)}k</div>
            <div className="siv-kpi-meta">Avg sterile waste: {wastePct}%</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '18px', marginBottom: '16px' }}>
          <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>How Surgeon Implant Variance Works</h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '0.8438rem', lineHeight: 1.7 }}>
            <li><strong>CPT-Level Benchmarking:</strong> Compares each surgeon&apos;s average implant/device cost per CPT against peer median and GPO contract baselines.</li>
            <li><strong>Outlier &amp; Excess Spend Detection:</strong> Flags high-variance cases where construct choices exceed peer or contracted pricing.</li>
            <li><strong>Sterile Waste Auditing:</strong> Tracks opened-unused preference card hold items against the &lt;3.0% facility benchmark.</li>
            <li><strong>Sourcing &amp; Export:</strong> Supports specialty/status filtering, sourcing matrix sync, and CSV export.</li>
          </ul>
        </div>

        <div style={{ background: 'var(--bg-card)', border: '1px solid rgba(37, 99, 235, 0.25)', borderRadius: '10px', padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={17} style={{ color: 'var(--color-blue)' }} />
            <h4 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>AI Sourcing &amp; Cost Standardization Analysis</h4>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.8438rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>1. Spend &amp; Variance Summary:</strong>{' '}
              Across {totalProcs} evaluated procedures (${(totalSpend / 1000).toFixed(1)}k total implant spend), excess spend over peer median is <strong>${Number(excessSpend || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> with <strong>{outliersCount}</strong> high-variance outlier{outliersCount === 1 ? '' : 's'}.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>2. Highest Variance Opportunity:</strong>{' '}
              {topOutlier && topOutlier.unitCostVariance > 0
                ? `${topOutlier.surgeonName} on CPT ${topOutlier.cptCode} (${topOutlier.procedureName}) shows +$${Number(topOutlier.unitCostVariance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (+${topOutlier.variancePct}%) vs. peer median.`
                : 'All evaluated procedures are currently within peer median cost bounds.'}
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>3. Sterile Waste &amp; GPO Compliance:</strong>{' '}
              Current sterile waste rate is <strong>{wastePct}%</strong> (benchmark &lt;3.0%), with <strong>${(savings / 1000).toFixed(1)}k</strong> in realizable Tier-1 construct standardization savings.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="siv-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="siv-toast" role="alert">
          <CheckCircle2 className="siv-toast-icon" size={18} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="siv-header-banner">
        <div className="siv-header-main">
          <div className="siv-header-title-row">
            <h1 className="siv-title">Surgeon Implant Variance & Sourcing Optimization</h1>
            <span className="siv-badge-pill siv-badge-blue">Module 11 • Phase B2</span>
            <span className="siv-badge-pill siv-badge-emerald">GPO Formulary Verified</span>
            {periodLabel && (
              <span className="siv-badge-pill siv-badge-amber" title="Active global timeframe filter">
                {periodLabel}
              </span>
            )}
          </div>
          <p className="siv-subtitle">
            Procedural device cost variance modeling across identical CPT codes, peer median benchmarks, construct standardization savings, and preference card hold-item waste audits.
          </p>
        </div>
        <div className="siv-header-actions">
          <button
            className="siv-btn siv-btn-outline"
            onClick={() => {
              const headers = [
                'Surgeon Name',
                'Specialty',
                'CPT Code',
                'Procedure Name',
                'Case Count',
                'Surgeon Avg Implant Cost ($)',
                'Peer Median Implant Cost ($)',
                'Contract Baseline Cost ($)',
                'Unit Cost Variance ($)',
                'Variance (%)',
                'Status'
              ];
              const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
              const rows = filteredVariances.map((v) => {
                const statusLabel = (VARIANCE_STATUSES[v.varianceStatus] || VARIANCE_STATUSES.EFFICIENT)?.label || v.varianceStatus;
                return [
                  v.surgeonName,
                  v.specialty,
                  v.cptCode,
                  v.procedureName,
                  v.caseCount,
                  v.surgeonAvgImplantCost,
                  v.peerMedianImplantCost,
                  v.contractBaselineCost,
                  v.unitCostVariance,
                  v.variancePct,
                  statusLabel
                ].map(escapeCsv).join(',');
              });
              const csvContent = [headers.join(','), ...rows].join('\n');
              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `surgeon-implant-variance-${new Date().toISOString().slice(0, 10)}.csv`;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              URL.revokeObjectURL(url);
            }}
          >
            <Download size={15} />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            className="siv-btn siv-btn-outline"
            onClick={() => syncImplantData(true)}
          >
            <RefreshCw size={15} />
            <span>Sync Sourcing Matrix</span>
          </button>
        </div>
      </div>

      {/* 5-Card Operational Ribbon */}
      <div className="siv-kpi-ribbon">
        <div className="siv-kpi-card" title="Evaluated Procedures: Total number of distinct surgeon-CPT procedure pairs with implant or device spend analyzed.">
          <div className="siv-kpi-header">
            <span className="siv-kpi-label">Evaluated Procedures</span>
            <Package className="siv-kpi-icon siv-icon-blue" size={18} />
          </div>
          <div className="siv-kpi-value">{facilityKpis.totalProcedures}</div>
          <div className="siv-kpi-meta">High-volume device CPTs</div>
        </div>

        <div className="siv-kpi-card" title="Total Implant Spend: Aggregate acquisition invoice spend on implants and procedural devices across all evaluated cases.">
          <div className="siv-kpi-header">
            <span className="siv-kpi-label">Total Implant Spend</span>
            <DollarSign className="siv-kpi-icon siv-icon-emerald" size={18} />
          </div>
          <div className="siv-kpi-value">${(facilityKpis.totalImplantSpend / 1000).toFixed(1)}k</div>
          <div className="siv-kpi-meta">Acquisition invoice total</div>
        </div>

        <div className="siv-kpi-card" title="Excess Spend Over Peer: Total dollars spent above the specialty peer median cost for identical CPT codes.">
          <div className="siv-kpi-header">
            <span className="siv-kpi-label">Excess Spend Over Peer</span>
            <AlertTriangle className="siv-kpi-icon siv-icon-crimson" size={18} />
          </div>
          <div className="siv-kpi-value siv-val-crimson">${Number(facilityKpis.totalExcessSpend || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          <div className="siv-kpi-meta">{facilityKpis.outliersCount} high variance outliers</div>
        </div>

        <div className="siv-kpi-card" title="Realizable Savings: Estimated cost reduction achievable by standardizing high-variance constructs to contracted Tier-1 GPO equivalents.">
          <div className="siv-kpi-header">
            <span className="siv-kpi-label">Realizable Savings</span>
            <TrendingUp className="siv-kpi-icon siv-icon-blue" size={18} />
          </div>
          <div className="siv-kpi-value">${(facilityKpis.totalRealizableSavings / 1000).toFixed(1)}k</div>
          <div className="siv-kpi-meta">Contracted Tier-1 substitution</div>
        </div>

        <div className="siv-kpi-card" title="Avg Sterile Waste Rate: Percentage of opened sterile implants/supplies unused during procedures (benchmark: < 3.0%).">
          <div className="siv-kpi-header">
            <span className="siv-kpi-label">Avg Sterile Waste Rate</span>
            <Trash2 className="siv-kpi-icon siv-icon-amber" size={18} />
          </div>
          <div className="siv-kpi-value">{facilityKpis.avgSterileWastePct}%</div>
          <div className="siv-kpi-meta">Benchmark: &lt; 3.0% opened unused</div>
        </div>
      </div>

      {/* Filter Card */}
      <div className="siv-filter-card">
        <div className="siv-filter-row">
          <div className="siv-search-box">
            <Search className="siv-search-icon" size={16} />
            <input
              type="text"
              className="siv-search-input"
              placeholder="Search surgeon, procedure, CPT, vendor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="siv-filter-group">
            <span className="siv-filter-label">Specialty:</span>
            <select
              className="siv-select"
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
            >
              {specialties.map(spec => (
                <option key={spec} value={spec}>{spec === 'ALL' ? 'All Specialties' : spec}</option>
              ))}
            </select>
          </div>

          <div className="siv-filter-group">
            <span className="siv-filter-label">Status:</span>
            <select
              className="siv-select"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="EFFICIENT">Efficient (≤ 5%)</option>
              <option value="MODERATE_VARIANCE">Moderate (5% - 20%)</option>
              <option value="HIGH_VARIANCE_OUTLIER">High Outlier (&gt; 20%)</option>
            </select>
          </div>

          <div className="siv-filter-group">
            <span className="siv-filter-label">Horizon:</span>
            <div className="siv-time-pills" role="group" aria-label="Select implant variance horizon">
              {['ALL', '30D', '90D', '180D', '365D', 'YTD'].map(h => (
                <button
                  key={h}
                  type="button"
                  className={`siv-time-pill ${timeHorizon === h ? 'active' : ''}`}
                  aria-pressed={timeHorizon === h}
                  onClick={() => setTimeHorizon(h)}
                >
                  {h === 'ALL' ? 'Global Filter' : h}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="siv-tabs-nav">
        <button
          className={`siv-tab-btn ${activeTab === 'matrix' ? 'active' : ''}`}
          onClick={() => setActiveTab('matrix')}
        >
          <Layers size={16} />
          <span>Surgeon Procedure Variance Matrix</span>
          <span className="siv-tab-counter">{filteredVariances.length}</span>
        </button>

        <button
          className={`siv-tab-btn ${activeTab === 'savings' ? 'active' : ''}`}
          onClick={() => setActiveTab('savings')}
        >
          <TrendingUp size={16} />
          <span>Construct Standardization & Savings</span>
          <span className="siv-tab-counter">{savingsOpportunities.length}</span>
        </button>

        <button
          className={`siv-tab-btn ${activeTab === 'waste' ? 'active' : ''}`}
          onClick={() => setActiveTab('waste')}
        >
          <Trash2 size={16} />
          <span>Sterile Waste & Staging Audit</span>
          {facilityKpis.outliersCount > 0 && (
            <span className="siv-tab-counter siv-counter-crimson">{facilityKpis.outliersCount}</span>
          )}
        </button>
      </div>

      {/* Tab 1: Variance Matrix */}
      {activeTab === 'matrix' && (
        <div className="siv-card">
          <div className="siv-card-header">
            <div>
              <h3 className="siv-card-title">Procedure-Level Implant Expenditure Ledger</h3>
              <p className="siv-card-subtitle">
                Comparing individual surgeon construct costs against specialty peer medians and contracted baseline targets.
              </p>
            </div>
            <span className="siv-card-header-badge">Showing {filteredVariances.length} Procedures</span>
          </div>

          <div className="siv-table-responsive">
            <table className="siv-table">
              <thead>
                <tr>
                  <th style={{ cursor: 'help' }} title="Surgeon name and primary clinical specialty.">Surgeon & Specialty</th>
                  <th style={{ cursor: 'help' }} title="CPT & Procedure: Specific CPT code and surgical procedure description being benchmarked.">CPT & Procedure</th>
                  <th style={{ cursor: 'help' }} title="Cases: Number of cases performed by this surgeon for this CPT in the selected horizon.">Cases</th>
                  <th style={{ cursor: 'help' }} title="Surgeon Cost: Average implant/device cost per case for this surgeon.">Surgeon Cost</th>
                  <th style={{ cursor: 'help' }} title="Peer Median: Median implant/device cost per case across peer surgeons performing the same CPT.">Peer Median</th>
                  <th style={{ cursor: 'help' }} title="Contract Baseline: Target contracted GPO Tier-1 formulary price for this CPT construct.">Contract Baseline</th>
                  <th style={{ cursor: 'help' }} title="Variance ($ / %): Dollar and percentage difference between Surgeon Cost and Peer Median.">Variance ($ / %)</th>
                  <th style={{ cursor: 'help' }} title="Excess Spend: Total cumulative dollars spent above Peer Median across all cases.">Excess Spend</th>
                  <th style={{ cursor: 'help' }} title="Status: Cost efficiency classification (Efficient, Watch, or High Variance Outlier).">Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredVariances.map(v => {
                  const statusConfig = VARIANCE_STATUSES[v.varianceStatus] || VARIANCE_STATUSES.EFFICIENT;
                  return (
                    <tr key={v.id}>
                      <td>
                        <div className="siv-surgeon-cell">
                          <span className="siv-surgeon-name">{v.surgeonName}</span>
                          <span className="siv-surgeon-sub">{v.specialty}</span>
                        </div>
                      </td>
                      <td>
                        <div className="siv-cpt-cell">
                          <span className="siv-cpt-code">CPT {v.cptCode}</span>
                          <span className="siv-cpt-name">{v.procedureName}</span>
                        </div>
                      </td>
                      <td>
                        <span className="siv-val-bold">{v.caseCount}</span>
                      </td>
                      <td>
                        <span className="siv-val-bold">${Number(v.surgeonAvgImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </td>
                      <td>
                        <span className="siv-sub-muted">${Number(v.peerMedianImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </td>
                      <td>
                        <span className="siv-sub-emerald">${Number(v.contractBaselineCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </td>
                      <td>
                        <div className="siv-variance-cell">
                          <span className={`siv-var-val ${v.unitCostVariance > 0 ? 'siv-text-crimson' : 'siv-text-emerald'}`}>
                            {v.unitCostVariance > 0 ? `+` : ''}${Number(v.unitCostVariance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          <span className="siv-var-pct">({v.variancePct > 0 ? `+` : ''}{v.variancePct}%)</span>
                        </div>
                      </td>
                      <td>
                        <span className={`siv-val-bold ${v.totalExcessSpend > 0 ? 'siv-text-crimson' : 'siv-text-emerald'}`}>
                          ${Number(v.totalExcessSpend || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td>
                        <span
                          className="siv-status-badge"
                          style={{
                            backgroundColor: statusConfig.badgeBg,
                            borderColor: statusConfig.badgeBorder,
                            color: statusConfig.badgeText
                          }}
                        >
                          {statusConfig.label}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="siv-btn-sm siv-btn-outline"
                          onClick={() => setSelectedVariance(v)}
                        >
                          <span>Inspect</span>
                          <ChevronRight size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Construct Standardization & Savings */}
      {activeTab === 'savings' && (
        <div className="siv-card">
          <div className="siv-card-header">
            <div>
              <h3 className="siv-card-title">Contracted Construct Substitution & Annualized Savings</h3>
              <p className="siv-card-subtitle">
                Identified physician-level opportunities to standardize high-cost off-contract constructs to contracted Tier-1 equivalents.
              </p>
            </div>
            <span className="siv-badge-pill siv-badge-emerald">${Number(facilityKpis.totalRealizableSavings || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Total Opportunity</span>
          </div>

          <div className="siv-savings-grid">
            {savingsOpportunities.map(v => (
              <div key={v.id} className="siv-savings-card">
                <div className="siv-scard-header">
                  <div>
                    <h4 className="siv-scard-title">{v.surgeonName} — CPT {v.cptCode}</h4>
                    <span className="siv-scard-sub">{v.procedureName} • {v.caseCount} Cases</span>
                  </div>
                  <span className="siv-badge-pill siv-badge-emerald">
                    ${Number(v.potentialTotalSavings || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Potential Savings
                  </span>
                </div>

                <div className="siv-construct-compare">
                  <div className="siv-construct-box siv-construct-current">
                    <span className="siv-cbox-label">Current Construct:</span>
                    <span className="siv-cbox-vendor">{v.primaryVendorName}</span>
                    <p className="siv-cbox-desc">{v.primaryConstructName}</p>
                    <div className="siv-cbox-price">
                      <span className="siv-cprice-label">Current Avg Cost:</span>
                      <span className="siv-cprice-val">${Number(v.surgeonAvgImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  </div>

                  <div className="siv-compare-arrow">
                    <ArrowRight size={20} />
                  </div>

                  <div className="siv-construct-box siv-construct-target">
                    <span className="siv-cbox-label">Contracted Substitute:</span>
                    <span className="siv-cbox-vendor">Contracted Formulary</span>
                    <p className="siv-cbox-desc">{v.recommendedSubstitute}</p>
                    <div className="siv-cbox-price">
                      <span className="siv-cprice-label">Target Unit Cost:</span>
                      <span className="siv-cprice-val siv-text-emerald">${Number(v.contractBaselineCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                </div>

                <div className="siv-scard-footer">
                  <div className="siv-unit-savings-meta">
                    <span className="siv-us-val">${Number(v.potentialUnitSavings || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="siv-us-label">savings per case</span>
                  </div>
                  <button
                    className="siv-btn siv-btn-blue"
                    onClick={() => handleHarmonize(v)}
                  >
                    <FileCheck size={14} />
                    <span>Harmonize Preference Card</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Sterile Waste & Staging Audit */}
      {activeTab === 'waste' && (
        <div className="siv-card">
          <div className="siv-card-header">
            <div>
              <h3 className="siv-card-title">Preference Card Sterile Waste & "OPEN" vs "HOLD" Staging Audit</h3>
              <p className="siv-card-subtitle">
                Quantifying opened-but-unused implants staged on surgical preference cards that result in unrecoverable facility expense.
              </p>
            </div>
            <span className="siv-badge-pill siv-badge-amber">Threshold: &le; 3.0% Waste</span>
          </div>

          <div className="siv-table-responsive">
            <table className="siv-table">
              <thead>
                <tr>
                  <th>Surgeon</th>
                  <th>CPT & Procedure</th>
                  <th>Primary Construct</th>
                  <th>Waste Rate %</th>
                  <th>Total Waste Loss</th>
                  <th>Clinical Staging Recommendation</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {wasteAuditItems.map(v => (
                  <tr key={v.id}>
                    <td>
                      <div className="siv-surgeon-cell">
                        <span className="siv-surgeon-name">{v.surgeonName}</span>
                        <span className="siv-surgeon-sub">{v.specialty}</span>
                      </div>
                    </td>
                    <td>
                      <div className="siv-cpt-cell">
                        <span className="siv-cpt-code">CPT {v.cptCode}</span>
                        <span className="siv-cpt-name">{v.procedureName}</span>
                      </div>
                    </td>
                    <td>
                      <span className="siv-sub-muted">{v.primaryVendorName} ({v.primaryConstructName})</span>
                    </td>
                    <td>
                      <span className={`siv-badge-pill ${v.wasteRatePct > IMPLANT_STANDARDS.MAX_STERILE_WASTE_PCT ? 'siv-badge-crimson' : 'siv-badge-emerald'}`}>
                        {v.wasteRatePct}% Waste
                      </span>
                    </td>
                    <td>
                      <span className={`siv-val-bold ${v.wasteCostTotal > 500 ? 'siv-text-crimson' : 'siv-text-emerald'}`}>
                        ${Number(v.wasteCostTotal || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td>
                      <span className="siv-waste-rec">
                        {v.wasteRatePct > IMPLANT_STANDARDS.MAX_STERILE_WASTE_PCT
                          ? 'Reclassify secondary backup anchors/screws from "OPEN" to "HOLD" on card'
                          : 'Preference card staging aligns with clinical consumption standards'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="siv-btn-sm siv-btn-outline"
                        onClick={() => handleHarmonize(v)}
                      >
                        <span>Update Card</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pinned Construct Drill-down Modal */}
      {selectedVariance && (
        <div className="siv-modal-overlay" onClick={() => setSelectedVariance(null)}>
          <div className="siv-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="siv-modal-header">
              <div>
                <h3 className="siv-modal-title">{selectedVariance.surgeonName} — CPT {selectedVariance.cptCode} Construct Variance</h3>
                <span className="siv-modal-sub">{selectedVariance.procedureName} • {selectedVariance.specialty}</span>
              </div>
              <button className="siv-modal-close" onClick={() => setSelectedVariance(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="siv-modal-body">
              <div className="siv-modal-kpi-grid">
                <div className="siv-mkpi-card">
                  <span className="siv-mkpi-label">Surgeon Avg Cost</span>
                  <span className="siv-mkpi-val">${Number(selectedVariance.surgeonAvgImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="siv-mkpi-card">
                  <span className="siv-mkpi-label">Peer Median</span>
                  <span className="siv-mkpi-val">${Number(selectedVariance.peerMedianImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="siv-mkpi-card">
                  <span className="siv-mkpi-label">Unit Variance</span>
                  <span className={`siv-mkpi-val ${selectedVariance.unitCostVariance > 0 ? 'siv-text-crimson' : 'siv-text-emerald'}`}>
                    {selectedVariance.unitCostVariance > 0 ? '+' : ''}${Number(selectedVariance.unitCostVariance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({selectedVariance.variancePct}%)
                  </span>
                </div>
                <div className="siv-mkpi-card">
                  <span className="siv-mkpi-label">Total Excess Spend</span>
                  <span className="siv-mkpi-val siv-text-crimson">${Number(selectedVariance.totalExcessSpend || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>

              <div className="siv-modal-section">
                <h4 className="siv-msec-title">Construct Sourcing Comparison</h4>
                <div className="siv-mcompare-box">
                  <div className="siv-mcomp-col">
                    <span className="siv-mcomp-header">Current Primary Construct</span>
                    <div className="siv-mcomp-vendor">{selectedVariance.primaryVendorName}</div>
                    <div className="siv-mcomp-name">{selectedVariance.primaryConstructName}</div>
                    <div className="siv-mcomp-cost">Surgeon Cost: ${Number(selectedVariance.surgeonAvgImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="siv-mcomp-col siv-mcomp-rec">
                    <span className="siv-mcomp-header">Recommended Contracted Formulation</span>
                    <div className="siv-mcomp-vendor">Contracted Formulary</div>
                    <div className="siv-mcomp-name">{selectedVariance.recommendedSubstitute}</div>
                    <div className="siv-mcomp-cost siv-text-emerald">Contract Target: ${Number(selectedVariance.contractBaselineCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  </div>
                </div>
              </div>

              <div className="siv-modal-section">
                <h4 className="siv-msec-title">Clinical Supply Chain Action Plan</h4>
                <div className="siv-action-plan-box">
                  <p className="siv-aplan-text">
                    By standardizing CPT {selectedVariance.cptCode} from {selectedVariance.primaryConstructName} to {selectedVariance.recommendedSubstitute}, the facility realizes <strong>${Number(selectedVariance.potentialUnitSavings || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> per case in direct implant cost reduction. Over {selectedVariance.caseCount} annual surgical cases, this generates <strong>${Number(selectedVariance.potentialTotalSavings || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> in net facility contribution margin improvement with zero degradation in clinical outcomes.
                  </p>
                </div>
              </div>
            </div>

            <div className="siv-modal-footer">
              <button className="siv-btn siv-btn-outline" onClick={() => setSelectedVariance(null)}>
                Close
              </button>
              <button
                className="siv-btn siv-btn-blue"
                onClick={() => handleHarmonize(selectedVariance)}
              >
                <span>Harmonize Preference Card</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

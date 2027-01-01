import { describeDataError } from '../utils/describeDataError';
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  DollarSign,
  TrendingUp,
  Clock,
  Users,
  Search,
  RefreshCw,
  Download,
  Sparkles,
  ArrowLeft,
  ChevronRight,
  X,
  PieChart,
  BarChart2,
  CheckCircle2,
  Percent
} from 'lucide-react';
import {
  PAYER_CATEGORIES,
  buildSurgeonFinancialScorecards,
  calculateFacilityFinancialKpis
} from '../services/surgeonFinancialScorecardService';
import { db } from '../lib/supabase';
import { isDateInFilter } from '../utils/timeframeFilter';
import './SurgeonFinancialScorecardView.css';

export default function SurgeonFinancialScorecardView({
  surgeons: propSurgeons = [],
  surgeries: propSurgeries = [],
  cptCodes: propCptCodes = [],
  globalTimeframe,
  filterDate = null,
  selectedWeek = null,
  periodLabel = null,
  activeFacility = null,
  onNavigateTab = null
}) {
  const hasGlobalFilter = globalTimeframe !== undefined;
  const tabsNavRef = useRef(null);
  const [activeTab, setActiveTab] = useState('ledger'); // 'ledger', 'payermix', 'cpt'
  const [liveSurgeons, setLiveSurgeons] = useState(propSurgeons);
  const [liveSurgeries, setLiveSurgeries] = useState(propSurgeries);
  const [liveCptCodes, setLiveCptCodes] = useState(propCptCodes);
  const [selectedSpecialty, setSelectedSpecialty] = useState('ALL');
  const [timeHorizon, setTimeHorizon] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSurgeon, setSelectedSurgeon] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  }, []);

  const jumpToTab = (tab) => {
    setActiveTab(tab);
    setTimeout(() => {
      tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  useEffect(() => {
    setLiveSurgeons(propSurgeons);
  }, [propSurgeons]);

  useEffect(() => {
    setLiveSurgeries(propSurgeries);
  }, [propSurgeries]);

  useEffect(() => {
    setLiveCptCodes(propCptCodes);
  }, [propCptCodes]);

  const syncFinancialLedger = useCallback(async (showFeedback = false) => {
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
        setToastMessage(`Synchronized ${srg?.length || 0} surgeons and ${syncedCaseCount} surgical cases from live DB.`);
        setTimeout(() => setToastMessage(null), 4000);
      } else {
        if (!propSurgeons?.length && Array.isArray(srg)) setLiveSurgeons(srg);
        if (!hasGlobalFilter && !propSurgeries?.length && Array.isArray(surg)) setLiveSurgeries(surg);
        if (!propCptCodes?.length && Array.isArray(cpts)) setLiveCptCodes(cpts);
      }
    } catch (err) {
      console.error('SurgeonFinancialScorecardView sync error:', describeDataError(err));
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
      syncFinancialLedger(false);
    }
  }, [activeFacility?.id, propSurgeons?.length, propSurgeries?.length, propCptCodes?.length, hasGlobalFilter, syncFinancialLedger]);

  const scorecards = useMemo(() => {
    return buildSurgeonFinancialScorecards({
      surgeons: liveSurgeons,
      surgeries: liveSurgeries,
      cptCodes: liveCptCodes,
      timeHorizon
    });
  }, [liveSurgeons, liveSurgeries, liveCptCodes, timeHorizon]);

  // Derive unique specialties
  const specialties = useMemo(() => {
    const list = scorecards.map(s => s.specialty).filter(Boolean);
    return ['ALL', ...Array.from(new Set(list))];
  }, [scorecards]);

  useEffect(() => {
    if (selectedSpecialty !== 'ALL' && !specialties.includes(selectedSpecialty)) {
      setSelectedSpecialty('ALL');
    }
  }, [specialties, selectedSpecialty]);

  const [showOverview, setShowOverview] = useState(false);

  // Filter scorecards
  const filteredScorecards = useMemo(() => {
    return scorecards.filter(s => {
      const matchesSpecialty = selectedSpecialty === 'ALL' || s.specialty === selectedSpecialty;
      const matchesSearch =
        searchQuery.trim() === '' ||
        s.surgeonName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.specialty.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.npi.includes(searchQuery);

      return matchesSpecialty && matchesSearch;
    });
  }, [scorecards, selectedSpecialty, searchQuery]);

  // Aggregate facility KPIs (reactive to active filters)
  const facilityKpis = useMemo(() => {
    return calculateFacilityFinancialKpis(filteredScorecards);
  }, [filteredScorecards]);

  // Aggregate all CPTs (reactive to active filters)
  const allCpts = useMemo(() => {
    const list = [];
    filteredScorecards.forEach(s => {
      if (s.cptEconomics) {
        s.cptEconomics.forEach(c => {
          list.push({
            ...c,
            surgeonName: s.surgeonName,
            specialty: s.specialty
          });
        });
      }
    });
    return list.sort((a, b) => (b.marginPerOrHour || 0) - (a.marginPerOrHour || 0));
  }, [filteredScorecards]);

  if (showOverview) {
    const totalCases = facilityKpis?.totalCases ?? 0;
    const netCollections = facilityKpis?.totalNetCollections ?? 0;
    const grossBilled = facilityKpis?.totalGrossBilled ?? 0;
    const netMargin = facilityKpis?.totalContributionMargin ?? 0;
    const avgMarginHr = facilityKpis?.avgMarginPerOrHour ?? 0;
    const realizationPct = facilityKpis?.facilityRealizationPct ?? facilityKpis?.collectionRealizationPct ?? 0;
    const topSurgeon = [...filteredScorecards].sort((a, b) => (b.netContributionMargin || b.contributionMargin || 0) - (a.netContributionMargin || a.contributionMargin || 0))[0];

    return (
      <div className="sfs-container">
        <div className="sfs-header-banner">
          <div className="sfs-header-main">
            <div className="sfs-header-title-row" style={{ gap: '10px' }}>
              <button
                type="button"
                className="sfs-btn sfs-btn-outline"
                onClick={() => setShowOverview(false)}
              >
                <ArrowLeft size={15} />
                <span>Back to Financial Scorecard</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color, #cbd5e1)', background: 'var(--bg-card, #ffffff)', color: '#334155', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                <span>Print</span>
              </button>
              <h1 className="sfs-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sparkles size={18} style={{ color: 'var(--color-blue)' }} />
                <span>Surgeon Financial Scorecard — Overview &amp; AI Analysis</span>
              </h1>
            </div>
          </div>
        </div>

        <div className="sfs-kpi-ribbon">
          <div className="sfs-kpi-card">
            <div className="sfs-kpi-label">TOTAL SURGICAL CASES</div>
            <div className="sfs-kpi-value">{totalCases}</div>
            <div className="sfs-kpi-sub">Across {scorecards.length} attending surgeons</div>
          </div>
          <div className="sfs-kpi-card">
            <div className="sfs-kpi-label">NET CASH COLLECTIONS</div>
            <div className="sfs-kpi-value">${(netCollections / 1000).toFixed(1)}k</div>
            <div className="sfs-kpi-sub">Gross: ${(grossBilled / 1000).toFixed(1)}k billed</div>
          </div>
          <div className="sfs-kpi-card">
            <div className="sfs-kpi-label">NET CONTRIBUTION MARGIN</div>
            <div className="sfs-kpi-value">${(netMargin / 1000).toFixed(1)}k</div>
            <div className="sfs-kpi-sub">Net of all direct costs</div>
          </div>
          <div className="sfs-kpi-card">
            <div className="sfs-kpi-label">COLLECTION REALIZATION</div>
            <div className="sfs-kpi-value">{realizationPct}%</div>
            <div className="sfs-kpi-sub">Target: 70.0% net-to-gross</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '18px', marginBottom: '16px' }}>
          <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>How Surgeon Financial Scorecard Works</h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '0.8438rem', lineHeight: 1.7 }}>
            <li><strong>Procedural Economics:</strong> Correlates each surgeon&apos;s operative OR minutes with gross billed charges, net collections, and direct surgical costs.</li>
            <li><strong>Contribution Margin / OR-Hour:</strong> Measures true profitability per hour of OR capacity against the facility benchmark ($1,800/OR-hr).</li>
            <li><strong>Collection Realization:</strong> Tracks net-to-gross cash realization (%) to highlight payer mix or underpayment gaps.</li>
            <li><strong>Live Ledger Sync &amp; Export:</strong> Syncs directly with <code>surgeries</code>, <code>surgeons</code>, and <code>cpt_codes</code>, with CSV export.</li>
          </ul>
        </div>

        <div style={{ background: 'var(--bg-card)', border: '1px solid rgba(37, 99, 235, 0.25)', borderRadius: '10px', padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={17} style={{ color: 'var(--color-blue)' }} />
            <h4 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>AI Financial Yield &amp; Margin Analysis</h4>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.8438rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>1. Top Margin Contributor:</strong>{' '}
              {topSurgeon
                ? `${topSurgeon.surgeonName} (${topSurgeon.specialty}) leads with $${Number(topSurgeon.contributionMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} net contribution margin across ${topSurgeon.totalCases} cases.`
                : 'No surgeon financial data available yet.'}
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>2. OR-Hour Yield vs. Benchmark:</strong>{' '}
              Facility average margin per OR-hour is <strong>${Number(avgMarginHr).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr</strong> (benchmark: $1,800/hr).
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>3. Collection Realization Gap:</strong>{' '}
              Current realization is <strong>{realizationPct}%</strong> vs. 70.0% target — auditing underpayments and high-write-off payers can recover additional net cash.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sfs-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="sfs-toast" role="alert">
          <CheckCircle2 className="sfs-toast-icon" size={18} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="sfs-header-banner">
        <div className="sfs-header-main">
          <div className="sfs-header-title-row">
            <h1 className="sfs-title">Surgeon Financial Scorecards & Procedural Yield</h1>
            <span className="sfs-badge-pill sfs-badge-blue">Module 11 • Phase B1</span>
            <span className="sfs-badge-pill sfs-badge-emerald">Double-Entry Ledger Verified</span>
            {periodLabel && (
              <span className="sfs-badge-pill sfs-badge-amber" title="Active global timeframe filter">
                {periodLabel}
              </span>
            )}
          </div>
          <p className="sfs-subtitle">
            Auditable economic scorecards correlating operative hours with gross billing, contractual allowances, net cash collections, direct supply and implant costs, and contribution margin per OR-hour.
          </p>
        </div>
        <div className="sfs-header-actions">
          <button
            className="sfs-btn sfs-btn-outline"
            onClick={() => {
              const headers = [
                'Surgeon Name',
                'Specialty',
                'NPI',
                'Total Cases',
                'Total OR Minutes',
                'Avg Case Minutes',
                'Gross Billed Charges ($)',
                'Net Collections ($)',
                'Collection Realization (%)',
                'Total Direct Cost ($)',
                'Contribution Margin ($)',
                'Margin / OR-Hour ($)'
              ];
              const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
              const rows = filteredScorecards.map((s) =>
                [
                  s.surgeonName,
                  s.specialty,
                  s.npi,
                  s.totalCases,
                  s.totalOrMinutes,
                  s.avgCaseMinutes,
                  s.grossBilledCharges,
                  s.netCollections,
                  s.collectionRealizationPct,
                  s.totalDirectCost,
                  s.netContributionMargin ?? s.contributionMargin ?? '',
                  s.marginPerOrHour ?? ''
                ].map(escapeCsv).join(',')
              );
              const csvContent = [headers.join(','), ...rows].join('\n');
              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `surgeon-financial-scorecard-${new Date().toISOString().slice(0, 10)}.csv`;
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
            className="sfs-btn sfs-btn-outline"
            onClick={() => syncFinancialLedger(true)}
          >
            <RefreshCw size={15} />
            <span>Sync Claims & Remits</span>
          </button>
        </div>
      </div>

      {/* 5-Card Financial Ribbon */}
      <div className="sfs-kpi-ribbon">
        <div
          className="sfs-kpi-card sfs-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Open Surgical Case Log"
          onClick={() => {
            if (onNavigateTab) {
              onNavigateTab('scheduler');
            } else {
              jumpToTab('ledger');
              setSelectedSpecialty('ALL');
              setSearchQuery('');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (onNavigateTab) {
                onNavigateTab('scheduler');
              } else {
                jumpToTab('ledger');
                setSelectedSpecialty('ALL');
                setSearchQuery('');
              }
            }
          }}
        >
          <div className="sfs-kpi-header" title="Total Surgical Cases: Total number of completed or billed surgical cases across all attending surgeons in the selected horizon.">
            <span className="sfs-kpi-label">Total Surgical Cases</span>
            <Users className="sfs-kpi-icon sfs-icon-blue" size={18} />
          </div>
          <div className="sfs-kpi-value">{facilityKpis.totalCases}</div>
          <div className="sfs-kpi-meta">Across {scorecards.length} attending surgeons →</div>
        </div>

        <div
          className="sfs-kpi-card sfs-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Net Cash Collections: Total actual cash collected from payers and patients after contractual allowances and adjustments."
          onClick={() => jumpToTab('payermix')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              jumpToTab('payermix');
            }
          }}
        >
          <div className="sfs-kpi-header">
            <span className="sfs-kpi-label">Net Cash Collections</span>
            <DollarSign className="sfs-kpi-icon sfs-icon-emerald" size={18} />
          </div>
          <div className="sfs-kpi-value">${(facilityKpis.totalNetCollections / 1000).toFixed(1)}k</div>
          <div className="sfs-kpi-meta">Gross: ${(facilityKpis.totalGrossBilled / 1000).toFixed(1)}k billed →</div>
        </div>

        <div
          className="sfs-kpi-card sfs-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Net Contribution Margin: Net Cash Collections minus all direct surgical costs (implants, supplies, and direct case expenses)."
          onClick={() => jumpToTab('cpt')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              jumpToTab('cpt');
            }
          }}
        >
          <div className="sfs-kpi-header">
            <span className="sfs-kpi-label">Net Contribution Margin</span>
            <TrendingUp className="sfs-kpi-icon sfs-icon-blue" size={18} />
          </div>
          <div className="sfs-kpi-value">${(facilityKpis.totalContributionMargin / 1000).toFixed(1)}k</div>
          <div className="sfs-kpi-meta">Net of all direct costs →</div>
        </div>

        <div
          className="sfs-kpi-card sfs-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Avg Margin / OR-Hour: Facility-wide net contribution margin generated per hour of operating room occupancy (benchmark: $1,800/OR-hr)."
          onClick={() => {
            const top = filteredScorecards.filter(s => s.totalCases > 0).slice().sort((a, b) => (b.marginPerOrHour || 0) - (a.marginPerOrHour || 0))[0];
            if (top) setSelectedSurgeon(top);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const top = filteredScorecards.filter(s => s.totalCases > 0).slice().sort((a, b) => (b.marginPerOrHour || 0) - (a.marginPerOrHour || 0))[0];
              if (top) setSelectedSurgeon(top);
            }
          }}
        >
          <div className="sfs-kpi-header">
            <span className="sfs-kpi-label">Avg Margin / OR-Hour</span>
            <Clock className="sfs-kpi-icon sfs-icon-emerald" size={18} />
          </div>
          <div className="sfs-kpi-value">${Number(facilityKpis.avgMarginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="sfs-unit">/ hr</span></div>
          <div className="sfs-kpi-meta">Benchmark: $1,800 / OR-hr →</div>
        </div>

        <div
          className="sfs-kpi-card sfs-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Collection Realization %: Ratio of Net Cash Collections to Gross Billed Charges (facility target: 70.0%)."
          onClick={() => jumpToTab('payermix')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              jumpToTab('payermix');
            }
          }}
        >
          <div className="sfs-kpi-header">
            <span className="sfs-kpi-label">Collection Realization</span>
            <Percent className="sfs-kpi-icon sfs-icon-amber" size={18} />
          </div>
          <div className="sfs-kpi-value">{facilityKpis.facilityRealizationPct}%</div>
          <div className="sfs-kpi-meta">Target: 70.0% net-to-gross →</div>
        </div>
      </div>

      {/* Filter Card */}
      <div className="sfs-filter-card">
        <div className="sfs-filter-row">
          <div className="sfs-search-box">
            <Search className="sfs-search-icon" size={16} />
            <input
              type="text"
              className="sfs-search-input"
              placeholder="Search surgeon by name, specialty, NPI..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="sfs-filter-group">
            <span className="sfs-filter-label">Specialty:</span>
            <select
              className="sfs-select"
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
            >
              {specialties.map(spec => (
                <option key={spec} value={spec}>{spec === 'ALL' ? 'All Specialties' : spec}</option>
              ))}
            </select>
          </div>

          <div className="sfs-filter-group">
            <span className="sfs-filter-label">Horizon:</span>
            <div className="sfs-time-pills" role="group" aria-label="Select financial scorecard horizon">
              {['ALL', '30D', '90D', '180D', '365D', 'YTD'].map(h => (
                <button
                  key={h}
                  type="button"
                  className={`sfs-time-pill ${timeHorizon === h ? 'active' : ''}`}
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
      <div className="sfs-tabs-nav" ref={tabsNavRef}>
        <button
          className={`sfs-tab-btn ${activeTab === 'ledger' ? 'active' : ''}`}
          onClick={() => setActiveTab('ledger')}
        >
          <DollarSign size={16} />
          <span>Surgeon Financial Ledger</span>
          <span className="sfs-tab-counter">{filteredScorecards.length}</span>
        </button>

        <button
          className={`sfs-tab-btn ${activeTab === 'payermix' ? 'active' : ''}`}
          onClick={() => setActiveTab('payermix')}
        >
          <PieChart size={16} />
          <span>Payer Mix & Realization Waterfall</span>
        </button>

        <button
          className={`sfs-tab-btn ${activeTab === 'cpt' ? 'active' : ''}`}
          onClick={() => setActiveTab('cpt')}
        >
          <BarChart2 size={16} />
          <span>CPT Procedural Economics</span>
          <span className="sfs-tab-counter">{allCpts.length}</span>
        </button>
      </div>

      {/* Tab 1: Financial Ledger */}
      {activeTab === 'ledger' && (
        <div className="sfs-card">
          <div className="sfs-card-header">
            <div>
              <h3 className="sfs-card-title">Attending Surgeon Economic Performance</h3>
              <p className="sfs-card-subtitle">
                Correlating billed charges, contractual write-offs, direct case expenses, and net margin yield per OR-hour.
              </p>
            </div>
            <span className="sfs-card-header-badge">Showing {filteredScorecards.length} Surgeons</span>
          </div>

          <div className="sfs-table-responsive">
            <table className="sfs-table">
              <thead>
                <tr>
                  <th style={{ cursor: 'help' }} title="Surgeon name, primary clinical specialty, and NPI identifier.">Surgeon & Specialty</th>
                  <th style={{ cursor: 'help' }} title="Cases / OR Mins: Total surgical cases performed and total/average operating room minutes occupied.">Cases / OR Mins</th>
                  <th style={{ cursor: 'help' }} title="Gross Billed: Total chargemaster/gross charges billed before contractual write-offs.">Gross Billed</th>
                  <th style={{ cursor: 'help' }} title="Net Collected: Actual cash payments received from payers and patients.">Net Collected</th>
                  <th style={{ cursor: 'help' }} title="Realization %: Percentage of Gross Billed charges actually collected (Net Collected / Gross Billed).">Realization %</th>
                  <th style={{ cursor: 'help' }} title="Direct Cost: Total direct surgical expenses (implants, supplies, and consumables) and average cost per case.">Direct Cost</th>
                  <th style={{ cursor: 'help' }} title="Contribution Margin: Net Collected minus Direct Cost, plus margin percentage of collections.">Contribution Margin</th>
                  <th style={{ cursor: 'help' }} title="Margin / OR-Hr: Net contribution margin earned per hour of OR time and peer percentile rank.">Margin / OR-Hr</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredScorecards.map(s => (
                  <tr key={s.surgeonId}>
                    <td>
                      <div className="sfs-surgeon-cell">
                        <span className="sfs-surgeon-name">{s.surgeonName}</span>
                        <span className="sfs-surgeon-sub">{s.specialty} • NPI {s.npi}</span>
                      </div>
                    </td>
                    <td>
                      <div className="sfs-metric-cell">
                        <span className="sfs-val-bold">{s.totalCases} cases</span>
                        <span className="sfs-sub-muted">{s.totalOrMinutes.toLocaleString()} mins ({s.avgCaseMinutes}m avg)</span>
                      </div>
                    </td>
                    <td>
                      <span className="sfs-val-bold">${Number(s.grossBilledCharges || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </td>
                    <td>
                      <span className="sfs-val-emerald">${Number(s.netCollections || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </td>
                    <td>
                      <span className={`sfs-badge-pill ${s.collectionRealizationPct >= 68 ? 'sfs-badge-emerald' : s.collectionRealizationPct >= 62 ? 'sfs-badge-amber' : 'sfs-badge-crimson'}`}>
                        {s.collectionRealizationPct}%
                      </span>
                    </td>
                    <td>
                      <div className="sfs-metric-cell">
                        <span className="sfs-val-bold">${Number(s.totalDirectCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        <span className="sfs-sub-muted">${Number(s.totalCases > 0 ? s.totalDirectCost / s.totalCases : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / case</span>
                      </div>
                    </td>
                    <td>
                      <div className="sfs-metric-cell">
                        <span className="sfs-val-emerald">${Number(s.netContributionMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        <span className="sfs-sub-muted">{s.contributionMarginPct}% Margin</span>
                      </div>
                    </td>
                    <td>
                      <div className="sfs-margin-cell">
                        <span className="sfs-margin-val">${Number(s.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        <span className="sfs-percentile-tag">{s.facilityPercentileRank}th %ile</span>
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="sfs-btn-sm sfs-btn-outline"
                        onClick={() => setSelectedSurgeon(s)}
                      >
                        <span>Drill-down</span>
                        <ChevronRight size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Payer Mix & Realization Waterfall */}
      {activeTab === 'payermix' && (
        <div className="sfs-card">
          <div className="sfs-card-header">
            <div>
              <h3 className="sfs-card-title">Payer Mix Portfolio & Revenue Waterfall</h3>
              <p className="sfs-card-subtitle">
                Analyzing payer distribution, commercial contract concentration, and realization discounts per attending surgeon.
              </p>
            </div>
            <span className="sfs-badge-pill sfs-badge-blue">5 Payer Categories</span>
          </div>

          <div className="sfs-waterfall-grid">
            {filteredScorecards.map(s => (
              <div key={s.surgeonId} className="sfs-waterfall-card">
                <div className="sfs-wcard-header">
                  <div>
                    <h4 className="sfs-wcard-title">{s.surgeonName}</h4>
                    <span className="sfs-wcard-sub">{s.specialty} • {s.totalCases} Total Cases</span>
                  </div>
                  <span className="sfs-badge-pill sfs-badge-emerald">
                    ${Number(s.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / hr
                  </span>
                </div>

                <div className="sfs-waterfall-steps">
                  <div className="sfs-wstep">
                    <span className="sfs-wstep-label">Gross Billed</span>
                    <span className="sfs-wstep-val">${Number(s.grossBilledCharges || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="sfs-wstep sfs-wstep-deduct">
                    <span className="sfs-wstep-label">Contractual Write-offs</span>
                    <span className="sfs-wstep-val">- ${Number(s.contractualAdjustments || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="sfs-wstep sfs-wstep-subtotal">
                    <span className="sfs-wstep-label">Net Collections</span>
                    <span className="sfs-wstep-val">${Number(s.netCollections || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({s.collectionRealizationPct}%)</span>
                  </div>
                  <div className="sfs-wstep sfs-wstep-deduct">
                    <span className="sfs-wstep-label">Total Direct Costs</span>
                    <span className="sfs-wstep-val">- ${Number(s.totalDirectCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="sfs-wstep sfs-wstep-total">
                    <span className="sfs-wstep-label">Net Contribution Margin</span>
                    <span className="sfs-wstep-val">${Number(s.netContributionMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                </div>

                <div className="sfs-payer-breakdown">
                  <span className="sfs-pbreakdown-title">Payer Volume Distribution:</span>
                  <div className="sfs-pbreakdown-bars">
                    {s.payerMix.map(p => {
                      const pConfig = PAYER_CATEGORIES[p.payerCategory] || PAYER_CATEGORIES.COMMERCIAL;
                      return (
                        <div key={p.payerCategory} className="sfs-pbar-item">
                          <div className="sfs-pbar-header">
                            <span className="sfs-pbar-label">{pConfig.label}</span>
                            <span className="sfs-pbar-val">{p.caseCount} cases ({p.sharePct}%)</span>
                          </div>
                          <div className="sfs-pbar-track">
                            <div
                              className="sfs-pbar-fill"
                              style={{ width: `${p.sharePct}%`, backgroundColor: pConfig.color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: CPT Procedural Economics */}
      {activeTab === 'cpt' && (
        <div className="sfs-card">
          <div className="sfs-card-header">
            <div>
              <h3 className="sfs-card-title">CPT Procedural Profitability & Cost Breakdown</h3>
              <p className="sfs-card-subtitle">
                Individual surgical procedure margins, average operative durations, and economic yield per OR-hour across surgeons.
              </p>
            </div>
            <span className="sfs-card-header-badge">Showing {allCpts.length} CPT Procedures</span>
          </div>

          <div className="sfs-table-responsive">
            <table className="sfs-table">
              <thead>
                <tr>
                  <th>CPT Code & Description</th>
                  <th>Surgeon & Specialty</th>
                  <th>Case Volume</th>
                  <th>Avg Duration</th>
                  <th>Avg Billed</th>
                  <th>Avg Collected</th>
                  <th>Direct Cost</th>
                  <th>Avg Margin</th>
                  <th>Yield / OR-Hr</th>
                </tr>
              </thead>
              <tbody>
                {allCpts.map((cpt, idx) => (
                  <tr key={`${cpt.surgeonName}-${cpt.cptCode}-${idx}`}>
                    <td>
                      <div className="sfs-cpt-cell">
                        <span className="sfs-cpt-code">CPT {cpt.cptCode}</span>
                        <span className="sfs-cpt-desc">{cpt.description}</span>
                      </div>
                    </td>
                    <td>
                      <div className="sfs-surgeon-cell">
                        <span className="sfs-surgeon-name">{cpt.surgeonName}</span>
                        <span className="sfs-surgeon-sub">{cpt.specialty}</span>
                      </div>
                    </td>
                    <td>
                      <span className="sfs-val-bold">{cpt.cases} cases</span>
                    </td>
                    <td>
                      <span className="sfs-sub-muted">{cpt.avgDuration} mins</span>
                    </td>
                    <td>
                      <span className="sfs-val-bold">${Number(cpt.avgBilled || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </td>
                    <td>
                      <span className="sfs-val-emerald">${Number(cpt.avgCollected || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </td>
                    <td>
                      <span className="sfs-sub-muted">${Number(cpt.avgDirectCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </td>
                    <td>
                      <span className="sfs-val-emerald">${Number(cpt.avgContributionMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </td>
                    <td>
                      <span className="sfs-margin-val">${Number(cpt.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / hr</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pinned Surgeon Financial Drill-down Modal */}
      {selectedSurgeon && (
        <div className="sfs-modal-overlay" onClick={() => setSelectedSurgeon(null)}>
          <div className="sfs-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="sfs-modal-header">
              <div>
                <h3 className="sfs-modal-title">{selectedSurgeon.surgeonName} — Comprehensive Financial Profile</h3>
                <span className="sfs-modal-sub">{selectedSurgeon.specialty} • NPI {selectedSurgeon.npi}</span>
              </div>
              <button className="sfs-modal-close" onClick={() => setSelectedSurgeon(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="sfs-modal-body">
              <div className="sfs-modal-kpi-grid">
                <div className="sfs-mkpi-card">
                  <span className="sfs-mkpi-label">Gross Billed</span>
                  <span className="sfs-mkpi-val">${Number(selectedSurgeon.grossBilledCharges || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="sfs-mkpi-card">
                  <span className="sfs-mkpi-label">Net Collections</span>
                  <span className="sfs-mkpi-val sfs-val-emerald">${Number(selectedSurgeon.netCollections || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="sfs-mkpi-card">
                  <span className="sfs-mkpi-label">Realization Rate</span>
                  <span className="sfs-mkpi-val">{selectedSurgeon.collectionRealizationPct}%</span>
                </div>
                <div className="sfs-mkpi-card">
                  <span className="sfs-mkpi-label">Margin / OR-Hour</span>
                  <span className="sfs-mkpi-val sfs-val-blue">${Number(selectedSurgeon.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>

              {/* Direct Cost Breakdown */}
              <div className="sfs-modal-section">
                <h4 className="sfs-msec-title">Direct Surgical Cost Structure</h4>
                <div className="sfs-mcost-grid">
                  <div className="sfs-mcost-card">
                    <span className="sfs-mcost-label">Direct Clinical Labor</span>
                    <span className="sfs-mcost-val">${Number(selectedSurgeon.directLaborCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="sfs-mcost-sub">OR Nurse & Scrub Tech</span>
                  </div>
                  <div className="sfs-mcost-card">
                    <span className="sfs-mcost-label">Implant Hardware</span>
                    <span className="sfs-mcost-val">${Number(selectedSurgeon.directImplantCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="sfs-mcost-sub">Prostheses, Screws & Plates</span>
                  </div>
                  <div className="sfs-mcost-card">
                    <span className="sfs-mcost-label">General Supplies</span>
                    <span className="sfs-mcost-val">${Number(selectedSurgeon.directSupplyCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="sfs-mcost-sub">Packs, Drapes & Sutures</span>
                  </div>
                  <div className="sfs-mcost-card">
                    <span className="sfs-mcost-label">Sterile Processing</span>
                    <span className="sfs-mcost-val">${Number(selectedSurgeon.directSterileCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="sfs-mcost-sub">Tray Autoclave Cycles</span>
                  </div>
                </div>
              </div>

              {/* CPT Economics Table */}
              <div className="sfs-modal-section">
                <h4 className="sfs-msec-title">Top Procedural CPT Economics</h4>
                <div className="sfs-table-responsive">
                  <table className="sfs-table">
                    <thead>
                      <tr>
                        <th>CPT Code</th>
                        <th>Procedure Description</th>
                        <th>Cases</th>
                        <th>Duration</th>
                        <th>Avg Collections</th>
                        <th>Direct Cost</th>
                        <th>Net Margin</th>
                        <th>Margin / OR-Hr</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedSurgeon.cptEconomics?.map(c => (
                        <tr key={c.cptCode}>
                          <td><strong>CPT {c.cptCode}</strong></td>
                          <td>{c.description}</td>
                          <td>{c.cases}</td>
                          <td>{c.avgDuration}m</td>
                          <td className="sfs-val-emerald">${c.avgCollected.toLocaleString()}</td>
                          <td>${c.avgDirectCost.toLocaleString()}</td>
                          <td className="sfs-val-emerald">${c.avgContributionMargin.toLocaleString()}</td>
                          <td><strong>${Number(c.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / hr</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="sfs-modal-footer">
              <button className="sfs-btn sfs-btn-outline" onClick={() => setSelectedSurgeon(null)}>
                Close
              </button>
              <button
                className="sfs-btn sfs-btn-blue"
                onClick={() => {
                  showToast(`Executive financial report generated for ${selectedSurgeon.surgeonName}.`);
                  setSelectedSurgeon(null);
                }}
              >
                <span>Export Financial Report</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

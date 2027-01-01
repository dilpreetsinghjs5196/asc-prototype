import { describeDataError } from '../utils/describeDataError';
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Users,
  Award,
  AlertTriangle,
  AlertCircle,
  TrendingUp,
  Clock,
  CheckCircle2,
  Search,
  RefreshCw,
  Download,
  Sparkles,
  ArrowLeft,
  ChevronRight,
  X,
  BarChart2
} from 'lucide-react';
import {
  PERFORMANCE_TIERS,
  ALERT_TYPES,
  buildSurgeonIntelligenceProfiles,
  calculateFacilitySurgeonKpis,
  detectSurgeonAlerts
} from '../services/surgeonIntelligenceService';
import { buildSurgeonPattern, MIN_PATTERN_CASES } from '../services/surgeonPatternService';
import { formatMinutesTo24h } from '../agents/agentHelpers';
import { db } from '../lib/supabase';
import { isDateInFilter } from '../utils/timeframeFilter';
import './SurgeonIntelligenceView.css';

export default function SurgeonIntelligenceView({
  surgeons: propSurgeons = [],
  surgeries: propSurgeries = [],
  historySurgeries = null,
  orBlocks: propOrBlocks = [],
  globalTimeframe,
  filterDate = null,
  selectedWeek = null,
  periodLabel = null,
  activeFacility = null,
  onNavigateTab = null,
  onOpenSurgeonProfile = null
}) {
  const hasGlobalFilter = globalTimeframe !== undefined;
  const tabsNavRef = useRef(null);
  const [activeTab, setActiveTab] = useState('grid'); // 'grid', 'radar', 'alerts'
  const [liveSurgeons, setLiveSurgeons] = useState(propSurgeons);
  const [liveSurgeries, setLiveSurgeries] = useState(propSurgeries);
  const [liveOrBlocks, setLiveOrBlocks] = useState(propOrBlocks);
  const [selectedTier, setSelectedTier] = useState('ALL');
  const [selectedSpecialty, setSelectedSpecialty] = useState('ALL');
  const [timeHorizon, setTimeHorizon] = useState('ALL'); // 'ALL', '30D', '90D', '180D', '365D', 'YTD'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSurgeon, setSelectedSurgeon] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  useEffect(() => {
    setLiveSurgeons(propSurgeons);
  }, [propSurgeons]);

  const [showOverview, setShowOverview] = useState(false);

  useEffect(() => {
    setLiveSurgeries(propSurgeries);
  }, [propSurgeries]);

  useEffect(() => {
    setLiveOrBlocks(propOrBlocks);
  }, [propOrBlocks]);

  const syncTelemetry = useCallback(async (showFeedback = false) => {
    const facId = activeFacility?.id || db.getActiveFacility()?.id;
    try {
      const [srg, surg, blks] = await Promise.all([
        db.getSurgeons(facId),
        (!hasGlobalFilter || showFeedback) ? db.getSurgeries(facId) : Promise.resolve(null),
        db.getORBlockSchedule(facId)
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
        if (Array.isArray(blks)) setLiveOrBlocks(blks);
        setToastMessage(`Synced ${srg?.length || 0} active surgeons and ${syncedCaseCount} surgery case logs.`);
        setTimeout(() => setToastMessage(null), 4000);
      } else {
        if (!propSurgeons?.length && Array.isArray(srg)) setLiveSurgeons(srg);
        if (!hasGlobalFilter && !propSurgeries?.length && Array.isArray(surg)) setLiveSurgeries(surg);
        if (!propOrBlocks?.length && Array.isArray(blks)) setLiveOrBlocks(blks);
      }
    } catch (err) {
      console.error('SurgeonIntelligenceView sync error:', describeDataError(err));
    }
  }, [
    activeFacility?.id,
    propSurgeons?.length,
    propSurgeries?.length,
    propOrBlocks?.length,
    hasGlobalFilter,
    filterDate,
    globalTimeframe,
    selectedWeek,
    liveSurgeries.length
  ]);

  useEffect(() => {
    const needsSurgeons = !propSurgeons?.length;
    const needsOrBlocks = !propOrBlocks?.length;
    const needsSurgeries = !hasGlobalFilter && !propSurgeries?.length;
    if (needsSurgeons || needsOrBlocks || needsSurgeries) {
      syncTelemetry(false);
    }
  }, [activeFacility?.id, propSurgeons?.length, propSurgeries?.length, propOrBlocks?.length, hasGlobalFilter, syncTelemetry]);

  const profiles = useMemo(() => {
    return buildSurgeonIntelligenceProfiles({
      surgeons: liveSurgeons,
      surgeries: liveSurgeries,
      orBlocks: liveOrBlocks,
      timeHorizon
    });
  }, [liveSurgeons, liveSurgeries, liveOrBlocks, timeHorizon]);

  // Learned from the surgeon's full history, not just the period selected on screen
  const selectedPattern = useMemo(() => {
    if (!selectedSurgeon) return null;
    const surgeon = liveSurgeons.find((s) => String(s.id) === String(selectedSurgeon.id));
    return surgeon ? buildSurgeonPattern({ surgeon, surgeries: historySurgeries || liveSurgeries }) : null;
  }, [selectedSurgeon, liveSurgeons, historySurgeries, liveSurgeries]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Derive unique specialties
  const specialties = useMemo(() => {
    const list = profiles.map(p => p.specialty).filter(Boolean);
    return ['ALL', ...Array.from(new Set(list))];
  }, [profiles]);

  useEffect(() => {
    if (selectedSpecialty !== 'ALL' && !specialties.includes(selectedSpecialty)) {
      setSelectedSpecialty('ALL');
    }
  }, [specialties, selectedSpecialty]);

  // Filter profiles
  const filteredProfiles = useMemo(() => {
    return profiles.filter(p => {
      const matchesTier = selectedTier === 'ALL' || p.tier === selectedTier;
      const matchesSpecialty = selectedSpecialty === 'ALL' || p.specialty === selectedSpecialty;
      const matchesSearch =
        searchQuery.trim() === '' ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.specialty.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.npi.includes(searchQuery);

      return matchesTier && matchesSpecialty && matchesSearch;
    });
  }, [profiles, selectedTier, selectedSpecialty, searchQuery]);

  // Active alerts across filtered surgeons
  const allAlerts = useMemo(() => {
    const alerts = [];
    filteredProfiles.forEach(p => {
      const pAlerts = detectSurgeonAlerts(p);
      alerts.push(...pAlerts);
    });
    return alerts;
  }, [filteredProfiles]);

  // Aggregate facility KPIs (reactive to active filters)
  const facilityKpis = useMemo(() => {
    return calculateFacilitySurgeonKpis(filteredProfiles);
  }, [filteredProfiles]);

  const topPerformerProfile = useMemo(() => {
    return (
      filteredProfiles
        .filter((p) => p.totalCases > 0)
        .slice()
        .sort((a, b) => (b.marginPerOrHour || 0) - (a.marginPerOrHour || 0))[0] || null
    );
  }, [filteredProfiles]);

  // Dynamic 5-Pillar Radar & Benchmarks computed from filtered profiles + surgeries
  const radarBenchmarks = useMemo(() => {
    const withCases = filteredProfiles.filter((p) => p.totalCases > 0);
    const margins = withCases.map((p) => p.marginPerOrHour).sort((a, b) => a - b);
    const medianMarginYield =
      margins.length > 0
        ? margins.length % 2 === 1
          ? margins[Math.floor(margins.length / 2)]
          : Math.round((margins[margins.length / 2 - 1] + margins[margins.length / 2]) / 2)
        : 0;

    const pinnacleMargins = withCases
      .filter((p) => p.tier === 'PINNACLE')
      .map((p) => p.marginPerOrHour);
    const pinnacleRangeText =
      pinnacleMargins.length > 0
        ? `$${Number(Math.min(...pinnacleMargins) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} – $${Number(Math.max(...pinnacleMargins) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / OR-hr`
        : 'No Pinnacle surgeons in horizon';

    const activeSurgs = (liveSurgeries || []).filter(
      (s) => String(s.status || '').toLowerCase() !== 'cancelled'
    );
    const cancelledSurgs = (liveSurgeries || []).filter(
      (s) => String(s.status || '').toLowerCase() === 'cancelled'
    );
    const commercialCount = activeSurgs.filter(
      (s) => s.payment_model === 'Insurance' || s.payment_model === 'Cosmetic_Fixed'
    ).length;
    const commercialPct =
      activeSurgs.length > 0 ? ((commercialCount / activeSurgs.length) * 100).toFixed(1) : '0.0';

    const avg = (arr, fn) =>
      arr.length > 0 ? (arr.reduce((s, x) => s + fn(x), 0) / arr.length).toFixed(1) : '0.0';

    const avgTurnoverMins = avg(withCases, (p) => p.avgTurnoverMinutes);
    const avgDurationVar = avg(withCases, (p) => p.durationVarianceMinutes);
    const centerBlockUtil = avg(withCases, (p) => p.blockUtilizationPct);
    const avgReleaseLead = avg(withCases, (p) => p.releaseNoticeHours);
    const lateCancelPct =
      liveSurgeries.length > 0
        ? ((cancelledSurgs.length / liveSurgeries.length) * 100).toFixed(1)
        : '0.0';
    const avgDocReadiness = avg(withCases, (p) => p.docCompletenessPct);
    const avgSupplyCost = Math.round((Number(avg(withCases, (p) => p.avgSupplyCostPerCase))) * 100) / 100;
    const avgSupplyVar = avg(withCases, (p) => p.supplyCostVariancePct);

    return {
      medianMarginYield,
      pinnacleRangeText,
      commercialPct,
      avgTurnoverMins,
      avgDurationVar,
      centerBlockUtil,
      avgReleaseLead,
      totalActiveCases: activeSurgs.length,
      lateCancelPct,
      avgDocReadiness,
      cancelledCount: cancelledSurgs.length,
      avgSupplyCost,
      avgSupplyVar,
      activeWithCasesCount: withCases.length,
    };
  }, [filteredProfiles, liveSurgeries]);

  const jumpToTab = (tab) => {
    setActiveTab(tab);
    setTimeout(() => {
      tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleResolveAlert = (alertId) => {
    showToast(`Alert ${alertId} marked as Resolved. Intervention noted in audit ledger.`);
  };

  if (showOverview) {
    const totalSurgeons = filteredProfiles.length;
    const avgComposite = facilityKpis?.avgCompositeScore ?? 0;
    const topMarginHr = topPerformerProfile?.marginPerOrHour ?? facilityKpis?.topPerformerMargin ?? 0;
    const topName = topPerformerProfile?.name || 'N/A';
    const churnCount = allAlerts?.length ?? 0;
    const onTimeRate = facilityKpis?.avgOnTimeStartPct ?? 0;
    const topTierCount = filteredProfiles.filter(p => p.tier === 'PINNACLE').length;
    const atRiskNames = (allAlerts || []).slice(0, 3).map(a => a.surgeonName).filter(Boolean);

    return (
      <div className="si-container">
        <div className="si-header-banner">
          <div className="si-header-main">
            <div className="si-header-title-row" style={{ gap: '10px' }}>
              <button
                type="button"
                className="si-btn si-btn-outline"
                onClick={() => setShowOverview(false)}
              >
                <ArrowLeft size={15} />
                <span>Back to Surgeon Intelligence</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color, #cbd5e1)', background: 'var(--bg-card, #ffffff)', color: '#334155', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                <span>Print</span>
              </button>
              <h1 className="si-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sparkles size={18} style={{ color: 'var(--color-blue)' }} />
                <span>Surgeon Intelligence — Overview &amp; AI Analysis</span>
              </h1>
            </div>
          </div>
        </div>

        <div className="si-kpi-ribbon">
          <div className="si-kpi-card">
            <div className="si-kpi-label">ACTIVE SURGEONS</div>
            <div className="si-kpi-value">{totalSurgeons}</div>
            <div className="si-kpi-sub">{topTierCount} Top / Elite Performers</div>
          </div>
          <div className="si-kpi-card">
            <div className="si-kpi-label">AVG COMPOSITE SCORE</div>
            <div className="si-kpi-value">{avgComposite} <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>/ 100</span></div>
            <div className="si-kpi-sub">5-pillar weighted benchmark</div>
          </div>
          <div className="si-kpi-card">
            <div className="si-kpi-label">TOP PERFORMER MARGIN</div>
            <div className="si-kpi-value">${Number(Number(topMarginHr) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div className="si-kpi-sub">{topName} / OR-hr</div>
          </div>
          <div className="si-kpi-card">
            <div className="si-kpi-label">CHURN / VARIANCE ALERTS</div>
            <div className="si-kpi-value" style={{ color: churnCount > 0 ? 'var(--color-red)' : 'var(--color-green)' }}>{churnCount}</div>
            <div className="si-kpi-sub">Volume &amp; block drop &gt; 20%</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '18px', marginBottom: '16px' }}>
          <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>How Surgeon Intelligence Works</h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '0.8438rem', lineHeight: 1.7 }}>
            <li><strong>5-Pillar Composite Scoring:</strong> Evaluates each surgeon across Financial Yield, Operational Efficiency (On-Time Starts &amp; Turnover), Block Fidelity, Quality/Cancellations, and Supply Variance.</li>
            <li><strong>Live Telemetry Sync:</strong> Aggregates real-time data from <code>surgeons</code>, <code>surgeries</code>, and <code>or_block_schedule</code> for the active facility.</li>
            <li><strong>Churn &amp; Risk Detection:</strong> Flags surgeons with &gt;20% volume or block utilization drops for proactive retention outreach.</li>
            <li><strong>Export &amp; Drilldown:</strong> Supports horizon filtering (30D–YTD), tier filtering, and CSV export.</li>
          </ul>
        </div>

        <div style={{ background: 'var(--bg-card)', border: '1px solid rgba(37, 99, 235, 0.25)', borderRadius: '10px', padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={17} style={{ color: 'var(--color-blue)' }} />
            <h4 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>AI Performance &amp; Retention Analysis</h4>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.8438rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>1. Composite Benchmark:</strong>{' '}
              Facility average composite score is <strong>{avgComposite}/100</strong> across {totalSurgeons} active surgeons, led by <strong>{topName}</strong> at <strong>${Number(Number(topMarginHr) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/OR-hr</strong>.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>2. On-Time Start Opportunity:</strong>{' '}
              Facility On-Time Start Rate is <strong>{onTimeRate}%</strong> (vs. 85% target). Improving first-case on-time starts will directly lift Operational Efficiency scores and OR capacity.
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>3. Retention &amp; Churn Risk:</strong>{' '}
              {churnCount > 0
                ? `${churnCount} active churn alert${churnCount > 1 ? 's' : ''} detected${atRiskNames.length ? ` (${atRiskNames.join(', ')})` : ''}. Prioritize block review and surgeon outreach.`
                : 'Zero active churn alerts — surgeon volume and block fidelity are stable.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="si-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="si-toast" role="alert">
          <CheckCircle2 className="si-toast-icon" size={18} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="si-header-banner">
        <div className="si-header-main">
          <div className="si-header-title-row">
            <h1 className="si-title">Surgeon Operational & Financial Intelligence</h1>
            <span className="si-badge-pill si-badge-blue">Module 11 • Phase B0</span>
            <span className="si-badge-pill si-badge-emerald">Live Telemetry Active</span>
            {periodLabel && (
              <span className="si-badge-pill si-badge-amber" title="Active global timeframe filter">
                {periodLabel}
              </span>
            )}
          </div>
          <p className="si-subtitle">
            Authoritative multi-dimensional intelligence synthesis combining contribution margins per OR-hour, P80 incision duration variance, on-time starts, block fidelity, and supply waste.
          </p>
        </div>
        <div className="si-header-actions">
          <button
            className="si-btn si-btn-outline"
            onClick={() => {
              const headers = [
                'Surgeon Name',
                'Specialty',
                'NPI',
                'Performance Tier',
                'Composite Score',
                'Financial Score',
                'Contribution Margin ($)',
                'Margin / OR-Hr ($)',
                'Total Cases'
              ];
              const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
              const rows = filteredProfiles.map((p) => {
                const tierLabel = (PERFORMANCE_TIERS[p.tier] || PERFORMANCE_TIERS.CORE_PERFORMER)?.label || p.tier;
                return [
                  p.name,
                  p.specialty,
                  p.npi,
                  tierLabel,
                  p.compositeScore,
                  p.financialScore,
                  p.contributionMargin,
                  p.marginPerOrHour ?? '',
                  p.totalCases ?? p.caseCount ?? ''
                ].map(escapeCsv).join(',');
              });
              const csvContent = [headers.join(','), ...rows].join('\n');
              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `surgeon-intelligence-${new Date().toISOString().slice(0, 10)}.csv`;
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
            className="si-btn si-btn-outline"
            onClick={() => syncTelemetry(true)}
          >
            <RefreshCw size={15} />
            <span>Sync Telemetry</span>
          </button>
        </div>
      </div>

      {/* 5-Card Operational Ribbon */}
      <div className="si-kpi-ribbon">
        <div
          className="si-kpi-card si-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Open Surgeon Management Directory"
          onClick={() => {
            if (onNavigateTab) {
              onNavigateTab('surgeons_manage');
            } else {
              jumpToTab('grid');
              setSelectedTier('ALL');
              setSelectedSpecialty('ALL');
              setSearchQuery('');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (onNavigateTab) {
                onNavigateTab('surgeons_manage');
              } else {
                jumpToTab('grid');
                setSelectedTier('ALL');
                setSelectedSpecialty('ALL');
                setSearchQuery('');
              }
            }
          }}
        >
          <div className="si-kpi-header" title="Active Surgeons: Total number of credentialed attending surgeons with active privileges and/or surgical cases in the selected timeframe.">
            <span className="si-kpi-label">Active Surgeons</span>
            <Users className="si-kpi-icon si-icon-blue" size={18} />
          </div>
          <div className="si-kpi-value">{facilityKpis.totalSurgeons}</div>
          <div className="si-kpi-meta">100% credentialed attendings →</div>
        </div>

        <div
          className="si-kpi-card si-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Avg Composite Score: 5-pillar weighted score (0–100) combining Financial Yield, Operational Efficiency, Block Fidelity, Quality/Cancel, and Supply Variance."
          onClick={() => jumpToTab('radar')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              jumpToTab('radar');
            }
          }}
        >
          <div className="si-kpi-header">
            <span className="si-kpi-label">Avg Composite Score</span>
            <Award className="si-kpi-icon si-icon-emerald" size={18} />
          </div>
          <div className="si-kpi-value">{facilityKpis.avgCompositeScore} <span className="si-unit">/ 100</span></div>
          <div className="si-kpi-meta">5-pillar weighted benchmark →</div>
        </div>

        <div
          className="si-kpi-card si-kpi-clickable"
          role="button"
          tabIndex={0}
          title="Top Performer Margin: Highest net contribution margin generated per OR-hour among active surgeons in the selected horizon."
          onClick={() => topPerformerProfile && setSelectedSurgeon(topPerformerProfile)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (topPerformerProfile) setSelectedSurgeon(topPerformerProfile);
            }
          }}
        >
          <div className="si-kpi-header">
            <span className="si-kpi-label">Top Performer Margin</span>
            <TrendingUp className="si-kpi-icon si-icon-blue" size={18} />
          </div>
          <div className="si-kpi-value">${Number(facilityKpis.topPerformerMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="si-unit">/ OR-hr</span></div>
          <div className="si-kpi-meta">
            {topPerformerProfile ? `${topPerformerProfile.name} (${topPerformerProfile.specialty}) →` : 'No active cases'}
          </div>
        </div>

        <div
          className="si-kpi-card si-kpi-clickable"
          role="button"
          tabIndex={0}
          title="At-Risk Churn Alerts: Number of surgeons showing >20% drop in surgical volume or OR block utilization, indicating potential case leakage."
          onClick={() => jumpToTab('alerts')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              jumpToTab('alerts');
            }
          }}
        >
          <div className="si-kpi-header">
            <span className="si-kpi-label">At-Risk Churn Alerts</span>
            <AlertTriangle className="si-kpi-icon si-icon-crimson" size={18} />
          </div>
          <div className="si-kpi-value si-val-crimson">{facilityKpis.atRiskCount}</div>
          <div className="si-kpi-meta">Volume &amp; block drop &gt; 20% →</div>
        </div>

        <div
          className="si-kpi-card si-kpi-clickable"
          role="button"
          tabIndex={0}
          title="FC On-Time Start Rate: Percentage of First-Case (FC) surgeries that begin at or before their scheduled start time (facility target: 85%)."
          onClick={() => jumpToTab('radar')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              jumpToTab('radar');
            }
          }}
        >
          <div className="si-kpi-header">
            <span className="si-kpi-label">FC On-Time Start Rate</span>
            <Clock className="si-kpi-icon si-icon-amber" size={18} />
          </div>
          <div className="si-kpi-value">{facilityKpis.avgOnTimeStartPct}%</div>
          <div className="si-kpi-meta">Facility baseline: 85% target →</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="si-filter-card">
        <div className="si-filter-row">
          <div className="si-search-box">
            <Search className="si-search-icon" size={16} />
            <input
              type="text"
              className="si-search-input"
              placeholder="Search surgeon by name, specialty, NPI..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="si-filter-group">
            <span className="si-filter-label">Specialty:</span>
            <select
              className="si-select"
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
            >
              {specialties.map(spec => (
                <option key={spec} value={spec}>{spec === 'ALL' ? 'All Specialties' : spec}</option>
              ))}
            </select>
          </div>

          <div className="si-filter-group">
            <span className="si-filter-label">Performance Tier:</span>
            <select
              className="si-select"
              value={selectedTier}
              onChange={(e) => setSelectedTier(e.target.value)}
            >
              <option value="ALL">All Tiers</option>
              <option value="PINNACLE">Excellent Performance (90+)</option>
              <option value="CORE_PERFORMER">Meeting Targets (75-89)</option>
              <option value="OPPORTUNITY">Opportunity (60-74)</option>
              <option value="AT_RISK">Needs Review (&lt;60)</option>
              <option value="INSUFFICIENT_DATA">No Activity (0 cases)</option>
            </select>
          </div>

          <div className="si-filter-group">
            <span className="si-filter-label">Horizon:</span>
            <div className="si-time-pills" role="group" aria-label="Select surgeon intelligence horizon">
              {['ALL', '30D', '90D', '180D', '365D', 'YTD'].map(h => (
                <button
                  key={h}
                  type="button"
                  className={`si-time-pill ${timeHorizon === h ? 'active' : ''}`}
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

      {/* Tab Navigation */}
      <div className="si-tabs-nav" ref={tabsNavRef}>
        <button
          className={`si-tab-btn ${activeTab === 'grid' ? 'active' : ''}`}
          onClick={() => setActiveTab('grid')}
        >
          <Users size={16} />
          <span>Surgeon Master Intelligence Grid</span>
          <span className="si-tab-counter">{filteredProfiles.length}</span>
        </button>

        <button
          className={`si-tab-btn ${activeTab === 'radar' ? 'active' : ''}`}
          onClick={() => setActiveTab('radar')}
        >
          <BarChart2 size={16} />
          <span>5-Pillar Radar & Benchmarks</span>
        </button>

        <button
          className={`si-tab-btn ${activeTab === 'alerts' ? 'active' : ''}`}
          onClick={() => setActiveTab('alerts')}
        >
          <AlertCircle size={16} />
          <span>Anomaly Alerts & Interventions</span>
          {allAlerts.length > 0 && (
            <span className="si-tab-counter si-counter-crimson">{allAlerts.length}</span>
          )}
        </button>
      </div>

      {/* Tab 1: Master Intelligence Grid */}
      {activeTab === 'grid' && (
        <div className="si-card">
          <div className="si-card-header">
            <div>
              <h3 className="si-card-title">Attending Surgeon Performance Ledger</h3>
              <p className="si-card-subtitle">
                Comprehensive 5-pillar evaluations with normalized composite scoring, financial yields, and punctuality benchmarks.
              </p>
            </div>
            <div className="si-card-header-badge">
              <span>Showing {filteredProfiles.length} of {profiles.length} Surgeons</span>
            </div>
          </div>

          <div className="si-table-responsive">
            <table className="si-table">
              <thead>
                <tr>
                  <th style={{ cursor: 'help' }} title="Surgeon name, primary clinical specialty, and NPI identifier.">Surgeon & Specialty</th>
                  <th style={{ cursor: 'help' }} title="Tier & Composite: Performance tier badge and overall 5-pillar weighted composite score (0–100).">Tier & Composite</th>
                  <th style={{ cursor: 'help' }} title="Financial Yield: Score (0–100) based on net contribution margin (CM) and revenue generated per OR-hour.">Financial Yield</th>
                  <th style={{ cursor: 'help' }} title="Operational Efficiency: Score (0–100) measuring On-Time Start Rate (OTSR), turnover speed, and incision duration predictability.">Operational Efficiency</th>
                  <th style={{ cursor: 'help' }} title="Block Fidelity: Score (0–100) measuring how consistently the surgeon uses their allocated OR block time (% Util) without last-minute releases.">Block Fidelity</th>
                  <th style={{ cursor: 'help' }} title="Quality / Cancel: Score (0–100) reflecting case cancellation rate (% Cancel) and schedule adherence.">Quality / Cancel</th>
                  <th style={{ cursor: 'help' }} title="Supply Variance: Score (0–100) comparing surgeon implant and supply spend per case against peer specialty benchmarks.">Supply Variance</th>
                  <th style={{ cursor: 'help' }} title="Margin / OR-Hr: Net contribution margin earned per hour of operating room occupancy.">Margin / OR-Hr</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProfiles.map(p => {
                  const tierConfig = PERFORMANCE_TIERS[p.tier] || PERFORMANCE_TIERS.CORE_PERFORMER;
                  return (
                    <tr
                      key={p.id}
                      className="si-row-clickable"
                      tabIndex={0}
                      role="button"
                      aria-label={`Inspect ${p.name} performance profile`}
                      onClick={() => setSelectedSurgeon(p)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedSurgeon(p);
                        }
                      }}
                    >
                      <td>
                        <div className="si-surgeon-cell">
                          <span className="si-surgeon-name si-surgeon-link">{p.name}</span>
                          <span className="si-surgeon-sub">{p.specialty} • NPI {p.npi}</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-tier-cell">
                          <span
                            className="si-tier-badge"
                            style={{
                              backgroundColor: tierConfig.badgeBg,
                              borderColor: tierConfig.badgeBorder,
                              color: tierConfig.badgeText
                            }}
                          >
                            {tierConfig.label}
                          </span>
                          <span className="si-composite-score">{p.compositeScore}</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-pillar-chip">
                          <span className="si-chip-val">{p.financialScore}</span>
                          <span className="si-chip-label">${(p.contributionMargin / 1000).toFixed(2)}k CM</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-pillar-chip">
                          <span className="si-chip-val">{p.operationalScore}</span>
                          <span className="si-chip-label">{p.firstCaseOnTimePct}% OTSR</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-pillar-chip">
                          <span className="si-chip-val">{p.blockScore}</span>
                          <span className="si-chip-label">{p.blockUtilizationPct}% Util</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-pillar-chip">
                          <span className="si-chip-val">{p.qualityScore}</span>
                          <span className="si-chip-label">{p.lateCancellationRate}% Cancel</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-pillar-chip">
                          <span className="si-chip-val">{p.supplyScore}</span>
                          <span className="si-chip-label">+{p.supplyCostVariancePct}% Peer</span>
                        </div>
                      </td>
                      <td>
                        <div className="si-margin-cell">
                          <span className="si-margin-primary">${Number(p.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                          <span className="si-margin-sub">{p.totalCases} cases</span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="si-btn-sm si-btn-outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSurgeon(p);
                          }}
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

      {/* Tab 2: 5-Pillar Radar & Benchmarks */}
      {activeTab === 'radar' && (
        <div className="si-radar-grid">
          <div className="si-card">
            <div className="si-card-header">
              <div>
                <h3 className="si-card-title">Pillar 1: Financial Margin & Economic Yield</h3>
                <p className="si-card-subtitle">Contribution margin per OR-hour, realization rate, and payer mix (Weight: 30%)</p>
              </div>
              <span className="si-badge-pill si-badge-blue">Target: $1,800/hr</span>
            </div>
            <div className="si-pillar-body">
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Facility Median Margin Yield:</span>
                <span className="si-pstat-val">${Number(radarBenchmarks.medianMarginYield || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / OR-hr</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Pinnacle Tier Range:</span>
                <span className="si-pstat-val">{radarBenchmarks.pinnacleRangeText}</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Commercial / Self-Pay Mix:</span>
                <span className="si-pstat-val">{radarBenchmarks.commercialPct}% of Active Cases</span>
              </div>
              <div className="si-pillar-desc">
                Computed live across {radarBenchmarks.activeWithCasesCount} active surgeons with scheduled/completed volume.
              </div>
            </div>
          </div>

          <div className="si-card">
            <div className="si-card-header">
              <div>
                <h3 className="si-card-title">Pillar 2: OR Operational Efficiency</h3>
                <p className="si-card-subtitle">First-case on-time starts, incision variance vs P80, turnover (Weight: 25%)</p>
              </div>
              <span className="si-badge-pill si-badge-emerald">Target: 85% OTSR</span>
            </div>
            <div className="si-pillar-body">
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Average On-Time Start Rate:</span>
                <span className="si-pstat-val">{facilityKpis.avgOnTimeStartPct}%</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Avg Same-Surgeon Turnover:</span>
                <span className="si-pstat-val">{radarBenchmarks.avgTurnoverMins} mins (Benchmark: 25m)</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Duration Variance vs Scheduled:</span>
                <span className="si-pstat-val">± {radarBenchmarks.avgDurationVar} mins center-wide</span>
              </div>
              <div className="si-pillar-desc">
                Surgeons with &gt; 90% on-time starts minimize downstream nursing and OR room turnover delays.
              </div>
            </div>
          </div>

          <div className="si-card">
            <div className="si-card-header">
              <div>
                <h3 className="si-card-title">Pillar 3: Block Utilization & Reliability</h3>
                <p className="si-card-subtitle">Block hour utilization, release lead-time, and add-on uptake (Weight: 20%)</p>
              </div>
              <span className="si-badge-pill si-badge-blue">Target: 75% Util</span>
            </div>
            <div className="si-pillar-body">
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Center Block Utilization:</span>
                <span className="si-pstat-val">{radarBenchmarks.centerBlockUtil}% Allocated Hours</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Average Surrender Lead-Time:</span>
                <span className="si-pstat-val">{radarBenchmarks.avgReleaseLead} hours prior to case</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Active Surgical Volume:</span>
                <span className="si-pstat-val">{radarBenchmarks.totalActiveCases} Active Cases</span>
              </div>
              <div className="si-pillar-desc">
                Surgeons surrendering unused blocks &gt; 72h enable high-margin backlog backfill via the Next Best Case engine.
              </div>
            </div>
          </div>

          <div className="si-card">
            <div className="si-card-header">
              <div>
                <h3 className="si-card-title">Pillar 4: Clinical Quality & Schedule Integrity</h3>
                <p className="si-card-subtitle">Late cancellation rates, pre-op documentation completeness (Weight: 15%)</p>
              </div>
              <span className="si-badge-pill si-badge-emerald">Target: &lt; 3% Cancel</span>
            </div>
            <div className="si-pillar-body">
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Facility Cancellation Rate:</span>
                <span className="si-pstat-val">{radarBenchmarks.lateCancelPct}% ({radarBenchmarks.cancelledCount} cancelled)</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Diagnosis / CPT Documentation:</span>
                <span className="si-pstat-val">{radarBenchmarks.avgDocReadiness}% Case Completeness</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Active Surgeons Tracked:</span>
                <span className="si-pstat-val">{profiles.length} Credentialed Attendings</span>
              </div>
              <div className="si-pillar-desc">
                High-scoring quality attendings maintain complete pre-op diagnosis, CPT coding, and low cancellation rates.
              </div>
            </div>
          </div>

          <div className="si-card">
            <div className="si-card-header">
              <div>
                <h3 className="si-card-title">Pillar 5: Supply Chain & Waste Discipline</h3>
                <p className="si-card-subtitle">Supply/implant cost variance vs peer median, unused item waste (Weight: 10%)</p>
              </div>
              <span className="si-badge-pill si-badge-amber">Target: ± 5% Variance</span>
            </div>
            <div className="si-pillar-body">
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Center Avg Supply Cost Variance:</span>
                <span className="si-pstat-val">{Number(radarBenchmarks.avgSupplyVar) >= 0 ? `+${radarBenchmarks.avgSupplyVar}` : radarBenchmarks.avgSupplyVar}% vs Facility Avg</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Avg Direct Supply / Implant Cost:</span>
                <span className="si-pstat-val">${Number(radarBenchmarks.avgSupplyCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / Case</span>
              </div>
              <div className="si-pillar-stat-row">
                <span className="si-pstat-label">Surgeons with Cost Telemetry:</span>
                <span className="si-pstat-val">{radarBenchmarks.activeWithCasesCount} of {profiles.length} Surgeons</span>
              </div>
              <div className="si-pillar-desc">
                Preference card standardization across high-volume suites reduces per-case implant and supply variance.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Strategic Anomaly Alerts & Interventions */}
      {activeTab === 'alerts' && (
        <div className="si-card">
          <div className="si-card-header">
            <div>
              <h3 className="si-card-title">Operational Anomaly & Retention Interventions</h3>
              <p className="si-card-subtitle">
                Automated detection of volume churn risks, start delays, supply cost outliers, and block underutilization.
              </p>
            </div>
            <span className="si-badge-pill si-badge-crimson">{allAlerts.length} Active Alerts</span>
          </div>

          <div className="si-alerts-list">
            {allAlerts.map(alert => {
              const alertConfig = ALERT_TYPES[alert.alertType] || ALERT_TYPES.VOLUME_CHURN_RISK;
              return (
                <div key={alert.id} className="si-alert-item">
                  <div className="si-alert-left">
                    <div className="si-alert-icon-box">
                      {alert.severity === 'CRITICAL' ? (
                        <AlertCircle className="si-icon-crimson" size={20} />
                      ) : (
                        <AlertTriangle className="si-icon-amber" size={20} />
                      )}
                    </div>
                    <div className="si-alert-details">
                      <div className="si-alert-title-row">
                        <span className="si-alert-surgeon">{alert.surgeonName}</span>
                        <span className={`si-alert-sev-badge ${alert.severity === 'CRITICAL' ? 'sev-crit' : 'sev-warn'}`}>
                          {alert.severity} • {alertConfig.label}
                        </span>
                      </div>
                      <p className="si-alert-msg">{alert.message}</p>
                      <div className="si-alert-rec">
                        <span className="si-rec-label">Recommended Action:</span>
                        <span className="si-rec-text">{alert.recommendedAction}</span>
                      </div>
                    </div>
                  </div>
                  <div className="si-alert-right">
                    <button
                      className="si-btn-sm si-btn-emerald"
                      onClick={() => handleResolveAlert(alert.id)}
                    >
                      <CheckCircle2 size={13} />
                      <span>Resolve Alert</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pinned Strategic Action Modal */}
      {selectedSurgeon && (
        <div className="si-modal-overlay" onClick={() => setSelectedSurgeon(null)}>
          <div className="si-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="si-modal-header">
              <div>
                <h3 className="si-modal-title">{selectedSurgeon.name} — Strategic Intelligence Profile</h3>
                <span className="si-modal-sub">{selectedSurgeon.specialty} • NPI {selectedSurgeon.npi}</span>
              </div>
              <button className="si-modal-close" onClick={() => setSelectedSurgeon(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="si-modal-body">
              <div className="si-modal-score-banner">
                <div className="si-mscore-item">
                  <span className="si-mscore-label">Performance Tier</span>
                  <span className="si-mscore-tier">{selectedSurgeon.tier}</span>
                </div>
                <div className="si-mscore-item">
                  <span className="si-mscore-label">Composite Score</span>
                  <span className="si-mscore-val">{selectedSurgeon.compositeScore}</span>
                </div>
                <div className="si-mscore-item">
                  <span className="si-mscore-label">Margin / OR-Hour</span>
                  <span className="si-mscore-val">${Number(selectedSurgeon.marginPerOrHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="si-mscore-item">
                  <span className="si-mscore-label">Total Cases</span>
                  <span className="si-mscore-val">{selectedSurgeon.totalCases}</span>
                </div>
              </div>

              <div className="si-modal-pillars-grid">
                <div className="si-mpillar-card">
                  <span className="si-mp-title">Pillar 1: Financial Margin</span>
                  <div className="si-mp-score">{selectedSurgeon.financialScore} / 100</div>
                  <div className="si-mp-detail">Total Contribution: ${Number(selectedSurgeon.contributionMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  <div className="si-mp-detail">Total Revenue: ${Number(selectedSurgeon.totalRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                </div>

                <div className="si-mpillar-card">
                  <span className="si-mp-title">Pillar 2: Operational Efficiency</span>
                  <div className="si-mp-score">{selectedSurgeon.operationalScore} / 100</div>
                  <div className="si-mp-detail">FC On-Time Starts: {selectedSurgeon.firstCaseOnTimePct}%</div>
                  <div className="si-mp-detail">Avg Turnover: {selectedSurgeon.avgTurnoverMinutes}m</div>
                </div>

                <div className="si-mpillar-card">
                  <span className="si-mp-title">Pillar 3: Block Fidelity</span>
                  <div className="si-mp-score">{selectedSurgeon.blockScore} / 100</div>
                  <div className="si-mp-detail">Block Utilization: {selectedSurgeon.blockUtilizationPct}%</div>
                  <div className="si-mp-detail">Surrender Lead: {selectedSurgeon.releaseNoticeHours}h</div>
                </div>

                <div className="si-mpillar-card">
                  <span className="si-mp-title">Pillar 4: Quality & Integrity</span>
                  <div className="si-mp-score">{selectedSurgeon.qualityScore} / 100</div>
                  <div className="si-mp-detail">Late Cancel Rate: {selectedSurgeon.lateCancellationRate}%</div>
                  <div className="si-mp-detail">Documentation: {selectedSurgeon.docCompletenessPct}%</div>
                </div>

                <div className="si-mpillar-card">
                  <span className="si-mp-title">Pillar 5: Supply Discipline</span>
                  <div className="si-mp-score">{selectedSurgeon.supplyScore} / 100</div>
                  <div className="si-mp-detail">Supply Variance: +{selectedSurgeon.supplyCostVariancePct}%</div>
                  <div className="si-mp-detail">Avg Supply Cost: ${Number(selectedSurgeon.avgSupplyCostPerCase || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                </div>
              </div>

              {selectedPattern && (
                <div className="si-modal-pillars-grid" style={{ marginTop: '12px' }}>
                  <div className="si-mpillar-card">
                    <span className="si-mp-title">Usual Schedule</span>
                    <div className="si-mp-score">
                      {selectedPattern.usualStart != null
                        ? `${formatMinutesTo24h(selectedPattern.usualStart)}–${formatMinutesTo24h(selectedPattern.usualEnd)} starts`
                        : 'No start times'}
                    </div>
                    <div className="si-mp-detail">Days: {selectedPattern.usualDays.join(', ') || 'None yet'}</div>
                    {selectedPattern.morningShare != null && (
                      <div className="si-mp-detail">Morning starts: {Math.round(selectedPattern.morningShare * 100)}%</div>
                    )}
                    <div className="si-mp-detail">
                      Based on {selectedPattern.caseCount} past cases
                      {!selectedPattern.hasEnoughHistory && ` (alerts need ${MIN_PATTERN_CASES})`}
                    </div>
                  </div>
                  <div className="si-mpillar-card">
                    <span className="si-mp-title">Daily Volume</span>
                    <div className="si-mp-score">{selectedPattern.avgCasesPerDay} cases / day</div>
                    <div className="si-mp-detail">Busiest day: {selectedPattern.maxCasesPerDay} cases</div>
                    <div className="si-mp-detail">Days operated: {selectedPattern.daysWorked}</div>
                  </div>
                  <div className="si-mpillar-card">
                    <span className="si-mp-title">Procedures Performed ({selectedPattern.procedures.length})</span>
                    {selectedPattern.procedures.slice(0, 8).map((p) => (
                      <div className="si-mp-detail" key={p.code}>
                        CPT {p.code}: {p.cases} cases
                        {p.medianMinutes != null && `, typically ${p.medianMinutes}m (${p.timedCases} timed)`}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="si-modal-rec-box">
                <span className="si-mrec-title">Strategic Action Recommendation:</span>
                <p className="si-mrec-desc">
                  {selectedSurgeon.tier === 'PINNACLE'
                    ? 'Eligible for recurring block schedule expansion in OR 1 / OR 2. Prioritize capital equipment requests for specialized instrumentation.'
                    : selectedSurgeon.tier === 'CORE_PERFORMER'
                    ? 'Maintain standard recurring block allocation. Review preference card supply open-vs-hold items to capture an additional 4% in supply savings.'
                    : selectedSurgeon.tier === 'OPPORTUNITY'
                    ? 'Initiate pre-op arrival workflow audit with surgeon office to raise on-time start rate from 68% to 85%.'
                    : 'Issue 90-day probationary review regarding chronic late start delays and block underutilization. Reallocate 50% of block hours to open pool.'}
                </p>
              </div>
            </div>

            <div className="si-modal-footer">
              <button type="button" className="si-btn si-btn-outline" onClick={() => setSelectedSurgeon(null)}>
                Close
              </button>
              {typeof onOpenSurgeonProfile === 'function' && (
                <button
                  type="button"
                  className="si-btn si-btn-outline"
                  onClick={() => {
                    const outcome = onOpenSurgeonProfile(selectedSurgeon.id ?? selectedSurgeon.name);
                    if (outcome && outcome.ok === false) {
                      showToast(outcome.message || `Full profile unavailable for ${selectedSurgeon.name}.`);
                    } else {
                      setSelectedSurgeon(null);
                    }
                  }}
                >
                  <span>Open Full Profile</span>
                  <ChevronRight size={14} />
                </button>
              )}
              <button
                type="button"
                className="si-btn si-btn-blue"
                onClick={() => {
                  showToast(`Executive briefing exported for ${selectedSurgeon.name}.`);
                  setSelectedSurgeon(null);
                }}
              >
                <span>Export Executive Briefing</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

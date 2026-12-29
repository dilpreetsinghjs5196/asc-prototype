import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  Search,
  DollarSign,
  TrendingDown,
  RefreshCw,
  Calendar,
  Sliders,
  Award,
  FileCheck,
  Sparkles,
  Layers,
  Download,
  Printer,
  Calculator
} from 'lucide-react';
import ModuleOverviewAnalysisView from './ModuleOverviewAnalysisView';
import {
  RIGHTSIZING_ACTIONS,
  calculateFacilityBlockSummaryKpis,
  filterBlockLedgers
} from '../services/blockUtilizationMetricsService';
import { buildLiveOrAndBlockUtilization } from '../services/liveCaseLogAnalyticsService';
import { db } from '../lib/supabase';
import { buildBlockVsOpenPoolSummary, blockVsOpenPoolSummaryToCsv } from '../utils/blockVsOpenPoolSummary';
import DataTable from './ui/DataTable';
import './BlockUtilizationMetricsView.css';

const computeDefaultEffectiveDate = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

export default function BlockUtilizationMetricsView({
  surgeries: propSurgeries,
  operatingRooms: propOperatingRooms = null,
  orBlockSchedule: propOrBlockSchedule = null,
  blockDefinitions: propBlockDefinitions = null,
  roomStaffingWindows: propRoomStaffingWindows = null,
  surgeonsList: propSurgeonsList = null,
  windowStartDate = null,
  windowEndDate = null,
  activeFacility
}) {
  const [activeSubTab, setActiveSubTab] = useState('performance'); // 'performance', 'daily', 'wastage', 'governance'
  const [ledgers, setLedgers] = useState([]);
  const [dailySurgeonBreakdown, setDailySurgeonBreakdown] = useState([]);
  const [allocationFilter, setAllocationFilter] = useState('ALL');
  const [selectedBlockedMonth, setSelectedBlockedMonth] = useState('ALL');
  const [governanceActions, setGovernanceActions] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);
  const [showOverview, setShowOverview] = useState(false);
  const blockVsOpenPool = useMemo(() => buildBlockVsOpenPoolSummary(ledgers), [ledgers]);
  const handleExportBlockVsOpenPool = () => {
    const csv = blockVsOpenPoolSummaryToCsv(blockVsOpenPool);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `block-vs-open-pool-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const loadData = useCallback(async () => {
    try {
      const facilityId = activeFacility?.id || db.getActiveFacility()?.id || db.getSession()?.facility_id || null;
      const [blocksRes, fetchedSurgeries, defsRes, windowsRes, surgeonsRes, roomsRes] = await Promise.all([
        Array.isArray(propOrBlockSchedule) ? Promise.resolve(propOrBlockSchedule) : db.getORBlockSchedule(facilityId).catch(() => []),
        Array.isArray(propSurgeries) ? Promise.resolve(propSurgeries) : db.getSurgeries(facilityId).catch(() => []),
        Array.isArray(propBlockDefinitions) ? Promise.resolve(propBlockDefinitions) : (db.getORBlockDefinitions ? db.getORBlockDefinitions(facilityId).catch(() => []) : Promise.resolve([])),
        Array.isArray(propRoomStaffingWindows) ? Promise.resolve(propRoomStaffingWindows) : (db.getRoomStaffingWindows ? db.getRoomStaffingWindows(facilityId).catch(() => []) : Promise.resolve([])),
        Array.isArray(propSurgeonsList) ? Promise.resolve(propSurgeonsList) : db.getSurgeons(facilityId).catch(() => []),
        Array.isArray(propOperatingRooms) && propOperatingRooms.length > 0 ? Promise.resolve(propOperatingRooms) : db.getOperatingRooms(facilityId).catch(() => [])
      ]);

      const utilBundle = buildLiveOrAndBlockUtilization({
        surgeries: fetchedSurgeries,
        operatingRooms: roomsRes,
        orBlockSchedule: blocksRes,
        blockDefinitions: defsRes,
        roomStaffingWindows: windowsRes,
        surgeonsList: surgeonsRes,
        windowStartDate,
        windowEndDate
      });

      setLedgers(utilBundle.surgeonLedgers);
      setDailySurgeonBreakdown(utilBundle.dailySurgeonBreakdown);
      setGovernanceActions([]);
    } catch (err) {
      console.error('Failed to load block utilization metrics:', err);
    }
  }, [activeFacility?.id, propSurgeries, propOperatingRooms, propOrBlockSchedule, propBlockDefinitions, propRoomStaffingWindows, propSurgeonsList, windowStartDate, windowEndDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Filters for Performance View
  const [searchTerm, setSearchTerm] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');

  // Modal State: Rightsizing Action
  const [showActionModal, setShowActionModal] = useState(false);
  const [showHoardingModal, setShowHoardingModal] = useState(false);
  const [selectedLedger, setSelectedLedger] = useState(null);
  const [actionFormData, setActionFormData] = useState(() => ({
    action_type: 'RIGHTSIZE_DOWNGRADE',
    proposed_hours: 4.0,
    effective_date: computeDefaultEffectiveDate(),
    executive_rationale: ''
  }));

  const showToast = (text) => {
    setToastMessage(text);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Facility Aggregate KPIs
  const kpis = useMemo(() => {
    return calculateFacilityBlockSummaryKpis(ledgers);
  }, [ledgers]);

  // Filtered Ledgers
  const filteredLedgers = useMemo(() => {
    const base = filterBlockLedgers(ledgers, {
      search: searchTerm,
      specialtyCode: specialtyFilter,
      rightsizingAction: actionFilter
    });
    if (allocationFilter === 'ALL') return base;
    return base.filter((l) => (l.allocation_mode || 'BLOCK_HOLDER') === allocationFilter);
  }, [ledgers, searchTerm, specialtyFilter, actionFilter, allocationFilter]);

  // Wastage Leaderboard (sorted descending by opportunity cost, excluding OPEN_POOL non-block surgeons)
  const blockLedgers = useMemo(
    () => ledgers.filter((l) => l.allocation_mode !== 'OPEN_POOL'),
    [ledgers]
  );

  // Blocked-Time Only Summary (by Month & Totals, excluding OPEN_POOL and out-of-block cases)
  const blockedOnlySummary = useMemo(() => {
    const blockedDays = dailySurgeonBreakdown.filter((r) => r.allocation_mode === 'BLOCK_HOLDER');
    const byMonth = new Map();

    blockedDays.forEach((row) => {
      const monthKey = String(row.date || '').slice(0, 7) || 'Unknown';
      if (!byMonth.has(monthKey)) {
        byMonth.set(monthKey, {
          month: monthKey,
          blockSessions: 0,
          surgeons: new Set(),
          allocatedMins: 0,
          inBlockUsedMins: 0,
          releasedMins: 0,
          unusedMins: 0,
          cases: 0
        });
      }
      const m = byMonth.get(monthKey);
      m.blockSessions += 1;
      if (row.surgeon_name) m.surgeons.add(row.surgeon_name);
      m.allocatedMins += Number(row.allocated_minutes) || 0;
      m.inBlockUsedMins += Number(row.utilized_minutes) || 0;
      m.releasedMins += Number(row.released_on_time_minutes) || 0;
      m.unusedMins += Number(row.unused_block_minutes) || 0;
      m.cases += Number(row.case_count) || 0;
    });

    const rows = Array.from(byMonth.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => {
        const netDenom = Math.max(0, m.allocatedMins - m.releasedMins);
        return {
          month: m.month,
          blockSessions: m.blockSessions,
          surgeonCount: m.surgeons.size,
          allocatedHours: Number((m.allocatedMins / 60).toFixed(1)),
          inBlockUsedHours: Number((m.inBlockUsedMins / 60).toFixed(1)),
          releasedHours: Number((m.releasedMins / 60).toFixed(1)),
          unusedHours: Number((m.unusedMins / 60).toFixed(1)),
          cases: m.cases,
          rawUtilPct: m.allocatedMins > 0 ? Number(((m.inBlockUsedMins / m.allocatedMins) * 100).toFixed(1)) : 0,
          adjUtilPct: netDenom > 0 ? Number(((m.inBlockUsedMins / netDenom) * 100).toFixed(1)) : 0
        };
      });

    const totAlloc = blockedDays.reduce((a, r) => a + (Number(r.allocated_minutes) || 0), 0);
    const totUsed = blockedDays.reduce((a, r) => a + (Number(r.utilized_minutes) || 0), 0);
    const totRel = blockedDays.reduce((a, r) => a + (Number(r.released_on_time_minutes) || 0), 0);
    const totUnused = blockedDays.reduce((a, r) => a + (Number(r.unused_block_minutes) || 0), 0);
    const totCases = blockedDays.reduce((a, r) => a + (Number(r.case_count) || 0), 0);
    const uniqueHolders = new Set(blockedDays.map((r) => r.surgeon_name).filter(Boolean)).size;
    const totNet = Math.max(0, totAlloc - totRel);

    const detailRows = [...blockedDays].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    return {
      rows,
      detailRows,
      totals: {
        blockSessions: blockedDays.length,
        blockHolderCount: uniqueHolders || blockLedgers.length,
        allocatedHours: Number((totAlloc / 60).toFixed(1)),
        inBlockUsedHours: Number((totUsed / 60).toFixed(1)),
        releasedHours: Number((totRel / 60).toFixed(1)),
        unusedHours: Number((totUnused / 60).toFixed(1)),
        cases: totCases,
        rawUtilPct: totAlloc > 0 ? Number(((totUsed / totAlloc) * 100).toFixed(1)) : 0,
        adjUtilPct: totNet > 0 ? Number(((totUsed / totNet) * 100).toFixed(1)) : 0
      }
    };
  }, [dailySurgeonBreakdown, blockLedgers]);

  const filteredBlockedDetailRows = useMemo(() => {
    if (selectedBlockedMonth === 'ALL') return blockedOnlySummary.detailRows;
    return blockedOnlySummary.detailRows.filter((r) => String(r.date || '').startsWith(selectedBlockedMonth));
  }, [blockedOnlySummary.detailRows, selectedBlockedMonth]);

  const handleExportBlockedOnlyReport = () => {
    const headers = [
      'Date',
      'Month',
      'Surgeon',
      'Suite',
      'Block Window',
      'Allocated Hrs',
      'In-Block Used Hrs',
      'Released Hrs',
      'Unused Hrs',
      'In-Block Cases',
      'Raw Util %',
      'Adj Util %'
    ];
    const lines = [headers.join(',')];
    filteredBlockedDetailRows.forEach((r) => {
      const allocMins = Number(r.allocated_minutes) || 0;
      const usedMins = Number(r.utilized_minutes) || 0;
      const relMins = Number(r.released_on_time_minutes) || 0;
      const rawPct = allocMins > 0 ? ((usedMins / allocMins) * 100).toFixed(1) : '0.0';
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      lines.push([
        esc(r.date),
        esc(String(r.date || '').slice(0, 7)),
        esc(r.surgeon_name),
        esc(r.room_number),
        esc(r.block_window),
        (allocMins / 60).toFixed(1),
        (usedMins / 60).toFixed(1),
        (relMins / 60).toFixed(1),
        ((Number(r.unused_block_minutes) || 0) / 60).toFixed(1),
        Number(r.case_count) || 0,
        `${rawPct}%`,
        `${Number(r.utilization_pct || 0).toFixed(1)}%`
      ].join(','));
    });
    const csv = lines.join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `blocked-time-detailed-report-${selectedBlockedMonth.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };
  const wastageLeaderboard = useMemo(() => {
    return [...blockLedgers].sort((a, b) => b.wastage_opportunity_cost - a.wastage_opportunity_cost);
  }, [blockLedgers]);

  const hoardingBreakdown = useMemo(() => {
    const rows = wastageLeaderboard.map((w) => {
      const unusedMins = Number(w.unused_abandoned_minutes || 0);
      const unusedHrsExact = unusedMins / 60;
      const utilizedMins = Number(w.utilized_minutes || 0);
      const utilizedHrsExact = utilizedMins / 60;
      const totalMargin = Number(w.surgeon_total_margin || 0);
      const hourlyRate = Number(w.avg_margin_per_or_hour ?? 1250);
      const cost = Number(w.wastage_opportunity_cost || 0);
      const rateSource = w.opportunity_cost_rate_source || 'FACILITY_BENCHMARK';
      const rateLabel = rateSource === 'SURGEON_ACTUAL'
        ? 'Surgeon Avg'
        : (rateSource === 'FACILITY_AVG' ? 'Facility Avg' : 'Benchmark ($1,250)');
      return {
        ...w,
        unusedMins,
        unusedHrsExact,
        utilizedMins,
        utilizedHrsExact,
        totalMargin,
        hourlyRate,
        cost,
        rateSource,
        rateLabel
      };
    });

    const totalUnusedMins = rows.reduce((s, r) => s + r.unusedMins, 0);
    const totalUnusedHrsExact = totalUnusedMins / 60;
    const totalCost = rows.reduce((s, r) => s + r.cost, 0);
    const totalMargin = rows.reduce((s, r) => s + r.totalMargin, 0);
    const blendedRate = totalUnusedHrsExact > 0 ? totalCost / totalUnusedHrsExact : 0;
    const surgeonActualCount = rows.filter((r) => r.rateSource === 'SURGEON_ACTUAL').length;
    const facilityAvgCount = rows.filter((r) => r.rateSource === 'FACILITY_AVG').length;
    const benchmarkCount = rows.filter((r) => r.rateSource === 'FACILITY_BENCHMARK').length;

    return {
      rows,
      totalUnusedMins,
      totalUnusedHrsExact,
      totalCost,
      totalMargin,
      blendedRate,
      surgeonActualCount,
      facilityAvgCount,
      benchmarkCount
    };
  }, [wastageLeaderboard]);

  const formatExactHrs = (hours) => {
    const num = Number(hours) || 0;
    return Number(num.toFixed(4)).toString();
  };

  useEffect(() => {
    if (!showHoardingModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowHoardingModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showHoardingModal]);

  const handleExportHoardingCsv = () => {
    const headers = [
      'Rank',
      'Surgeon',
      'Suite',
      'Allocated Mins',
      'Utilized Mins',
      'Utilized Hrs',
      'Surgeon Total Margin',
      'Avg Margin Per OR Hr',
      'Rate Source',
      'Abandoned Unused Mins',
      'Abandoned Unused Hrs',
      'Opportunity Cost'
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.join(',')];
    hoardingBreakdown.rows.forEach((r, idx) => {
      lines.push([
        idx + 1,
        esc(r.surgeon_name),
        esc(r.room_number),
        r.allocated_minutes || 0,
        r.utilizedMins,
        formatExactHrs(r.utilizedHrsExact),
        r.totalMargin.toFixed(2),
        r.hourlyRate.toFixed(2),
        esc(r.rateLabel),
        r.unusedMins,
        formatExactHrs(r.unusedHrsExact),
        r.cost.toFixed(2)
      ].join(','));
    });
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `hoarding-opportunity-cost-breakdown-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Open Governance Review Modal
  const handleOpenActionModal = (ledger) => {
    setSelectedLedger(ledger);
    const recommended = ledger.rightsizing_action || 'MAINTAIN';
    const currentHours = ledger.allocated_minutes / 60;
    const proposed = recommended === 'RIGHTSIZE_DOWNGRADE' ? Math.max(2, currentHours / 2) : currentHours + 2;

    setActionFormData({
      action_type: recommended,
      proposed_hours: proposed,
      effective_date: computeDefaultEffectiveDate(),
      executive_rationale: `Quarterly MEC review: ${ledger.surgeon_name} recorded ${ledger.adjusted_utilization_pct}% adjusted block utilization and SBPI score of ${ledger.sbpi_score}.`
    });
    setShowActionModal(true);
  };

  // Submit Governance Action
  const handleSaveAction = (e) => {
    e.preventDefault();
    if (!selectedLedger) return;

    const newAction = {
      id: `bga-${Date.now()}`,
      facility_id: selectedLedger.facility_id,
      block_definition_id: selectedLedger.block_definition_id,
      block_name: selectedLedger.block_name,
      surgeon_name: selectedLedger.surgeon_name,
      action_type: actionFormData.action_type,
      action_status: 'APPROVED_EXECUTED',
      effective_date: actionFormData.effective_date,
      previous_allocation_minutes: selectedLedger.allocated_minutes,
      proposed_allocation_minutes: Math.round(Number(actionFormData.proposed_hours) * 60),
      executive_rationale: actionFormData.executive_rationale,
      approved_by: 'Medical Executive Committee (MEC Authorized)'
    };

    setGovernanceActions(prev => [newAction, ...prev]);

    // Update ledger action status in state
    setLedgers(prev => prev.map(l => {
      if (l.id !== selectedLedger.id) return l;
      return {
        ...l,
        rightsizing_action: actionFormData.action_type,
        recommendation_notes: `MEC Action Logged: ${actionFormData.action_type.replace(/_/g, ' ')} (${actionFormData.proposed_hours}h effective ${actionFormData.effective_date})`
      };
    }));

    setShowActionModal(false);
    showToast(`Governance action authorized for ${selectedLedger.surgeon_name}.`);
  };

  // Reset to Baseline
  const handleResetBaseline = () => {
    loadData();
    showToast('Reloaded live block utilization metrics from database.');
  };

  if (showOverview) {
    return (
      <ModuleOverviewAnalysisView
        tabId="block_utilization"
        appContext={{}}
        onBack={() => setShowOverview(false)}
        backLabel="Back to Block Utilization"
      />
    );
  }

  return (
    <div className="or-blockutil-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="or-blockutil-toast">
          <CheckCircle2 size={16} className="text-emerald" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="or-blockutil-header">
        <div className="header-titles">
          <div className="badge-ribbon">
            <span className="clinical-badge badge-teal">MODULE 10: OR SCHEDULING</span>
            <span className="clinical-badge badge-blue">PHASE A5 SPECIFICATION</span>
            <span className="clinical-badge badge-emerald">BLOCK ECONOMICS & SBPI ENGINE</span>
          </div>
          <h1>Block Utilization Metrics, Wastage & Rightsizing</h1>
          <p className="subtitle">
            Deterministic block utilization modeling, idle block wastage tracking, surgeon block performance index (SBPI), and automated Medical Executive Committee rightsizing actions.
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn-secondary" onClick={handleResetBaseline}>
            <RefreshCw size={14} />
            <span>Reset Baseline</span>
          </button>
        </div>
      </div>

      {/* 5-Card Operational Ribbon */}
      <div className="metrics-ribbon">
        <div className="metric-card card-accent-blue" style={{ cursor: 'help' }} title="Avg Adjusted Block Util: Utilized block minutes / net allocated block minutes (allocated − on-time released). Distinct from facility OR Utilization (540m active-OR-day).">
          <div className="metric-header">
            <span className="metric-title">Avg Adjusted Block Util</span>
            <ShieldCheck size={18} className="text-blue" />
          </div>
          <div className="metric-value">{kpis.avgAdjustedUtilPct}%</div>
          <div className="metric-footer">
            Across {blockLedgers.length} active master blocks
          </div>
        </div>

        <div className="metric-card card-accent-emerald" style={{ cursor: 'help' }} title="Release Compliance: Percentage of surrendered block hours released on time (>= 120h advance notice).">
          <div className="metric-header">
            <span className="metric-title">Release Compliance</span>
            <CheckCircle2 size={18} className="text-emerald" />
          </div>
          <div className="metric-value">{kpis.avgReleaseCompliancePct}%</div>
          <div className="metric-footer">
            On-time surrenders (≥120h advance notice)
          </div>
        </div>

        <div className="metric-card card-accent-amber" style={{ cursor: 'help' }} title="Unused Block Time (Abandoned): Unutilized and unreleased block-holder minutes (allocated − released − used), distinct from facility Unused OR Time (540m active-OR-day).">
          <div className="metric-header">
            <span className="metric-title">Abandoned Block Wastage</span>
            <Clock size={18} className="text-amber" />
          </div>
          <div className="metric-value">{kpis.totalWastedHours} hrs</div>
          <div className="metric-footer">
            Unutilized and unreleased prime time
          </div>
        </div>

        <div
          className="metric-card card-accent-crimson metric-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Open Hoarding Opportunity Cost calculation breakdown modal"
          onClick={() => setShowHoardingModal(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setShowHoardingModal(true);
            }
          }}
          title="Click to inspect the exact per-surgeon Hoarding Opportunity Cost calculation."
        >
          <div className="metric-header">
            <span className="metric-title">Hoarding Opportunity Cost</span>
            <DollarSign size={18} className="text-crimson" />
          </div>
          <div className="metric-value">${kpis.totalOpportunityCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          <div className="metric-footer">
            {kpis.totalWastedHours > 0 && kpis.weightedAvgHourlyRate > 0
              ? `Per-surgeon unused hrs × avg $/hr (blended $${kpis.weightedAvgHourlyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr)`
              : 'Per-surgeon unused hrs × surgeon avg $/hr'}
          </div>
          <div className="metric-click-hint">
            <Calculator size={12} />
            <span>Click to see calculation</span>
          </div>
        </div>

        <div className="metric-card card-accent-slate">
          <div className="metric-header">
            <span className="metric-title">MEC Rightsizing Queue</span>
            <Sliders size={18} className="text-slate" />
          </div>
          <div className="metric-value">{kpis.probationaryCount + kpis.expandCandidateCount} Blocks</div>
          <div className="metric-footer">
            {kpis.expandCandidateCount} expansion / {kpis.probationaryCount} probation
          </div>
        </div>
      </div>

      {/* View Switcher Tabs */}
      <div className="or-blockutil-tabs">
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'performance' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('performance')}
        >
          <Award size={16} />
          <span>Block Performance & SBPI Scorecards</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'blocked_only' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('blocked_only')}
        >
          <Clock size={16} />
          <span>Blocked-Time Utilization ({blockedOnlySummary.totals.blockSessions})</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'daily' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('daily')}
        >
          <Calendar size={16} />
          <span>Daily Block & Unused Time ({dailySurgeonBreakdown.length} Surgeon-Days)</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'blockmix' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('blockmix')}
        >
          <Layers size={16} />
          <span>Block vs Open-Pool Summary</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'wastage' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('wastage')}
        >
          <TrendingDown size={16} />
          <span>Block Wastage & Opportunity Cost Rankings</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'governance' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('governance')}
        >
          <FileCheck size={16} />
          <span>MEC Rightsizing Committee Log</span>
        </button>
      </div>

      {/* VIEW 1: BLOCK PERFORMANCE & SBPI SCORECARDS */}
      {activeSubTab === 'performance' && (
        <div className="blockutil-tab-content">
          {/* Filter Bar */}
          <div className="blockutil-filter-bar">
            <div className="search-box">
              <Search size={16} className="text-slate" />
              <input
                type="text"
                placeholder="Search block ledgers by surgeon or block name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="filters-group">
              <select value={specialtyFilter} onChange={(e) => setSpecialtyFilter(e.target.value)}>
                <option value="ALL">All Clinical Specialties</option>
                <option value="ORTHOPEDICS">Orthopedic Surgery</option>
                <option value="SPINE">Spine Surgery</option>
                <option value="CARDIOVASCULAR">Cardiovascular & Thoracic</option>
                <option value="GENERAL_SURGERY">General Surgery & Laparoscopy</option>
              </select>

              <select value={allocationFilter} onChange={(e) => setAllocationFilter(e.target.value)}>
                <option value="ALL">All Booking Types (Block + Open Pool)</option>
                <option value="BLOCK_HOLDER">Block Holders Only</option>
                <option value="OPEN_POOL">Open-Pool / Book-as-Needed</option>
              </select>

              <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
                <option value="ALL">All Rightsizing Actions</option>
                {Object.values(RIGHTSIZING_ACTIONS).map(a => (
                  <option key={a.code} value={a.code}>{a.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Table Card */}
          <div className="table-card">
            <div className="table-header-info">
              <Award size={18} className="text-teal" />
              <h3>Quarterly Surgeon Block Performance & Rightsizing Ledgers</h3>
              <span className="table-hint">
                SBPI Formula: 50% Adjusted Utilization + 30% Release Compliance + 20% Out-of-Block Absorption Ratio.
              </span>
            </div>

            <div className="table-responsive">
              <table className="or-blockutil-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Surgeon & Block: Attending surgeon or group and their assigned block schedule.">Surgeon & Block</th>
                    <th style={{ cursor: 'help' }} title="Operating Suite: Assigned operating room.">Operating Suite</th>
                    <th style={{ cursor: 'help' }} title="Allocated vs Utilized: Utilized surgical hours compared against total allocated block hours.">Allocated vs Utilized</th>
                    <th style={{ cursor: 'help' }} title="On-Time Releases: Block hours surrendered >= 120h before surgery and deducted from the denominator.">On-Time Releases</th>
                    <th style={{ cursor: 'help' }} title="Adjusted Util %: Utilized hours divided by net adjusted block hours (Allocated - On-Time Released).">Adjusted Util %</th>
                    <th style={{ cursor: 'help' }} title="Release Compliance: Percentage of surrendered hours released on time.">Release Compliance</th>
                    <th style={{ cursor: 'help' }} title="SBPI Score: Surgeon Block Performance Index (50% Adjusted Util + 30% Release Compliance + 20% Absorption).">SBPI Score</th>
                    <th style={{ cursor: 'help' }} title="Rightsizing Recommendation: Automated governance action based on SBPI and utilization.">Rightsizing Recommendation</th>
                    <th className="actions-col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedgers.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="empty-table-cell">
                        No block performance ledgers match the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredLedgers.map(l => {
                      const actionMeta = RIGHTSIZING_ACTIONS[l.rightsizing_action || l.recommended_action] || RIGHTSIZING_ACTIONS.MAINTAIN;
                      const allocHrs = (l.allocated_minutes / 60).toFixed(1);
                      const isBlockHolder = l.allocation_mode !== 'OPEN_POOL';
                      const primaryUtilMins = isBlockHolder && l.in_block_minutes !== undefined
                        ? Number(l.in_block_minutes)
                        : Number(l.utilized_minutes || 0);
                      const utilHrs = (primaryUtilMins / 60).toFixed(1);
                      const outOfBlockHrs = isBlockHolder && Number(l.out_of_block_minutes) > 0
                        ? (Number(l.out_of_block_minutes) / 60).toFixed(1)
                        : null;
                      const onTimeHrs = (l.on_time_released_minutes / 60).toFixed(1);

                      return (
                        <tr key={l.id}>
                          <td>
                            <div className="surgeon-info-cell">
                              <strong>{l.surgeon_name}</strong>
                              <span className="block-subname">{l.block_name}</span>
                            </div>
                          </td>
                          <td>
                            <span className="badge-room">{l.room_number}</span>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong>{utilHrs} / {allocHrs} hrs</strong>
                              <span className="cell-subtext">
                                {l.allocation_mode === 'OPEN_POOL'
                                  ? 'Booked as needed (no fixed block)'
                                  : `${l.raw_utilization_pct}% raw util${outOfBlockHrs ? ` · +${outOfBlockHrs}h out-of-block` : ''}`}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <span className={l.on_time_released_minutes > 0 ? 'text-emerald font-bold' : 'text-slate'}>
                                {onTimeHrs} hrs
                              </span>
                              <span className="cell-subtext">Deducted from denom</span>
                            </div>
                          </td>
                          <td>
                            <div className="progress-cell-group">
                              <span className="font-bold">{l.adjusted_utilization_pct}%</span>
                              <div className="util-progress-bar">
                                <div
                                  className={`util-progress-fill ${l.adjusted_utilization_pct >= 85 ? 'fill-emerald' : l.adjusted_utilization_pct >= 75 ? 'fill-blue' : l.adjusted_utilization_pct >= 60 ? 'fill-amber' : 'fill-crimson'}`}
                                  style={{ width: `${Math.min(100, l.adjusted_utilization_pct)}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className={`compliance-pill ${l.release_compliance_pct >= 80 ? 'pill-emerald' : l.release_compliance_pct >= 50 ? 'pill-amber' : 'pill-crimson'}`}>
                              {l.release_compliance_pct}%
                            </span>
                          </td>
                          <td>
                            <div className="sbpi-cell-box">
                              <span className="sbpi-score-badge">{l.sbpi_score}</span>
                              <span className="cell-subtext">Index 0-100</span>
                            </div>
                          </td>
                          <td>
                            <span className={`clinical-badge ${l.allocation_mode === 'OPEN_POOL' ? 'badge-blue' : actionMeta.badgeClass}`}>
                              {l.allocation_mode === 'OPEN_POOL' ? 'Open-Pool' : actionMeta.label.split(' ')[0]}
                            </span>
                          </td>
                          <td className="actions-col">
                            <button
                              type="button"
                              className="btn-action-primary"
                              onClick={() => handleOpenActionModal(l)}
                            >
                              <Sliders size={13} />
                              <span>MEC Review</span>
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
        </div>
      )}

      {/* VIEW 1C: BLOCKED-TIME ONLY UTILIZATION (MONTH × BLOCK) */}
      {activeSubTab === 'blocked_only' && (
        <div className="blockutil-tab-content">
          <div className="metrics-ribbon" style={{ marginBottom: '1rem' }}>
            <div className="metric-card card-accent-teal">
              <div className="metric-header">
                <span className="metric-title">Blocked Sessions</span>
                <Calendar size={18} className="text-teal" />
              </div>
              <div className="metric-value">{blockedOnlySummary.totals.blockSessions}</div>
              <div className="metric-footer">
                Across {blockedOnlySummary.totals.blockHolderCount} block-holding surgeons
              </div>
            </div>
            <div className="metric-card card-accent-blue">
              <div className="metric-header">
                <span className="metric-title">Total Blocked Hours</span>
                <Clock size={18} className="text-blue" />
              </div>
              <div className="metric-value">{blockedOnlySummary.totals.allocatedHours.toFixed(1)} hrs</div>
              <div className="metric-footer">
                In-block used: {blockedOnlySummary.totals.inBlockUsedHours.toFixed(1)} hrs ({blockedOnlySummary.totals.cases} cases)
              </div>
            </div>
            <div className="metric-card card-accent-emerald">
              <div className="metric-header">
                <span className="metric-title">Blocked-Time Util (Raw)</span>
                <ShieldCheck size={18} className="text-emerald" />
              </div>
              <div className="metric-value">{blockedOnlySummary.totals.rawUtilPct}%</div>
              <div className="metric-footer">
                In-block used ÷ total allocated block hours
              </div>
            </div>
            <div className="metric-card card-accent-slate">
              <div className="metric-header">
                <span className="metric-title">Blocked-Time Util (Adj)</span>
                <CheckCircle2 size={18} className="text-slate" />
              </div>
              <div className="metric-value">{blockedOnlySummary.totals.adjUtilPct}%</div>
              <div className="metric-footer">
                Excludes {blockedOnlySummary.totals.releasedHours.toFixed(1)} hrs on-time released
              </div>
            </div>
          </div>

          <div className="table-card">
            <div className="table-header-info">
              <Clock size={18} className="text-teal" style={{ flexShrink: 0 }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                <h3>Monthly Blocked-Time Utilization (Blocked Windows Only)</h3>
                <span className="table-hint" style={{ marginLeft: 0 }}>
                  Counts only scheduled BLOCK_HOLDER windows and in-block cases (excludes Open-Pool &amp; out-of-block cases). Select &ldquo;Year&rdquo; or &ldquo;All&rdquo; in the top toolbar to compare Oct, Nov, and Dec side-by-side.
                </span>
              </div>
            </div>

            <DataTable
              tableClassName="or-blockutil-table"
              data={blockedOnlySummary.rows}
              rowKey="month"
              defaultSortKey="month"
              defaultSortDir="asc"
              defaultPageSize={25}
              searchable={false}
              emptyMessage="No scheduled block windows found in the selected period."
              onRowClick={(r) => setSelectedBlockedMonth(selectedBlockedMonth === r.month ? 'ALL' : r.month)}
              getRowStyle={(r) => ({
                cursor: 'pointer',
                backgroundColor: selectedBlockedMonth === r.month ? 'rgba(13, 148, 136, 0.08)' : undefined
              })}
              getRowTitle={() => 'Click to filter the detailed report below to this month'}
              columns={[
                { key: 'month', header: 'Month', render: (r) => <strong>{r.month}</strong> },
                { key: 'blockSessions', header: 'Blocked Times' },
                { key: 'surgeonCount', header: 'Block Holders' },
                { key: 'allocatedHours', header: 'Allocated Block Hrs', render: (r) => `${r.allocatedHours.toFixed(1)} h` },
                { key: 'inBlockUsedHours', header: 'In-Block Used Hrs', render: (r) => <strong>{r.inBlockUsedHours.toFixed(1)} h</strong> },
                { key: 'releasedHours', header: 'Released Hrs', render: (r) => `${r.releasedHours.toFixed(1)} h` },
                { key: 'unusedHours', header: 'Unused Block Hrs', render: (r) => `${r.unusedHours.toFixed(1)} h` },
                { key: 'cases', header: 'In-Block Cases' },
                {
                  key: 'rawUtilPct',
                  header: 'Raw Util %',
                  render: (r) => (
                    <span className={`clinical-badge ${r.rawUtilPct >= 75 ? 'badge-emerald' : r.rawUtilPct >= 50 ? 'badge-amber' : 'badge-crimson'}`}>
                      {r.rawUtilPct.toFixed(1)}%
                    </span>
                  )
                },
                {
                  key: 'adjUtilPct',
                  header: 'Adj Util %',
                  render: (r) => (
                    <span className={`clinical-badge ${r.adjUtilPct >= 75 ? 'badge-emerald' : r.adjUtilPct >= 50 ? 'badge-amber' : 'badge-crimson'}`}>
                      {r.adjUtilPct.toFixed(1)}%
                    </span>
                  )
                }
              ]}
              footerRow={blockedOnlySummary.rows.length > 0 ? (
                <tr className="font-bold">
                  <td>Total (Selected Period)</td>
                  <td>{blockedOnlySummary.totals.blockSessions}</td>
                  <td>{blockedOnlySummary.totals.blockHolderCount}</td>
                  <td>{blockedOnlySummary.totals.allocatedHours.toFixed(1)} h</td>
                  <td>{blockedOnlySummary.totals.inBlockUsedHours.toFixed(1)} h</td>
                  <td>{blockedOnlySummary.totals.releasedHours.toFixed(1)} h</td>
                  <td>{blockedOnlySummary.totals.unusedHours.toFixed(1)} h</td>
                  <td>{blockedOnlySummary.totals.cases}</td>
                  <td>{blockedOnlySummary.totals.rawUtilPct.toFixed(1)}%</td>
                  <td>{blockedOnlySummary.totals.adjUtilPct.toFixed(1)}%</td>
                </tr>
              ) : null}
            />
          </div>

          <div className="table-card" style={{ marginTop: '1rem' }}>
            <div className="table-header-info">
              <FileCheck size={18} className="text-teal" style={{ flexShrink: 0 }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                <h3>Detailed Blocked-Time Report ({filteredBlockedDetailRows.length} Sessions)</h3>
                <span className="table-hint" style={{ marginLeft: 0 }}>
                  Every scheduled BLOCK_HOLDER session with allocated window, in-block case hours, unused block hours, and utilization %. Click any month above or use the filter to drill down.
                </span>
              </div>
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <select
                  value={selectedBlockedMonth}
                  onChange={(e) => setSelectedBlockedMonth(e.target.value)}
                  style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8125rem' }}
                >
                  <option value="ALL">All Months ({blockedOnlySummary.detailRows.length})</option>
                  {blockedOnlySummary.rows.map((r) => (
                    <option key={r.month} value={r.month}>{r.month} ({r.blockSessions})</option>
                  ))}
                </select>
                <button type="button" className="tab-btn" onClick={handleExportBlockedOnlyReport} title="Download detailed blocked-time report as CSV">
                  <Download size={14} />
                  <span>Export CSV</span>
                </button>
                <button type="button" className="tab-btn" onClick={() => window.print()} title="Print blocked-time utilization report">
                  <Printer size={14} />
                  <span>Print Report</span>
                </button>
              </div>
            </div>

            <DataTable
              tableClassName="or-blockutil-table"
              data={filteredBlockedDetailRows}
              rowKey="id"
              defaultSortKey="date"
              defaultSortDir="asc"
              defaultPageSize={25}
              searchPlaceholder="Search surgeon, suite, date, window..."
              emptyMessage="No scheduled blocked sessions found for the selected month."
              columns={[
                { key: 'date', header: 'Date', cellStyle: { whiteSpace: 'nowrap' }, render: (row) => <strong>{row.date}</strong> },
                { key: 'surgeon_name', header: 'Surgeon', render: (row) => <strong>{row.surgeon_name}</strong> },
                { key: 'room_number', header: 'Suite', render: (row) => <span className="badge-room">{row.room_number}</span> },
                { key: 'block_window', header: 'Blocked Window', render: (row) => <span className="clinical-badge badge-emerald">{row.block_window}</span> },
                {
                  key: 'allocated_minutes',
                  header: 'Allocated Hrs',
                  sortValue: (row) => Number(row.allocated_minutes) || 0,
                  render: (row) => `${((Number(row.allocated_minutes) || 0) / 60).toFixed(1)} h`
                },
                {
                  key: 'utilized_minutes',
                  header: 'In-Block Used Hrs',
                  sortValue: (row) => Number(row.utilized_minutes) || 0,
                  render: (row) => <strong>{((Number(row.utilized_minutes) || 0) / 60).toFixed(1)} h</strong>
                },
                {
                  key: 'released_on_time_minutes',
                  header: 'Released Hrs',
                  sortValue: (row) => Number(row.released_on_time_minutes) || 0,
                  render: (row) => `${((Number(row.released_on_time_minutes) || 0) / 60).toFixed(1)} h`
                },
                {
                  key: 'unused_block_minutes',
                  header: 'Unused Hrs',
                  sortValue: (row) => Number(row.unused_block_minutes) || 0,
                  render: (row) => {
                    const unusedMins = Number(row.unused_block_minutes) || 0;
                    return <span className={unusedMins >= 90 ? 'text-amber font-bold' : 'text-slate'}>{(unusedMins / 60).toFixed(1)} h</span>;
                  }
                },
                { key: 'case_count', header: 'Cases' },
                {
                  key: 'raw_util_pct',
                  header: 'Raw Util %',
                  sortValue: (row) => {
                    const allocMins = Number(row.allocated_minutes) || 0;
                    const usedMins = Number(row.utilized_minutes) || 0;
                    return allocMins > 0 ? (usedMins / allocMins) * 100 : 0;
                  },
                  render: (row) => {
                    const allocMins = Number(row.allocated_minutes) || 0;
                    const usedMins = Number(row.utilized_minutes) || 0;
                    const rawPct = allocMins > 0 ? Number(((usedMins / allocMins) * 100).toFixed(1)) : 0;
                    return (
                      <span className={`clinical-badge ${rawPct >= 75 ? 'badge-emerald' : rawPct >= 50 ? 'badge-amber' : 'badge-crimson'}`}>
                        {rawPct.toFixed(1)}%
                      </span>
                    );
                  }
                },
                {
                  key: 'adj_util_pct',
                  header: 'Adj Util %',
                  sortValue: (row) => {
                    const allocMins = Number(row.allocated_minutes) || 0;
                    const usedMins = Number(row.utilized_minutes) || 0;
                    const relMins = Number(row.released_on_time_minutes) || 0;
                    const netDenom = Math.max(0, allocMins - relMins);
                    return netDenom > 0 ? (usedMins / netDenom) * 100 : Number(row.utilization_pct || 0);
                  },
                  render: (row) => {
                    const allocMins = Number(row.allocated_minutes) || 0;
                    const usedMins = Number(row.utilized_minutes) || 0;
                    const relMins = Number(row.released_on_time_minutes) || 0;
                    const netDenom = Math.max(0, allocMins - relMins);
                    const adjPct = netDenom > 0
                      ? Number(((usedMins / netDenom) * 100).toFixed(1))
                      : Number((Number(row.utilization_pct) || 0).toFixed(1));
                    return (
                      <span className={`clinical-badge ${adjPct >= 75 ? 'badge-emerald' : adjPct >= 50 ? 'badge-amber' : 'badge-crimson'}`}>
                        {adjPct.toFixed(1)}%
                      </span>
                    );
                  }
                }
              ]}
            />
          </div>
        </div>
      )}

      {/* VIEW 1B: DAILY SURGEON BLOCK & UNUSED TIME */}
      {activeSubTab === 'blockmix' && (
        <div className="blockutil-tab-content">
          <div className="table-card">
            <div className="table-header-info">
              <Layers size={18} className="text-teal" />
              <h3>Block vs Open-Pool (Non-Block) Hours & Cases per Surgeon</h3>
              <span className="table-hint">
                Block hours used = case time on the surgeon's block days. Non-block hours = case time on days without a block (open pool / out-of-block). Unused block hours exclude on-time releases.
              </span>
              <button type="button" className="tab-btn" style={{ marginLeft: 'auto' }} onClick={handleExportBlockVsOpenPool} title="Download this summary as CSV">
                <Download size={14} />
                <span>Export CSV</span>
              </button>
            </div>

            <DataTable
              tableClassName="or-blockutil-table"
              data={blockVsOpenPool.rows}
              rowKey={(r) => r.id || r.surgeon_name}
              defaultSortKey="total_cases"
              defaultSortDir="desc"
              defaultPageSize={25}
              searchPlaceholder="Search surgeon or booking mode..."
              emptyMessage="No surgeon case activity found for this period."
              columns={[
                { key: 'surgeon_name', header: 'Surgeon', render: (r) => <strong>{r.surgeon_name}</strong> },
                {
                  key: 'allocation_mode',
                  header: 'Mode',
                  sortValue: (r) => (r.allocation_mode === 'BLOCK_HOLDER' ? 'Block Holder' : 'Open-Pool'),
                  render: (r) => (r.allocation_mode === 'BLOCK_HOLDER' ? 'Block Holder' : 'Open-Pool')
                },
                {
                  key: 'block_hours_allocated',
                  header: 'Block Hrs Allocated',
                  title: 'Total block hours assigned to the surgeon in the period',
                  render: (r) => (r.allocation_mode === 'BLOCK_HOLDER' ? `${r.block_hours_allocated.toFixed(1)} h` : '—')
                },
                {
                  key: 'block_hours_used',
                  header: 'Block Hrs Used',
                  title: "Case hours performed inside the surgeon's block days",
                  render: (r) => (r.allocation_mode === 'BLOCK_HOLDER' ? `${r.block_hours_used.toFixed(1)} h` : '—')
                },
                {
                  key: 'block_hours_unused',
                  header: 'Block Hrs Unused',
                  title: 'Allocated block hours not used and not released on time',
                  render: (r) => (r.allocation_mode === 'BLOCK_HOLDER' ? `${r.block_hours_unused.toFixed(1)} h` : '—')
                },
                { key: 'non_block_hours_used', header: 'Non-Block Hrs Used', title: 'Case hours performed on days with no block (open pool)', render: (r) => `${r.non_block_hours_used.toFixed(1)} h` },
                { key: 'cases_in_block', header: 'Cases In Block' },
                { key: 'cases_out_of_block', header: 'Cases Out of Block' },
                { key: 'total_cases', header: 'Total Cases' },
                { key: 'out_of_block_pct', header: '% Work Out of Block', title: 'Share of worked hours done outside block time', render: (r) => `${r.out_of_block_pct.toFixed(1)}%` }
              ]}
              footerRow={blockVsOpenPool.rows.length > 0 ? (
                <tr style={{ fontWeight: 700 }}>
                  <td>Facility Total ({blockVsOpenPool.totals.surgeon_count} surgeons)</td>
                  <td>{blockVsOpenPool.totals.block_holder_count} block holders</td>
                  <td>{blockVsOpenPool.totals.block_hours_allocated.toFixed(1)} h</td>
                  <td>{blockVsOpenPool.totals.block_hours_used.toFixed(1)} h</td>
                  <td>{blockVsOpenPool.totals.block_hours_unused.toFixed(1)} h</td>
                  <td>{blockVsOpenPool.totals.non_block_hours_used.toFixed(1)} h</td>
                  <td>{blockVsOpenPool.totals.cases_in_block}</td>
                  <td>{blockVsOpenPool.totals.cases_out_of_block}</td>
                  <td>{blockVsOpenPool.totals.total_cases}</td>
                  <td>{blockVsOpenPool.totals.out_of_block_pct.toFixed(1)}%</td>
                </tr>
              ) : null}
            />
          </div>
        </div>
      )}

      {activeSubTab === 'daily' && (
        <div className="blockutil-tab-content">
          <div className="table-card">
            <div className="table-header-info">
              <Calendar size={18} className="text-teal" />
              <h3>Daily Surgeon Block Allocation & Unused Time (Date × Surgeon)</h3>
              <span className="table-hint">
                Shows variable block windows (e.g., 3h/4h/6h/8h) for Block Holders vs. exact booked hours for Book-as-Needed (Open-Pool) surgeons with zero phantom wastage.
              </span>
            </div>

            <DataTable
              tableClassName="or-blockutil-table"
              data={dailySurgeonBreakdown}
              rowKey="id"
              defaultSortKey="date"
              defaultSortDir="desc"
              defaultPageSize={25}
              searchPlaceholder="Search date, surgeon, suite, window..."
              emptyMessage="No surgeon operating or block activity in the selected filter window."
              columns={[
                { key: 'date', header: 'Date (DOS)', cellStyle: { whiteSpace: 'nowrap' }, render: (row) => <strong>{row.date}</strong> },
                {
                  key: 'surgeon_name',
                  header: 'Surgeon',
                  render: (row) => (
                    <div className="surgeon-info-cell">
                      <strong>{row.surgeon_name}</strong>
                      <span className="block-subname">{row.case_count} case{row.case_count === 1 ? '' : 's'}</span>
                    </div>
                  )
                },
                { key: 'room_number', header: 'Suite', render: (row) => <span className="badge-room">{row.room_number}</span> },
                {
                  key: 'block_window',
                  header: 'Block / Booking Mode',
                  render: (row) => (
                    <span className={`clinical-badge ${row.allocation_mode === 'BLOCK_HOLDER' ? 'badge-emerald' : 'badge-blue'}`}>
                      {row.block_window}
                    </span>
                  )
                },
                {
                  key: 'allocated_minutes',
                  header: 'Allocated / Booked',
                  sortValue: (row) => Number(row.allocated_minutes) || 0,
                  render: (row) => (
                    <>
                      <strong>{(row.allocated_minutes / 60).toFixed(1)} hrs</strong>
                      <span className="cell-subtext"> ({row.allocated_minutes}m)</span>
                    </>
                  )
                },
                {
                  key: 'utilized_minutes',
                  header: 'Utilized Time',
                  sortValue: (row) => Number(row.utilized_minutes) || 0,
                  render: (row) => (
                    <>
                      <strong>{(row.utilized_minutes / 60).toFixed(1)} hrs</strong>
                      <span className="cell-subtext"> ({row.utilized_minutes}m)</span>
                    </>
                  )
                },
                {
                  key: 'unused_block_minutes',
                  header: 'Unused Block Time',
                  title: 'Unused within allocated block (allocated − released − used), distinct from facility Unused OR Time (540m active-OR-day).',
                  sortValue: (row) => (row.allocation_mode === 'OPEN_POOL' ? 0 : Number(row.unused_block_minutes) || 0),
                  render: (row) => (row.allocation_mode === 'OPEN_POOL' ? (
                    <span className="text-slate">0.0 hrs (Open Pool)</span>
                  ) : (
                    <strong className={row.unused_block_minutes >= 90 ? 'text-amber' : 'text-slate'}>
                      {(row.unused_block_minutes / 60).toFixed(1)} hrs ({row.unused_block_minutes}m)
                    </strong>
                  ))
                },
                { key: 'utilization_pct', header: 'Daily Util %', render: (row) => <strong>{Number(row.utilization_pct || 0).toFixed(1)}%</strong> }
              ]}
            />
          </div>
        </div>
      )}

      {/* VIEW 2: BLOCK WASTAGE & OPPORTUNITY COST RANKINGS */}
      {activeSubTab === 'wastage' && (
        <div className="blockutil-tab-content">
          <div className="table-card">
            <div className="table-header-info">
              <TrendingDown size={18} className="text-crimson" />
              <h3>Block Wastage & Opportunity Cost Financial Leaderboard</h3>
              <span className="table-hint">
                Calculates each surgeon&apos;s Unused Abandoned Hours × Surgeon Avg Margin/OR Hr (using facility live avg when 0 cases in period), then sums to facility total.
              </span>
            </div>

            <div className="table-responsive">
              <table className="or-blockutil-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Rank: Position ordered by highest hoarding opportunity cost.">Rank</th>
                    <th style={{ cursor: 'help' }} title="Surgeon / Block Owner: Surgeon or medical group holding the block.">Surgeon / Block Owner</th>
                    <th style={{ cursor: 'help' }} title="Specialty: Primary clinical specialty.">Specialty</th>
                    <th style={{ cursor: 'help' }} title="Allocated Hours: Total block hours assigned.">Allocated Hours</th>
                    <th style={{ cursor: 'help' }} title="Abandoned Unused Hours: Unutilized and unreleased prime-time block hours.">Abandoned Unused Hours</th>
                    <th style={{ cursor: 'help' }} title="Avg Margin / OR Hr: Each surgeon's average contribution margin per utilized OR hour (falls back to facility live avg when 0 cases in period, or $1,250/hr benchmark if no margin data).">Avg Margin / OR Hr</th>
                    <th style={{ cursor: 'help' }} title="Hoarding Opportunity Cost: Surgeon's Abandoned Unused Hours × Surgeon Avg Margin/OR Hr.">Hoarding Opportunity Cost</th>
                    <th style={{ cursor: 'help' }} title="Release Discipline: On-time surrender compliance rate.">Release Discipline</th>
                    <th style={{ cursor: 'help' }} title="Governance Risk Rating: Risk classification for MEC review.">Governance Risk Rating</th>
                  </tr>
                </thead>
                <tbody>
                  {wastageLeaderboard.map((w, idx) => {
                    const wastedHrs = (w.unused_abandoned_minutes / 60).toFixed(1);
                    const allocHrs = (w.allocated_minutes / 60).toFixed(1);
                    const hourlyRate = Number(w.avg_margin_per_or_hour ?? 1250);
                    const rateLabel = w.opportunity_cost_rate_source === 'SURGEON_ACTUAL'
                      ? 'Surgeon avg'
                      : (w.opportunity_cost_rate_source === 'FACILITY_AVG' ? 'Facility avg' : 'Benchmark');

                    return (
                      <tr key={w.id}>
                        <td>
                          <span className={`rank-badge ${idx === 0 ? 'rank-1' : idx === 1 ? 'rank-2' : 'rank-std'}`}>
                            #{idx + 1}
                          </span>
                        </td>
                        <td>
                          <div className="surgeon-info-cell">
                            <strong>{w.surgeon_name}</strong>
                            <span className="block-subname">{w.block_name}</span>
                          </div>
                        </td>
                        <td>
                          <span className="specialty-text">{w.specialty_code}</span>
                        </td>
                        <td>
                          <span>{allocHrs} hrs</span>
                        </td>
                        <td>
                          <strong className={w.unused_abandoned_minutes > 1000 ? 'text-crimson' : 'text-amber'}>
                            {wastedHrs} hrs
                          </strong>
                        </td>
                        <td>
                          <div className="numeric-cell">
                            <strong>${hourlyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr</strong>
                            <span className="cell-subtext">{rateLabel}</span>
                          </div>
                        </td>
                        <td>
                          <strong className="text-crimson font-large">
                            ${w.wastage_opportunity_cost.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </strong>
                        </td>
                        <td>
                          <span className="compliance-pill pill-slate">
                            {w.release_compliance_pct}% On-Time
                          </span>
                        </td>
                        <td>
                          {w.wastage_opportunity_cost > 30000 ? (
                            <span className="clinical-badge badge-crimson">Severe Margin Leakage</span>
                          ) : w.wastage_opportunity_cost > 15000 ? (
                            <span className="clinical-badge badge-amber">Moderate Risk</span>
                          ) : (
                            <span className="clinical-badge badge-emerald">Controlled Risk</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: MEC GOVERNANCE ACTIONS LOG */}
      {activeSubTab === 'governance' && (
        <div className="blockutil-tab-content">
          <div className="table-card">
            <div className="table-header-info">
              <FileCheck size={18} className="text-teal" />
              <h3>Medical Executive Committee (MEC) Block Rightsizing Decisions</h3>
              <span className="table-hint">
                Formal committee governance log authorizing block expansions, remediations, and alternate-week downgrades.
              </span>
            </div>

            <div className="table-responsive">
              <table className="or-blockutil-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Effective Date: Date the MEC rightsizing decision takes effect.">Effective Date</th>
                    <th style={{ cursor: 'help' }} title="Surgeon / Specialty: Surgeon and clinical specialty.">Surgeon / Specialty</th>
                    <th style={{ cursor: 'help' }} title="Block Definition: Block schedule affected by the decision.">Block Definition</th>
                    <th style={{ cursor: 'help' }} title="Action Taken: Expansion, Probation, or Alternate-Week Downgrade.">Action Taken</th>
                    <th style={{ cursor: 'help' }} title="Capacity Adjustment: Net change in allocated block hours.">Capacity Adjustment</th>
                    <th style={{ cursor: 'help' }} title="Status: Current approval/implementation status.">Status</th>
                    <th style={{ cursor: 'help' }} title="Executive Rationale: Documented justification for the committee action.">Executive Rationale</th>
                    <th style={{ cursor: 'help' }} title="Approved By: Medical Executive Committee approver.">Approved By</th>
                  </tr>
                </thead>
                <tbody>
                  {governanceActions.map(g => (
                    <tr key={g.id}>
                      <td>
                        <strong>{g.effective_date}</strong>
                      </td>
                      <td>
                        <strong>{g.surgeon_name}</strong>
                      </td>
                      <td>
                        <span>{g.block_name}</span>
                      </td>
                      <td>
                        <span className={`clinical-badge ${g.action_type === 'EXPAND_ALLOCATION' ? 'badge-emerald' : g.action_type === 'RIGHTSIZE_DOWNGRADE' ? 'badge-crimson' : 'badge-amber'}`}>
                          {g.action_type.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td>
                        <div className="numeric-cell">
                          <span>{(g.previous_allocation_minutes / 60).toFixed(1)}h → <strong>{(g.proposed_allocation_minutes / 60).toFixed(1)}h</strong></span>
                        </div>
                      </td>
                      <td>
                        <span className={`status-pill ${g.action_status === 'APPROVED_EXECUTED' ? 'pill-emerald' : 'pill-amber'}`}>
                          {g.action_status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td>
                        <span className="rationale-text">{g.executive_rationale}</span>
                      </td>
                      <td>
                        <span className="approver-text">{g.approved_by}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Hoarding Opportunity Cost Calculation Breakdown */}
      {showHoardingModal && (
        <div
          className="or-blockutil-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowHoardingModal(false);
          }}
        >
          <div
            className="or-blockutil-modal-container or-blockutil-modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hoarding-modal-title"
          >
            <div className="or-blockutil-modal-header">
              <div className="or-blockutil-modal-title-group">
                <Calculator size={18} className="text-crimson" />
                <h3 id="hoarding-modal-title" className="or-blockutil-modal-title">
                  Hoarding Opportunity Cost — Calculation Breakdown
                </h3>
              </div>
              <button
                type="button"
                className="or-blockutil-modal-close-btn"
                aria-label="Close calculation modal"
                onClick={() => setShowHoardingModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="or-blockutil-modal-body">
              <div className="hoarding-formula-banner">
                <div className="hoarding-formula-label">Exact Mathematical Formula</div>
                <div className="hoarding-formula-expr">
                  Total Hoarding Cost = &Sigma; (Surgeon Abandoned Unused Hrs &times; Surgeon Avg Margin / OR Hr)
                </div>
                <div className="hoarding-formula-sub">
                  Where <strong>Surgeon Avg Margin / OR Hr</strong> = Surgeon Total Contribution Margin &divide; Utilized OR Hours
                  (falls back to live <strong>Facility Avg</strong> when a block holder has 0 cases or non-positive margin in the period, or <strong>$1,250.00/hr</strong> benchmark if no positive margin exists).
                </div>
              </div>

              <div className="hoarding-kpi-grid">
                <div className="hoarding-kpi-tile">
                  <span className="hoarding-kpi-label">Total Opportunity Cost</span>
                  <strong className="hoarding-kpi-value text-crimson">
                    ${hoardingBreakdown.totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                  <span className="hoarding-kpi-sub">Sum of {hoardingBreakdown.rows.length} block holder{hoardingBreakdown.rows.length === 1 ? '' : 's'}</span>
                </div>
                <div className="hoarding-kpi-tile">
                  <span className="hoarding-kpi-label">Abandoned Unused Time</span>
                  <strong className="hoarding-kpi-value text-amber">
                    {formatExactHrs(hoardingBreakdown.totalUnusedHrsExact)} hrs
                  </strong>
                  <span className="hoarding-kpi-sub">{hoardingBreakdown.totalUnusedMins.toLocaleString()} exact mins</span>
                </div>
                <div className="hoarding-kpi-tile">
                  <span className="hoarding-kpi-label">Blended Avg Rate</span>
                  <strong className="hoarding-kpi-value">
                    ${hoardingBreakdown.blendedRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr
                  </strong>
                  <span className="hoarding-kpi-sub">Total Cost &divide; Total Unused Hrs</span>
                </div>
                <div className="hoarding-kpi-tile">
                  <span className="hoarding-kpi-label">Rate Sources</span>
                  <strong className="hoarding-kpi-value" style={{ fontSize: '0.95rem' }}>
                    {hoardingBreakdown.surgeonActualCount} Surgeon &middot; {hoardingBreakdown.facilityAvgCount} Facility
                  </strong>
                  <span className="hoarding-kpi-sub">
                    {hoardingBreakdown.benchmarkCount > 0 ? `${hoardingBreakdown.benchmarkCount} benchmark ($1,250/hr)` : '0 benchmark fallbacks'}
                  </span>
                </div>
              </div>

              <div className="table-responsive hoarding-table-wrap">
                <table className="or-blockutil-table">
                  <thead>
                    <tr>
                      <th>Surgeon</th>
                      <th>Suite</th>
                      <th>Utilized Time</th>
                      <th>Total Margin</th>
                      <th>Avg Margin / OR Hr</th>
                      <th>Unused Abandoned</th>
                      <th>Step-by-Step Math</th>
                      <th>Opportunity Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hoardingBreakdown.rows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="empty-table-cell">
                          No block-holding surgeons with scheduled blocks in this period.
                        </td>
                      </tr>
                    ) : (
                      hoardingBreakdown.rows.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <div className="surgeon-info-cell">
                              <strong>{r.surgeon_name}</strong>
                              <span className="block-subname">{r.case_count || 0} case{r.case_count === 1 ? '' : 's'} ({r.in_block_case_count || 0} in-block)</span>
                            </div>
                          </td>
                          <td><span className="badge-room">{r.room_number}</span></td>
                          <td>
                            <div className="numeric-cell">
                              <span>{formatExactHrs(r.utilizedHrsExact)} hrs</span>
                              <span className="cell-subtext">{r.utilizedMins.toLocaleString()} mins</span>
                            </div>
                          </td>
                          <td>
                            <span>${r.totalMargin.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong>${r.hourlyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr</strong>
                              <span className={`hoarding-rate-badge hoarding-rate-${r.rateSource === 'SURGEON_ACTUAL' ? 'actual' : (r.rateSource === 'FACILITY_AVG' ? 'facility' : 'bench')}`}>
                                {r.rateLabel}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong className={r.unusedMins > 0 ? 'text-amber' : 'text-slate'}>
                                {formatExactHrs(r.unusedHrsExact)} hrs
                              </strong>
                              <span className="cell-subtext">{r.unusedMins.toLocaleString()} mins</span>
                            </div>
                          </td>
                          <td>
                            <span className="cell-subtext" style={{ whiteSpace: 'nowrap' }}>
                              {formatExactHrs(r.unusedHrsExact)}h &times; ${r.hourlyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </td>
                          <td>
                            <strong className="text-crimson">
                              ${r.cost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </strong>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {hoardingBreakdown.rows.length > 0 && (
                    <tfoot>
                      <tr className="hoarding-total-row">
                        <td colSpan={3}>Total ({hoardingBreakdown.rows.length} Block Holders)</td>
                        <td>${hoardingBreakdown.totalMargin.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td>${hoardingBreakdown.blendedRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr blended</td>
                        <td>{formatExactHrs(hoardingBreakdown.totalUnusedHrsExact)} hrs ({hoardingBreakdown.totalUnusedMins.toLocaleString()}m)</td>
                        <td>&Sigma; rows</td>
                        <td className="text-crimson">
                          ${hoardingBreakdown.totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              <div className="summary-spec-box">
                <div><strong>Note:</strong> Open-Pool (&ldquo;Book-as-Needed&rdquo;) surgeons are excluded because they do not hold fixed prime-time blocks.</div>
                <div><strong>Abandoned Unused Time:</strong> Allocated Block Minutes &minus; On-Time Released Minutes &minus; Late Released Minutes &minus; In-Block Used Minutes (unrounded exact minutes &divide; 60).</div>
              </div>
            </div>

            <div className="or-blockutil-modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={handleExportHoardingCsv}
              >
                <Download size={14} />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => setShowHoardingModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: MEC Rightsizing Committee Review */}
      {showActionModal && selectedLedger && (
        <div className="or-blockutil-modal-backdrop">
          <div className="or-blockutil-modal-container">
            <div className="or-blockutil-modal-header">
              <div className="or-blockutil-modal-title-group">
                <Sliders size={18} className="text-teal" />
                <h3 className="or-blockutil-modal-title">MEC Rightsizing Committee Review</h3>
              </div>
              <button
                type="button"
                className="or-blockutil-modal-close-btn"
                onClick={() => setShowActionModal(false)}
              >
                ✕
              </button>
            </div>

            <form className="or-blockutil-modal-form" onSubmit={handleSaveAction}>
              <div className="or-blockutil-modal-body">
                <div className="summary-spec-box">
                  <div><strong>Surgeon:</strong> {selectedLedger.surgeon_name} ({selectedLedger.specialty_code})</div>
                  <div><strong>Block Name:</strong> {selectedLedger.block_name} in {selectedLedger.room_number}</div>
                  <div>
                    <strong>Adjusted Utilization:</strong>{' '}
                    <span className={selectedLedger.adjusted_utilization_pct >= 75 ? 'text-emerald font-bold' : 'text-crimson font-bold'}>
                      {selectedLedger.adjusted_utilization_pct}%
                    </span>{' '}
                    | <strong>SBPI Score:</strong> {selectedLedger.sbpi_score} / 100
                  </div>
                  <div>
                    <strong>Unused Abandoned Time:</strong> {(selectedLedger.unused_abandoned_minutes / 60).toFixed(1)} hrs
                    (${Number(selectedLedger.wastage_opportunity_cost || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} opportunity cost
                    {selectedLedger.avg_margin_per_or_hour
                      ? ` at $${Number(selectedLedger.avg_margin_per_or_hour).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr`
                      : ''})
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="blockutil-form-group">
                    <label>Committee Action Type <span className="text-crimson">*</span></label>
                    <select
                      value={actionFormData.action_type}
                      onChange={(e) => setActionFormData({ ...actionFormData, action_type: e.target.value })}
                      className="blockutil-form-control"
                    >
                      <option value="EXPAND_ALLOCATION">Expand Allocation (+2h / Prime Promotion)</option>
                      <option value="MAINTAIN">Maintain Current Block Schedule</option>
                      <option value="PROBATIONARY_NOTICE">Issue Formal 60-Day Utilization Notice</option>
                      <option value="RIGHTSIZE_DOWNGRADE">Rightsize: Downgrade to Alternate Weeks (EOW)</option>
                    </select>
                  </div>

                  <div className="blockutil-form-group">
                    <label>Proposed Weekly / Cycle Hours <span className="text-crimson">*</span></label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      required
                      value={actionFormData.proposed_hours}
                      onChange={(e) => setActionFormData({ ...actionFormData, proposed_hours: Number(e.target.value) })}
                      className="blockutil-form-control"
                    />
                  </div>
                </div>

                <div className="blockutil-form-group">
                  <label>Effective Implementation Date <span className="text-crimson">*</span></label>
                  <input
                    type="date"
                    required
                    value={actionFormData.effective_date}
                    onChange={(e) => setActionFormData({ ...actionFormData, effective_date: e.target.value })}
                    className="blockutil-form-control"
                  />
                </div>

                <div className="blockutil-form-group">
                  <label>Executive Rationale & Committee Notes <span className="text-crimson">*</span></label>
                  <textarea
                    rows={3}
                    required
                    value={actionFormData.executive_rationale}
                    onChange={(e) => setActionFormData({ ...actionFormData, executive_rationale: e.target.value })}
                    className="blockutil-form-control"
                  />
                </div>
              </div>

              <div className="or-blockutil-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowActionModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Authorize Rightsizing Action
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


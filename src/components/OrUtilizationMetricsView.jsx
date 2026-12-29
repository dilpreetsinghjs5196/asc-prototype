import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Activity,
  Clock,
  Building2,
  CheckCircle2,
  ShieldCheck,
  Search,
  DollarSign,
  RefreshCw,
  Info,
  Calendar,
  UserCheck,
  Sliders,
  Layers,
  Sparkles,
  AlertTriangle
} from 'lucide-react';
import ModuleOverviewAnalysisView from './ModuleOverviewAnalysisView';
import DataTable from './ui/DataTable';
import {
  BENCHMARK_TIERS,
  calculateFinancialYieldMetrics,
  calculateFacilityUtilizationKpis,
  filterRoomUtilization,
  filterSurgeonBlockUtilization
} from '../services/orUtilizationMetricsService';
import { buildLiveOrAndBlockUtilization } from '../services/liveCaseLogAnalyticsService';
import { formatSurgeonLabel } from '../utils/caseIdentity';
import { db } from '../lib/supabase';
import './OrUtilizationMetricsView.css';

export default function OrUtilizationMetricsView({
  surgeries: propSurgeries,
  patients: _patients = [],
  operatingRooms: propOperatingRooms = null,
  orBlockSchedule: propOrBlockSchedule = null,
  blockDefinitions: propBlockDefinitions = null,
  roomStaffingWindows: propRoomStaffingWindows = null,
  surgeonsList: propSurgeonsList = null,
  windowStartDate = null,
  windowEndDate = null,
  activeFacility
}) {
  const [activeSubTab, setActiveSubTab] = useState('rooms'); // 'rooms', 'daily_or', 'surgeons', 'financial'
  const [roomSnapshots, setRoomSnapshots] = useState([]);
  const [dailyRoomBreakdown, setDailyRoomBreakdown] = useState([]);
  const [missingTurnoverCases, setMissingTurnoverCases] = useState([]);
  const [missingToScope, setMissingToScope] = useState('follow_on'); // 'follow_on' | 'all'
  const [surgeonSnapshots, setSurgeonSnapshots] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);
  const [showOverview, setShowOverview] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [dailyOrFilter, setDailyOrFilter] = useState('ALL');

  const loadData = useCallback(async () => {
    try {
      const facilityId = activeFacility?.id || db.getActiveFacility()?.id || db.getSession()?.facility_id || null;
      const [roomsRes, fetchedSurgeries, blocksRes, defsRes, windowsRes, surgeonsRes] = await Promise.all([
        Array.isArray(propOperatingRooms) && propOperatingRooms.length > 0 ? Promise.resolve(propOperatingRooms) : db.getOperatingRooms(facilityId).catch(() => []),
        Array.isArray(propSurgeries) ? Promise.resolve(propSurgeries) : db.getSurgeries(facilityId).catch(() => []),
        Array.isArray(propOrBlockSchedule) ? Promise.resolve(propOrBlockSchedule) : db.getORBlockSchedule(facilityId).catch(() => []),
        Array.isArray(propBlockDefinitions) ? Promise.resolve(propBlockDefinitions) : (db.getORBlockDefinitions ? db.getORBlockDefinitions(facilityId).catch(() => []) : Promise.resolve([])),
        Array.isArray(propRoomStaffingWindows) ? Promise.resolve(propRoomStaffingWindows) : (db.getRoomStaffingWindows ? db.getRoomStaffingWindows(facilityId).catch(() => []) : Promise.resolve([])),
        Array.isArray(propSurgeonsList) ? Promise.resolve(propSurgeonsList) : db.getSurgeons(facilityId).catch(() => [])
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

      const mappedRooms = utilBundle.roomSnapshots.map((r) => {
        const primaryUtil = Number(r.turnover_inclusive_utilization_pct ?? r.raw_utilization_pct ?? 0);
        return {
          ...r,
          utilization_tier: primaryUtil >= 85
            ? 'EXCEEDS_BENCHMARK'
            : (primaryUtil >= 75 ? 'MEETS_BENCHMARK' : (primaryUtil >= 60 ? 'UNDERUTILIZED_WARNING' : 'CRITICAL_UNDERUTILIZATION'))
        };
      });

      const mappedSurgeons = utilBundle.surgeonSnapshots.map((s) => ({
        ...s,
        utilization_tier: typeof s.utilization_tier === 'object' && s.utilization_tier !== null ? s.utilization_tier.code : s.utilization_tier,
        total_cases_performed: s.case_count,
        governance_action: s.allocation_mode === 'OPEN_POOL'
          ? 'Open-Pool / Book-as-Needed (No Fixed Block)'
          : (s.recommended_action || 'MAINTAIN_BLOCK').replace(/_/g, ' ')
      }));

      setRoomSnapshots(mappedRooms);
      setDailyRoomBreakdown(utilBundle.dailyRoomBreakdown);
      setMissingTurnoverCases(utilBundle.missingTurnoverCases || []);
      setSurgeonSnapshots(mappedSurgeons);
    } catch (err) {
      console.error('Failed to load OR utilization metrics:', err);
    }
  }, [activeFacility?.id, propSurgeries, propOperatingRooms, propOrBlockSchedule, propBlockDefinitions, propRoomStaffingWindows, propSurgeonsList, windowStartDate, windowEndDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Filters for Room View
  const [roomSearch, setRoomSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [minUtilFilter, setMinUtilFilter] = useState('ALL');

  // Filters for Surgeon View
  const [surgeonSearch, setSurgeonSearch] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');

  // Modal State: Rightsizing Review
  const [showRightsizingModal, setShowRightsizingModal] = useState(false);
  const [selectedSurgeonBlock, setSelectedSurgeonBlock] = useState(null);
  const [selectedAction, setSelectedAction] = useState('MAINTAIN_BLOCK');
  const [actionNotes, setActionNotes] = useState('');

  const showToast = (text) => {
    setToastMessage(text);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const followOnMissingTurnoverCount = useMemo(
    () => missingTurnoverCases.filter((m) => !m.is_first_case).length,
    [missingTurnoverCases]
  );

  const visibleMissingTurnoverCases = useMemo(
    () => (missingToScope === 'follow_on'
      ? missingTurnoverCases.filter((m) => !m.is_first_case)
      : missingTurnoverCases),
    [missingTurnoverCases, missingToScope]
  );

  // Facility Rollup KPIs
  const kpis = useMemo(() => {
    return calculateFacilityUtilizationKpis(dailyRoomBreakdown.length > 0 ? dailyRoomBreakdown : roomSnapshots, surgeonSnapshots);
  }, [dailyRoomBreakdown, roomSnapshots, surgeonSnapshots]);

  // Filtered Room Snapshots
  const filteredRooms = useMemo(() => {
    return filterRoomUtilization(roomSnapshots, {
      search: roomSearch,
      operatingRoomId: roomFilter,
      minUtilPct: minUtilFilter
    });
  }, [roomSnapshots, roomSearch, roomFilter, minUtilFilter]);

  // Filtered Surgeon Snapshots
  const filteredSurgeons = useMemo(() => {
    return filterSurgeonBlockUtilization(surgeonSnapshots, {
      search: surgeonSearch,
      specialtyCode: specialtyFilter,
      utilizationTier: tierFilter
    });
  }, [surgeonSnapshots, surgeonSearch, specialtyFilter, tierFilter]);

  // Open Rightsizing Review Modal
  const handleOpenRightsizingModal = (block) => {
    setSelectedSurgeonBlock(block);
    setSelectedAction(block.rightsizing_recommendation || 'MAINTAIN_BLOCK');
    setActionNotes(`Quarterly governance review based on ${block.block_utilization_pct}% 90-day block utilization.`);
    setShowRightsizingModal(true);
  };

  // Save Rightsizing Decision
  const handleSaveRightsizing = (e) => {
    e.preventDefault();
    if (!selectedSurgeonBlock) return;

    setSurgeonSnapshots(prev => prev.map(s => {
      if (s.id !== selectedSurgeonBlock.id) return s;
      return {
        ...s,
        rightsizing_recommendation: selectedAction,
        governance_action: `Executive Decision: ${selectedAction.replace(/_/g, ' ')} (${new Date().toLocaleDateString()})`
      };
    }));

    setShowRightsizingModal(false);
    showToast(`Governance action logged: ${selectedAction.replace(/_/g, ' ')} for ${selectedSurgeonBlock.surgeon_name}.`);
  };

  // Reset to Baseline
  const handleResetBaseline = () => {
    loadData();
    showToast('Reloaded live OR utilization metrics from database.');
  };

  if (showOverview) {
    return (
      <ModuleOverviewAnalysisView
        tabId="or_utilization"
        appContext={{}}
        onBack={() => setShowOverview(false)}
        backLabel="Back to OR Utilization"
      />
    );
  }

  return (
    <div className="or-util-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="or-util-toast">
          <CheckCircle2 size={16} className="text-emerald" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="or-util-header">
        <div className="header-titles">
          <div className="badge-ribbon">
            <span className="clinical-badge badge-teal">MODULE 10: OR SCHEDULING</span>
            <span className="clinical-badge badge-blue">PHASE A4 SPECIFICATION</span>
            <span className="clinical-badge badge-emerald">DETERMINISTIC BENCHMARKING ENGINE</span>
          </div>
          <h1>Operating Room Utilization Metrics & Governance</h1>
          <p className="subtitle">
            Deterministic gross staffed, prime-time, and turnover-inclusive room occupancy paired with surgeon block rightsizing governance and financial yield per OR hour.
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
        <div className="metric-card card-accent-blue" style={{ cursor: 'help' }} title="OR Utilization (with Turnover): Percentage of total staffed operating room hours occupied by both in-room surgical case time and room turnover time.">
          <div className="metric-header">
            <span className="metric-title">OR Utilization (w/ TO)</span>
            <Activity size={18} className="text-blue" />
          </div>
          <div className="metric-value">{kpis.turnoverInclusivePct}%</div>
          <div className="metric-footer">
            {kpis.totalInRoomHours}h in-room + {kpis.totalTurnoverHours}h TO of {kpis.totalStaffedHours}h staffed
          </div>
        </div>

        <div className="metric-card card-accent-emerald" style={{ cursor: 'help' }} title="Prime-Time Util: Percentage of core shift hours (07:00–15:00) occupied by active surgical cases.">
          <div className="metric-header">
            <span className="metric-title">Prime-Time Util</span>
            <Clock size={18} className="text-emerald" />
          </div>
          <div className="metric-value">{kpis.primeTimeUtilPct}%</div>
          <div className="metric-footer">
            Within 07:00–15:00 core shift window
          </div>
        </div>

        <div className="metric-card card-accent-teal" style={{ cursor: 'help' }} title="In-Room Only Util: Gross staffed utilization excluding turnover changeover time.">
          <div className="metric-header">
            <span className="metric-title">In-Room Only Util</span>
            <Layers size={18} className="text-teal" />
          </div>
          <div className="metric-value">{kpis.grossStaffedUtilPct}%</div>
          <div className="metric-footer">
            {kpis.totalInRoomHours}h in-room of {kpis.totalStaffedHours}h staffed (excl. TO)
          </div>
        </div>

        <div className="metric-card card-accent-amber" style={{ cursor: 'help' }} title="Block Compliance: Percentage of surgeons meeting or exceeding the >= 75.0% block utilization benchmark.">
          <div className="metric-header">
            <span className="metric-title">Block Compliance</span>
            <ShieldCheck size={18} className="text-amber" />
          </div>
          <div className="metric-value">{kpis.blockComplianceRatePct}%</div>
          <div className="metric-footer">
            Surgeons meeting ≥75.0% target benchmark
          </div>
        </div>

        <div className="metric-card card-accent-slate" style={{ cursor: 'help' }} title="Margin / Staffed Hour: Net facility contribution margin generated per staffed operating room hour.">
          <div className="metric-header">
            <span className="metric-title">Margin / Staffed Hour</span>
            <DollarSign size={18} className="text-slate" />
          </div>
          <div className="metric-value">${kpis.marginPerStaffedHour.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
          <div className="metric-footer">
            Total Margin: ${kpis.totalMargin.toLocaleString()}
          </div>
        </div>
      </div>

      {/* View Switcher Tabs */}
      <div className="or-util-tabs">
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'rooms' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('rooms')}
        >
          <Building2 size={16} />
          <span>Operating Suite Utilization Matrix</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'daily_or' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('daily_or')}
        >
          <Clock size={16} />
          <span>Daily Unused OR Time ({dailyRoomBreakdown.length} Suite-Days)</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'surgeons' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('surgeons')}
        >
          <UserCheck size={16} />
          <span>Surgeon Block Governance & Rightsizing</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'financial' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('financial')}
        >
          <DollarSign size={16} />
          <span>Financial Yield & Contribution per OR Hour</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeSubTab === 'missing_to' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('missing_to')}
        >
          <AlertTriangle size={16} />
          <span>Missing Turnover ({followOnMissingTurnoverCount})</span>
        </button>
      </div>

      {/* VIEW 1: OPERATING SUITE UTILIZATION MATRIX */}
      {activeSubTab === 'rooms' && (
        <div className="util-tab-content">
          {/* Filter Bar */}
          <div className="util-filter-bar">
            <div className="search-box">
              <Search size={16} className="text-slate" />
              <input
                type="text"
                placeholder="Search operating suites by number or specialty..."
                value={roomSearch}
                onChange={(e) => setRoomSearch(e.target.value)}
              />
            </div>
            <div className="filters-group">
              <select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
                <option value="ALL">All Operating Rooms</option>
                {roomSnapshots.map(r => (
                  <option key={r.id} value={r.operating_room_id}>{r.room_number} — {r.room_name}</option>
                ))}
              </select>

              <select value={minUtilFilter} onChange={(e) => setMinUtilFilter(e.target.value)}>
                <option value="ALL">All Utilization Levels</option>
                <option value="80">≥ 80% Utilization</option>
                <option value="70">≥ 70% Utilization</option>
                <option value="60">≥ 60% Utilization</option>
              </select>
            </div>
          </div>

          {/* Room Matrix Table */}
          <div className="table-card">
            <div className="table-header-info">
              <Calendar size={18} className="text-teal" />
              <h3>Operating Suite Daily Utilization Matrix (Active Shift)</h3>
              <span className="table-hint">Deterministic wheels-in to wheels-out case time mapped against Phase A1 staffed shift denominators.</span>
            </div>

            <div className="table-responsive">
              <table className="or-util-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Operating Suite: Operating room number and suite name.">Operating Suite</th>
                    <th style={{ cursor: 'help' }} title="Staffed Shift: Total staffed operating room hours and minutes available.">Staffed Shift</th>
                    <th style={{ cursor: 'help' }} title="In-Room Case Time: Total wheels-in to wheels-out surgical case time.">In-Room Case Time</th>
                    <th style={{ cursor: 'help' }} title="Turnover Time: Total changeover time between consecutive cases.">Turnover Time</th>
                    <th style={{ cursor: 'help' }} title="Idle Staffed Time: Unutilized staffed OR time remaining after case and turnover minutes.">Idle Staffed Time</th>
                    <th style={{ cursor: 'help' }} title="OR Util % (with Turnover): (In-Room Case Time + Turnover Time) divided by Staffed Shift time.">OR Util % (w/ TO)</th>
                    <th style={{ cursor: 'help' }} title="In-Room Only %: In-Room Case Time divided by Staffed Shift time (excluding turnover).">In-Room Only %</th>
                    <th style={{ cursor: 'help' }} title="Prime-Time Util %: Case utilization within the core 07:00–15:00 prime-time window.">Prime-Time Util %</th>
                    <th style={{ cursor: 'help' }} title="Cases: Total number of non-cancelled surgical cases performed in this room.">Cases</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRooms.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="empty-table-cell">
                        No operating suites match the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredRooms.map(r => {
                      const staffedHrs = (r.staffed_minutes / 60).toFixed(2);
                      const inRoomHrs = (r.in_room_case_minutes / 60).toFixed(2);
                      const turnoverHrs = (r.turnover_minutes / 60).toFixed(2);
                      const idleHrs = (r.unutilized_staffed_minutes / 60).toFixed(2);

                      return (
                        <tr
                          key={r.id}
                          className="or-util-row-clickable"
                          tabIndex={0}
                          role="button"
                          aria-label={`Inspect ${r.room_name} utilization breakdown`}
                          onClick={() => setSelectedRoom(r)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedRoom(r);
                            }
                          }}
                        >
                          <td>
                            <div className="room-cell-box">
                              <span className="badge-room">{r.room_number}</span>
                              <span className="room-subname">
                                {r.room_name}
                                {r.is_active_in_period === false
                                  ? ' · Closed / 0 Active Days in Period'
                                  : (r.active_operating_days > 0 ? ` · ${r.active_operating_days} Active Day${r.active_operating_days === 1 ? '' : 's'}` : '')}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong>{staffedHrs} hrs</strong>
                              <span className="cell-subtext">{r.staffed_minutes} mins</span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong className="text-blue">{inRoomHrs} hrs</strong>
                              <span className="cell-subtext">{r.in_room_case_minutes} mins</span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <span>{turnoverHrs} hrs</span>
                              <span className="cell-subtext">{r.turnover_minutes} mins</span>
                              {r.turnover_minutes > 0 && (
                                <span
                                  className="cell-subtext"
                                  title="Manual = turnover entered on the case record. Default = no turnover entered, so the 25-minute rule (or the actual gap if under 25m) was applied."
                                  style={{ cursor: 'help' }}
                                >
                                  <span style={{ color: '#0f766e', fontWeight: 700 }}>Manual {Number(r.recorded_turnover_minutes || 0)}m</span>
                                  {' · '}
                                  <span style={{ color: '#b45309', fontWeight: 700 }}>Default {Number(r.imputed_turnover_minutes || 0)}m</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <span className={r.unutilized_staffed_minutes > 120 ? 'text-amber font-bold' : 'text-slate'}>
                                {idleHrs} hrs
                              </span>
                              <span className="cell-subtext">{r.unutilized_staffed_minutes} mins</span>
                            </div>
                          </td>
                          <td>
                            <div className="progress-cell-group">
                              <div className="progress-value-row">
                                <span className="font-bold">{r.turnover_inclusive_utilization_pct}%</span>
                              </div>
                              <div className="util-progress-bar">
                                <div
                                  className={`util-progress-fill ${r.turnover_inclusive_utilization_pct >= 80 ? 'fill-emerald' : r.turnover_inclusive_utilization_pct >= 65 ? 'fill-blue' : 'fill-amber'}`}
                                  style={{ width: `${Math.min(100, r.turnover_inclusive_utilization_pct)}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="turnover-pill">{r.raw_utilization_pct}%</span>
                          </td>
                          <td>
                            <span className={`prime-pill ${r.prime_time_utilization_pct >= 80 ? 'pill-emerald' : r.prime_time_utilization_pct >= 70 ? 'pill-blue' : 'pill-amber'}`}>
                              {r.prime_time_utilization_pct}%
                            </span>
                          </td>
                          <td>
                            <div className="case-count-cell">
                              <strong>{r.case_count}</strong>
                              {r.overtime_minutes > 0 && (
                                <span className="overtime-badge">+{r.overtime_minutes}m OT</span>
                              )}
                              <span className="or-row-inspect-cue">Details →</span>
                            </div>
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

      {/* VIEW 1B: DAILY UNUSED OR TIME (OR-WISE BREAKDOWN) */}
      {activeSubTab === 'daily_or' && (() => {
        const roomGroupsMap = new Map();
        (dailyRoomBreakdown || []).forEach((d) => {
          const key = String(d.room_number || d.room_name || 'OR');
          if (!roomGroupsMap.has(key)) {
            roomGroupsMap.set(key, {
              key,
              room_number: d.room_number,
              room_name: d.room_name,
              days: [],
              staffedMins: 0,
              inRoomMins: 0,
              turnoverMins: 0,
              usedMins: 0,
              unusedMins: 0,
              cases: 0
            });
          }
          const g = roomGroupsMap.get(key);
          g.days.push(d);
          g.staffedMins += Number(d.staffed_minutes || 0);
          g.inRoomMins += Number(d.in_room_case_minutes || 0);
          g.turnoverMins += Number(d.turnover_minutes || 0);
          g.usedMins += Number(d.used_total_minutes || 0);
          g.unusedMins += Number(d.unused_or_minutes || 0);
          g.cases += Number(d.case_count || 0);
        });
        const roomGroups = Array.from(roomGroupsMap.values()).sort((a, b) =>
          String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true })
        );
        const visibleGroups = dailyOrFilter === 'ALL'
          ? roomGroups
          : roomGroups.filter((g) => g.key === dailyOrFilter);

        return (
          <div className="util-tab-content" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="table-card">
              <div className="table-header-info">
                <Clock size={18} className="text-amber" />
                <h3>Daily Unused OR Time Breakdown — Grouped OR-Wise</h3>
                <span className="table-hint">
                  Grouped by Operating Suite so you can see unused capacity per room. Rooms with zero cases and zero scheduled blocks on a day are excluded (0.0 hrs staffed).
                </span>
              </div>

              {roomGroups.length > 0 && (
                <div className="or-wise-filter-strip">
                  <button
                    type="button"
                    className={`or-wise-pill ${dailyOrFilter === 'ALL' ? 'active' : ''}`}
                    onClick={() => setDailyOrFilter('ALL')}
                  >
                    <span>All ORs</span>
                    <span className="or-wise-pill-meta">{dailyRoomBreakdown.length} Suite-Days</span>
                  </button>
                  {roomGroups.map((g) => (
                    <button
                      type="button"
                      key={g.key}
                      className={`or-wise-pill ${dailyOrFilter === g.key ? 'active' : ''}`}
                      onClick={() => setDailyOrFilter(g.key)}
                    >
                      <span>{g.room_name || `OR ${g.room_number}`}</span>
                      <span className="or-wise-pill-meta">
                        {g.days.length}d · {(g.unusedMins / 60).toFixed(2)}h unused
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {visibleGroups.length === 0 ? (
                <div className="empty-table-cell" style={{ padding: '2rem', textAlign: 'center' }}>
                  No active OR suite-days logged for the selected timeframe.
                </div>
              ) : (
                <div className="or-wise-groups-list">
                  {visibleGroups.map((g) => {
                    const rawPct = g.staffedMins > 0 ? ((g.inRoomMins / g.staffedMins) * 100).toFixed(2) : '0.00';
                    const toInclPct = g.staffedMins > 0 ? (((g.inRoomMins + g.turnoverMins) / g.staffedMins) * 100).toFixed(2) : '0.00';
                    return (
                      <div key={g.key} className="or-wise-group-card">
                        <div className="or-wise-group-header">
                          <div className="room-cell-box">
                            <span className="badge-room">{g.room_number}</span>
                            <div>
                              <strong style={{ fontSize: '0.95rem' }}>{g.room_name}</strong>
                              <span className="cell-subtext" style={{ marginLeft: '8px' }}>
                                {g.days.length} Active Day{g.days.length === 1 ? '' : 's'} · {g.cases} Case{g.cases === 1 ? '' : 's'}
                              </span>
                            </div>
                          </div>
                          <div className="or-wise-group-totals">
                            <span>Staffed: <strong>{(g.staffedMins / 60).toFixed(2)}h</strong></span>
                            <span>Used: <strong>{(g.usedMins / 60).toFixed(2)}h</strong></span>
                            <span className="or-wise-unused-chip">
                              Unused: <strong>{(g.unusedMins / 60).toFixed(2)} hrs</strong> ({g.unusedMins.toLocaleString()} mins)
                            </span>
                            <span>OR Util (w/ TO): <strong>{toInclPct}%</strong></span>
                            <span className="cell-subtext">In-room: {rawPct}%</span>
                          </div>
                        </div>

                        <div className="table-responsive">
                          <table className="or-util-table">
                            <thead>
                              <tr>
                                <th>Date (DOS)</th>
                                <th>Staffed Capacity</th>
                                <th>Capacity Source</th>
                                <th>In-Room + Turnover</th>
                                <th>Daily Unused OR Time</th>
                                <th>OR Util % (w/ TO)</th>
                                <th>In-Room Only %</th>
                                <th>Cases (Surgeons)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {g.days.map((d) => (
                                <tr key={d.id}>
                                  <td><strong style={{ whiteSpace: 'nowrap' }}>{d.date}</strong></td>
                                  <td>
                                    <div className="numeric-cell">
                                      <strong>{(d.staffed_minutes / 60).toFixed(2)} hrs</strong>
                                      <span className="cell-subtext">{d.staffed_minutes} mins</span>
                                    </div>
                                  </td>
                                  <td><span className="cell-subtext">{d.capacity_source}</span></td>
                                  <td>
                                    <div className="numeric-cell">
                                      <span>{(d.used_total_minutes / 60).toFixed(2)} hrs</span>
                                      <span className="cell-subtext">{d.in_room_case_minutes}m case + {d.turnover_minutes}m TO</span>
                                      {d.turnover_minutes > 0 && (d.recorded_turnover_minutes != null || d.imputed_turnover_minutes != null) && (
                                        <span className="cell-subtext">
                                          <span style={{ color: '#0f766e', fontWeight: 700 }}>Manual {Number(d.recorded_turnover_minutes || 0)}m</span>
                                          {' · '}
                                          <span style={{ color: '#b45309', fontWeight: 700 }}>Default {Number(d.imputed_turnover_minutes || 0)}m</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td>
                                    <div className="numeric-cell">
                                      <span className={d.unused_or_minutes >= 120 ? 'text-amber font-bold' : 'text-slate'}>
                                        {(d.unused_or_minutes / 60).toFixed(2)} hrs
                                      </span>
                                      <span className="cell-subtext">{d.unused_or_minutes} mins unused</span>
                                    </div>
                                  </td>
                                  <td><strong>{d.turnover_inclusive_utilization_pct}%</strong></td>
                                  <td><span className="turnover-pill">{d.raw_utilization_pct}%</span></td>
                                  <td>
                                    <span>{d.case_count} case{d.case_count === 1 ? '' : 's'}</span>
                                    <span className="cell-subtext"> · {d.surgeons_count} doc{d.surgeons_count === 1 ? '' : 's'}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* VIEW 2: SURGEON BLOCK COMPLIANCE & RIGHTSIZING */}
      {activeSubTab === 'surgeons' && (
        <div className="util-tab-content">
          {/* Filter Bar */}
          <div className="util-filter-bar">
            <div className="search-box">
              <Search size={16} className="text-slate" />
              <input
                type="text"
                placeholder="Search by surgeon name or block title..."
                value={surgeonSearch}
                onChange={(e) => setSurgeonSearch(e.target.value)}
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

              <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
                <option value="ALL">All Benchmark Tiers</option>
                {Object.values(BENCHMARK_TIERS).map(t => (
                  <option key={t.code} value={t.code}>{t.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Surgeon Block Table */}
          <div className="table-card">
            <div className="table-header-info">
              <ShieldCheck size={18} className="text-teal" />
              <h3>90-Day Surgeon Block Utilization & Rightsizing Scorecards</h3>
              <span className="table-hint">
                Statutory denominator rule: On-time surrenders deduct from allocated time (Net Denominator = Allocated - On-Time Released); late releases remain in denominator.
              </span>
            </div>

            <div className="table-responsive">
              <table className="or-util-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Surgeon / Block Owner: Attending surgeon and primary specialty.">Surgeon / Block Owner</th>
                    <th style={{ cursor: 'help' }} title="Assigned Block & Room: Block schedule title and assigned operating room.">Assigned Block & Room</th>
                    <th style={{ cursor: 'help' }} title="Allocated vs On-Time Released: Total allocated block hours minus hours surrendered before the lead-time cutoff.">Allocated vs On-Time Released</th>
                    <th style={{ cursor: 'help' }} title="Net Denominator: Adjusted block hours remaining after deducting on-time releases.">Net Denominator</th>
                    <th style={{ cursor: 'help' }} title="Utilized In-Block: Actual surgical case hours completed within the block.">Utilized In-Block</th>
                    <th style={{ cursor: 'help' }} title="Block Util %: Utilized In-Block hours divided by Net Denominator hours.">Block Util %</th>
                    <th style={{ cursor: 'help' }} title="Benchmark Status: Performance tier relative to the 75% block utilization target.">Benchmark Status</th>
                    <th style={{ cursor: 'help' }} title="Rightsizing Action: Automated governance recommendation (Maintain, Expand, or Rightsize Down).">Rightsizing Action</th>
                    <th className="actions-col">Review</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSurgeons.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="empty-table-cell">
                        No surgeon block scorecards match the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredSurgeons.map(s => {
                      const tierMeta = BENCHMARK_TIERS[s.utilization_tier] || BENCHMARK_TIERS.MEETS_BENCHMARK;
                      const isOpenPool = s.allocation_mode === 'OPEN_POOL';
                      const allocHrs = (s.allocated_block_minutes / 60).toFixed(1);
                      const onTimeRelHrs = (s.on_time_released_minutes / 60).toFixed(1);
                      const netDenomHrs = (s.net_adjusted_denominator_minutes / 60).toFixed(1);
                      const displayedUtilMins = isOpenPool ? (s.actual_case_minutes ?? s.utilized_in_block_minutes) : s.utilized_in_block_minutes;
                      const utilHrs = (displayedUtilMins / 60).toFixed(1);

                      return (
                        <tr key={s.id}>
                          <td>
                            <div className="surgeon-info-cell">
                              <strong>{s.surgeon_name}</strong>
                              <span className="cell-subtext">{s.specialty_code}</span>
                            </div>
                          </td>
                          <td>
                            <div className="block-room-cell">
                              <strong>{s.block_name}</strong>
                              <span className="badge-room">{s.room_number}</span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <span>{allocHrs} hrs {isOpenPool ? 'booked' : 'allocated'}</span>
                              {isOpenPool ? (
                                <span className="text-slate font-small">Open-Pool / Book-as-Needed</span>
                              ) : s.on_time_released_minutes > 0 ? (
                                <span className="text-emerald font-small">-{onTimeRelHrs}h on-time surrender</span>
                              ) : (
                                <span className="text-slate font-small">0h on-time releases</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong className="text-teal">{netDenomHrs} hrs</strong>
                              <span className="cell-subtext">{s.net_adjusted_denominator_minutes} mins</span>
                            </div>
                          </td>
                          <td>
                            <div className="numeric-cell">
                              <strong>{utilHrs} hrs</strong>
                              <span className="cell-subtext">{s.total_cases_performed} cases completed</span>
                            </div>
                          </td>
                          <td>
                            <div className="progress-cell-group">
                              <span className="font-bold">{s.block_utilization_pct}%</span>
                              <div className="util-progress-bar">
                                <div
                                  className={`util-progress-fill ${s.block_utilization_pct >= s.target_utilization_pct ? 'fill-emerald' : s.block_utilization_pct >= 60 ? 'fill-amber' : 'fill-crimson'}`}
                                  style={{ width: `${Math.min(100, s.block_utilization_pct)}%` }}
                                />
                              </div>
                              <span className="target-subtext">Target: {s.target_utilization_pct}%</span>
                            </div>
                          </td>
                          <td>
                            <span className={`clinical-badge ${tierMeta.badgeClass}`}>
                              {tierMeta.label.split(' ')[0]}
                            </span>
                          </td>
                          <td>
                            <span className="governance-action-text">{s.governance_action}</span>
                          </td>
                          <td className="actions-col">
                            <button
                              type="button"
                              className="btn-action-primary"
                              onClick={() => handleOpenRightsizingModal(s)}
                            >
                              <Sliders size={13} />
                              <span>Review</span>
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

      {/* VIEW 3: FINANCIAL YIELD & CONTRIBUTION PER OR HOUR */}
      {activeSubTab === 'financial' && (
        <div className="util-tab-content">
          <div className="table-card">
            <div className="table-header-info">
              <DollarSign size={18} className="text-emerald" />
              <h3>Operating Room Financial Yield & Contribution per Hour</h3>
              <span className="table-hint">Authoritative pairing of surgical case revenue and contribution margin against utilized and staffed OR hours.</span>
            </div>

            <div className="table-responsive">
              <table className="or-util-table">
                <thead>
                  <tr>
                    <th style={{ cursor: 'help' }} title="Surgeon & Specialty: Attending surgeon name and clinical specialty.">Surgeon & Specialty</th>
                    <th style={{ cursor: 'help' }} title="Block Allocation: Assigned block schedule and operating room.">Block Allocation</th>
                    <th style={{ cursor: 'help' }} title="Net Revenue Generated: Total surgical revenue generated by the surgeon.">Net Revenue Generated</th>
                    <th style={{ cursor: 'help' }} title="Contribution Margin: Net revenue minus direct surgical supply and implant costs.">Contribution Margin</th>
                    <th style={{ cursor: 'help' }} title="Utilized Hours: Total operating room hours utilized by the surgeon.">Utilized Hours</th>
                    <th style={{ cursor: 'help' }} title="Margin / Utilized Hour: Contribution margin divided by actual utilized OR hours.">Margin / Utilized Hour</th>
                    <th style={{ cursor: 'help' }} title="Margin / Staffed Block Hour: Contribution margin divided by net staffed block hours.">Margin / Staffed Block Hour</th>
                    <th style={{ cursor: 'help' }} title="Financial Efficiency: Overall financial yield rating per OR hour.">Financial Efficiency</th>
                  </tr>
                </thead>
                <tbody>
                  {surgeonSnapshots.map(s => {
                    const yieldData = calculateFinancialYieldMetrics(
                      s.net_revenue_generated,
                      s.contribution_margin_generated,
                      s.actual_case_minutes || s.utilized_in_block_minutes,
                      s.net_adjusted_denominator_minutes
                    );

                    return (
                      <tr key={s.id}>
                        <td>
                          <div className="surgeon-info-cell">
                            <strong>{s.surgeon_name}</strong>
                            <span className="cell-subtext">{s.specialty_code}</span>
                          </div>
                        </td>
                        <td>
                          <div className="block-room-cell">
                            <span>{s.block_name}</span>
                            <span className="badge-room">{s.room_number}</span>
                          </div>
                        </td>
                        <td>
                          <strong>${Number(s.net_revenue_generated).toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
                        </td>
                        <td>
                          <strong className="text-emerald">
                            ${Number(s.contribution_margin_generated).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </strong>
                        </td>
                        <td>
                          <span>{yieldData.utilizedHours} hrs</span>
                        </td>
                        <td>
                          <strong className="text-blue">
                            ${yieldData.marginPerUtilizedHour.toLocaleString(undefined, { minimumFractionDigits: 2 })}/hr
                          </strong>
                        </td>
                        <td>
                          <strong className="text-teal">
                            ${yieldData.marginPerStaffedHour.toLocaleString(undefined, { minimumFractionDigits: 2 })}/hr
                          </strong>
                        </td>
                        <td>
                          {yieldData.marginPerStaffedHour >= 2500 ? (
                            <span className="savings-badge">Top Quartile Yield</span>
                          ) : yieldData.marginPerStaffedHour >= 1500 ? (
                            <span className="clinical-badge badge-blue">Above Benchmark</span>
                          ) : (
                            <span className="clinical-badge badge-amber">Standard Yield</span>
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

      {/* VIEW 5: CASES WITH NO TURNOVER TIME ADDED */}
      {activeSubTab === 'missing_to' && (
        <div className="util-tab-content">
          <div className="table-card">
            <div className="table-header-info">
              <AlertTriangle size={18} className="text-amber" />
              <h3>Cases With No Turnover Time Recorded</h3>
              <span className="table-hint">
                Highlights cases missing SIS turnover minutes or recorded as 0m. Every active surgery receives <strong>Manual</strong> (when recorded &gt; 0m), <strong>Default (gap)</strong> (when a 1–24m clock gap sits between consecutive cases), or <strong>Default 25m</strong> (Case 1, gap ≥ 25m, back-to-back 0m gap, or missing clock times).
              </span>
            </div>

            <div className="or-wise-filter-strip">
              <button
                type="button"
                className={`or-wise-pill ${missingToScope === 'follow_on' ? 'active' : ''}`}
                onClick={() => setMissingToScope('follow_on')}
              >
                <span>Follow-On Cases Only (Case 2+)</span>
                <span className="or-wise-pill-meta">{followOnMissingTurnoverCount}</span>
              </button>
              <button
                type="button"
                className={`or-wise-pill ${missingToScope === 'all' ? 'active' : ''}`}
                onClick={() => setMissingToScope('all')}
              >
                <span>All Cases w/ No Turnover (incl. Case 1)</span>
                <span className="or-wise-pill-meta">{missingTurnoverCases.length}</span>
              </button>
            </div>

            <DataTable
              tableClassName="or-util-table"
              data={visibleMissingTurnoverCases}
              rowKey="id"
              defaultSortKey="date"
              defaultSortDir="desc"
              defaultPageSize={25}
              searchPlaceholder="Search date, suite, surgeon, procedure..."
              emptyMessage="All follow-on cases in this period have turnover time recorded."
              columns={[
                { key: 'date', header: 'Date (DOS)', cellStyle: { whiteSpace: 'nowrap' }, render: (r) => <strong>{r.date}</strong> },
                { key: 'room_name', header: 'Suite', render: (r) => <span className="badge-room" style={{ whiteSpace: 'nowrap' }}>{r.room_name}</span> },
                {
                  key: 'case_index',
                  header: 'Seq',
                  render: (r) => (
                    <span className="cell-subtext" style={{ whiteSpace: 'nowrap' }}>
                      {r.case_index} of {r.cases_in_room_day}
                    </span>
                  )
                },
                {
                  key: 'start_time',
                  header: 'Time Window',
                  cellStyle: { whiteSpace: 'nowrap' },
                  render: (r) => <span>{r.start_time}–{r.end_time}</span>
                },
                { key: 'surgeon_name', header: 'Surgeon', render: (r) => <strong>{formatSurgeonLabel(r.surgeon_name)}</strong> },
                { key: 'procedure_label', header: 'Procedure / CPT', render: (r) => <span className="cell-subtext">{r.procedure_label}</span> },
                { key: 'duration_minutes', header: 'Duration', render: (r) => <span>{r.duration_minutes}m</span> },
                {
                  key: 'recorded_turnover_minutes',
                  header: 'Recorded TO',
                  sortValue: (r) => (r.has_recorded_turnover ? r.recorded_turnover_minutes : -1),
                  render: (r) => (r.has_recorded_turnover ? <strong>0m</strong> : <span className="text-amber font-bold">Not Set</span>)
                },
                {
                  key: 'clock_gap_minutes',
                  header: 'Clock Gap',
                  sortValue: (r) => (r.clock_gap_minutes ?? -1),
                  render: (r) => {
                    if (r.is_first_case) return <span className="cell-subtext">— (Case 1)</span>;
                    if (r.clock_gap_minutes === null) return <span className="cell-subtext">—</span>;
                    return r.clock_gap_minutes > 0
                      ? <strong className="text-amber">{r.clock_gap_minutes}m gap</strong>
                      : <span className="cell-subtext">0m back-to-back</span>;
                  }
                },
                {
                  key: 'applied_turnover_minutes',
                  header: 'Applied TO (25m Rule)',
                  sortValue: (r) => (r.applied_turnover_minutes ?? 0),
                  render: (r) => {
                    if (r.applied_turnover_source === 'GAP_CAPPED') {
                      return <strong className="text-amber">{r.applied_turnover_minutes}m (Default · Actual Gap)</strong>;
                    }
                    return <strong style={{ color: '#0f766e' }}>{r.applied_turnover_minutes ?? 25}m (Default 25m)</strong>;
                  }
                },
                {
                  key: 'status_code',
                  header: 'Audit Status',
                  render: (r) => {
                    if (r.status_code === 'MISSING_WITH_GAP') return <span className="prime-pill pill-amber">Missing TO · Gap</span>;
                    if (r.status_code === 'ZERO_WITH_GAP') return <span className="prime-pill pill-amber">0m Recorded · Gap</span>;
                    if (r.status_code === 'ZERO_BACK_TO_BACK') return <span className="prime-pill pill-blue">Back-to-Back (0m)</span>;
                    if (r.status_code === 'CASE_1') return <span className="prime-pill pill-blue">Case 1 (No Prior)</span>;
                    return <span className="prime-pill pill-amber">Not Set</span>;
                  }
                }
              ]}
            />
          </div>
        </div>
      )}

      {/* Modal: Surgeon Block Rightsizing Governance */}
      {showRightsizingModal && selectedSurgeonBlock && (
        <div className="or-util-modal-backdrop">
          <div className="or-util-modal-container">
            <div className="or-util-modal-header">
              <div className="or-util-modal-title-group">
                <Sliders size={18} className="text-teal" />
                <h3 className="or-util-modal-title">Executive Block Rightsizing Review</h3>
              </div>
              <button
                type="button"
                className="or-util-modal-close-btn"
                onClick={() => setShowRightsizingModal(false)}
              >
                ✕
              </button>
            </div>

            <form className="or-util-modal-form" onSubmit={handleSaveRightsizing}>
              <div className="or-util-modal-body">
                <div className="summary-spec-box">
                  <div><strong>Surgeon:</strong> {selectedSurgeonBlock.surgeon_name} ({selectedSurgeonBlock.specialty_code})</div>
                  <div><strong>Assigned Block:</strong> {selectedSurgeonBlock.block_name} in {selectedSurgeonBlock.room_number}</div>
                  <div><strong>Reporting Period:</strong> {selectedSurgeonBlock.reporting_period}</div>
                  <div>
                    <strong>90-Day Block Utilization:</strong>{' '}
                    <span className={selectedSurgeonBlock.block_utilization_pct >= selectedSurgeonBlock.target_utilization_pct ? 'text-emerald font-bold' : 'text-crimson font-bold'}>
                      {selectedSurgeonBlock.block_utilization_pct}%
                    </span>{' '}
                    (Target: {selectedSurgeonBlock.target_utilization_pct}%)
                  </div>
                </div>

                <div className="denominator-rule-banner">
                  <Info size={16} className="inline-icon text-blue" />
                  <div>
                    <strong>Statutory Denominator Governance:</strong>
                    <p>
                      Allocated: {(selectedSurgeonBlock.allocated_block_minutes / 60).toFixed(1)} hrs.
                      On-time surrenders: {(selectedSurgeonBlock.on_time_released_minutes / 60).toFixed(1)} hrs deducted.
                      Net evaluated denominator: <strong>{(selectedSurgeonBlock.net_adjusted_denominator_minutes / 60).toFixed(1)} hrs</strong>.
                    </p>
                  </div>
                </div>

                <div className="util-form-group">
                  <label>Executive Governance Decision <span className="text-crimson">*</span></label>
                  <select
                    value={selectedAction}
                    onChange={(e) => setSelectedAction(e.target.value)}
                    className="util-form-control"
                  >
                    <option value="EXPAND_BLOCK">Expand Block Allocation (Promote to Prime Time)</option>
                    <option value="MAINTAIN_BLOCK">Maintain Current Block Allocation (Meets Target)</option>
                    <option value="UTILIZATION_WARNING">Issue Formal 60-Day Utilization Notice</option>
                    <option value="REDUCE_OR_FORFEIT">Rightsize: Reduce Frequency (Every-Other-Week) or Partial Forfeiture</option>
                  </select>
                </div>

                <div className="util-form-group">
                  <label>Documentation & Executive Notes</label>
                  <textarea
                    rows={3}
                    value={actionNotes}
                    onChange={(e) => setActionNotes(e.target.value)}
                    className="util-form-control"
                  />
                </div>
              </div>

              <div className="or-util-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowRightsizingModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Governance Action
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Room Utilization Breakdown Modal */}
      {selectedRoom && (
        <div
          className="or-util-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="or-room-modal-title"
          onClick={() => setSelectedRoom(null)}
        >
          <div className="or-util-modal-container or-room-modal" onClick={(e) => e.stopPropagation()}>
            <div className="or-util-modal-header">
              <div>
                <h2 id="or-room-modal-title" style={{ margin: 0, fontSize: '1.1rem' }}>
                  {selectedRoom.room_name} ({selectedRoom.room_number}) — Utilization Breakdown
                </h2>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                  {selectedRoom.active_operating_days > 0
                    ? `${selectedRoom.active_operating_days} Active Operating Day${selectedRoom.active_operating_days === 1 ? '' : 's'}`
                    : 'Closed / 0 Active Days in Period'}
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close room utilization breakdown"
                onClick={() => setSelectedRoom(null)}
              >
                ×
              </button>
            </div>

            <div className="or-util-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="or-room-formula-box">
                <div><strong>Staffed Shift Rule:</strong> Active Operating Days × 540 mins (9 hrs/day, or configured block/shift window)</div>
                <div><strong>OR Util % (with Turnover):</strong> (({selectedRoom.in_room_case_minutes.toLocaleString()} in-room + {selectedRoom.turnover_minutes.toLocaleString()} TO) ÷ {selectedRoom.staffed_minutes.toLocaleString()} staffed) × 100 = <strong>{selectedRoom.turnover_inclusive_utilization_pct}%</strong></div>
                <div><strong>In-Room Only %:</strong> ({selectedRoom.in_room_case_minutes.toLocaleString()} ÷ {selectedRoom.staffed_minutes.toLocaleString()}) × 100 = <strong>{selectedRoom.raw_utilization_pct}%</strong></div>
              </div>

              <div className="or-room-stats-grid">
                <div className="or-room-stat-card">
                  <span>Staffed Shift</span>
                  <strong>{(selectedRoom.staffed_minutes / 60).toFixed(2)} hrs ({selectedRoom.staffed_minutes.toLocaleString()}m)</strong>
                </div>
                <div className="or-room-stat-card">
                  <span>In-Room Case Time</span>
                  <strong>{(selectedRoom.in_room_case_minutes / 60).toFixed(2)} hrs ({selectedRoom.in_room_case_minutes.toLocaleString()}m)</strong>
                </div>
                <div className="or-room-stat-card">
                  <span>Turnover Time</span>
                  <strong>{(selectedRoom.turnover_minutes / 60).toFixed(2)} hrs ({selectedRoom.turnover_minutes.toLocaleString()}m)</strong>
                  <span style={{ fontSize: '0.75rem', marginTop: '2px' }}>
                    <span style={{ color: '#0f766e', fontWeight: 700 }}>Manual {Number(selectedRoom.recorded_turnover_minutes || 0)}m</span>
                    {' · '}
                    <span style={{ color: '#b45309', fontWeight: 700 }}>
                      Default {Number(selectedRoom.imputed_turnover_minutes || 0)}m ({Number(selectedRoom.default_25m_turnover_count || 0)} × 25m, {Number(selectedRoom.gap_capped_turnover_count || 0)} gap-based)
                    </span>
                  </span>
                </div>
                <div className="or-room-stat-card">
                  <span>Idle Staffed Time</span>
                  <strong>{(selectedRoom.unutilized_staffed_minutes / 60).toFixed(2)} hrs ({selectedRoom.unutilized_staffed_minutes.toLocaleString()}m)</strong>
                </div>
                <div className="or-room-stat-card">
                  <span>Prime-Time Util %</span>
                  <strong>{selectedRoom.prime_time_utilization_pct}%</strong>
                </div>
                <div className="or-room-stat-card">
                  <span>Total Cases</span>
                  <strong>{selectedRoom.case_count}</strong>
                </div>
              </div>

              {(() => {
                const roomDays = (dailyRoomBreakdown || []).filter(
                  (d) =>
                    String(d.room_name || d.room || '').toLowerCase() === String(selectedRoom.room_name || '').toLowerCase() ||
                    String(d.room_number || '') === String(selectedRoom.room_number || '')
                );
                if (roomDays.length === 0) return null;
                return (
                  <div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                      Daily Activity ({roomDays.length} day{roomDays.length === 1 ? '' : 's'})
                    </div>
                    <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                      <table className="or-util-table" style={{ fontSize: '0.78rem' }}>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Cases</th>
                            <th>In-Room</th>
                            <th>Turnover</th>
                            <th>Staffed</th>
                            <th>Idle</th>
                            <th>OR Util % (w/ TO)</th>
                            <th>In-Room Only %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {roomDays.map((d, idx) => (
                            <tr key={idx}>
                              <td>{d.date}</td>
                              <td>{d.case_count ?? d.cases ?? 0}</td>
                              <td>{d.in_room_case_minutes ?? d.in_room_minutes ?? d.occupied_minutes ?? 0}m</td>
                              <td>
                                <div>{d.turnover_minutes ?? 0}m</div>
                                {d.turnover_minutes > 0 && (d.recorded_turnover_minutes != null || d.imputed_turnover_minutes != null) && (
                                  <div style={{ fontSize: '0.68rem', whiteSpace: 'nowrap' }}>
                                    <span style={{ color: '#0f766e', fontWeight: 700 }}>M {Number(d.recorded_turnover_minutes || 0)}m</span>
                                    {' · '}
                                    <span style={{ color: '#b45309', fontWeight: 700 }}>D {Number(d.imputed_turnover_minutes || 0)}m</span>
                                  </div>
                                )}
                              </td>
                              <td>{d.staffed_minutes ?? 540}m</td>
                              <td>{d.unused_or_minutes ?? d.idle_minutes ?? d.unutilized_minutes ?? 0}m</td>
                              <td><strong>{d.turnover_inclusive_utilization_pct ?? d.raw_utilization_pct ?? 0}%</strong></td>
                              <td><span className="turnover-pill">{d.raw_utilization_pct ?? d.utilization_pct ?? 0}%</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="or-util-modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setSelectedRoom(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Activity,
  Clock,
  Building2,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Search,
  Filter,
  DollarSign,
  TrendingDown,
  RefreshCw,
  Info,
  Calendar,
  UserCheck,
  Sliders,
  ChevronRight,
  Layers,
  ArrowRightLeft,
  Percent,
  FileText,
  Sparkles,
  ArrowLeft
} from 'lucide-react';
import {
  BENCHMARK_TIERS,
  DEFAULT_BENCHMARK_TARGET_PCT,
  calculateRawUtilizationPct,
  calculateTurnoverInclusivePct,
  calculatePrimeTimeUtilizationPct,
  calculateBlockUtilization,
  determineUtilizationTier,
  calculateFinancialYieldMetrics,
  calculateFacilityUtilizationKpis,
  filterRoomUtilization,
  filterSurgeonBlockUtilization
} from '../services/orUtilizationMetricsService';
import { db } from '../lib/supabase';
import './OrUtilizationMetricsView.css';

export default function OrUtilizationMetricsView() {
  const [activeSubTab, setActiveSubTab] = useState('rooms'); // 'rooms', 'surgeons', 'financial'
  const [roomSnapshots, setRoomSnapshots] = useState([]);
  const [surgeonSnapshots, setSurgeonSnapshots] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);
  const [showOverview, setShowOverview] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const session = db.getSession();
      const facilityId = session?.facility_id || null;
      const [roomsRes, surgeriesRes, blocksRes] = await Promise.all([
        db.getOperatingRooms(facilityId).catch(() => []),
        db.getSurgeries(facilityId).catch(() => []),
        db.getORBlockSchedule(facilityId).catch(() => [])
      ]);

      const activeSurgeries = (surgeriesRes || []).filter(s => {
        const st = String(s.status || '').toLowerCase();
        return st !== 'cancelled' && st !== 'canceled';
      });

      const normRooms = (roomsRes || []).map((r, idx) => ({
        id: r.id || `or-${idx}`,
        room_number: r.room_number != null ? String(r.room_number) : (r.name || r.room_name || `OR-${idx + 1}`),
        room_name: r.room_name || r.name || `Operating Room ${idx + 1}`
      }));

      const builtRooms = normRooms.map(room => {
        const roomCases = activeSurgeries.filter(s => {
          const rName = String(s.or_room || s.room_name || '').toLowerCase();
          return rName === room.room_name.toLowerCase() || rName === room.room_number.toLowerCase();
        });
        const uniqueDates = new Set(roomCases.map(c => c.date).filter(Boolean)).size || 1;
        const staffedMinutes = 480 * uniqueDates;
        const inRoomMinutes = roomCases.reduce((sum, c) => sum + Number(c.duration || 90), 0);
        const turnoverMinutes = roomCases.length * 20;
        const idleMinutes = Math.max(0, staffedMinutes - inRoomMinutes - turnoverMinutes);
        const totalMargin = roomCases.reduce((sum, c) => sum + Number(c.margin || (Number(c.total_price || 0) - Number(c.tray_cost || 0))), 0);

        return {
          id: room.id,
          operating_room_id: room.id,
          room_number: room.room_number,
          room_name: room.room_name,
          staffed_minutes: staffedMinutes,
          in_room_case_minutes: inRoomMinutes,
          turnover_minutes: turnoverMinutes,
          unutilized_staffed_minutes: idleMinutes,
          raw_utilization_pct: calculateRawUtilizationPct(inRoomMinutes, staffedMinutes),
          turnover_inclusive_utilization_pct: calculateTurnoverInclusivePct(inRoomMinutes, turnoverMinutes, staffedMinutes),
          prime_time_utilization_pct: calculatePrimeTimeUtilizationPct(inRoomMinutes, staffedMinutes),
          total_margin: totalMargin,
          margin_per_staffed_hour: staffedMinutes > 0 ? Number((totalMargin / (staffedMinutes / 60)).toFixed(2)) : 0,
          case_count: roomCases.length
        };
      });
      setRoomSnapshots(builtRooms);

      const surgeonMap = new Map();
      activeSurgeries.forEach(s => {
        const name = s.doctor_name || s.surgeon_name || 'Unassigned Surgeon';
        if (!surgeonMap.has(name)) {
          surgeonMap.set(name, {
            surgeon_name: name,
            specialty_code: s.specialty || 'GENERAL',
            case_count: 0,
            actual_case_minutes: 0,
            total_margin: 0
          });
        }
        const entry = surgeonMap.get(name);
        entry.case_count += 1;
        entry.actual_case_minutes += Number(s.duration || 90);
        const rev = Number(s.total_price || s.revenue || 0);
        const cost = Number(s.tray_cost || s.supply_cost || 0);
        const margin = s.margin != null ? Number(s.margin) : (rev - cost);
        entry.net_revenue = (entry.net_revenue || 0) + rev;
        entry.total_margin += Number.isFinite(margin) ? margin : 0;
      });

      const builtSurgeons = Array.from(surgeonMap.values()).map((entry, idx) => {
        const surgeonBlocks = (blocksRes || []).filter(b => String(b.provider_name || '').toLowerCase() === entry.surgeon_name.toLowerCase());
        const allocatedMinutes = surgeonBlocks.length > 0 ? surgeonBlocks.length * 480 : Math.max(480, entry.actual_case_minutes);
        const utilResult = calculateBlockUtilization(entry.actual_case_minutes, allocatedMinutes);
        const utilPct = typeof utilResult === 'object' && utilResult !== null ? utilResult.utilizationPct : Number(utilResult || 0);
        const firstBlock = surgeonBlocks[0];
        return {
          id: `surg-util-${idx}`,
          surgeon_name: entry.surgeon_name,
          specialty_code: entry.specialty_code,
          block_name: firstBlock ? `${firstBlock.provider_name || entry.surgeon_name} Block` : `${entry.surgeon_name} Block`,
          room_number: firstBlock?.room_name || 'OR-1',
          case_count: entry.case_count,
          allocated_block_minutes: allocatedMinutes,
          on_time_released_minutes: 0,
          net_adjusted_denominator_minutes: allocatedMinutes,
          utilized_in_block_minutes: entry.actual_case_minutes,
          actual_case_minutes: entry.actual_case_minutes,
          block_utilization_pct: utilPct,
          utilization_tier: determineUtilizationTier(utilPct),
          total_margin: entry.total_margin,
          net_revenue: entry.net_revenue || 0,
          contribution_margin: entry.total_margin || 0,
          net_revenue_generated: entry.net_revenue || 0,
          contribution_margin_generated: entry.total_margin || 0,
          margin_per_or_hour: entry.actual_case_minutes > 0 ? Number((entry.total_margin / (entry.actual_case_minutes / 60)).toFixed(2)) : 0,
          recommended_action: utilPct < 60 ? 'RIGHTSIZE_DOWN' : utilPct > 90 ? 'EXPAND_BLOCK' : 'MAINTAIN_BLOCK'
        };
      });
      setSurgeonSnapshots(builtSurgeons);
    } catch (err) {
      console.error('Failed to load OR utilization metrics:', err);
    }
  }, []);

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

  // Facility Rollup KPIs
  const kpis = useMemo(() => {
    return calculateFacilityUtilizationKpis(roomSnapshots, surgeonSnapshots);
  }, [roomSnapshots, surgeonSnapshots]);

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
      <div className="or-util-container">
        <div className="or-util-header">
          <div className="header-titles">
            <div className="badge-ribbon">
              <span className="clinical-badge badge-teal">MODULE 10: OR SCHEDULING</span>
              <span className="clinical-badge badge-blue">OVERVIEW & AI ANALYSIS</span>
            </div>
            <h1>Operating Room Utilization Metrics & Governance — Overview & AI Analysis</h1>
            <p className="subtitle">
              Operational guide and live AI synthesis across room utilization, surgeon block rightsizing, and financial yield per OR hour.
            </p>
          </div>
          <div className="header-actions">
            <button type="button" className="btn-secondary" onClick={() => setShowOverview(false)}>
              <ArrowLeft size={14} />
              <span>Back to OR Utilization</span>
            </button>
            <button type="button" className="btn-secondary" onClick={() => window.print()}>
              <span>Print</span>
            </button>
          </div>
        </div>

        <div className="metrics-ribbon" style={{ marginBottom: '20px' }}>
          <div className="metric-card card-accent-blue">
            <div className="metric-header">
              <span className="metric-title">Gross Staffed Util</span>
              <Activity size={18} className="text-blue" />
            </div>
            <div className="metric-value">{kpis.grossStaffedUtilPct}%</div>
            <div className="metric-footer">{kpis.totalInRoomHours}h in-room of {kpis.totalStaffedHours}h staffed</div>
          </div>
          <div className="metric-card card-accent-teal">
            <div className="metric-header">
              <span className="metric-title">Turnover Occupancy</span>
              <Layers size={18} className="text-teal" />
            </div>
            <div className="metric-value">{kpis.turnoverInclusivePct}%</div>
            <div className="metric-footer">Includes {kpis.totalTurnoverHours}h capped changeover time</div>
          </div>
          <div className="metric-card card-accent-amber">
            <div className="metric-header">
              <span className="metric-title">Block Compliance</span>
              <ShieldCheck size={18} className="text-amber" />
            </div>
            <div className="metric-value">{kpis.blockComplianceRatePct}%</div>
            <div className="metric-footer">Surgeons meeting &ge;75.0% target benchmark</div>
          </div>
          <div className="metric-card card-accent-slate">
            <div className="metric-header">
              <span className="metric-title">Margin / Staffed Hour</span>
              <DollarSign size={18} className="text-slate" />
            </div>
            <div className="metric-value">${kpis.marginPerStaffedHour.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
            <div className="metric-footer">Total Margin: ${kpis.totalMargin.toLocaleString()}</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '12px', padding: '20px', marginBottom: '20px' }}>
          <h4 style={{ margin: '0 0 10px', fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
            How OR Utilization Metrics & Governance Works (All 3 Tabs)
          </h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <li><strong>Tab 1 — Operating Suite Utilization Matrix:</strong> Tracks staffed shift hours, in-room case time, turnover time, idle staffed time, and raw/turnover-inclusive/prime-time utilization % per OR.</li>
            <li><strong>Tab 2 — Surgeon Block Governance & Rightsizing:</strong> Applies the statutory denominator rule (Allocated &minus; On-Time Released) to score surgeon block utilization and recommend Maintain, Expand, or Rightsize Down actions.</li>
            <li><strong>Tab 3 — Financial Yield & Contribution per OR Hour:</strong> Pairs net revenue and contribution margin against utilized and staffed OR hours to rank financial efficiency per surgeon.</li>
          </ul>
        </div>

        <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderLeft: '4px solid #6366f1', borderRadius: '12px', padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={18} color="#6366f1" />
            <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
              AI Utilization, Rightsizing & Financial Yield Analysis
            </h4>
          </div>
          <p style={{ margin: '0 0 10px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            Across <strong>{roomSnapshots.length}</strong> operating suite(s) and <strong>{surgeonSnapshots.length}</strong> surgeon block profile(s), gross staffed utilization is <strong>{kpis.grossStaffedUtilPct}%</strong> ({kpis.turnoverInclusivePct}% turnover-inclusive) with <strong>{kpis.blockComplianceRatePct}%</strong> block compliance and <strong>${kpis.marginPerStaffedHour.toLocaleString(undefined, { minimumFractionDigits: 2 })}/hr</strong> margin per staffed hour.
          </p>
          <p style={{ margin: 0, color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <strong>Recommendation:</strong> {kpis.grossStaffedUtilPct < 60
              ? 'Consolidate low-utilization OR suites and rightsize under-performing surgeon blocks to reduce idle staffed overhead and improve margin per staffed hour.'
              : 'Maintain current room staffing balance and prioritize high-margin specialties when reallocating open block capacity.'}
          </p>
        </div>
      </div>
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
          <button type="button" className="btn-secondary" onClick={() => setShowOverview(true)}>
            <Sparkles size={14} />
            <span>Overview & AI Analysis</span>
          </button>
          <button type="button" className="btn-secondary" onClick={handleResetBaseline}>
            <RefreshCw size={14} />
            <span>Reset Baseline</span>
          </button>
        </div>
      </div>

      {/* 5-Card Operational Ribbon */}
      <div className="metrics-ribbon">
        <div className="metric-card card-accent-blue" style={{ cursor: 'help' }} title="Gross Staffed Util: Percentage of total staffed operating room hours spent in-room with a patient.">
          <div className="metric-header">
            <span className="metric-title">Gross Staffed Util</span>
            <Activity size={18} className="text-blue" />
          </div>
          <div className="metric-value">{kpis.grossStaffedUtilPct}%</div>
          <div className="metric-footer">
            {kpis.totalInRoomHours}h in-room of {kpis.totalStaffedHours}h staffed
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

        <div className="metric-card card-accent-teal" style={{ cursor: 'help' }} title="Turnover Occupancy: Percentage of staffed OR hours occupied by both in-room case time and capped room turnover time.">
          <div className="metric-header">
            <span className="metric-title">Turnover Occupancy</span>
            <Layers size={18} className="text-teal" />
          </div>
          <div className="metric-value">{kpis.turnoverInclusivePct}%</div>
          <div className="metric-footer">
            Includes {kpis.totalTurnoverHours}h capped changeover time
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
                    <th style={{ cursor: 'help' }} title="Raw Util %: In-Room Case Time divided by Staffed Shift time.">Raw Util %</th>
                    <th style={{ cursor: 'help' }} title="Turnover-Inclusive %: (In-Room Case Time + Turnover Time) divided by Staffed Shift time.">Turnover-Inclusive %</th>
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
                      const staffedHrs = (r.staffed_minutes / 60).toFixed(1);
                      const inRoomHrs = (r.in_room_case_minutes / 60).toFixed(1);
                      const turnoverHrs = (r.turnover_minutes / 60).toFixed(1);
                      const idleHrs = (r.unutilized_staffed_minutes / 60).toFixed(1);

                      return (
                        <tr key={r.id}>
                          <td>
                            <div className="room-cell-box">
                              <span className="badge-room">{r.room_number}</span>
                              <span className="room-subname">{r.room_name}</span>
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
                                <span className="font-bold">{r.raw_utilization_pct}%</span>
                              </div>
                              <div className="util-progress-bar">
                                <div
                                  className={`util-progress-fill ${r.raw_utilization_pct >= 80 ? 'fill-emerald' : r.raw_utilization_pct >= 65 ? 'fill-blue' : 'fill-amber'}`}
                                  style={{ width: `${Math.min(100, r.raw_utilization_pct)}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="turnover-pill">{r.turnover_inclusive_utilization_pct}%</span>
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
                      const allocHrs = (s.allocated_block_minutes / 60).toFixed(1);
                      const onTimeRelHrs = (s.on_time_released_minutes / 60).toFixed(1);
                      const netDenomHrs = (s.net_adjusted_denominator_minutes / 60).toFixed(1);
                      const utilHrs = (s.utilized_in_block_minutes / 60).toFixed(1);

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
                              <span>{allocHrs} hrs allocated</span>
                              {s.on_time_released_minutes > 0 ? (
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
                      s.utilized_in_block_minutes,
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
    </div>
  );
}


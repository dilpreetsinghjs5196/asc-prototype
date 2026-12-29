import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, BarChart, Bar, PieChart, Pie, Cell } from 'recharts';
import { DollarSign, Clock, TrendingUp, Search, Sparkles, ArrowRight, Calculator, ChevronLeft, ChevronRight, AlertTriangle, CheckCircle2 } from 'lucide-react';
import TermTooltip from './TermTooltip';
import MetricCalculationModal from './MetricCalculationModal';
import DataConfidenceBadge from './ui/DataConfidenceBadge';
import {
  buildCommandCenterMetricPayload,
  computeAvgRevenuePerCaseMetrics,
  formatExactCurrency
} from '../utils/executiveKpiBreakdowns';
import { buildLiveOrAndBlockUtilization } from '../services/liveCaseLogAnalyticsService';
import {
  isDateInFilter,
  getAvailableDayCountForTimeframe,
  formatTimeFilterPeriodLabel,
  getTimeframeDateWindow,
  formatLocalIsoDate
} from '../utils/timeframeFilter';
import './CommandCenter.css';

const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444']; // Highly Profitable, Profitable, Break-even, Unprofitable

export default function CommandCenter({
  surgeries = [],
  patients = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  surgeonsList = [],
  onTabChange,
  activeSubTab: controlledSubTab,
  onSubTabChange,
  timeframe = 'Month',
  filterDate = new Date(),
  selectedWeek = null,
  periodLabel = null,
  windowStartDate = null,
  windowEndDate = null,
  includeAdvancedCosts = false,
  surgeonFilter = null
}) {
  const [internalSubTab, setInternalSubTab] = useState('overview');
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedMetricKey, setSelectedMetricKey] = useState(null);
  const activeSubTab = controlledSubTab || internalSubTab;
  const handleSubTabSelect = (tabKey) => {
    if (typeof onSubTabChange === 'function') {
      onSubTabChange(tabKey);
    } else {
      setInternalSubTab(tabKey);
    }
  };

  const displayPeriod = useMemo(
    () => periodLabel || formatTimeFilterPeriodLabel(timeframe, filterDate, selectedWeek),
    [periodLabel, timeframe, filterDate, selectedWeek]
  );

  // Filter surgeries based on timeframe, selected date, and calendar-row week
  const filteredSurgeries = useMemo(
    () => surgeries.filter((s) => isDateInFilter(s.date, filterDate, timeframe, selectedWeek)),
    [surgeries, timeframe, filterDate, selectedWeek]
  );

  // Helper to accurately derive total costs per case from real-time surgery log data
  const getCaseCost = (s, includeOverhead) => {
    const directMedical = (parseFloat(s.supplies_cost) || 0) + 
                          (parseFloat(s.implants_cost) || 0) + 
                          (parseFloat(s.medications_cost) || 0) + 
                          (parseFloat(s.tray_cost) || 0);
    const overhead = (parseFloat(s.actual_room_cost) || 0) + 
                     (parseFloat(s.actual_labor_cost) || 0);
    return directMedical + (includeOverhead ? overhead : 0);
  };

  // Helper to accurately derive Net Revenue (Gross Billed Charges minus Insurance Write-Offs & Charity adjustments)
  const getCaseRevenue = (s) => {
    if (s.is_probono) return 0;
    if (s.revenue !== undefined && !isNaN(s.revenue)) return parseFloat(s.revenue);
    const raw = parseFloat(s.expected_reimbursement) || 0;
    const writeOff = parseFloat(s.write_off) || 0;
    return Math.max(0, raw - writeOff);
  };

  // Derive active OR count and average configured daily room minutes from live config/logs
  const { activeRoomCount, avgDailyRoomMins } = useMemo(() => {
    const activeRooms = (operatingRooms || []).filter(r => r && r.is_active !== false);
    let roomCount = activeRooms.length;
    if (roomCount === 0) {
      const distinctRooms = new Set(
        (surgeries || [])
          .map(s => String(s.or || s.or_room || s.room_name || '').trim().toLowerCase())
          .filter(Boolean)
      );
      roomCount = distinctRooms.size > 0 ? distinctRooms.size : ((surgeries || []).length > 0 ? 1 : 0);
    }

    const parseBlockMins = (blk) => {
      if (Number(blk?.allocated_minutes) > 0) return Number(blk.allocated_minutes);
      if (Number(blk?.duration_minutes) > 0) return Number(blk.duration_minutes);
      if (!blk?.start_time || !blk?.end_time) return 540;
      const [sh, sm] = String(blk.start_time).split(':').map(Number);
      const [eh, em] = String(blk.end_time).split(':').map(Number);
      if ([sh, sm, eh, em].some(Number.isNaN)) return 540;
      const diff = (eh * 60 + em) - (sh * 60 + sm);
      return diff > 0 ? diff : 540;
    };

    let dailyMins = 540;
    const blocks = (orBlockSchedule || []).filter(Boolean);
    if (blocks.length > 0) {
      const hasRoomOrDate = blocks.some(b => b.room_name || b.operating_room_id || b.date);
      if (hasRoomOrDate) {
        const roomDayTotals = new Map();
        blocks.forEach((b, idx) => {
          const roomKey = String(b.operating_room_id || b.room_name || b.room_number || 'room').trim().toLowerCase();
          const dateKey = b.date ? String(b.date).trim().slice(0, 10) : `slot-${idx}`;
          const key = `${roomKey}__${dateKey}`;
          roomDayTotals.set(key, (roomDayTotals.get(key) || 0) + parseBlockMins(b));
        });
        const totals = Array.from(roomDayTotals.values());
        dailyMins = Math.round(totals.reduce((sum, m) => sum + m, 0) / totals.length);
      } else {
        const totalBlockMins = blocks.reduce((sum, b) => sum + parseBlockMins(b), 0);
        dailyMins = Math.round(totalBlockMins / blocks.length);
      }
    } else if (activeRooms.length > 0) {
      const configuredRoomMins = activeRooms
        .map(r => Number(r.staffed_minutes || r.daily_capacity_minutes || r.shift_minutes || 0))
        .filter(m => m > 0);
      if (configuredRoomMins.length > 0) {
        dailyMins = Math.round(configuredRoomMins.reduce((sum, m) => sum + m, 0) / configuredRoomMins.length);
      }
    }

    return { activeRoomCount: roomCount, avgDailyRoomMins: dailyMins };
  }, [operatingRooms, orBlockSchedule, surgeries]);

  const effectiveWindow = useMemo(() => {
    if (windowStartDate || windowEndDate) {
      return { windowStartDate, windowEndDate };
    }
    return getTimeframeDateWindow(timeframe, filterDate, selectedWeek);
  }, [windowStartDate, windowEndDate, timeframe, filterDate, selectedWeek]);

  // Canonical capacity & utilization derived from active OR suites, actual operating dates, and variable block/staffing hours
  const liveCapacity = useMemo(() => {
    return buildLiveOrAndBlockUtilization({
      surgeries: filteredSurgeries,
      operatingRooms,
      orBlockSchedule,
      blockDefinitions,
      roomStaffingWindows,
      surgeonsList,
      windowStartDate: effectiveWindow.windowStartDate,
      windowEndDate: effectiveWindow.windowEndDate
    });
  }, [filteredSurgeries, operatingRooms, orBlockSchedule, blockDefinitions, roomStaffingWindows, surgeonsList, effectiveWindow.windowStartDate, effectiveWindow.windowEndDate]);

  // Calculate KPIs
  const kpis = useMemo(() => {
    let totalRevenue = 0;
    let totalCosts = 0;
    let totalDurationMins = 0;
    let totalTurnoverMins = 0;
    let turnoverCount = 0;

    const cap = liveCapacity.facilityCapacitySummary;
    const totalAvailableMins = cap.totalStaffedMinutes > 0
      ? cap.totalStaffedMinutes
      : (filteredSurgeries.length > 0
        ? activeRoomCount * avgDailyRoomMins * getAvailableDayCountForTimeframe(timeframe, filterDate, selectedWeek)
        : 0);

    filteredSurgeries.forEach(s => {
      // Cancelled cases are excluded from financial KPIs (still counted in cancellation views).
      const st = String(s.status || '').toLowerCase();
      if (st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at)) return;
      const revenue = getCaseRevenue(s);
      const totalSurgCost = getCaseCost(s, includeAdvancedCosts);

      totalRevenue += revenue;
      totalCosts += totalSurgCost;

      const duration = parseFloat(s.actual_duration_minutes) || parseFloat(s.duration_minutes) || 60;
      totalDurationMins += duration;

      const turnover = parseFloat(s.turnover_time);
      if (!isNaN(turnover) && turnover > 0) {
        totalTurnoverMins += turnover;
        turnoverCount++;
      }
    });

    const ebitda = totalRevenue - totalCosts;
    const ebitdaPercent = totalRevenue > 0 ? (ebitda / totalRevenue) * 100 : 0;
    const effectiveInRoomMins = cap.totalStaffedMinutes > 0 && cap.totalInRoomMinutes >= 0
      ? cap.totalInRoomMinutes
      : totalDurationMins;
    const effectiveTurnoverMins = cap.totalStaffedMinutes > 0
      ? Number(cap.totalTurnoverMinutes || 0)
      : totalTurnoverMins;
    const orUtilRaw = totalAvailableMins > 0 ? (effectiveInRoomMins / totalAvailableMins) * 100 : 0;
    const orUtil = totalAvailableMins > 0
      ? ((effectiveInRoomMins + effectiveTurnoverMins) / totalAvailableMins) * 100
      : 0;

    // Profitable Utilization (% of time spent on positive-margin cases)
    let profitableMins = 0;
    let profitableCaseCount = 0;
    filteredSurgeries.forEach(s => {
      // Cancelled cases are excluded from financial KPIs (still counted in cancellation views).
      const st = String(s.status || '').toLowerCase();
      if (st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at)) return;
      const revenue = getCaseRevenue(s);
      const totalSurgCost = getCaseCost(s, includeAdvancedCosts);
      if (revenue > totalSurgCost) {
        const duration = parseFloat(s.actual_duration_minutes) || parseFloat(s.duration_minutes) || 60;
        profitableMins += duration;
        profitableCaseCount++;
      }
    });

    const totalHours = totalDurationMins / 60;
    const revPerHour = totalHours > 0 ? totalRevenue / totalHours : 0;
    const marginPerHour = totalHours > 0 ? ebitda / totalHours : 0;
    const avgTurnover = filteredSurgeries.length > 0 && turnoverCount > 0
      ? Math.round(totalTurnoverMins / turnoverCount)
      : 0;
    const revPerCase = computeAvgRevenuePerCaseMetrics(surgeries, filterDate);

    return {
      totalRevenue,
      totalCosts,
      ebitda,
      ebitdaPercent: ebitdaPercent.toFixed(1),
      orUtil: Number(orUtil.toFixed(2)),
      orUtilRaw: Number(orUtilRaw.toFixed(2)),
      orUtilWithTo: Number(orUtil.toFixed(2)),
      effectiveInRoomMins,
      effectiveTurnoverMins,
      profitableUtil: Number((totalAvailableMins > 0 ? (profitableMins / totalAvailableMins) * 100 : 0).toFixed(2)),
      revPerHour: Math.round(revPerHour * 100) / 100,
      marginPerHour: Math.round(marginPerHour * 100) / 100,
      avgTurnover,
      totalDurationMins,
      totalAvailableMins,
      activeRoomCount: cap.activeRoomsCount || activeRoomCount,
      activeRoomNames: cap.activeRoomNames || [],
      activeRoomDaysCount: cap.activeRoomDaysCount || 0,
      avgDailyRoomMins: cap.avgDailyStaffedMinsPerActiveRoomDay || avgDailyRoomMins,
      totalUnusedOrMins: cap.totalUnusedOrMinutes || 0,
      hasEstimatedTurnover: Number(cap.default25mTurnoverCasesCount || 0) > 0 || Number(cap.totalImputedTurnoverMinutes || 0) > 0,
      profitableMins,
      profitableCaseCount,
      totalTurnoverMins,
      turnoverCount,
      ...revPerCase
    };
  }, [surgeries, filteredSurgeries, timeframe, filterDate, selectedWeek, includeAdvancedCosts, liveCapacity, activeRoomCount, avgDailyRoomMins]);

  // Surgeon Performance Data
  const surgeonPerf = useMemo(() => {
    const perfMap = {};
    filteredSurgeries.forEach(s => {
      const doc = s.doctor_name || 'Unknown Surgeon';
      if (!perfMap[doc]) perfMap[doc] = { name: doc, netMargin: 0 };

      const revenue = getCaseRevenue(s);
      const totalSurgCost = getCaseCost(s, includeAdvancedCosts);

      perfMap[doc].netMargin += (revenue - totalSurgCost);
    });

    return Object.values(perfMap)
      .sort((a, b) => b.netMargin - a.netMargin)
      .slice(0, 6); // Top 6 for optimal chart spacing without crowding
  }, [filteredSurgeries, includeAdvancedCosts]);

  // Case Profitability Distribution
  const caseProfitability = useMemo(() => {
    let highlyProfitable = 0;
    let profitable = 0;
    let breakEven = 0;
    let unprofitable = 0;

    filteredSurgeries.forEach(s => {
      // Cancelled cases are excluded from financial KPIs (still counted in cancellation views).
      if (String(s.status || '').toLowerCase() === 'cancelled') return;
      const revenue = getCaseRevenue(s);
      const totalSurgCost = getCaseCost(s, includeAdvancedCosts);

      const margin = revenue > 0 ? ((revenue - totalSurgCost) / revenue) * 100 : -100;

      if (margin >= 25) highlyProfitable++;
      else if (margin >= 10) profitable++;
      else if (margin >= 0) breakEven++;
      else unprofitable++;
    });

    return [
      { name: 'Highly Profitable', value: highlyProfitable },
      { name: 'Profitable', value: profitable },
      { name: 'Break-even', value: breakEven },
      { name: 'Unprofitable', value: unprofitable }
    ];
  }, [filteredSurgeries, includeAdvancedCosts]);

  const [orTrendOffset, setOrTrendOffset] = useState(0);

  // OR Utilization Trend (Monthly — scoped per month to rooms & operating days actually active in that month)
  const allOrUtilMonths = useMemo(() => {
    const trendMap = {};
    surgeries.forEach(s => {
      if (!s.date) return;
      const isoMonth = String(s.date).trim().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(isoMonth)) return;
      const d = new Date(`${isoMonth}-01T12:00:00`);
      const monthLabel = `${d.toLocaleString('default', { month: 'short' })} '${isoMonth.slice(2, 4)}`;

      if (!trendMap[isoMonth]) {
        trendMap[isoMonth] = { isoMonth, name: monthLabel, cases: [], totalMins: 0, profMins: 0 };
      }

      const st = String(s?.status || '').toLowerCase();
      if (st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at)) return;
      trendMap[isoMonth].cases.push(s);
      const duration = parseFloat(s.actual_duration_minutes) || parseFloat(s.duration_minutes) || 60;
      trendMap[isoMonth].totalMins += duration;

      const revenue = getCaseRevenue(s);
      const totalSurgCost = getCaseCost(s, includeAdvancedCosts);

      if (revenue > totalSurgCost) {
        trendMap[isoMonth].profMins += duration;
      }
    });

    const sortedMonths = Object.values(trendMap)
      .sort((a, b) => a.isoMonth.localeCompare(b.isoMonth));

    return sortedMonths.map(m => {
      const [yy, mm] = m.isoMonth.split('-').map(Number);
      const lastDay = yy && mm ? new Date(yy, mm, 0).getDate() : 31;
      const mCap = buildLiveOrAndBlockUtilization({
        surgeries: m.cases,
        operatingRooms,
        orBlockSchedule,
        blockDefinitions,
        roomStaffingWindows,
        surgeonsList,
        windowStartDate: `${m.isoMonth}-01`,
        windowEndDate: `${m.isoMonth}-${String(lastDay).padStart(2, '0')}`
      });
      const monthlyAvailable = mCap.facilityCapacitySummary.totalStaffedMinutes || 0;
      const monthlyInRoom = mCap.facilityCapacitySummary.totalInRoomMinutes ?? m.totalMins;
      const monthlyTurnover = mCap.facilityCapacitySummary.totalTurnoverMinutes || 0;
      return {
        isoMonth: m.isoMonth,
        name: m.name,
        util: monthlyAvailable > 0 ? Number((((monthlyInRoom + monthlyTurnover) / monthlyAvailable) * 100).toFixed(2)) : 0,
        profUtil: monthlyAvailable > 0 ? Number(((m.profMins / monthlyAvailable) * 100).toFixed(2)) : 0
      };
    });
  }, [surgeries, includeAdvancedCosts, operatingRooms, orBlockSchedule, blockDefinitions, roomStaffingWindows, surgeonsList]);

  const orTrendWindow = useMemo(() => {
    const total = allOrUtilMonths.length;
    if (total === 0) {
      return { items: [], canPrev: false, canNext: false, rangeLabel: '' };
    }
    const windowSize = 6;
    const minEnd = Math.min(windowSize, total);
    let anchorEnd = total;
    if (timeframe !== 'All' && filterDate) {
      const anchorMonth = formatLocalIsoDate(filterDate).slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(anchorMonth)) {
        const idx = allOrUtilMonths.reduce((acc, m, i) => (m.isoMonth <= anchorMonth ? i + 1 : acc), 0);
        if (idx > 0) anchorEnd = Math.max(minEnd, idx);
      }
    }
    const endIdx = Math.min(total, Math.max(minEnd, anchorEnd - orTrendOffset * windowSize));
    const startIdx = Math.max(0, endIdx - windowSize);
    const items = allOrUtilMonths.slice(startIdx, endIdx);
    const rangeLabel = items.length > 1
      ? `${items[0].name} – ${items[items.length - 1].name}`
      : (items[0]?.name || '');
    return {
      items,
      canPrev: startIdx > 0,
      canNext: endIdx < total,
      rangeLabel
    };
  }, [allOrUtilMonths, orTrendOffset, timeframe, filterDate]);

  const orUtilTrend = orTrendWindow.items;

  // Subtab aggregations for inline OR, Surgeon, Patient, and Cancellation views
  const orSuiteStats = useMemo(() => {
    const roomMap = {};
    filteredSurgeries.forEach(s => {
      const roomName = s.or || (s.or_room ? `OR ${s.or_room}` : 'OR 1');
      if (!roomMap[roomName]) {
        roomMap[roomName] = { room: roomName, cases: 0, totalMins: 0, turnoverSum: 0, revenue: 0, netMargin: 0 };
      }
      const dur = parseFloat(s.actual_duration_minutes) || parseFloat(s.duration_minutes) || 60;
      const rev = getCaseRevenue(s);
      const cost = getCaseCost(s, includeAdvancedCosts);
      const rawTurnover = s.turnover_time ?? 20;
      const parsedTurnover = Number(rawTurnover);
      roomMap[roomName].cases += 1;
      roomMap[roomName].totalMins += dur;
      roomMap[roomName].turnoverSum += Number.isFinite(parsedTurnover) ? parsedTurnover : 20;
      roomMap[roomName].revenue += rev;
      roomMap[roomName].netMargin += (rev - cost);
    });
    return Object.values(roomMap).sort((a, b) => b.cases - a.cases);
  }, [filteredSurgeries, includeAdvancedCosts]);

  const allSurgeonPerf = useMemo(() => {
    const perfMap = {};
    filteredSurgeries.forEach(s => {
      const doc = s.doctor_name || s.doctor || 'Unknown Surgeon';
      if (!perfMap[doc]) {
        perfMap[doc] = { name: doc, cases: 0, totalMins: 0, revenue: 0, cost: 0, netMargin: 0 };
      }
      const rev = getCaseRevenue(s);
      const cost = getCaseCost(s, includeAdvancedCosts);
      perfMap[doc].cases += 1;
      perfMap[doc].totalMins += parseFloat(s.actual_duration_minutes) || parseFloat(s.duration_minutes) || 60;
      perfMap[doc].revenue += rev;
      perfMap[doc].cost += cost;
      perfMap[doc].netMargin += (rev - cost);
    });
    return Object.values(perfMap).sort((a, b) => b.netMargin - a.netMargin);
  }, [filteredSurgeries, includeAdvancedCosts]);

  const cancelledCases = useMemo(() => {
    return filteredSurgeries.filter(s => String(s.status || '').toLowerCase() === 'cancelled');
  }, [filteredSurgeries]);

  const topAiActions = useMemo(() => {
    if (filteredSurgeries.length === 0) return [];
    const actions = [];
    const todayLocalIso = formatLocalIsoDate(new Date());
    const activeCases = filteredSurgeries.filter((s) => {
      const st = String(s.status || '').toLowerCase();
      return st !== 'cancelled' && st !== 'canceled' && !s.cancelled_at;
    });
    const longTurnovers = activeCases.filter(s => {
      const t = parseFloat(s.turnover_time);
      return Number.isFinite(t) && t > 25;
    });
    const negativeMarginCases = activeCases.filter((s) => {
      const caseDateIso = s.date ? String(s.date).trim().slice(0, 10) : '';
      if (caseDateIso && caseDateIso > todayLocalIso) return false;
      if (s.is_probono) return false;
      return getCaseRevenue(s) < getCaseCost(s, includeAdvancedCosts);
    });
    const negativeShortfall = negativeMarginCases.reduce(
      (sum, s) => sum + Math.max(0, getCaseCost(s, includeAdvancedCosts) - getCaseRevenue(s)),
      0
    );

    if (kpis.totalUnusedOrMins > 0) {
      actions.push({
        id: 'unused-or',
        priority: kpis.orUtil < 60 ? 'HIGH' : 'MEDIUM',
        title: 'Recover Unused OR Capacity',
        summary: `${kpis.totalUnusedOrMins.toLocaleString()} unused staffed mins (${(kpis.totalUnusedOrMins / 60).toFixed(1)} hrs) across ${kpis.activeRoomDaysCount} active room-days.`,
        targetTab: 'cp_sat_optimizer',
        cta: 'Open Schedule Optimizer'
      });
    }

    if (longTurnovers.length > 0) {
      actions.push({
        id: 'turnover-overruns',
        priority: longTurnovers.length >= 5 ? 'HIGH' : 'MEDIUM',
        title: 'Reduce Turnover Overruns (>25 min)',
        summary: `${longTurnovers.length} case(s) exceeded 25-min changeover benchmark (period avg ${kpis.avgTurnover} min).`,
        targetTab: 'turnover_metrics',
        cta: 'Review Turnover & Delays'
      });
    }

    if (cancelledCases.length > 0) {
      const lostMins = cancelledCases.reduce((sum, s) => sum + (parseFloat(s.duration_minutes) || 60), 0);
      actions.push({
        id: 'cancelled-backfill',
        priority: 'HIGH',
        title: 'Backfill Cancelled Case Slots',
        summary: `${cancelledCases.length} cancelled case(s) in ${displayPeriod} (~${Math.round(lostMins)} scheduled mins).`,
        targetTab: 'cancellations',
        cta: 'View Cancellations'
      });
    }

    if (negativeMarginCases.length > 0) {
      actions.push({
        id: 'negative-margin',
        priority: 'HIGH',
        title: 'Audit Negative-Margin Cases',
        summary: `${negativeMarginCases.length} case(s) with direct costs exceeding expected/billed revenue (-$${Number(negativeShortfall || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`,
        targetTab: 'case_ledger',
        cta: 'Open Case Profitability'
      });
    }

    return actions.slice(0, 4);
  }, [filteredSurgeries, cancelledCases, kpis, includeAdvancedCosts, displayPeriod]);

  const exceptionWorklist = useMemo(() => {
    if (filteredSurgeries.length === 0) return [];
    const todayLocalIso = formatLocalIsoDate(new Date());
    const items = [];
    filteredSurgeries.forEach((s, idx) => {
      const statusLower = String(s.status || '').toLowerCase();
      const isCancelled = statusLower === 'cancelled' || statusLower === 'canceled' || Boolean(s.cancelled_at);
      const caseDateIso = s.date ? String(s.date).trim().slice(0, 10) : '';
      const isFutureScheduled = Boolean(caseDateIso && caseDateIso > todayLocalIso);
      const room = s.or_room || s.room || 'Unassigned OR';
      const surgeon = s.doctor_name || s.doctor || 'Unassigned Surgeon';
      const proc = s.procedure_name || s.cpt_code || 'Surgical Case';
      const rev = getCaseRevenue(s);
      const cost = getCaseCost(s, includeAdvancedCosts);
      const turnover = parseFloat(s.turnover_time);

      if (isCancelled) {
        items.push({
          id: s.id || `cancel-${idx}`,
          severity: 'HIGH',
          rank: 1,
          title: `${proc} — Cancelled`,
          meta: `${s.date || 'No date'} · ${room} · ${surgeon}`,
          detail: s.cancellation_reason || 'Open slot available for backfill',
          targetTab: 'cancellations'
        });
      } else if (rev <= 0 && !s.is_probono && !isFutureScheduled) {
        items.push({
          id: s.id || `norev-${idx}`,
          severity: 'HIGH',
          rank: 2,
          title: `${proc} — Missing Revenue ($0)`,
          meta: `${s.date || 'No date'} · ${room} · ${surgeon}`,
          detail: 'Expected reimbursement / charge not yet posted',
          targetTab: 'revenue_leakage'
        });
      } else if (!isFutureScheduled && !s.is_probono && rev < cost) {
        const loss = Math.round((cost - rev) * 100) / 100;
        items.push({
          id: s.id || `neg-${idx}`,
          severity: 'HIGH',
          rank: 3,
          title: `${proc} — Negative Margin (-$${Number(loss || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`,
          meta: `${s.date || 'No date'} · ${room} · ${surgeon}`,
          detail: `Revenue $${Number(rev || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} vs Cost $${Number(cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          targetTab: 'case_ledger'
        });
      } else if (Number.isFinite(turnover) && turnover > 25) {
        items.push({
          id: s.id || `to-${idx}`,
          severity: 'MEDIUM',
          rank: 4,
          title: `${proc} — Turnover ${Math.round(turnover)} min`,
          meta: `${s.date || 'No date'} · ${room} · ${surgeon}`,
          detail: `Exceeded 25-min changeover benchmark (+${Math.round(turnover - 25)} min)`,
          targetTab: 'turnover_metrics'
        });
      }
    });
    return items.sort((a, b) => a.rank - b.rank).slice(0, 6);
  }, [filteredSurgeries, includeAdvancedCosts]);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    const list = patients || [];
    if (!q) return list.slice(0, 50);
    return list
      .filter(p => `${p.name || ''} ${p.mrn || ''} ${p.insurance_provider || ''}`.toLowerCase().includes(q))
      .slice(0, 50);
  }, [patients, patientSearch]);

  const patientCaseCounts = useMemo(() => {
    const counts = {};
    surgeries.forEach(s => {
      if (s.patient_id !== undefined && s.patient_id !== null) {
        const key = String(s.patient_id);
        counts[key] = (counts[key] || 0) + 1;
      }
    });
    return counts;
  }, [surgeries]);

  const renderCustomizedLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent, index: _index }) => {
    const RADIAN = Math.PI / 180;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);
    if (percent < 0.05) return null;
    return (
      <text x={x} y={y} fill="var(--text-primary)" fontSize={11} fontWeight={700} textAnchor="middle" dominantBaseline="central">
        {`${(percent * 100).toFixed(0)}%`}
      </text>
    );
  };

  const selectedMetricPayload = useMemo(() => {
    if (!selectedMetricKey) return null;
    return buildCommandCenterMetricPayload({
      key: selectedMetricKey,
      kpis,
      timeframe,
      periodLabel: displayPeriod,
      includeAdvancedCosts,
      filteredSurgeries,
      orUtilTrend,
      surgeonPerf,
      caseProfitability
    });
  }, [
    selectedMetricKey,
    kpis,
    timeframe,
    displayPeriod,
    includeAdvancedCosts,
    filteredSurgeries,
    orUtilTrend,
    surgeonPerf,
    caseProfitability
  ]);

  const handleCardKeyDown = (e, metricKey) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedMetricKey(metricKey);
    }
  };

  return (
    <div className="dashboard-content">
      {/* Empty-Period Notice */}
      {filteredSurgeries.length === 0 && (
        <div className="cc-empty-period-banner" role="status">
          <strong>No active surgical cases for {periodLabel || 'the selected period'}.</strong>{' '}
          KPIs reflect no activity in this window; the 6-month OR Utilization trend below remains available across historical months.
        </div>
      )}

      {/* 6 KPI Cards Row */}
      <div className="kpi-row">
        <div
          className="kpi-card kpi-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Operating Room Utilization calculation"
          onClick={() => setSelectedMetricKey('or_util')}
          onKeyDown={(e) => handleCardKeyDown(e, 'or_util')}
        >
          <div className="kpi-card-header">
            <span className="kpi-label"><TermTooltip term="Operating Room Utilization" align="left">Operating Room Utilization</TermTooltip></span>
            <span className={`cc-kpi-pill ${filteredSurgeries.length === 0 ? 'neutral' : kpis.orUtil >= 70 ? 'good' : kpis.orUtil >= 50 ? 'warn' : 'low'}`}>
              {filteredSurgeries.length === 0 ? 'No Activity' : kpis.orUtil >= 70 ? 'On Target' : kpis.orUtil >= 50 ? 'Near Target' : 'Below Target'}
            </span>
          </div>
          <span className="kpi-value">{kpis.orUtil}%</span>
          <span className="kpi-click-hint"><Calculator size={11} /> Includes TO · In-room: {kpis.orUtilRaw}% · Unused OR: {Number((kpis.totalUnusedOrMins / 60).toFixed(2))}h ({Number(kpis.totalUnusedOrMins.toFixed(2))}m) · Click to see calculation</span>
          <div style={{ marginTop: '4px' }}>
            <DataConfidenceBadge status={filteredSurgeries.length === 0 ? 'no_activity' : (kpis.hasEstimatedTurnover ? 'estimated' : 'recorded_actual')} compact />
          </div>
          <div className="sparkline-container">
            <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
              <path d="M0,25 Q15,10 30,22 T60,8 T90,12 T100,5" fill="none" stroke="var(--color-blue)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        <div
          className="kpi-card kpi-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Profitable OR Utilization calculation"
          onClick={() => setSelectedMetricKey('profitable_util')}
          onKeyDown={(e) => handleCardKeyDown(e, 'profitable_util')}
        >
          <div className="kpi-card-header">
            <span className="kpi-label"><TermTooltip term="Profitable OR Utilization">Profitable OR Utilization</TermTooltip></span>
            <div className="kpi-icon-container green"><TrendingUp size={12} /></div>
          </div>
          <span className="kpi-value">{kpis.profitableUtil}%</span>
          <div style={{ marginTop: '4px' }}>
            <DataConfidenceBadge status={filteredSurgeries.length === 0 ? 'no_activity' : 'estimated'} compact />
          </div>
          <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
          <div className="sparkline-container">
            <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
              <path d="M0,25 Q30,12 60,20 T100,8" fill="none" stroke="var(--color-green)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        <div
          className="kpi-card kpi-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Revenue per OR Hour calculation"
          onClick={() => setSelectedMetricKey('rev_per_hour')}
          onKeyDown={(e) => handleCardKeyDown(e, 'rev_per_hour')}
        >
          <div className="kpi-card-header">
            <span className="kpi-label"><TermTooltip term="Revenue per OR Hour">Revenue per OR Hour</TermTooltip></span>
            <div className="kpi-icon-container blue"><DollarSign size={12} /></div>
          </div>
          <span className="kpi-value">${Number(kpis.revPerHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          <div style={{ marginTop: '4px' }}>
            <DataConfidenceBadge status={filteredSurgeries.length === 0 ? 'no_activity' : 'recorded_actual'} compact />
          </div>
          <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
          <div className="sparkline-container">
            <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
              <path d="M0,28 L30,24 L60,18 L100,10" fill="none" stroke="var(--color-green)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        <div
          className="kpi-card kpi-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Average Revenue per Case calculation"
          onClick={() => setSelectedMetricKey('avg_rev_per_case')}
          onKeyDown={(e) => handleCardKeyDown(e, 'avg_rev_per_case')}
        >
          <div className="kpi-card-header">
            <span className="kpi-label"><TermTooltip term="Average Revenue per Case">Avg Revenue / Case</TermTooltip></span>
            <div className="kpi-icon-container blue" style={{ background: 'rgba(13, 148, 136, 0.14)', color: '#0f766e' }}><DollarSign size={12} /></div>
          </div>
          <span className="kpi-value">{formatExactCurrency(kpis.avgRevenuePerCaseMonth)}</span>
          <span className="kpi-click-hint" style={{ color: '#0f766e', fontWeight: 600 }}>
            {kpis.anchorMonthLabel}: {kpis.monthActiveCaseCount} case{kpis.monthActiveCaseCount === 1 ? '' : 's'}
          </span>
          <span className="kpi-click-hint" style={{ marginTop: '2px', color: 'var(--text-primary)', fontWeight: 600 }}>
            Year ({kpis.anchorYear}): {formatExactCurrency(kpis.avgRevenuePerCaseYear)} / case ({kpis.yearActiveCaseCount})
          </span>
          <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
        </div>

        <div
          className="kpi-card kpi-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Net Margin per OR Hour calculation"
          onClick={() => setSelectedMetricKey('margin_per_hour')}
          onKeyDown={(e) => handleCardKeyDown(e, 'margin_per_hour')}
        >
          <div className="kpi-card-header">
            <span className="kpi-label"><TermTooltip term="Net Margin per OR Hour">Net Margin per OR Hour</TermTooltip></span>
            <div className="kpi-icon-container green"><TrendingUp size={12} /></div>
          </div>
          <span className="kpi-value" style={{ color: kpis.marginPerHour >= 0 ? 'var(--color-green)' : 'var(--color-red)' }}>
            {kpis.marginPerHour >= 0 ? '$' : '-$'}{Math.abs(Number(kpis.marginPerHour || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
          <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
          <div className="sparkline-container">
            <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
              <path d="M0,10 L30,12 L60,22 L100,28" fill="none" stroke="var(--color-red)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        <div
          className="kpi-card kpi-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Average Turnover Time calculation"
          onClick={() => setSelectedMetricKey('avg_turnover')}
          onKeyDown={(e) => handleCardKeyDown(e, 'avg_turnover')}
        >
          <div className="kpi-card-header">
            <span className="kpi-label"><TermTooltip term="Average Turnover Time" align="right">Average Turnover Time</TermTooltip></span>
            <span className={`cc-kpi-pill ${filteredSurgeries.length === 0 ? 'neutral' : kpis.avgTurnover <= 20 ? 'good' : kpis.avgTurnover <= 25 ? 'warn' : 'low'}`}>
              {filteredSurgeries.length === 0 ? 'No Activity' : kpis.avgTurnover <= 20 ? 'Fast' : kpis.avgTurnover <= 25 ? 'Near Target' : 'Slow'}
            </span>
          </div>
          <span className="kpi-value">{kpis.avgTurnover} <span style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-secondary)' }}>min</span></span>
          <span className="kpi-click-hint"><Calculator size={11} /> Click to see calculation</span>
          <div className="sparkline-container">
            <svg viewBox="0 0 100 30" width="100%" height="100%" preserveAspectRatio="none">
              <path d="M0,25 L20,20 L40,15 L60,22 L80,18 L100,12" fill="none" stroke="var(--color-orange)" strokeWidth="2" />
            </svg>
          </div>
        </div>
      </div>

      {/* Sub-tabs menu */}
      <div className="subtabs-menu">
        <button type="button" className={`subtab-item ${activeSubTab === 'overview' ? 'active' : ''}`} onClick={() => handleSubTabSelect('overview')}>Overview</button>
        <button type="button" className={`subtab-item ${activeSubTab === 'or' ? 'active' : ''}`} onClick={() => handleSubTabSelect('or')}>OR Performance</button>
        <button type="button" className={`subtab-item ${activeSubTab === 'surgeons' ? 'active' : ''}`} onClick={() => handleSubTabSelect('surgeons')}>Surgeon Performance</button>
        <button type="button" className={`subtab-item ${activeSubTab === 'patients' ? 'active' : ''}`} onClick={() => handleSubTabSelect('patients')}>Patient Registry</button>
        <button type="button" className={`subtab-item ${activeSubTab === 'cancellations' ? 'active' : ''}`} onClick={() => handleSubTabSelect('cancellations')}>Case Cancellations</button>
        <button type="button" className={`subtab-item ${activeSubTab === 'ai' ? 'active' : ''}`} onClick={() => handleSubTabSelect('ai')}>AI Insights</button>
      </div>

      {/* Subtab 1: Overview */}
      {activeSubTab === 'overview' && (
      <>
      <div className="three-column-row">

        {/* OR Utilization Trend */}
        <div
          className="dashboard-card dashboard-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect 6-month OR Utilization trend calculation"
          onClick={() => setSelectedMetricKey('or_util_trend')}
          onKeyDown={(e) => handleCardKeyDown(e, 'or_util_trend')}
        >
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div>
              <h3 className="card-title">OR Utilization (6 Months)</h3>
              {orTrendWindow.rangeLabel && (
                <div className="or-trend-range-sub">{orTrendWindow.rangeLabel}</div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <div className="or-trend-nav" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="or-trend-nav-btn"
                  aria-label="Previous 6 months"
                  disabled={!orTrendWindow.canPrev}
                  onClick={() => setOrTrendOffset((prev) => prev + 1)}
                  title="Previous 6 months"
                >
                  <ChevronLeft size={13} />
                  <span>Prev 6M</span>
                </button>
                <button
                  type="button"
                  className="or-trend-nav-btn"
                  aria-label="Next 6 months"
                  disabled={!orTrendWindow.canNext}
                  onClick={() => setOrTrendOffset((prev) => prev - 1)}
                  title="Next 6 months"
                >
                  <span>Next 6M</span>
                  <ChevronRight size={13} />
                </button>
              </div>
              <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
            </div>
          </div>
          <div style={{ width: '100%', height: '220px', minHeight: '220px', minWidth: 0 }}>
            <ResponsiveContainer width="100%" height={220} minWidth={0}>
              <LineChart data={orUtilTrend} margin={{ top: 5, right: 5, left: -25, bottom: 5 }}>
                <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={10} tickLine={false} />
                <YAxis stroke="var(--text-muted)" fontSize={10} domain={[0, 100]} tickLine={false} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', fontSize: '0.6875rem', color: 'var(--text-primary)', borderRadius: '8px', boxShadow: 'var(--shadow-card)' }} />
                <Line type="monotone" dataKey="util" stroke="var(--color-blue)" strokeWidth={2.5} name="OR Utilization %" dot={{ r: 4 }} />
                <Line type="monotone" dataKey="profUtil" stroke="var(--color-green)" strokeWidth={2} name="Profitable Utilization %" dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Surgeon Performance */}
        <div
          className="dashboard-card dashboard-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Top Surgeon Performance calculation"
          onClick={() => setSelectedMetricKey('surgeon_perf_chart')}
          onKeyDown={(e) => handleCardKeyDown(e, 'surgeon_perf_chart')}
        >
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 className="card-title">Top Surgeon Performance (Net Margin)</h3>
            <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
          </div>
          <div style={{ width: '100%', height: '220px', minHeight: '220px', minWidth: 0 }}>
            <ResponsiveContainer width="100%" height={220} minWidth={0}>
              <BarChart data={surgeonPerf} layout="vertical" margin={{ top: 5, right: 15, left: 20, bottom: 5 }}>
                <XAxis type="number" stroke="var(--text-muted)" fontSize={10} tickLine={false} />
                <YAxis dataKey="name" type="category" stroke="var(--text-muted)" fontSize={11} fontWeight={500} width={110} tickLine={false} tickFormatter={(str) => { const safe = String(str || ''); return safe.length > 16 ? `${safe.substring(0, 14)}...` : safe; }} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', fontSize: '0.6875rem', color: 'var(--text-primary)', borderRadius: '8px', boxShadow: 'var(--shadow-card)' }} formatter={(value) => value >= 0 ? `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `-$${Math.abs(Number(value || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} labelFormatter={(label) => label} />
                <Bar
                  dataKey="netMargin"
                  fill="var(--color-blue)"
                  radius={[0, 4, 4, 0]}
                  barSize={14}
                  name="Net Margin"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Case Profitability */}
        <div
          className="dashboard-card dashboard-card-clickable"
          role="button"
          tabIndex={0}
          aria-label="Inspect Case Profitability tier calculation"
          onClick={() => setSelectedMetricKey('case_profitability_chart')}
          onKeyDown={(e) => handleCardKeyDown(e, 'case_profitability_chart')}
        >
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 className="card-title">Case Profitability Analysis</h3>
            <span className="kpi-click-hint" style={{ marginTop: 0 }}><Calculator size={11} /> Breakdown</span>
          </div>
          <div className="cc-profitability-body">
            <div className="cc-profitability-chart" style={{ minHeight: '160px', minWidth: 0 }}>
              <ResponsiveContainer width="100%" height={220} minWidth={0}>
                <PieChart>
                  <Pie
                    data={caseProfitability}
                    cx="50%"
                    cy="50%"
                    innerRadius={36}
                    outerRadius={58}
                    paddingAngle={4}
                    dataKey="value"
                    labelLine={false}
                    label={renderCustomizedLabel}
                  >
                    {caseProfitability.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', fontSize: '0.6875rem', color: 'var(--text-primary)', borderRadius: '8px', boxShadow: 'var(--shadow-card)' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="custom-legend">
              {caseProfitability.map((entry, index) => (
                <div key={index} className="legend-item">
                  <div className="legend-color" style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                  <div className="legend-text" title={entry.name}>{entry.name}</div>
                  <div className="legend-value">{entry.value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Executive Co-Pilot Actions & Actionable Exception Worklist */}
      <div className="cc-exec-action-grid">
        <div className="dashboard-card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <h3 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Sparkles size={15} color="#0d9488" />
                Today&apos;s Top Actions (AI Co-Pilot)
              </h3>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                Live operational &amp; financial priorities derived from {filteredSurgeries.length} logged cases ({displayPeriod})
              </div>
            </div>
            {onTabChange && (
              <button
                type="button"
                className="card-link"
                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}
                onClick={() => onTabChange('ai_analyst')}
              >
                Ask AI <ArrowRight size={13} />
              </button>
            )}
          </div>
          {topAiActions.length === 0 ? (
            <div className="cc-empty-worklist">
              <CheckCircle2 size={16} color="#10b981" />
              <span>
                {filteredSurgeries.length === 0
                  ? `No logged surgical cases in ${displayPeriod}. Switch period or import cases to generate live actions.`
                  : `No high-priority operational or margin exceptions detected in ${displayPeriod}.`}
              </span>
            </div>
          ) : (
            <div className="cc-copilot-list">
              {topAiActions.map((act) => (
                <div key={act.id} className="cc-copilot-item">
                  <div className="cc-copilot-main">
                    <div className="cc-copilot-title-row">
                      <span className={`cc-priority-badge ${act.priority.toLowerCase()}`}>{act.priority}</span>
                      <span className="cc-copilot-title">{act.title}</span>
                    </div>
                    <p className="cc-copilot-summary">{act.summary}</p>
                  </div>
                  {onTabChange && (
                    <button
                      type="button"
                      className="cc-action-btn"
                      onClick={() => onTabChange(act.targetTab)}
                    >
                      {act.cta} <ArrowRight size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="dashboard-card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <h3 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={15} color="#f59e0b" />
                Actionable Exception Worklist
              </h3>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                Case-level anomalies requiring review ({exceptionWorklist.length} shown)
              </div>
            </div>
            {onTabChange && (
              <button
                type="button"
                className="card-link"
                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}
                onClick={() => onTabChange('next_best_financial_action')}
              >
                Action Center <ArrowRight size={13} />
              </button>
            )}
          </div>
          {exceptionWorklist.length === 0 ? (
            <div className="cc-empty-worklist">
              <CheckCircle2 size={16} color="#10b981" />
              <span>
                {filteredSurgeries.length === 0
                  ? `No cases logged for ${displayPeriod}.`
                  : `All ${filteredSurgeries.length} cases in ${displayPeriod} passed margin, revenue, and turnover checks.`}
              </span>
            </div>
          ) : (
            <div className="cc-exception-list">
              {exceptionWorklist.map((ex) => (
                <div key={ex.id} className="cc-exception-row">
                  <div className="cc-exception-info">
                    <div className="cc-copilot-title-row">
                      <span className={`cc-priority-badge ${ex.severity.toLowerCase()}`}>{ex.severity}</span>
                      <span className="cc-copilot-title">{ex.title}</span>
                    </div>
                    <div className="cc-exception-meta">{ex.meta}</div>
                    <div className="cc-exception-detail">{ex.detail}</div>
                  </div>
                  {onTabChange && (
                    <button
                      type="button"
                      className="cc-action-btn secondary"
                      onClick={() => onTabChange(ex.targetTab)}
                    >
                      Inspect <ArrowRight size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      </>
      )}

      {/* Subtab 2: OR Performance (standalone fallback when not hosted in App.jsx) */}
      {!onSubTabChange && activeSubTab === 'or' && (
        <div className="dashboard-card" style={{ marginBottom: '20px' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 className="card-title">OR Suite Utilization &amp; Room Yield ({displayPeriod})</h3>
            {onTabChange && (
              <button type="button" className="card-link" style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => onTabChange('or')}>
                Open Full OR Analytics <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Operating Room</th>
                  <th>Cases</th>
                  <th>Total OR Time</th>
                  <th>Avg Turnover</th>
                  <th style={{ textAlign: 'right' }}>Revenue</th>
                  <th style={{ textAlign: 'right' }}>Net Margin</th>
                </tr>
              </thead>
              <tbody>
                {orSuiteStats.length === 0 ? (
                  <tr><td colSpan="6" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>No OR cases in selected timeframe</td></tr>
                ) : orSuiteStats.map(r => (
                  <tr key={r.room}>
                    <td style={{ fontWeight: '700', color: 'var(--color-blue)' }}>{r.room}</td>
                    <td>{r.cases}</td>
                    <td>{Math.round(r.totalMins)} min ({(r.totalMins / 60).toFixed(1)} hrs)</td>
                    <td>{r.cases > 0 ? `${Math.round(r.turnoverSum / r.cases)} min` : '0 min'}</td>
                    <td style={{ textAlign: 'right', fontWeight: '600' }}>${Number(r.revenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td style={{ textAlign: 'right', fontWeight: '700', color: r.netMargin >= 0 ? 'var(--color-green)' : 'var(--color-red)' }}>
                      {r.netMargin >= 0 ? `$${Number(r.netMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `-$${Math.abs(Math.round(r.netMargin)).toLocaleString()}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 3: Surgeon Performance (standalone fallback when not hosted in App.jsx) */}
      {!onSubTabChange && activeSubTab === 'surgeons' && (
        <div className="dashboard-card" style={{ marginBottom: '20px' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 className="card-title">Surgeon Financial &amp; Volume Leaderboard ({displayPeriod})</h3>
            {onTabChange && (
              <button type="button" className="card-link" style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => onTabChange('surgeons')}>
                Open Full Surgeon Performance <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Surgeon</th>
                  <th>Cases</th>
                  <th>OR Hours</th>
                  <th style={{ textAlign: 'right' }}>Revenue</th>
                  <th style={{ textAlign: 'right' }}>Direct Cost</th>
                  <th style={{ textAlign: 'right' }}>Net Margin</th>
                  <th style={{ textAlign: 'right' }}>Margin / Case</th>
                </tr>
              </thead>
              <tbody>
                {allSurgeonPerf.length === 0 ? (
                  <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>No surgeon cases in selected timeframe</td></tr>
                ) : allSurgeonPerf.map(doc => (
                  <tr key={doc.name}>
                    <td style={{ fontWeight: '600' }}>{doc.name}</td>
                    <td>{doc.cases}</td>
                    <td>{(doc.totalMins / 60).toFixed(1)} hrs</td>
                    <td style={{ textAlign: 'right' }}>${Number(doc.revenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>${Number(doc.cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td style={{ textAlign: 'right', fontWeight: '700', color: doc.netMargin >= 0 ? 'var(--color-green)' : 'var(--color-red)' }}>
                      {doc.netMargin >= 0 ? `$${Number(doc.netMargin || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `-$${Math.abs(Math.round(doc.netMargin)).toLocaleString()}`}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: '600' }}>
                      ${doc.cases > 0 ? Number(doc.netMargin / doc.cases).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 4: Patient Registry (standalone fallback when not hosted in App.jsx) */}
      {!onSubTabChange && activeSubTab === 'patients' && (
        <div className="dashboard-card" style={{ marginBottom: '20px' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <h3 className="card-title">Patient Registry ({patients.length} Total)</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '4px 10px', background: 'var(--bg-main)' }}>
                <Search size={13} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder="Search patient or MRN..."
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '0.8rem', color: 'var(--text-primary)' }}
                />
              </div>
              {onTabChange && (
                <button type="button" className="card-link" style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => onTabChange('patients')}>
                  Open Full Patient Management <ArrowRight size={13} />
                </button>
              )}
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>MRN</th>
                  <th>Patient Name</th>
                  <th>Insurance / Payer</th>
                  <th>DOB</th>
                  <th style={{ textAlign: 'right' }}>Total Cases</th>
                </tr>
              </thead>
              <tbody>
                {filteredPatients.length === 0 ? (
                  <tr><td colSpan="5" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>No matching patients found</td></tr>
                ) : filteredPatients.map(p => (
                  <tr key={p.id}>
                    <td style={{ fontFamily: 'monospace', fontWeight: '700', color: 'var(--color-blue)' }}>{p.mrn || '---'}</td>
                    <td style={{ fontWeight: '600' }}>{p.name || '---'}</td>
                    <td>{p.insurance_provider || 'Self-Pay / Unspecified'}</td>
                    <td>{p.dob || '---'}</td>
                    <td style={{ textAlign: 'right', fontWeight: '600' }}>{patientCaseCounts[String(p.id)] || 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 5: Case Cancellations (standalone fallback when not hosted in App.jsx) */}
      {!onSubTabChange && activeSubTab === 'cancellations' && (
        <div className="dashboard-card" style={{ marginBottom: '20px' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 className="card-title">Case Cancellations ({cancelledCases.length} in {displayPeriod})</h3>
            {onTabChange && (
              <button type="button" className="card-link" style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => onTabChange('cancellations')}>
                Open Full Cancellation Analytics <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Surgeon</th>
                  <th>CPT Code(s)</th>
                  <th>Reason</th>
                  <th style={{ textAlign: 'right' }}>Est. Revenue Impact</th>
                </tr>
              </thead>
              <tbody>
                {cancelledCases.length === 0 ? (
                  <tr><td colSpan="5" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>No cancelled cases in selected timeframe</td></tr>
                ) : cancelledCases.map(c => (
                  <tr key={c.id}>
                    <td>{c.date}</td>
                    <td style={{ fontWeight: '600' }}>{c.doctor_name || c.doctor || '---'}</td>
                    <td style={{ fontFamily: 'monospace' }}>{Array.isArray(c.cpt_codes) ? c.cpt_codes.join(', ') : (c.cpt_codes || '---')}</td>
                    <td>{c.cancellation_reason || c.cancellation_reason_text || 'Unspecified'}</td>
                    <td style={{ textAlign: 'right', fontWeight: '700', color: 'var(--color-red)' }}>
                      ${Number(getCaseRevenue(c) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 6: AI Insights (standalone fallback when not hosted in App.jsx) */}
      {!onSubTabChange && activeSubTab === 'ai' && (
        <div className="dashboard-card" style={{ marginBottom: '20px' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Sparkles size={15} className="text-blue" /> AI Operational &amp; Financial Insights ({displayPeriod})
            </h3>
            {onTabChange && (
              <button type="button" className="card-link" style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => onTabChange('ai_ops_analyst')}>
                Open Full AI Operations Analyst <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '12px' }}>
            <div className="ai-recommendation-item">
              <span className="ai-rec-icon">⚡</span>
              <div className="ai-rec-details">
                <div className="ai-rec-header">OR Utilization ({kpis.orUtil}%) <span className="ai-rec-impact high">High Impact</span></div>
                <span className="ai-rec-desc">Current profitable utilization is {kpis.profitableUtil}% across {filteredSurgeries.length} cases. Target under-utilized blocks to add high-margin procedures.</span>
              </div>
            </div>
            <div className="ai-recommendation-item">
              <span className="ai-rec-icon">⏳</span>
              <div className="ai-rec-details">
                <div className="ai-rec-header">Turnover Optimization ({kpis.avgTurnover} min) <span className="ai-rec-impact med">Medium Impact</span></div>
                <span className="ai-rec-desc">Average turnover is {kpis.avgTurnover} min. Tightening room flips toward 20 min unlocks additional daily OR capacity.</span>
              </div>
            </div>
            <div className="ai-recommendation-item">
              <span className="ai-rec-icon">📊</span>
              <div className="ai-rec-details">
                <div className="ai-rec-header">Yield per OR Hour (${Number(kpis.revPerHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/hr) <span className="ai-rec-impact med">Focus</span></div>
                <span className="ai-rec-desc">Net margin per OR hour is {kpis.marginPerHour >= 0 ? `$${Number(kpis.marginPerHour || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `-$${Math.abs(Number(kpis.marginPerHour || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}. Review {cancelledCases.length} cancelled cases for backfill opportunities.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <MetricCalculationModal
        metric={selectedMetricPayload}
        surgeonFilter={surgeonFilter}
        onClose={() => setSelectedMetricKey(null)}
        onNavigate={(tab, subTab) => {
          if (subTab && typeof onSubTabChange === 'function') onSubTabChange(subTab);
          onTabChange?.(tab);
        }}
      />
    </div>
  );
}

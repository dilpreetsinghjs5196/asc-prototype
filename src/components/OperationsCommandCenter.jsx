import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import {
  Activity,
  CalendarClock,
  XCircle,
  Timer,
  CheckCircle2,
  Layers,
  TrendingUp,
  ArrowRight,
  Sparkles,
  AlertTriangle,
  BarChart3
} from 'lucide-react';
import { buildLiveOrAndBlockUtilization } from '../services/liveCaseLogAnalyticsService.js';
import { legacyCaseRevenue } from '../utils/financialMetricEngine.js';
import { buildPatientLookup, resolveCaseIdentity } from '../utils/caseIdentity.js';
import DataConfidenceBadge from './ui/DataConfidenceBadge.jsx';
import './OperationsCommandCenter.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const DONUT_COLORS = ['#0f766e', '#0284c7', '#15803d', '#d97706', '#64748b'];
const DRIVER_COLORS = ['#0d9488', '#0284c7', '#15803d', '#d97706'];

const parseMins = (t) => {
  if (!t || typeof t !== 'string') return null;
  const m = t.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
};

const fmtCurrency = (v) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(v) || 0);

const getWeekdayLabel = (dateStr) => {
  if (!dateStr) return null;
  const m = String(dateStr).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = dt.getUTCDay();
  if (day >= 1 && day <= 5) return WEEKDAYS[day - 1];
  return null;
};

const isCancelled = (s) => {
  const st = String(s?.status || '').toLowerCase();
  return st === 'cancelled' || st === 'canceled' || Boolean(s?.cancelled_at);
};

export default function OperationsCommandCenter({
  surgeries = [],
  allSurgeries = [],
  patients = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  surgeonsList = [],
  onNavigate,
  activeFacility = null
}) {
  const [trendMetric, setTrendMetric] = useState('util'); // 'util' | 'block' | 'fcots'
  const [heatmapMode, setHeatmapMode] = useState('pct'); // 'pct' | 'cases'
  const [activeKpiModal, setActiveKpiModal] = useState(null);

  const sourceSurgeries = surgeries?.length ? surgeries : allSurgeries;
  const activeCases = useMemo(() => (sourceSurgeries || []).filter((s) => !isCancelled(s)), [sourceSurgeries]);
  const cancelledCases = useMemo(() => (sourceSurgeries || []).filter(isCancelled), [sourceSurgeries]);
  const patientLookup = useMemo(() => buildPatientLookup(patients), [patients]);

  const capacityReport = useMemo(() => {
    const dates = (sourceSurgeries || [])
      .map((s) => String(s?.date || '').slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    return buildLiveOrAndBlockUtilization({
      surgeries: sourceSurgeries || [],
      operatingRooms,
      orBlockSchedule,
      blockDefinitions,
      roomStaffingWindows,
      surgeonsList,
      windowStartDate: dates[0] || undefined,
      windowEndDate: dates[dates.length - 1] || undefined
    });
  }, [sourceSurgeries, operatingRooms, orBlockSchedule, blockDefinitions, roomStaffingWindows, surgeonsList]);

  const summary = useMemo(() => {
    const cap = capacityReport?.facilityCapacitySummary || {};
    const staffedMins = Number(cap.totalStaffedMinutes || 0);
    const inRoomMins = Number(cap.totalInRoomMinutes || 0);
    const turnoverMins = Number(cap.totalTurnoverMinutes || 0);
    const unusedMins = Math.max(
      0,
      Number(cap.totalUnusedOrMinutes ?? (staffedMins - inRoomMins - turnoverMins)) || 0
    );
    const utilPct = staffedMins > 0 ? ((inRoomMins + turnoverMins) / staffedMins) * 100 : null;

    // Block utilization — read real authoritative fields from facilityCapacitySummary
    const allocatedBlockMins = Number(cap.totalBlockedMinutes || 0);
    const usedBlockMins = Number(cap.totalUsedInBlockMinutes || 0);
    const blockUtilPct = allocatedBlockMins > 0
      ? Number(cap.overallBlockUtilizationPct ?? ((usedBlockMins / allocatedBlockMins) * 100))
      : null;

    // Turnover (recorded actuals only; falls back cleanly to applied average note)
    const recordedTurnovers = activeCases
      .map((s) => parseFloat(s.turnover_time ?? s.turnoverTime))
      .filter((n) => Number.isFinite(n) && n > 0);
    const avgTurnover = recordedTurnovers.length > 0
      ? recordedTurnovers.reduce((a, b) => a + b, 0) / recordedTurnovers.length
      : null;
    const defaultTurnoverForSlot = avgTurnover !== null ? avgTurnover : Number(cap.defaultTurnoverMinutesRule || 25);

    // First-Case On-Time Starts (<= 5 min after scheduled start)
    const firstByRoomDay = new Map();
    for (const s of activeCases) {
      const day = String(s.date || '').slice(0, 10);
      const room = String(s.or_room || s.or || '').trim();
      const sched = parseMins(s.scheduled_start_time || s.start_time);
      if (!day || !room || sched === null) continue;
      const key = `${day}|${room}`;
      const existing = firstByRoomDay.get(key);
      if (!existing || sched < existing.sched) {
        firstByRoomDay.set(key, { s, sched, actual: parseMins(s.actual_start_time) });
      }
    }
    const fcotsEligible = [...firstByRoomDay.values()].filter((x) => x.actual !== null);
    const fcotsExactCopyCount = fcotsEligible.filter((x) => x.actual === x.sched).length;
    const fcotsUnverifiedCopy = fcotsEligible.length > 0 && fcotsExactCopyCount === fcotsEligible.length;
    const fcotsOnTime = fcotsEligible.filter((x) => x.actual <= x.sched + 5).length;
    const fcotsPct = fcotsEligible.length > 0 ? (fcotsOnTime / fcotsEligible.length) * 100 : null;

    const totalCount = (sourceSurgeries || []).length;
    const cancelRate = totalCount > 0 ? (cancelledCases.length / totalCount) * 100 : 0;

    // Average case duration + realistic slot time (duration + changeover)
    const validDurs = activeCases.map((s) => Number(s.actual_duration_minutes || s.duration_minutes || 0)).filter((n) => n > 0);
    const avgDurMins = validDurs.length > 0 ? validDurs.reduce((a, b) => a + b, 0) / validDurs.length : 60;
    const avgSlotMins = avgDurMins + defaultTurnoverForSlot;

    let revWithCost = 0;
    let costWithCost = 0;
    let minsWithCost = 0;
    for (const s of activeCases) {
      const rev = legacyCaseRevenue(s);
      const c =
        (parseFloat(s.supplies_cost) || 0) +
        (parseFloat(s.implants_cost) || 0) +
        (parseFloat(s.medications_cost) || 0) +
        (parseFloat(s.tray_cost) || 0) +
        (parseFloat(s.actual_labor_cost) || 0) +
        (parseFloat(s.actual_room_cost) || 0);
      const dur = Number(s.actual_duration_minutes || s.duration_minutes || 0);
      if (rev > 0 && c > 0 && dur > 0) {
        revWithCost += rev;
        costWithCost += c;
        minsWithCost += dur;
      }
    }
    const cmPerOrHour = minsWithCost > 0 ? (revWithCost - costWithCost) / (minsWithCost / 60) : null;

    const recoverableHours = unusedMins / 60;
    const extraCases = avgSlotMins > 0 ? Math.floor(unusedMins / avgSlotMins) : 0;
    const cmImpact = cmPerOrHour !== null ? Math.max(0, recoverableHours * cmPerOrHour * 0.5) : null; // 50% realistic capture factor

    // 4 Capacity Recovery Drivers (hours)
    const cancelMins = cancelledCases.reduce((sum, s) => sum + Math.max(0, Number(s.duration_minutes || avgDurMins)), 0);
    const excessTurnoverMins = recordedTurnovers.reduce((sum, t) => sum + Math.max(0, t - 25), 0);
    const lowBlockHrs = Number(cap.totalUnusedBlockHours ?? (allocatedBlockMins > usedBlockMins ? (allocatedBlockMins - usedBlockMins) / 60 : 0));
    const drivers = [
      { label: 'Unused Open Capacity', hours: Math.max(0, recoverableHours - lowBlockHrs), color: DRIVER_COLORS[0] },
      { label: 'Low-Fill Block Time', hours: lowBlockHrs, color: DRIVER_COLORS[1] },
      { label: 'Preventable Cancellations', hours: cancelMins / 60, color: DRIVER_COLORS[2] },
      { label: 'Turnover >25m Recovery', hours: excessTurnoverMins / 60, color: DRIVER_COLORS[3] }
    ];
    const driverSumHrs = drivers.reduce((a, d) => a + d.hours, 0) || 1;

    return {
      utilPct,
      blockUtilPct,
      allocatedBlockHours: allocatedBlockMins / 60,
      usedBlockHours: usedBlockMins / 60,
      unusedBlockHours: lowBlockHrs,
      inRoomHours: inRoomMins / 60,
      turnoverHours: turnoverMins / 60,
      recordedTurnoverHours: Number(cap.totalRecordedTurnoverMinutes || 0) / 60,
      imputedTurnoverHours: Number(cap.totalImputedTurnoverMinutes || 0) / 60,
      default25mCount: Number(cap.default25mTurnoverCasesCount || 0),
      activeRoomDays: Number(cap.activeRoomDaysCount || 0),
      activeRoomsCount: Number(cap.activeRoomsCount || 0),
      totalCount,
      cancelledCount: cancelledCases.length,
      activeCaseCount: activeCases.length,
      cancelRate,
      avgTurnover,
      recordedTurnoverCount: recordedTurnovers.length,
      fcotsPct,
      fcotsOnTime,
      fcotsSample: fcotsEligible.length,
      fcotsUnverifiedCopy,
      fcotsExactCopyCount,
      avgDurMins,
      defaultTurnoverForSlot,
      recoverableHours,
      extraCases,
      avgSlotMins,
      cmPerOrHour,
      cmImpact,
      drivers,
      driverSumHrs,
      staffedHours: staffedMins / 60
    };
  }, [capacityReport, activeCases, cancelledCases, sourceSurgeries]);

  // Trend chart series — 6 months ending at the latest month in the active filter
  const trendSeries = useMemo(() => {
    const selectedMonths = (sourceSurgeries || [])
      .map((s) => String(s?.date || '').slice(0, 7))
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
      .sort();
    const maxMonth = selectedMonths[selectedMonths.length - 1] || null;

    const byMonth = new Map();
    const list = allSurgeries?.length ? allSurgeries : sourceSurgeries;
    for (const s of list || []) {
      const mKey = String(s.date || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(mKey)) continue;
      if (maxMonth && mKey > maxMonth) continue;
      if (!byMonth.has(mKey)) byMonth.set(mKey, []);
      byMonth.get(mKey).push(s);
    }
    return [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([mKey, rows]) => {
        const [yy, mm] = mKey.split('-').map(Number);
        const lastDay = new Date(yy, mm, 0).getDate();
        const mCap = buildLiveOrAndBlockUtilization({
          surgeries: rows,
          operatingRooms,
          orBlockSchedule,
          blockDefinitions,
          roomStaffingWindows,
          surgeonsList,
          windowStartDate: `${mKey}-01`,
          windowEndDate: `${mKey}-${String(lastDay).padStart(2, '0')}`
        });
        const st = Number(mCap?.facilityCapacitySummary?.totalStaffedMinutes || 0);
        const inRm = Number(mCap?.facilityCapacitySummary?.totalInRoomMinutes || 0);
        const to = Number(mCap?.facilityCapacitySummary?.totalTurnoverMinutes || 0);
        const util = st > 0 ? Number((((inRm + to) / st) * 100).toFixed(2)) : 0;

        const bAlloc = Number(mCap?.facilityCapacitySummary?.totalBlockedMinutes || 0);
        const block = bAlloc > 0
          ? Number(Number(mCap?.facilityCapacitySummary?.overallBlockUtilizationPct || 0).toFixed(2))
          : null;

        const active = rows.filter((r) => !isCancelled(r));
        const firsts = new Map();
        for (const r of active) {
          const day = String(r.date || '').slice(0, 10);
          const room = String(r.or_room || r.or || '').trim();
          const sc = parseMins(r.scheduled_start_time || r.start_time);
          if (!day || !room || sc === null) continue;
          const k = `${day}|${room}`;
          if (!firsts.has(k) || sc < firsts.get(k).sc) firsts.set(k, { sc, ac: parseMins(r.actual_start_time) });
        }
        const elig = [...firsts.values()].filter((x) => x.ac !== null);
        const fcots = elig.length > 0 ? Number(((elig.filter((x) => x.ac <= x.sc + 5).length / elig.length) * 100).toFixed(2)) : null;

        const shortMonth = new Date(yy, mm - 1, 1).toLocaleString('en-US', { month: 'short' });
        return { month: `${shortMonth} '${String(yy).slice(2)}`, util, block, fcots };
      });
  }, [allSurgeries, sourceSurgeries, operatingRooms, orBlockSchedule, blockDefinitions, roomStaffingWindows, surgeonsList]);

  // Surgeon x Day-of-Week Heatmap — grounded in authoritative dailySurgeonBreakdown
  // (BLOCK_HOLDER: used ÷ net allocated block; OPEN_POOL: used ÷ 540m standard 9h OR day per distinct active date)
  const heatmapRows = useMemo(() => {
    const STANDARD_DAY_MINS = 540; // 07:00–16:00 standard 9h active OR day
    const emptyDay = () => ({ usedMins: 0, blockCapMins: 0, openPoolDates: new Set(), allDates: new Set(), cases: 0, hasBlock: false, hasOpenPool: false });
    const ensureRow = (map, rawName) => {
      const doc = String(rawName || 'Unassigned').replace(/^(?:Dr\.?\s+)+/i, '').trim() || 'Unassigned';
      if (!map.has(doc)) {
        map.set(doc, {
          name: doc,
          days: { Mon: emptyDay(), Tue: emptyDay(), Wed: emptyDay(), Thu: emptyDay(), Fri: emptyDay() },
          totalUsedMins: 0,
          totalCases: 0,
          hasBlock: false
        });
      }
      return map.get(doc);
    };

    const map = new Map();
    const dailyRows = Array.isArray(capacityReport?.dailySurgeonBreakdown)
      ? capacityReport.dailySurgeonBreakdown
      : [];

    if (dailyRows.length > 0) {
      for (const r of dailyRows) {
        const wd = getWeekdayLabel(r.date);
        if (!wd) continue;
        const row = ensureRow(map, r.surgeon_name);
        const d = row.days[wd];
        const dateKey = String(r.date || '').slice(0, 10);
        const used = Math.max(0, Number(r.utilized_minutes || 0));
        const cases = Math.max(0, Number(r.case_count || 0));
        d.usedMins += used;
        d.cases += cases;
        if (dateKey) d.allDates.add(dateKey);
        row.totalUsedMins += used;
        row.totalCases += cases;

        if (r.allocation_mode === 'BLOCK_HOLDER') {
          const netAlloc = Math.max(0, Number(r.allocated_minutes || 0) - Number(r.released_on_time_minutes || 0));
          d.blockCapMins += netAlloc;
          d.hasBlock = true;
          row.hasBlock = true;
        } else {
          if (dateKey) d.openPoolDates.add(dateKey);
          d.hasOpenPool = true;
        }
      }
    } else {
      for (const s of activeCases) {
        const wd = getWeekdayLabel(s.date);
        if (!wd) continue;
        const row = ensureRow(map, s.doctor_name || s.surgeon_name);
        const d = row.days[wd];
        const dateKey = String(s.date || '').slice(0, 10);
        const mins = Math.max(0, Number(s.actual_duration_minutes || s.duration_minutes || 0));
        d.usedMins += mins;
        d.cases += 1;
        if (dateKey) {
          d.allDates.add(dateKey);
          d.openPoolDates.add(dateKey);
        }
        d.hasOpenPool = true;
        row.totalUsedMins += mins;
        row.totalCases += 1;
      }
    }

    return [...map.values()]
      .filter((row) => row.totalCases > 0 || row.hasBlock)
      .sort((a, b) => b.totalUsedMins - a.totalUsedMins)
      .slice(0, 6)
      .map((row) => {
        const dayVals = {};
        let totalCapMins = 0;
        let totalUsedForPct = 0;
        for (const wd of WEEKDAYS) {
          const d = row.days[wd];
          const capMins = d.blockCapMins + d.openPoolDates.size * STANDARD_DAY_MINS;
          if (capMins <= 0 || (d.cases === 0 && !d.hasBlock)) {
            dayVals[wd] = { pct: null, exactPct: null, cases: d.cases, tooltip: `${wd}: No activity` };
          } else {
            const rawPct = (d.usedMins / capMins) * 100;
            const cappedPct = Math.min(100, rawPct);
            const modeLabel = d.hasBlock && d.hasOpenPool
              ? 'Block + Open Pool'
              : (d.hasBlock ? 'Block Allocation' : 'Open Pool (9h/day)');
            const daysCount = d.allDates.size;
            dayVals[wd] = {
              pct: Math.round(cappedPct),
              exactPct: Number(rawPct.toFixed(2)),
              cases: d.cases,
              usedMins: Math.round(d.usedMins),
              capMins: Math.round(capMins),
              blockCapMins: Math.round(d.blockCapMins),
              openPoolCapMins: d.openPoolDates.size * STANDARD_DAY_MINS,
              daysCount,
              modeLabel,
              tooltip: `Dr. ${row.name} · ${wd}: ${Math.round(d.usedMins)}m used ÷ ${Math.round(capMins)}m cap across ${daysCount} active day(s) [${modeLabel}] = ${rawPct.toFixed(2)}% (click to inspect)`
            };
            totalCapMins += capMins;
            totalUsedForPct += d.usedMins;
          }
        }
        const totalExactPct = totalCapMins > 0 ? (totalUsedForPct / totalCapMins) * 100 : null;
        return {
          name: row.name,
          dayVals,
          totalPct: totalExactPct !== null ? Math.round(Math.min(100, totalExactPct)) : null,
          totalExactPct: totalExactPct !== null ? Number(totalExactPct.toFixed(2)) : null,
          totalUsedMins: Math.round(totalUsedForPct),
          totalCapMins: Math.round(totalCapMins),
          hasBlock: row.hasBlock,
          totalTooltip: totalExactPct !== null
            ? `Dr. ${row.name} · Weighted Total: ${Math.round(totalUsedForPct)}m used ÷ ${Math.round(totalCapMins)}m cap = ${totalExactPct.toFixed(2)}% (click to inspect)`
            : `Dr. ${row.name} · No capacity denominator`,
          totalCases: row.totalCases
        };
      });
  }, [capacityReport, activeCases]);

  const openHeatmapModal = (row, wd = null) => {
    if (wd) {
      const cell = row.dayVals[wd];
      if (!cell || cell.pct === null) return;
      const pctVal = cell.exactPct.toFixed(2);
      setActiveKpiModal({
        label: `Dr. ${row.name} — ${wd} Utilization`,
        badge: cell.modeLabel.includes('Block') ? 'recorded_actual' : 'estimated',
        value: `${pctVal}%`,
        sub: `${cell.cases} case(s) across ${cell.daysCount} active day(s)`,
        benchmark: cell.modeLabel.includes('Block')
          ? 'Target: ≥ 75.00% of net allocated block time'
          : 'Open-pool surgeon: measured against 9h (540m) standard OR day per active date',
        meaning: cell.modeLabel.includes('Block')
          ? `Share of Dr. ${row.name}'s net allocated ${wd} block hours actually utilized in the selected period.`
          : `Dr. ${row.name} has no assigned ${wd} block, so utilization is measured against a standard 9-hour (07:00–16:00) OR day for each active ${wd} operated.`,
        formula: `${cell.usedMins}m used ÷ ${cell.capMins}m capacity (${cell.modeLabel}) = ${pctVal}%`,
        rows: [
          ['Weekday', wd],
          ['Allocation Mode', cell.modeLabel],
          ['Active Dates Counted', `${cell.daysCount}`],
          ['Cases Performed', `${cell.cases}`],
          ['Operating Time Used', `${cell.usedMins} min (${(cell.usedMins / 60).toFixed(2)} hrs)`],
          ['Net Block Capacity', `${cell.blockCapMins} min (${(cell.blockCapMins / 60).toFixed(2)} hrs)`],
          ['Open-Pool Basis (540m/day)', `${cell.openPoolCapMins} min (${(cell.openPoolCapMins / 60).toFixed(2)} hrs)`],
          ['Total Denominator', `${cell.capMins} min (${(cell.capMins / 60).toFixed(2)} hrs)`]
        ],
        action: cell.exactPct < 70
          ? `Consider releasing unused ${wd} block time early or adding standby cases to lift Dr. ${row.name}'s ${wd} fill above 75%.`
          : cell.exactPct >= 90
            ? `Strong ${wd} demand — protect this slot and check whether Dr. ${row.name} needs additional block capacity.`
            : `Healthy ${wd} utilization — monitor turnover and pre-op readiness to push closer to 80%+.`,
        targetTab: 'block_utilization',
        targetLabel: 'Open Block Utilization'
      });
      return;
    }

    if (row.totalExactPct === null) return;
    const weekdayRows = WEEKDAYS
      .filter((d) => row.dayVals[d]?.pct !== null)
      .map((d) => {
        const c = row.dayVals[d];
        return [d, `${c.usedMins}m / ${c.capMins}m (${c.cases} cases) · ${c.exactPct.toFixed(2)}%`];
      });
    setActiveKpiModal({
      label: `Dr. ${row.name} — Total Schedule Utilization`,
      badge: row.hasBlock ? 'recorded_actual' : 'estimated',
      value: `${row.totalExactPct.toFixed(2)}%`,
      sub: `${row.totalCases} total case(s) · weighted across active weekdays`,
      benchmark: 'Weighted Total = Total Used Mins ÷ Total Capacity Mins (never unweighted weekday average)',
      meaning: `Combined weekday utilization for Dr. ${row.name} across all active dates in the selected period.`,
      formula: `${row.totalUsedMins}m total used ÷ ${row.totalCapMins}m total capacity = ${row.totalExactPct.toFixed(2)}%`,
      rows: [
        ...weekdayRows,
        ['Weighted Total', `${row.totalUsedMins}m / ${row.totalCapMins}m (${row.totalExactPct.toFixed(2)}%)`]
      ],
      action: row.totalExactPct < 70
        ? `Review Dr. ${row.name}'s allocated days in Block Utilization to release or consolidate low-fill slots.`
        : `Utilization is solid — focus on maintaining on-time starts and minimizing changeover delays.`,
      targetTab: 'block_utilization',
      targetLabel: 'Open Block Utilization'
    });
  };

  // Cancellation Causes Donut
  const cancelBreakdown = useMemo(() => {
    if (cancelledCases.length === 0) return [];
    const groups = new Map();
    for (const s of cancelledCases) {
      const reason = String(s.cancellation_reason || s.cancel_reason || 'Unspecified').trim() || 'Unspecified';
      groups.set(reason, (groups.get(reason) || 0) + 1);
    }
    return [...groups.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count], idx) => ({
        name,
        count,
        pct: Number(((count / cancelledCases.length) * 100).toFixed(1)),
        color: DONUT_COLORS[idx % DONUT_COLORS.length]
      }));
  }, [cancelledCases]);

  // Turnaround Histogram Buckets
  const turnoverBuckets = useMemo(() => {
    const defs = [
      { label: '≤10', min: 0, max: 10, count: 0 },
      { label: '11–15', min: 11, max: 15, count: 0 },
      { label: '16–20', min: 16, max: 20, count: 0 },
      { label: '21–25', min: 21, max: 25, count: 0 },
      { label: '26–30', min: 26, max: 30, count: 0 },
      { label: '>30', min: 31, max: Infinity, count: 0 }
    ];
    let total = 0;
    for (const s of activeCases) {
      const t = parseFloat(s.turnover_time ?? s.turnoverTime);
      if (!Number.isFinite(t) || t <= 0) continue;
      total += 1;
      const b = defs.find((d) => t >= d.min && t <= d.max);
      if (b) b.count += 1;
    }
    return defs.map((d) => ({
      label: d.label,
      count: d.count,
      pct: total > 0 ? Number(((d.count / total) * 100).toFixed(1)) : 0
    }));
  }, [activeCases]);

  // Low-fill OR days / open capacity opportunities
  const blockOpportunities = useMemo(() => {
    const bySurg = new Map();
    for (const s of activeCases) {
      const wd = getWeekdayLabel(s.date);
      if (!wd) continue;
      const doc = String(s.doctor_name || s.surgeon_name || 'Unassigned').replace(/^Dr\.\s*/i, '').trim();
      const key = `${doc}|${wd}`;
      if (!bySurg.has(key)) bySurg.set(key, { doc, wd, date: String(s.date || '').slice(0, 10), mins: 0, cases: 0 });
      const row = bySurg.get(key);
      row.mins += Math.max(0, Number(s.duration_minutes || 0));
      row.cases += 1;
    }
    return [...bySurg.values()]
      .filter((r) => r.mins < 360)
      .sort((a, b) => a.mins - b.mins)
      .slice(0, 4)
      .map((r) => ({
        ...r,
        openHrs: Number(((480 - r.mins) / 60).toFixed(1)),
        rec: r.mins <= 120 ? 'Release & reallocate' : 'Fill open slot'
      }));
  }, [activeCases]);

  // Upcoming Cases Readiness Snapshot
  const upcomingCases = useMemo(() => {
    const today = new Date().toLocaleDateString('en-CA');
    const future = activeCases.filter((s) => String(s.date || '').slice(0, 10) >= today);
    const pool = future.length > 0 ? future : activeCases;
    return pool
      .slice(0, 5)
      .map((s) => {
        const cpts = Array.isArray(s.cpt_codes)
          ? s.cpt_codes.join(', ')
          : String(s.cpt_codes || '').replace(/[[\]"']/g, '').trim();
        const ready = Boolean(s.hp_cleared) && Boolean(s.labs_cleared);
        const identity = resolveCaseIdentity(s, patientLookup);
        return {
          id: s.id,
          mrn: identity.mrn,
          patientName: identity.patientName,
          surgeonName: identity.surgeonName,
          displayTitle: identity.displayTitle,
          displaySub: identity.displaySub,
          cpts,
          dur: Number(s.duration_minutes || 0),
          ready,
          rev: legacyCaseRevenue(s)
        };
      });
  }, [activeCases, patientLookup]);

  const activeTrendVal =
    trendMetric === 'util'
      ? (summary.utilPct !== null ? `${summary.utilPct.toFixed(2)}%` : 'N/A')
      : trendMetric === 'block'
        ? (summary.blockUtilPct !== null ? `${summary.blockUtilPct.toFixed(2)}%` : 'N/A')
        : (summary.fcotsPct !== null ? `${summary.fcotsPct.toFixed(2)}%` : 'N/A');

  const hmClass = (pct) => {
    if (pct === null) return 'occ-hm-none';
    if (pct >= 90) return 'occ-hm-high';
    if (pct >= 80) return 'occ-hm-good';
    if (pct >= 70) return 'occ-hm-mid';
    return 'occ-hm-low';
  };

  const kpiCards = [
    {
      id: 'or_util',
      label: 'OR Utilization',
      icon: Activity,
      tone: 'teal',
      badge: summary.utilPct === null
        ? 'unavailable'
        : (summary.default25mCount > 0 || summary.imputedTurnoverHours > 0 ? 'estimated' : 'recorded_actual'),
      value: summary.utilPct !== null ? `${summary.utilPct.toFixed(2)}%` : 'N/A',
      sub: `${summary.staffedHours.toFixed(2)}h staffed capacity`,
      benchmark: 'Target: ≥ 75.00% (ASC prime-time benchmark)',
      meaning: 'Percentage of staffed operating-room hours actively occupied by surgeries plus room turnover on active operating days.',
      formula: summary.utilPct !== null
        ? `(${summary.inRoomHours.toFixed(2)}h in-room + ${summary.turnoverHours.toFixed(2)}h turnover) ÷ ${summary.staffedHours.toFixed(2)}h staffed = ${summary.utilPct.toFixed(2)}%`
        : 'No staffed room capacity recorded for this period.',
      rows: [
        ['Active Operating Rooms', `${summary.activeRoomsCount}`],
        ['Active Room-Days', `${summary.activeRoomDays}`],
        ['Staffed Capacity', `${summary.staffedHours.toFixed(2)} hrs`],
        ['In-Room Surgical Time', `${summary.inRoomHours.toFixed(2)} hrs`],
        ['Turnover Time (Recorded / 25m rule)', `${summary.turnoverHours.toFixed(2)} hrs (${summary.recordedTurnoverHours.toFixed(2)}h rec. / ${summary.imputedTurnoverHours.toFixed(2)}h est.)`],
        ['Unused Staffed Capacity', `${summary.recoverableHours.toFixed(2)} hrs`]
      ],
      action: 'Focus on filling open room-days, consolidating low-volume rooms, and trimming prolonged changeovers.',
      targetTab: 'or_utilization',
      targetLabel: 'Open OR Utilization'
    },
    {
      id: 'block_util',
      label: 'Block Utilization',
      icon: CalendarClock,
      tone: 'sky',
      badge: summary.blockUtilPct !== null ? 'recorded_actual' : 'unavailable',
      value: summary.blockUtilPct !== null ? `${summary.blockUtilPct.toFixed(2)}%` : 'N/A',
      sub: summary.blockUtilPct !== null ? `${summary.allocatedBlockHours.toFixed(2)}h allocated block` : 'No blocks assigned',
      benchmark: 'Target: ≥ 75.00% (block-holding surgeons)',
      meaning: 'Share of surgeon-allocated block hours actually used by those surgeons. Open-pool (non-block) surgeons are excluded from the denominator so they show N/A rather than 0%.',
      formula: summary.blockUtilPct !== null
        ? `${summary.usedBlockHours.toFixed(2)}h used in-block ÷ ${summary.allocatedBlockHours.toFixed(2)}h allocated block = ${summary.blockUtilPct.toFixed(2)}%`
        : 'No block schedule hours are assigned in this period.',
      rows: [
        ['Allocated Block Time', `${summary.allocatedBlockHours.toFixed(2)} hrs`],
        ['Used In-Block Time', `${summary.usedBlockHours.toFixed(2)} hrs`],
        ['Unused Block Time', `${summary.unusedBlockHours.toFixed(2)} hrs`],
        ['Active Cases in Period', `${summary.activeCaseCount}`]
      ],
      action: 'Review low-utilization blocks for early release or reallocation to high-demand open-pool surgeons.',
      targetTab: 'block_utilization',
      targetLabel: 'Open Block Utilization'
    },
    {
      id: 'cancel_rate',
      label: 'Cancellation Rate',
      icon: XCircle,
      tone: 'crimson',
      badge: 'recorded_actual',
      value: `${summary.cancelRate.toFixed(2)}%`,
      sub: `${summary.cancelledCount} cancelled case(s)`,
      benchmark: 'Target: ≤ 5.00%',
      meaning: 'Percentage of scheduled cases in the selected timeframe that were cancelled. High cancellation rates cause idle staffed OR time and lost facility revenue.',
      formula: summary.totalCount > 0
        ? `${summary.cancelledCount} cancelled ÷ ${summary.totalCount} total scheduled = ${summary.cancelRate.toFixed(2)}%`
        : '0 scheduled cases in this period.',
      rows: [
        ['Total Scheduled Cases', `${summary.totalCount}`],
        ['Active / Completed Cases', `${summary.activeCaseCount}`],
        ['Cancelled Cases', `${summary.cancelledCount}`],
        ['Lost Scheduled Hours (est.)', `${summary.drivers[2].hours.toFixed(2)} hrs`]
      ],
      action: 'Track preventable causes (incomplete pre-op clearance, missing auth, patient not ready) and backfill cancelled slots promptly.',
      targetTab: 'cancellations',
      targetLabel: 'Open Cancellations'
    },
    {
      id: 'avg_turnover',
      label: 'Avg Turnover Time',
      icon: Timer,
      tone: 'amber',
      badge: summary.avgTurnover !== null ? 'recorded_actual' : 'estimated',
      value: summary.avgTurnover !== null ? `${summary.avgTurnover.toFixed(0)} min` : 'N/A',
      sub: `${summary.recordedTurnoverCount} recorded changeover(s)`,
      benchmark: 'Target: ≤ 25 min per room changeover',
      meaning: 'Average recorded gap between cases in the same OR. Cases without a recorded turnover use the facility 25-minute default rule for capacity math, keeping this average strictly grounded in real records.',
      formula: summary.avgTurnover !== null
        ? `Sum of ${summary.recordedTurnoverCount} recorded turnover values ÷ ${summary.recordedTurnoverCount} = ${summary.avgTurnover.toFixed(1)} min`
        : 'No explicit turnover timestamps recorded yet; 25m rule applies to capacity.',
      rows: [
        ['Recorded Changeovers', `${summary.recordedTurnoverCount}`],
        ['Cases Using 25m Default Rule', `${summary.default25mCount}`],
        ['Excess Time Above 25m Benchmark', `${summary.drivers[3].hours.toFixed(1)} hrs`],
        ['Total Applied Turnover Time', `${summary.turnoverHours.toFixed(1)} hrs`]
      ],
      action: 'Use parallel room setup (EVS + anesthesia prep) on changeovers exceeding 25 minutes.',
      targetTab: 'turnover_metrics',
      targetLabel: 'Open Turnover & Delays'
    },
    {
      id: 'fcots',
      label: 'On-Time Starts',
      icon: CheckCircle2,
      tone: 'emerald',
      badge: summary.fcotsPct !== null ? (summary.fcotsUnverifiedCopy ? 'estimated' : 'recorded_actual') : 'unavailable',
      value: summary.fcotsPct !== null ? `${summary.fcotsPct.toFixed(2)}%` : 'N/A',
      sub: summary.fcotsSample > 0
        ? (summary.fcotsUnverifiedCopy ? `${summary.fcotsSample} case(s) · sched = actual` : `${summary.fcotsSample} first-case sample`)
        : 'Needs actual start timestamps',
      benchmark: 'Target: ≥ 85.00% (within 5 min of scheduled start)',
      meaning: 'First-Case On-Time Start (FCOTS) measures whether the first surgery of the day in each OR begins within 5 minutes of its scheduled start time. Late first cases cascade delays through the entire day.',
      formula: summary.fcotsPct !== null
        ? `${summary.fcotsOnTime} on-time first cases ÷ ${summary.fcotsSample} eligible room-days = ${summary.fcotsPct.toFixed(2)}%`
        : 'Actual start timestamps are required to measure FCOTS.',
      rows: [
        ['Eligible First Cases (Room-Days)', `${summary.fcotsSample}`],
        ['Started Within 5 min', `${summary.fcotsOnTime}`],
        ['Exact sched = actual copies', `${summary.fcotsExactCopyCount}${summary.fcotsUnverifiedCopy ? ' (verify real wheels-in times)' : ''}`],
        ['Late First Cases (>5 min)', `${Math.max(0, summary.fcotsSample - summary.fcotsOnTime)}`]
      ],
      action: summary.fcotsUnverifiedCopy
        ? 'Enter true wheels-in actual start timestamps (currently identical to scheduled start times).'
        : 'Prioritize pre-op readiness, consent, and anesthesia clearance for first cases.',
      targetTab: 'turnover_metrics',
      targetLabel: 'Open Turnover & Delays'
    },
    {
      id: 'recoverable_hrs',
      label: 'Recoverable OR Hrs',
      icon: Layers,
      tone: 'teal',
      badge: summary.staffedHours > 0 ? 'estimated' : 'unavailable',
      value: `${summary.recoverableHours.toFixed(2)} hrs`,
      sub: `≈ ${summary.extraCases} case(s) incl. turnover`,
      benchmark: 'Realistic capture target: 50% of unused staffed capacity',
      meaning: 'Unused staffed operating-room hours that could potentially accommodate additional surgeries without expanding physical rooms. Estimated additional case count includes both average surgical time and turnover time.',
      formula: `(${summary.staffedHours.toFixed(2)}h staffed − ${summary.inRoomHours.toFixed(2)}h in-room − ${summary.turnoverHours.toFixed(2)}h turnover) = ${summary.recoverableHours.toFixed(2)} hrs; ÷ (${Math.round(summary.avgDurMins)}m case + ${Math.round(summary.defaultTurnoverForSlot)}m turnover) ≈ ${summary.extraCases} cases`,
      rows: [
        ['Unused Open Capacity', `${summary.drivers[0].hours.toFixed(2)} hrs`],
        ['Low-Fill Block Time', `${summary.drivers[1].hours.toFixed(2)} hrs`],
        ['Preventable Cancellations', `${summary.drivers[2].hours.toFixed(2)} hrs`],
        ['Turnover >25m Recovery', `${summary.drivers[3].hours.toFixed(2)} hrs`],
        ['Avg Case + Turnover Slot', `${Math.round(summary.avgSlotMins)} min`],
        ['CM / OR Hour (Actuals w/ Cost)', summary.cmPerOrHour !== null ? fmtCurrency(summary.cmPerOrHour) : 'N/A (missing case costs)'],
        ['Est. 50% Capture Margin Impact', summary.cmImpact !== null ? fmtCurrency(summary.cmImpact) : 'N/A']
      ],
      action: 'Fill open blocks via the waitlist / Next Best Case Matcher and convert unutilized block hours into high-margin volume.',
      targetTab: 'recoverable_capacity',
      targetLabel: 'Open Recoverable Capacity'
    }
  ];

  return (
    <div className="occ-root">
      {/* Header Banner */}
      <div className="occ-hero-bar">
        <div className="occ-hero-left">
          <div className="occ-hero-icon"><Activity size={20} /></div>
          <div>
            <h2>Operations Command Center</h2>
            <p>
              Operating room performance, block efficiency, cancellations, turnover time, and recoverable capacity
              {activeFacility?.name ? ` · ${activeFacility.name}` : ''}.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="occ-ask-btn"
          onClick={() => onNavigate?.('ai_analyst')}
        >
          <Sparkles size={15} /> Ask Assistant SHA
        </button>
      </div>

      {/* 6 Clickable KPI Strip */}
      <div className="occ-kpi-grid">
        {kpiCards.map((card) => {
          const IconComp = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              className="occ-kpi-card occ-kpi-clickable"
              onClick={() => setActiveKpiModal(card)}
              title={`Click to explain ${card.label} calculation`}
              aria-label={`${card.label}: ${card.value}. Click for full calculation and explanation.`}
            >
              <div className="occ-kpi-top">
                <span className={`occ-kpi-icon occ-icon-${card.tone}`}><IconComp size={15} /></span>
                <DataConfidenceBadge status={card.badge} compact />
              </div>
              <div className="occ-kpi-label">{card.label}</div>
              <div className="occ-kpi-val">{card.value}</div>
              <div className="occ-kpi-sub">{card.sub}</div>
              <div className="occ-kpi-hint">Click to explain →</div>
            </button>
          );
        })}
      </div>

      {/* Middle 3-Column Row */}
      <div className="occ-mid-grid">
        {/* Trend Chart */}
        <section className="occ-panel">
          <div className="occ-panel-head">
            <span className="occ-panel-title"><TrendingUp size={16} color="#0f766e" /> OR Performance Trend</span>
            <div className="occ-toggle-group" role="tablist">
              <button type="button" className={`occ-toggle-btn ${trendMetric === 'util' ? 'active' : ''}`} onClick={() => setTrendMetric('util')}>OR Util</button>
              <button type="button" className={`occ-toggle-btn ${trendMetric === 'block' ? 'active' : ''}`} onClick={() => setTrendMetric('block')}>Block</button>
              <button type="button" className={`occ-toggle-btn ${trendMetric === 'fcots' ? 'active' : ''}`} onClick={() => setTrendMetric('fcots')}>On-Time</button>
            </div>
          </div>
          <div className="occ-trend-body">
            <div style={{ width: '100%', height: 180 }}>
              {trendSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendSeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip formatter={(v) => (v == null ? 'N/A' : `${v}%`)} />
                    <Area type="monotone" dataKey={trendMetric} stroke="#0f766e" strokeWidth={2.5} fill="rgba(15,118,110,0.16)" connectNulls />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="occ-empty-note">No monthly trend data yet.</div>
              )}
            </div>
            <div className="occ-callout-box">
              <span className="occ-callout-val">{activeTrendVal}</span>
              <span className="occ-callout-lbl">
                {trendMetric === 'util' ? 'OR Utilization' : trendMetric === 'block' ? 'Block Util' : 'On-Time Starts'}
              </span>
            </div>
          </div>
        </section>

        {/* Surgeon x Weekday Heatmap */}
        <section className="occ-panel">
          <div className="occ-panel-head">
            <span className="occ-panel-title"><CalendarClock size={16} color="#0284c7" /> Surgeon Schedule Heatmap</span>
            <div className="occ-toggle-group" role="tablist">
              <button type="button" className={`occ-toggle-btn ${heatmapMode === 'pct' ? 'active' : ''}`} onClick={() => setHeatmapMode('pct')}>Util %</button>
              <button type="button" className={`occ-toggle-btn ${heatmapMode === 'cases' ? 'active' : ''}`} onClick={() => setHeatmapMode('cases')}>Cases</button>
            </div>
          </div>
          {heatmapRows.length === 0 ? (
            <div className="occ-empty-note">No weekday surgical activity in this period.</div>
          ) : (
            <>
              <div className="occ-heatmap-wrap">
                <table className="occ-heatmap">
                  <thead>
                    <tr>
                      <th>Surgeon</th>
                      {WEEKDAYS.map((d) => <th key={d}>{d}</th>)}
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {heatmapRows.map((row) => (
                      <tr key={row.name}>
                        <td
                          className={`occ-hm-name ${row.totalExactPct !== null ? 'occ-hm-clickable' : ''}`}
                          title={row.totalTooltip}
                          role={row.totalExactPct !== null ? 'button' : undefined}
                          tabIndex={row.totalExactPct !== null ? 0 : undefined}
                          onClick={() => openHeatmapModal(row, null)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHeatmapModal(row, null); } }}
                        >
                          Dr. {row.name}
                        </td>
                        {WEEKDAYS.map((wd) => {
                          const cell = row.dayVals[wd];
                          const isActive = cell.pct !== null;
                          const text = heatmapMode === 'pct'
                            ? (cell.pct === null ? '—' : `${cell.pct}%`)
                            : (cell.cases === 0 ? '—' : cell.cases);
                          return (
                            <td
                              key={wd}
                              className={`${hmClass(cell.pct)} ${isActive ? 'occ-hm-clickable' : ''}`}
                              title={cell.tooltip}
                              role={isActive ? 'button' : undefined}
                              tabIndex={isActive ? 0 : undefined}
                              onClick={isActive ? () => openHeatmapModal(row, wd) : undefined}
                              onKeyDown={isActive ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHeatmapModal(row, wd); } } : undefined}
                            >
                              {text}
                            </td>
                          );
                        })}
                        <td
                          className={`occ-hm-total ${row.totalExactPct !== null ? 'occ-hm-clickable' : ''}`}
                          title={row.totalTooltip}
                          role={row.totalExactPct !== null ? 'button' : undefined}
                          tabIndex={row.totalExactPct !== null ? 0 : undefined}
                          onClick={row.totalExactPct !== null ? () => openHeatmapModal(row, null) : undefined}
                          onKeyDown={row.totalExactPct !== null ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHeatmapModal(row, null); } } : undefined}
                        >
                          {heatmapMode === 'pct' ? (row.totalPct !== null ? `${row.totalPct}%` : '—') : row.totalCases}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="occ-hm-legend">
                <span className="occ-hm-dot"><span className="occ-hm-swatch occ-hm-high" /> ≥90%</span>
                <span className="occ-hm-dot"><span className="occ-hm-swatch occ-hm-good" /> 80–89%</span>
                <span className="occ-hm-dot"><span className="occ-hm-swatch occ-hm-mid" /> 70–79%</span>
                <span className="occ-hm-dot"><span className="occ-hm-swatch occ-hm-low" /> &lt;70%</span>
              </div>
            </>
          )}
        </section>

        {/* Dark Navy Capacity Opportunity Hero Card */}
        <section className="occ-cap-hero">
          <div className="occ-cap-head">
            <div>
              <div className="occ-cap-eyebrow">Capacity Opportunity</div>
              <div className="occ-cap-hours">{summary.recoverableHours.toFixed(2)} OR Hrs</div>
              <div className="occ-cap-cases">≈ {summary.extraCases} additional case(s) (~{Math.round(summary.avgSlotMins)}m w/ turnover)</div>
            </div>
            <div className="occ-cap-badge">
              <strong>{summary.cmImpact !== null ? fmtCurrency(summary.cmImpact) : 'N/A'}</strong>
              <span>Est. 50% capture</span>
            </div>
          </div>

          <div className="occ-stack-bar" aria-label="Capacity recovery drivers">
            {summary.drivers.map((d) => (
              <div
                key={d.label}
                title={`${d.label}: ${d.hours.toFixed(1)} hrs`}
                style={{ width: `${(d.hours / summary.driverSumHrs) * 100}%`, background: d.color }}
              />
            ))}
          </div>

          <div className="occ-driver-list">
            {summary.drivers.map((d) => (
              <div key={d.label} className="occ-driver-row">
                <span className="occ-driver-left">
                  <span className="occ-hm-swatch" style={{ background: d.color }} />
                  <span>{d.label}</span>
                </span>
                <span className="occ-driver-val">{d.hours.toFixed(1)} hrs</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Lower Analytical Row: Cancellation Donut + Turnaround Histogram */}
      <div className="occ-lower-grid">
        <section className="occ-panel">
          <div className="occ-panel-head">
            <span className="occ-panel-title"><XCircle size={16} color="#b91c1c" /> Cancellation Causes</span>
            <button type="button" className="occ-link-btn" onClick={() => onNavigate?.('cancellations')}>
              View Cancellations <ArrowRight size={13} />
            </button>
          </div>
          {cancelBreakdown.length === 0 ? (
            <div className="occ-empty-note">Zero cancelled cases recorded in the selected period.</div>
          ) : (
            <div className="occ-donut-layout">
              <div style={{ width: 140, height: 140 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={cancelBreakdown} dataKey="count" nameKey="name" innerRadius={42} outerRadius={64} paddingAngle={2}>
                      {cancelBreakdown.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <table className="data-table" style={{ fontSize: '0.8125rem' }}>
                <thead>
                  <tr>
                    <th>Reason</th>
                    <th style={{ textAlign: 'right' }}>Cases</th>
                    <th style={{ textAlign: 'right' }}>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {cancelBreakdown.map((c) => (
                    <tr key={c.name}>
                      <td><span className="occ-hm-swatch" style={{ background: c.color, marginRight: 6 }} />{c.name}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{c.count}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{c.pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="occ-panel">
          <div className="occ-panel-head">
            <span className="occ-panel-title"><BarChart3 size={16} color="#0f766e" /> Turnaround Time Distribution</span>
            <button type="button" className="occ-link-btn" onClick={() => onNavigate?.('turnover_metrics')}>
              Turnover Details <ArrowRight size={13} />
            </button>
          </div>
          {summary.recordedTurnoverCount === 0 ? (
            <div className="occ-empty-note">No recorded turnover timestamps in the selected period (25m default applies to capacity).</div>
          ) : (
            <div style={{ width: '100%', height: 165 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={turnoverBuckets} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(v, _n, p) => [`${v}% (${p.payload.count} cases)`, 'Share']} />
                  <Bar dataKey="pct" fill="#0d9488" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Actionable Recommendations Row */}
      <div className="occ-lower-grid">
        <section className="occ-panel">
          <div className="occ-panel-head">
            <span className="occ-panel-title"><CalendarClock size={16} color="#0284c7" /> Low-Fill / Open Block Opportunities</span>
            <button type="button" className="occ-link-btn" onClick={() => onNavigate?.('or_block_schedule')}>
              View Block Calendar <ArrowRight size={13} />
            </button>
          </div>
          {blockOpportunities.length === 0 ? (
            <div className="occ-empty-note">All scheduled surgeon-days are well utilized.</div>
          ) : (
            <div className="table-container">
              <table className="data-table" style={{ fontSize: '0.8125rem' }}>
                <thead>
                  <tr>
                    <th>Surgeon / Day</th>
                    <th style={{ textAlign: 'right' }}>Open Time</th>
                    <th>Recommendation</th>
                  </tr>
                </thead>
                <tbody>
                  {blockOpportunities.map((b) => (
                    <tr key={`${b.doc}-${b.wd}`}>
                      <td><strong>Dr. {b.doc}</strong> · {b.wd}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{b.openHrs} hrs</td>
                      <td><span className="occ-pill-review">{b.rec}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="occ-panel">
          <div className="occ-panel-head">
            <span className="occ-panel-title"><Sparkles size={16} color="#0f766e" /> Next Best / Upcoming Case Readiness</span>
            <button type="button" className="occ-link-btn" onClick={() => onNavigate?.('scheduler')}>
              See All Cases <ArrowRight size={13} />
            </button>
          </div>
          {upcomingCases.length === 0 ? (
            <div className="occ-empty-note">No surgical cases found for this filter.</div>
          ) : (
            <div className="table-container">
              <table className="data-table" style={{ fontSize: '0.8125rem' }}>
                <thead>
                  <tr>
                    <th>Case</th>
                    <th style={{ textAlign: 'right' }}>Dur.</th>
                    <th>Readiness</th>
                    <th style={{ textAlign: 'right' }}>Est. Rev</th>
                  </tr>
                </thead>
                <tbody>
                  {upcomingCases.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{c.displayTitle}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center', marginTop: '2px' }}>
                          <span>{c.displaySub}</span>
                          {c.cpts && (
                            <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(37, 99, 235, 0.08)', color: '#1d4ed8', fontWeight: 600 }}>
                              CPT {c.cpts}
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{c.dur}m</td>
                      <td>
                        {c.ready ? (
                          <span className="occ-pill-ready"><CheckCircle2 size={11} /> Ready</span>
                        ) : (
                          <span className="occ-pill-review"><AlertTriangle size={11} /> Check H&amp;P/Labs</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#15803d' }}>
                        {c.rev > 0 ? fmtCurrency(c.rev) : 'N/A'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Authoritative Performance by Operating Room Table */}
      <section className="occ-panel">
        <div className="occ-panel-head">
          <span className="occ-panel-title"><Activity size={16} color="#0f766e" /> Performance by Operating Room</span>
          <button type="button" className="occ-link-btn" onClick={() => onNavigate?.('or_utilization')}>
            Full Room Utilization <ArrowRight size={13} />
          </button>
        </div>
        {(() => {
          const rooms = (capacityReport?.roomSnapshots || []).filter(
            (r) => r.is_active_in_period || r.case_count > 0 || r.scheduled_block_count > 0
          );
          if (rooms.length === 0) {
            return <div className="occ-empty-note">No active operating rooms in the selected timeframe.</div>;
          }
          const cancelByRoom = new Map();
          for (const c of cancelledCases) {
            const raw = String(c.or_room || c.or || '').trim().toLowerCase().replace(/^or\s+/i, '');
            if (raw) cancelByRoom.set(raw, (cancelByRoom.get(raw) || 0) + 1);
          }
          return (
            <div className="table-container">
              <table className="data-table" style={{ fontSize: '0.8rem' }}>
                <thead>
                  <tr>
                    <th>Operating Room</th>
                    <th style={{ textAlign: 'right' }}>Active Days</th>
                    <th style={{ textAlign: 'right' }}>Cases</th>
                    <th style={{ textAlign: 'right' }}>Staffed Hrs</th>
                    <th style={{ textAlign: 'right' }}>In-Room Hrs</th>
                    <th style={{ textAlign: 'right' }}>Turnover (25m rule)</th>
                    <th style={{ textAlign: 'right' }}>Unused Hrs</th>
                    <th style={{ textAlign: 'right' }}>OR Util %</th>
                    <th style={{ textAlign: 'right' }}>Surgical %</th>
                    <th style={{ textAlign: 'right' }}>Cancels</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r) => {
                    const norm = String(r.room_number ?? r.room_name ?? '').trim().toLowerCase().replace(/^or\s+/i, '');
                    const cancels = cancelByRoom.get(norm) || 0;
                    const utilPct = Number(r.turnover_inclusive_utilization_pct || 0);
                    const utilClass = utilPct >= 75 ? 'occ-pill-ready' : 'occ-pill-review';
                    const avgTo = r.case_count > 0 ? (Number(r.turnover_minutes || 0) / r.case_count).toFixed(0) : '0';
                    return (
                      <tr key={r.id || r.room_name}>
                        <td><strong>{r.room_name || `OR ${r.room_number}`}</strong></td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{r.active_operating_days}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{r.case_count}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{(Number(r.staffed_minutes || 0) / 60).toFixed(1)}h</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{(Number(r.in_room_case_minutes || 0) / 60).toFixed(1)}h</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                          {(Number(r.turnover_minutes || 0) / 60).toFixed(1)}h ({avgTo}m/case)
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{(Number(r.unutilized_staffed_minutes || 0) / 60).toFixed(1)}h</td>
                        <td style={{ textAlign: 'right' }}>
                          <span className={utilClass}>{utilPct.toFixed(1)}%</span>
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                          {Number(r.raw_utilization_pct || 0).toFixed(1)}%
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: cancels > 0 ? '#b91c1c' : 'var(--text-muted)' }}>
                          {cancels}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}
      </section>

      {/* Clickable KPI Calculation & Explanation Modal */}
      {activeKpiModal && (
        <div
          className="modal-overlay"
          onClick={() => setActiveKpiModal(null)}
          style={{ zIndex: 10050 }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="occ-kpi-modal-title"
            style={{ maxWidth: '580px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal-header" style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h3 id="occ-kpi-modal-title" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {activeKpiModal.label}
                  </h3>
                  <DataConfidenceBadge status={activeKpiModal.badge} compact />
                </div>
                <p style={{ margin: '3px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                  {activeKpiModal.benchmark}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setActiveKpiModal(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.84rem' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '12px 14px', borderRadius: '10px', background: 'rgba(15, 118, 110, 0.08)', border: '1px solid rgba(15, 118, 110, 0.25)' }}>
                <span style={{ fontSize: '1.8rem', fontWeight: 800, fontFamily: 'monospace', color: '#0f766e' }}>
                  {activeKpiModal.value}
                </span>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {activeKpiModal.sub}
                </span>
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  What This Means
                </div>
                <p style={{ margin: 0, color: 'var(--text-primary)', lineHeight: 1.45 }}>
                  {activeKpiModal.meaning}
                </p>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-main)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  Live Calculation Formula
                </div>
                <div style={{ fontFamily: 'monospace', fontSize: '0.8125rem', color: 'var(--text-primary)', lineHeight: 1.4 }}>
                  {activeKpiModal.formula}
                </div>
              </div>

              <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                <table className="data-table" style={{ fontSize: '0.8rem' }}>
                  <tbody>
                    {activeKpiModal.rows.map(([k, val]) => (
                      <tr key={k}>
                        <td>{k}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(2, 132, 199, 0.08)', border: '1px solid rgba(2, 132, 199, 0.25)', color: 'var(--text-primary)', fontSize: '0.8rem', lineHeight: 1.4 }}>
                <strong style={{ color: '#0284c7' }}>Recommended Action:</strong> {activeKpiModal.action}
              </div>

              <div className="modal-actions" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setActiveKpiModal(null)}
                >
                  Close
                </button>
                {activeKpiModal.targetTab && (
                  <button
                    type="button"
                    className="btn-save"
                    onClick={() => {
                      const dest = activeKpiModal.targetTab;
                      setActiveKpiModal(null);
                      onNavigate?.(dest);
                    }}
                  >
                    {activeKpiModal.targetLabel} →
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { normalizeOrRoomLabel } from '../../liveCaseLogAnalyticsService.js';
import {
  clamp,
  roundTo,
  formatMoney,
  getHealthStatus,
  buildKpi,
  buildRootCause,
  buildOutlier,
  buildBenchmark,
  buildRecommendation
} from '../analysisHelpers.js';

export function analyzeDashboardAndScheduling(tabId, meta, snap) {
  const capSummary = snap.liveOrBlock?.facilityCapacitySummary || {};
  const orSummary = snap.liveOrBlock?.summary || snap.liveOrBlock || {};
  const inRoomMins = Number(capSummary.totalInRoomMinutes ?? snap.totalOrHours * 60 ?? 0);
  const turnoverMins = Number(capSummary.totalTurnoverMinutes ?? 0);
  const occupiedMins = Number(orSummary.totalOccupiedMinutes ?? (inRoomMins + turnoverMins));
  const eligibleMins = Number(orSummary.totalEligibleMinutes ?? orSummary.eligibleMinutes ?? capSummary.totalStaffedMinutes ?? 0);
  const unusedMins = Number(orSummary.totalUnusedMinutes ?? capSummary.totalUnusedOrMinutes ?? Math.max(0, eligibleMins - occupiedMins));
  const approxUtilPct = Number.isFinite(Number(orSummary.overallUtilizationPct)) && eligibleMins > 0
    ? roundTo(Number(orSummary.overallUtilizationPct), 2)
    : (eligibleMins > 0 ? clamp(roundTo((occupiedMins / eligibleMins) * 100, 2), 0, 100) : 0);
  const topRoom = snap.roomStats[0];
  const laggingRoom = [...snap.roomStats].sort((a, b) => a.cases - b.cases)[0];
  const topSurgeon = snap.surgeonStats[0];
  const slowTurnoverCost = snap.slowTurnoverCount * 420;
  const leakageHours = Number(snap.orPerf?.leakageHrs || roundTo(unusedMins / 60, 1));
  const leakageDollars = Math.round(leakageHours * 1250);

  if (tabId === 'cancellations') {
    const cancelReasons = [
      { key: 'Medical / Pre-Op Clearance', count: snap.cancelled.filter((c) => /med|clear|sick|anesthesia/i.test(c.cancellation_reason || '')).length },
      { key: 'Insurance / Prior Auth', count: snap.cancelled.filter((c) => /auth|insur|elig|payer/i.test(c.cancellation_reason || '')).length },
      { key: 'Patient No-Show / Reschedule', count: snap.cancelled.filter((c) => /patient|no.?show|resched/i.test(c.cancellation_reason || '')).length }
    ];
    const categorized = cancelReasons.reduce((a, b) => a + b.count, 0);
    const adminOther = Math.max(0, snap.cancelled.length - categorized);
    const allReasons = [...cancelReasons, { key: 'Administrative / Scheduling', count: adminOther }].sort((a, b) => b.count - a.count);

    const score = clamp(Math.round(100 - snap.cancellationRate * 6 - (snap.waitlist.length === 0 ? 6 : 0)));
    const totalCancelCount = Math.max(1, snap.cancelled.length);
    const rootCauses = snap.cancelled.length > 0
      ? [
          ...allReasons.filter((r) => r.count > 0).map((r) => buildRootCause({
            driver: r.key,
            count: r.count,
            sharePct: (r.count / totalCancelCount) * 100,
            dollarImpact: Math.round(((snap.cancelledMargin * r.count) / totalCancelCount) * 100) / 100,
            severity: r.count >= 2 ? 'high' : 'medium',
            detail: `${r.count} cancelled case(s) attributed to ${r.key}.`
          })),
          buildRootCause({
            driver: 'Unbackfilled Slot & Standby Pool Coverage',
            count: snap.waitlist.length,
            sharePct: snap.waitlist.length > 0 ? 100 : 0,
            dollarImpact: Math.max(0, snap.cancelledMargin - snap.waitlistMargin),
            severity: snap.waitlist.length >= snap.cancelled.length ? 'low' : 'high',
            detail: `${snap.waitlist.length} standby candidate(s) available (${formatMoney(snap.waitlistMargin)} backfill capacity).`
          })
        ]
      : [
          buildRootCause({
            driver: 'Zero Active Cancellations Recorded',
            count: 0,
            sharePct: 0,
            dollarImpact: 0,
            severity: 'low',
            detail: `All ${snap.totalCases} cases in the active filter remain scheduled/completed.`
          }),
          buildRootCause({
            driver: 'Pre-Op Readiness & Standby Coverage Buffer',
            count: snap.waitlist.length,
            sharePct: 100,
            dollarImpact: snap.waitlistMargin,
            severity: 'low',
            detail: `${snap.waitlist.length} waitlist standby candidate(s) available (${formatMoney(snap.waitlistMargin)} backfill value).`
          })
        ];

    const outliers = snap.cancelled.slice(0, 4).map((c) => buildOutlier({
      entity: `${c.doctor || 'Unassigned'} — ${c.label || c.code || 'Case'}`,
      metric: 'Lost Margin',
      value: formatMoney(Math.abs(Number(c.margin || c.revenue || 2400))),
      benchmark: '$0 leakage',
      impact: c.cancellation_reason || 'Unclassified reason',
      severity: 'high',
      note: `${normalizeOrRoomLabel(c.or || c.or_room || 'OR 1')} on ${c.date || 'N/A'}`
    }));

    if (outliers.length === 0) {
      outliers.push(buildOutlier({
        entity: 'Standby Backfill Readiness',
        metric: 'Waitlist Depth',
        value: `${snap.waitlist.length} candidates`,
        benchmark: '>= 5 high-margin cases',
        impact: `${formatMoney(snap.waitlistMargin)} ready margin`,
        severity: snap.waitlist.length >= 3 ? 'low' : 'medium',
        note: 'Maintain pre-cleared standby cases to absorb sudden 24–72h cancellations.'
      }));
    }

    const recommendations = [
      buildRecommendation({
        id: 'canc-1',
        priority: snap.cancelled.length > 0 ? 'P0' : 'P1',
        title: snap.cancelled.length > 0 ? 'Activate Same-Day Waitlist Backfill for Cancelled Slots' : 'Keep Pre-Cleared Standby Pool Active (>= 5 Cases)',
        rationale: snap.cancelled.length > 0
          ? `${snap.cancelled.length} cancellation(s) caused ${formatMoney(snap.cancelledMargin)} in lost margin; ${snap.waitlist.length} standby cases can backfill vacant OR time.`
          : `Schedule adherence is 100% across ${snap.totalCases} cases, but sudden 24-hour cancellations without a cleared standby pool typically cost $2,400–$4,500 per lost slot.`,
        quantifiedImpact: snap.cancelled.length > 0 ? `Recover ${formatMoney(Math.min(snap.cancelledMargin, snap.waitlistMargin || snap.cancelledMargin))}` : `Protect ${formatMoney(Math.max(4500, snap.waitlistMargin))} / mo`,
        ownerRole: 'OR Schedule Coordinator',
        timeframe: 'Immediate (24 hrs)',
        playbookSteps: [
          'Open Next Best Case Matcher to rank pre-cleared standby candidates by margin and time fit.',
          'Verify anesthesia clearance and insurance authorization on top 5 standby patients.',
          'Trigger automated SMS/call backfill outreach within 30 minutes of any cancellation.'
        ],
        targetTab: 'next_best_case',
        actionLabel: 'Open Next Best Case Matcher'
      }),
      buildRecommendation({
        id: 'canc-2',
        priority: 'P1',
        title: 'Enforce 72-Hour Pre-Op Clearance & Prior-Auth Gate',
        rationale: 'Late medical holds and missing payer authorizations are the #1 controllable driver of day-of-surgery ASC cancellations.',
        quantifiedImpact: 'Cut preventable cancellations by 35–50%',
        ownerRole: 'Pre-Op Nursing Lead',
        timeframe: 'This Week',
        playbookSteps: [
          'Audit scheduled cases 72 hours prior to DOS in Surgical Case Log for labs, H&P, and auth.',
          'Escalate incomplete cases to surgeon office coordinator by T-48h cutoff.',
          'Release unconfirmed slots into Open Pool before T-24h staffing lock.'
        ],
        targetTab: 'scheduler',
        actionLabel: 'Review Surgical Case Log'
      }),
      buildRecommendation({
        id: 'canc-3',
        priority: 'P2',
        title: 'Link Cancellation Patterns to Block Release Compliance',
        rationale: 'Frequent last-minute cancellations often mask under-filled surgeon blocks held past the 120-hour surrender deadline.',
        quantifiedImpact: 'Unlock 4–8 recoverable OR hrs/mo',
        ownerRole: 'OR Director',
        timeframe: 'Monthly MEC Review',
        playbookSteps: [
          'Cross-check cancellation volume by surgeon in Block Releases & Open Pool.',
          'Enforce automated 72–120h block release triggers for low-fill days.',
          'Reallocate released time to waitlisted high-margin orthopedics/pain cases.'
        ],
        targetTab: 'block_releases',
        actionLabel: 'Open Block Releases'
      })
    ];

    return {
      tabId,
      title: meta.title,
      domain: meta.domain,
      subtitle: meta.subtitle,
      healthScore: score,
      healthStatus: getHealthStatus(score),
      executiveThesis: `${snap.facilityName} recorded ${snap.cancelled.length} cancellation(s) across ${snap.totalCases} surgical cases (${snap.cancellationRate}% cancellation rate vs. <5.0% target), resulting in ${formatMoney(snap.cancelledMargin)} in lost contribution margin. ${snap.waitlist.length} standby candidate(s) represent ${formatMoney(snap.waitlistMargin)} in immediate backfill capacity.`,
      kpis: [
        buildKpi({ label: 'Total Cases', value: String(snap.totalCases), target: 'Active filter', status: 'neutral' }),
        buildKpi({ label: 'Cancellation Rate', value: `${snap.cancellationRate}%`, target: '< 5.0%', status: snap.cancellationRate <= 5 ? 'emerald' : 'red' }),
        buildKpi({ label: 'Lost Contrib. Margin', value: formatMoney(snap.cancelledMargin), target: '$0', status: snap.cancelledMargin === 0 ? 'emerald' : 'red' }),
        buildKpi({ label: 'Standby Backfill Pool', value: `${snap.waitlist.length} cases`, target: '>= 5 ready', status: snap.waitlist.length >= 3 ? 'emerald' : 'amber' })
      ],
      rootCauses,
      outliersAndAnomalies: outliers,
      benchmarkVariances: [
        buildBenchmark({ metric: 'Cancellation Rate', current: `${snap.cancellationRate}%`, facilityTarget: '< 5.0%', industryBenchmark: '3.8%', gapLabel: snap.cancellationRate <= 5 ? 'Within target' : `+${roundTo(snap.cancellationRate - 5, 1)}% above target`, status: snap.cancellationRate <= 5 ? 'emerald' : 'red' }),
        buildBenchmark({ metric: 'Standby Backfill Coverage', current: formatMoney(snap.waitlistMargin), facilityTarget: '>= $10,000', industryBenchmark: '$15,000', gapLabel: snap.waitlistMargin >= 10000 ? 'Well covered' : 'Expand waitlist', status: snap.waitlistMargin >= 10000 ? 'emerald' : 'amber' })
      ],
      recommendations,
      howItWorks: meta.howItWorks
    };
  }

  // Unified rich diagnostic for Dashboard, Executive, Business Analysis & all other 16 Scheduling/OR modules
  const turnoverTarget = 20;
  const turnoverGap = roundTo(Math.max(0, snap.avgTurnover - turnoverTarget), 1);
  const baseScore = clamp(Math.round(
    86
    - (snap.cancellationRate > 5 ? (snap.cancellationRate - 5) * 4 : 0)
    - turnoverGap * 1.8
    - (snap.negativeMarginCount * 2)
    - (snap.slowTurnoverCount / Math.max(1, snap.activeCount)) * 18
  ));

  let kpis;
  let executiveThesis;

  const fmtMinHrs = (m) => {
    const mins = Math.round(Number(m) || 0);
    return `${mins} min (${(mins / 60).toFixed(1)} hrs)`;
  };

  if (tabId === 'or_utilization' || tabId === 'or' || tabId === 'or_model' || tabId === 'room_staffing' || tabId === 'or_block_report') {
    kpis = [
      buildKpi({ label: 'OR Utilization (9h/day Rule)', value: `${approxUtilPct}%`, target: '>= 75.0%', status: approxUtilPct >= 72 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Occupied OR Time', value: fmtMinHrs(occupiedMins), target: `${snap.totalOrHours} hrs`, status: 'blue' }),
      buildKpi({ label: 'Unused Active OR Time', value: fmtMinHrs(unusedMins), target: 'Minimize idle time', status: unusedMins <= 180 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Eligible Active OR Time', value: fmtMinHrs(eligibleMins), target: '540m × active OR-days', status: 'teal' }),
      buildKpi({ label: 'Yield / OR Hour', value: formatMoney(snap.marginPerOrHour), target: '>= $1,250/hr', status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName} (540-minute active-OR-day rule): ${fmtMinHrs(occupiedMins)} occupied out of ${fmtMinHrs(eligibleMins)} eligible (${approxUtilPct}% OR utilization), leaving ${fmtMinHrs(unusedMins)} unused across ${snap.activeCount} active cases (${formatMoney(snap.marginPerOrHour)}/OR-hr).`;
  } else if (tabId === 'block_utilization' || tabId === 'block_schedule' || tabId === 'block_schedule_master' || tabId === 'block_releases' || tabId === 'or_block_schedule') {
    kpis = [
      buildKpi({ label: 'Scheduled OR Blocks', value: String(snap.orBlocks.length), target: 'Configured blocks', status: 'blue' }),
      buildKpi({ label: 'Block Room Utilization', value: `${approxUtilPct}%`, target: '>= 75.0%', status: approxUtilPct >= 72 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Unused Block Capacity', value: fmtMinHrs(unusedMins), target: 'Auto-release <60%', status: unusedMins <= 180 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Cancelled Block Cases', value: String(snap.cancelled.length), target: '0', status: snap.cancelled.length === 0 ? 'emerald' : 'red' }),
      buildKpi({ label: 'Backfill Waitlist Value', value: formatMoney(snap.waitlistMargin), target: '>= $10,000', status: snap.waitlistMargin >= 10000 ? 'emerald' : 'amber' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName}: ${snap.orBlocks.length} block definition(s) tracked alongside ${approxUtilPct}% active OR occupancy and ${fmtMinHrs(unusedMins)} unused. ${snap.waitlist.length} waitlist candidate(s) (${formatMoney(snap.waitlistMargin)}) are available for surrendered block backfill.`;
  } else if (tabId === 'turnover_metrics' || tabId === 'booking_accuracy' || tabId === 'duration_prediction') {
    kpis = [
      buildKpi({ label: 'Avg Room Turnover', value: `${snap.avgTurnover} min (${(Number(snap.avgTurnover || 0) / 60).toFixed(2)} hrs)`, target: '<= 20 min (0.3 hrs)', delta: turnoverGap > 0 ? `+${turnoverGap}m lag` : 'On target', status: snap.avgTurnover <= 22 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Slow Turnovers (>25m)', value: String(snap.slowTurnoverCount), target: '0', delta: formatMoney(slowTurnoverCost), status: snap.slowTurnoverCount === 0 ? 'emerald' : 'red' }),
      buildKpi({ label: 'Avg Case Duration', value: `${snap.avgDuration} min (${(Number(snap.avgDuration || 0) / 60).toFixed(2)} hrs)`, target: 'P75 calibrated', status: 'blue' }),
      buildKpi({ label: 'Active Cases Sampled', value: String(snap.activeCount), target: '>= 20/CPT', status: 'teal' }),
      buildKpi({ label: 'Idle Run-Rate Impact', value: formatMoney(slowTurnoverCost), target: '$0', status: slowTurnoverCost === 0 ? 'emerald' : 'amber' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName}: Average case duration is ${snap.avgDuration} min (${(Number(snap.avgDuration || 0) / 60).toFixed(2)} hrs) with ${snap.avgTurnover} min (${(Number(snap.avgTurnover || 0) / 60).toFixed(2)} hrs) average room turnover across ${snap.activeCount} active cases. ${snap.slowTurnoverCount} changeover(s) exceeded 25 minutes (~${formatMoney(slowTurnoverCost)} idle run-rate impact).`;
  } else if (tabId === 'recoverable_capacity' || tabId === 'next_best_case' || tabId === 'cp_sat_optimizer' || tabId === 'caselog_scheduling') {
    kpis = [
      buildKpi({ label: 'Unused Active OR Time', value: fmtMinHrs(unusedMins), target: `${leakageHours} hrs`, status: unusedMins <= 180 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Recoverable Backfill Value', value: formatMoney(leakageDollars), target: '$1,250/OR-hr', status: 'teal' }),
      buildKpi({ label: 'Waitlist Candidates', value: `${snap.waitlist.length} cases`, target: 'Ready pool', status: snap.waitlist.length >= 3 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Waitlist Margin Pool', value: formatMoney(snap.waitlistMargin), target: 'High-margin priority', status: 'blue' }),
      buildKpi({ label: 'Current Margin / OR Hr', value: formatMoney(snap.marginPerOrHour), target: '>= $1,250/hr', status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName}: ${fmtMinHrs(unusedMins)} unused active OR time (~${formatMoney(leakageDollars)} backfill potential) paired with ${snap.waitlist.length} standby waitlist candidate(s) worth ${formatMoney(snap.waitlistMargin)}.`;
  } else {
    kpis = [
      buildKpi({ label: 'Active Surgical Volume', value: String(snap.activeCount), target: `${snap.totalCases} total`, status: 'blue', hint: 'Non-cancelled cases in filter' }),
      buildKpi({ label: 'Avg Room Turnover', value: `${snap.avgTurnover} min (${(Number(snap.avgTurnover || 0) / 60).toFixed(2)} hrs)`, target: '<= 20 min (0.3 hrs)', delta: turnoverGap > 0 ? `+${turnoverGap}m lag` : 'On target', status: snap.avgTurnover <= 22 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Total Contrib. Margin', value: formatMoney(snap.totalMargin), target: `${snap.marginPct}% yield`, status: snap.marginPct >= 38 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Margin / OR Hour', value: formatMoney(snap.marginPerOrHour), target: '>= $1,250/hr', status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Unused OR Capacity', value: fmtMinHrs(unusedMins), target: '< 240 min (4.0 hrs)', delta: formatMoney(leakageDollars), status: unusedMins <= 240 ? 'emerald' : 'red' })
    ];
    executiveThesis = `Across ${snap.activeCount} active surgical cases (${snap.totalOrHours} OR hours) at ${snap.facilityName}, net contribution margin stands at ${formatMoney(snap.totalMargin)} (${snap.marginPct}% yield, ${formatMoney(snap.marginPerOrHour)}/OR-hr). Active OR utilization is ${approxUtilPct}% with ${fmtMinHrs(unusedMins)} unused and ${snap.slowTurnoverCount} slow changeover(s).`;
  }

  const rootCauses = [
    buildRootCause({
      driver: 'Turnover Overruns (>25 min changeover)',
      count: snap.slowTurnoverCount,
      sharePct: (snap.slowTurnoverCount / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: slowTurnoverCost,
      severity: snap.slowTurnoverCount > 5 ? 'high' : 'medium',
      detail: `${snap.slowTurnoverCount} case(s) exceeded 25-minute changeover benchmark (avg ${snap.avgTurnover} min).`
    }),
    buildRootCause({
      driver: 'Cancelled / Unfilled Block Capacity',
      count: snap.cancelled.length,
      sharePct: snap.cancellationRate,
      dollarImpact: snap.cancelledMargin || Math.round(leakageDollars * 0.4 * 100) / 100,
      severity: snap.cancelled.length > 0 ? 'high' : 'low',
      detail: `${snap.cancelled.length} cancelled case(s) plus fragmented idle schedule gaps.`
    }),
    buildRootCause({
      driver: 'Negative-Margin & High-Cost Cases',
      count: snap.negativeMarginCount,
      sharePct: (snap.negativeMarginCount / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: snap.negativeMarginCount * 950,
      severity: snap.negativeMarginCount > 0 ? 'high' : 'low',
      detail: `${snap.negativeMarginCount} case(s) generated negative contribution margin after direct costs.`
    })
  ];

  const outliers = [];
  if (topRoom) {
    const roomTurnAvg = (topRoom.turnoverCount || 0) > 0
      ? roundTo(topRoom.turnover / topRoom.turnoverCount, 1)
      : null;
    outliers.push(buildOutlier({
      entity: topRoom.room,
      metric: 'Highest Room Load',
      value: `${topRoom.cases} cases`,
      benchmark: `${Math.round(snap.activeCount / Math.max(1, snap.roomStats.length))} avg/room`,
      impact: `${formatMoney(topRoom.margin)} margin`,
      severity: 'low',
      note: roomTurnAvg !== null ? `Avg turnover ${roomTurnAvg} min` : 'No logged turnovers'
    }));
  }
  if (laggingRoom && laggingRoom.room !== topRoom?.room) {
    outliers.push(buildOutlier({
      entity: laggingRoom.room,
      metric: 'Under-Utilized Suite',
      value: `${laggingRoom.cases} cases`,
      benchmark: `${topRoom?.cases || 0} peak room`,
      impact: `${roundTo(laggingRoom.mins / 60, 1)} OR hrs`,
      severity: 'medium',
      note: 'Candidate for block consolidation or open-pool backfill'
    }));
  }
  if (topSurgeon) {
    const surgTurnAvg = (topSurgeon.turnoverCount || 0) > 0
      ? roundTo(topSurgeon.turnover / topSurgeon.turnoverCount, 1)
      : null;
    outliers.push(buildOutlier({
      entity: topSurgeon.doctor,
      metric: 'Top Margin Contributor',
      value: formatMoney(topSurgeon.margin),
      benchmark: `${topSurgeon.cases} cases`,
      impact: surgTurnAvg !== null ? `${surgTurnAvg}m avg turnover` : 'No logged turnovers',
      severity: 'low',
      note: `Supplies + Implants: ${formatMoney(topSurgeon.supplies + topSurgeon.implants)}`
    }));
  }

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: snap.slowTurnoverCount > 3 ? 'P0' : 'P1',
      title: 'Compress >25 Min Room Turnovers via Parallel Prep',
      rationale: `${snap.slowTurnoverCount} cases exceeded 25-minute changeover (facility avg ${snap.avgTurnover} min), costing ~${formatMoney(slowTurnoverCost)} in idle OR run-rate and blocking add-on slots.`,
      quantifiedImpact: `Recover ${formatMoney(Math.max(1800, slowTurnoverCost))} & ${roundTo((snap.slowTurnoverCount * 8) / 60, 1)} OR hrs`,
      ownerRole: 'OR Charge Nurse / Peri-Op Lead',
      timeframe: 'Next 14 Days',
      playbookSteps: [
        'Audit the top 2 rooms with >25m turnover in Turnover Metrics & Delays.',
        'Stage next-case preference card trays in sterile core 20 minutes before Wheels-Out.',
        'Trigger automated turnover alert to EVS and anesthesia at skin-closure milestone.'
      ],
      targetTab: 'turnover_metrics',
      actionLabel: 'Inspect Turnover Metrics'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: 'Rebalance Under-Utilized OR Suites & Release Unfilled Blocks',
      rationale: laggingRoom
        ? `${laggingRoom.room} logged ${laggingRoom.cases} cases vs ${topRoom?.cases || 0} in ${topRoom?.room || 'OR 1'}, indicating uneven block density and avoidable staffed-hour drag.`
        : 'Align staffed shift denominators with historical surgeon block utilization.',
      quantifiedImpact: `Unlock ${formatMoney(Math.max(3750, Math.round(leakageDollars * 0.6 * 100) / 100))} / mo`,
      ownerRole: 'OR Scheduling Director',
      timeframe: 'This Month',
      playbookSteps: [
        'Review surgeon block fill rates and SBPI scores in Block Utilization & Rightsizing.',
        'Enforce 120-hour auto-release into Open Pool for blocks trending <60% booked.',
        'Consolidate low-volume afternoon cases to downstaff idle suites early.'
      ],
      targetTab: 'block_utilization',
      actionLabel: 'Open Block Utilization'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: snap.negativeMarginCount > 0 ? 'P0' : 'P1',
      title: 'Calibrate Case Durations & Prioritize High-Margin Backfill',
      rationale: `Current yield is ${formatMoney(snap.marginPerOrHour)}/OR-hr with ${snap.negativeMarginCount} negative-margin cases; tightening P75 duration booking and backfilling gaps protects prime-time EBITDA.`,
      quantifiedImpact: `+${formatMoney(Math.max(2500, snap.waitlistMargin || 3200))} monthly NOI`,
      ownerRole: 'ASC Administrator / Scheduler',
      timeframe: 'Ongoing Weekly',
      playbookSteps: [
        'Run CP-SAT Schedule Optimizer / Booking Accuracy to re-baseline P75 CPT durations.',
        'Promote >$1,500 margin waitlist cases into morning/mid-day gaps.',
        'Review negative-margin CPTs in Contribution Margin Engine for payer/supply fixes.'
      ],
      targetTab: tabId === 'cp_sat_optimizer' ? 'booking_accuracy' : 'cp_sat_optimizer',
      actionLabel: 'Run Schedule Optimizer'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: baseScore,
    healthStatus: getHealthStatus(baseScore),
    executiveThesis,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'Turnover Time (Wheels Out -> In)', current: `${snap.avgTurnover} min`, facilityTarget: '<= 20 min', industryBenchmark: '18 min', gapLabel: turnoverGap > 0 ? `+${turnoverGap} min slow` : 'At benchmark', status: snap.avgTurnover <= 20 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Margin per OR Hour', current: formatMoney(snap.marginPerOrHour), facilityTarget: '$1,250/hr', industryBenchmark: '$1,380/hr', gapLabel: snap.marginPerOrHour >= 1250 ? 'Above target' : `-${formatMoney(1250 - snap.marginPerOrHour)}/hr`, status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Est. Suite Occupancy', current: `${approxUtilPct}%`, facilityTarget: '75.0%', industryBenchmark: '78.0%', gapLabel: `${roundTo(approxUtilPct - 75, 1)}% vs target`, status: approxUtilPct >= 72 ? 'emerald' : 'amber' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

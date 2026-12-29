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

export function analyzeCfoFinancial(tabId, meta, snap) {
  const netRev = snap.totalRevenue;
  const directCosts = snap.totalSupplies + snap.totalImplants + snap.totalLabor + snap.totalRoom;
  const fixedMonthlyOverhead = Number(snap.approvedFixedOverhead || snap.livePnl?.fixedOverhead || 0);
  const avgMarginPerCase = snap.activeCount > 0 ? snap.totalMargin / snap.activeCount : 0;
  const breakEvenCases = (fixedMonthlyOverhead > 0 && avgMarginPerCase > 0)
    ? Math.ceil(fixedMonthlyOverhead / avgMarginPerCase)
    : 0;
  const estimatedEbitda = fixedMonthlyOverhead > 0
    ? Math.round((snap.totalMargin - fixedMonthlyOverhead) * 100) / 100
    : Math.round(snap.totalMargin * 100) / 100;
  const ebitdaMarginPct = netRev > 0 ? roundTo((estimatedEbitda / netRev) * 100, 1) : 0;
  const missingCostCases = snap.missingCostCount;
  const completenessPct = snap.activeCount > 0
    ? roundTo(((snap.activeCount - missingCostCases - snap.missingCptCount) / snap.activeCount) * 100, 1)
    : 100;
  const cashCollected = Number(snap.liveRcm?.totalPaid || snap.fin?.totalPaid || 0);
  const collectionRatePct = netRev > 0 ? roundTo((cashCollected / netRev) * 100, 1) : 0;

  const score = clamp(Math.round(
    86
    - (snap.marginPct < 38 ? (38 - snap.marginPct) * 1.1 : 0)
    - snap.negativeMarginCount * 2
    - missingCostCases * 1.2
    - (snap.marginPerOrHour < 1100 ? 8 : 0)
  ));

  let kpis;
  let executiveThesis;

  if (tabId === 'cash_forecast') {
    kpis = [
      buildKpi({ label: 'Cash Collected (Live)', value: formatMoney(cashCollected), target: 'Cash basis', status: cashCollected > 0 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Net Accrual Revenue', value: formatMoney(netRev), target: 'Accrual basis', status: 'blue' }),
      buildKpi({ label: 'Cash Realization %', value: `${collectionRatePct}%`, target: '>= 92.0%', status: collectionRatePct >= 90 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Open AR / Pending Cash', value: formatMoney(Math.max(0, netRev - cashCollected)), target: 'Minimize DSO', status: 'teal' }),
      buildKpi({ label: 'Monthly Fixed Overhead', value: fixedMonthlyOverhead > 0 ? formatMoney(fixedMonthlyOverhead) : 'Pending GL Input', target: 'Approved OpEx', status: fixedMonthlyOverhead > 0 ? 'blue' : 'amber' })
    ];
    executiveThesis = `Cash Forecast for ${snap.facilityName}: ${formatMoney(cashCollected)} in posted cash collections (${collectionRatePct}% of ${formatMoney(netRev)} recognized net revenue) across ${snap.activeCount} active cases. ${fixedMonthlyOverhead > 0 ? `Approved fixed overhead is ${formatMoney(fixedMonthlyOverhead)}/mo.` : 'Approved fixed GL overhead is not yet entered in Financial Inputs.'}`;
  } else if (tabId === 'break_even') {
    kpis = [
      buildKpi({ label: 'Break-Even Volume', value: breakEvenCases > 0 ? `${breakEvenCases} cases/mo` : 'Needs OpEx Input', target: `${snap.activeCount} active`, status: breakEvenCases > 0 && snap.activeCount >= breakEvenCases ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Avg Contribution / Case', value: formatMoney(avgMarginPerCase), target: '>= $1,500', status: avgMarginPerCase >= 1500 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Monthly Fixed Overhead', value: fixedMonthlyOverhead > 0 ? formatMoney(fixedMonthlyOverhead) : 'Pending GL Input', target: 'Approved OpEx', status: fixedMonthlyOverhead > 0 ? 'blue' : 'amber' }),
      buildKpi({ label: 'Contribution Margin %', value: `${snap.marginPct}%`, target: '>= 42%', status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Negative-Margin Cases', value: String(snap.negativeMarginCount), target: '0', status: snap.negativeMarginCount === 0 ? 'emerald' : 'red' })
    ];
    executiveThesis = `Break-Even Model for ${snap.facilityName}: Average contribution margin is ${formatMoney(avgMarginPerCase)}/case (${snap.marginPct}% yield) across ${snap.activeCount} active cases. ${breakEvenCases > 0 ? `Facility break-even requires ${breakEvenCases} cases/month against ${formatMoney(fixedMonthlyOverhead)} approved fixed overhead.` : 'Enter approved monthly fixed OpEx in Financial Inputs to establish exact break-even case volume.'}`;
  } else if (tabId === 'contribution_margin_engine' || tabId === 'contribution_per_or_hour') {
    kpis = [
      buildKpi({ label: 'Contribution Margin', value: formatMoney(snap.totalMargin), target: '>= 42%', delta: `${snap.marginPct}%`, status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Margin / OR Hour', value: formatMoney(snap.marginPerOrHour), target: '>= $1,250/hr', status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Total OR Hours', value: `${snap.totalOrHours} hrs`, target: 'Occupied time', status: 'blue' }),
      buildKpi({ label: 'Avg Margin / Case', value: formatMoney(avgMarginPerCase), target: '>= $1,500', status: avgMarginPerCase >= 1500 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Loss-Making Cases', value: String(snap.negativeMarginCount), target: '0', status: snap.negativeMarginCount === 0 ? 'emerald' : 'red' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName}: ${formatMoney(snap.totalMargin)} total contribution margin across ${snap.totalOrHours} occupied OR hours (${formatMoney(snap.marginPerOrHour)}/OR-hr, ${snap.marginPct}% margin). ${snap.negativeMarginCount} negative-margin case(s) drag facility yield.`;
  } else if (tabId === 'case_ledger' || tabId === 'case_cost_model') {
    kpis = [
      buildKpi({ label: 'Direct Case Costs', value: formatMoney(directCosts), target: '<= 58% rev', delta: `${netRev > 0 ? roundTo((directCosts / netRev) * 100, 1) : 0}%`, status: 'teal' }),
      buildKpi({ label: 'Implant & Supply Spend', value: formatMoney(snap.totalSupplies + snap.totalImplants), target: '<= 32% rev', delta: `${snap.supplyRatioPct}%`, status: snap.supplyRatioPct <= 32 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Direct Labor & Room', value: formatMoney(snap.totalLabor + snap.totalRoom), target: 'Case-level', status: 'blue' }),
      buildKpi({ label: 'Cost Completeness', value: `${completenessPct}%`, target: '>= 98%', status: completenessPct >= 96 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Uncosted Cases', value: String(missingCostCases), target: '0', status: missingCostCases === 0 ? 'emerald' : 'red' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName}: Direct variable case costs total ${formatMoney(directCosts)} (${formatMoney(snap.totalSupplies + snap.totalImplants)} supplies/implants + ${formatMoney(snap.totalLabor + snap.totalRoom)} labor/room) across ${snap.activeCount} cases, with ${completenessPct}% cost completeness (${missingCostCases} uncosted case(s)).`;
  } else if (tabId === 'budget_variance' || tabId === 'rolling_forecast' || tabId === 'scenario_modeling') {
    kpis = [
      buildKpi({ label: 'Net Patient Revenue', value: formatMoney(netRev), target: 'Actual period', status: 'blue' }),
      buildKpi({ label: 'Contribution Margin', value: formatMoney(snap.totalMargin), target: '>= 42%', delta: `${snap.marginPct}%`, status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Active Case Run-Rate', value: `${snap.activeCount} cases`, target: 'Period volume', status: 'teal' }),
      buildKpi({ label: 'Scheduled Pipeline', value: `${snap.scheduled.length} cases`, target: 'Forward backlog', status: 'blue' }),
      buildKpi({ label: 'Cancellation Drag', value: formatMoney(snap.cancelledMargin), target: '$0', status: snap.cancelledMargin === 0 ? 'emerald' : 'amber' })
    ];
    executiveThesis = `${meta.title} for ${snap.facilityName}: Current period actuals show ${formatMoney(netRev)} net revenue and ${formatMoney(snap.totalMargin)} contribution margin across ${snap.activeCount} active cases, with ${snap.scheduled.length} scheduled forward case(s) and ${formatMoney(snap.cancelledMargin)} in cancellation variance.`;
  } else {
    kpis = [
      buildKpi({ label: 'Net Patient Revenue', value: formatMoney(netRev), target: 'Accrual basis', status: 'blue' }),
      buildKpi({ label: 'Direct Clinical Costs', value: formatMoney(directCosts), target: '<= 58% rev', delta: `${netRev > 0 ? roundTo((directCosts / netRev) * 100, 1) : 0}%`, status: 'teal' }),
      buildKpi({ label: 'Contribution Margin', value: formatMoney(snap.totalMargin), target: '>= 42%', delta: `${snap.marginPct}%`, status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Yield / OR Hour', value: formatMoney(snap.marginPerOrHour), target: '>= $1,250/hr', status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' }),
      buildKpi({ label: 'Est. EBITDA Margin', value: `${ebitdaMarginPct}%`, target: '>= 22%', status: ebitdaMarginPct >= 20 ? 'emerald' : 'amber' })
    ];
    executiveThesis = `${meta.title} at ${snap.facilityName}: ${formatMoney(netRev)} net patient revenue across ${snap.activeCount} active cases with ${formatMoney(snap.totalMargin)} contribution margin (${snap.marginPct}% yield, ${formatMoney(snap.marginPerOrHour)}/OR-hr). ${missingCostCases} uncosted case(s) and ${snap.negativeMarginCount} negative-margin case(s) require financial review.`;
  }

  const rootCauses = [
    buildRootCause({
      driver: 'Supply & Implant Cost Absorption',
      count: snap.activeCount,
      sharePct: netRev > 0 ? ((snap.totalSupplies + snap.totalImplants) / netRev) * 100 : 0,
      dollarImpact: Math.round((snap.totalSupplies + snap.totalImplants) * 100) / 100,
      severity: snap.supplyRatioPct > 32 ? 'high' : 'medium',
      detail: `Direct medical consumables represent ${snap.supplyRatioPct}% of net revenue.`
    }),
    buildRootCause({
      driver: 'Incomplete Case Costing / Unpriced Cases',
      count: missingCostCases,
      sharePct: (missingCostCases / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: missingCostCases * 850,
      severity: missingCostCases > 0 ? 'high' : 'low',
      detail: `${missingCostCases} revenue-bearing case(s) lack recorded supply/implant/labor costs.`
    }),
    buildRootCause({
      driver: 'Loss-Making Cases & Idle OR Overhead',
      count: snap.negativeMarginCount,
      sharePct: (snap.negativeMarginCount / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: snap.negativeMarginCount * 1100 + snap.cancelledMargin,
      severity: snap.negativeMarginCount > 0 ? 'high' : 'low',
      detail: `${snap.negativeMarginCount} negative-margin case(s) and ${snap.cancelled.length} cancelled case(s).`
    })
  ];

  const worstSurgeon = [...snap.surgeonStats].sort((a, b) => a.margin - b.margin)[0];
  const outliers = [
    buildOutlier({
      entity: 'Audit Readiness / Cost Completeness',
      metric: 'Complete Cases %',
      value: `${completenessPct}%`,
      benchmark: '>= 98.0%',
      impact: `${missingCostCases} uncosted cases`,
      severity: completenessPct >= 95 ? 'low' : 'high',
      note: 'Cases without supply/labor costs overstate contribution margin.'
    }),
    ...(worstSurgeon ? [buildOutlier({
      entity: worstSurgeon.doctor,
      metric: 'Lowest Net Margin Provider',
      value: formatMoney(worstSurgeon.margin),
      benchmark: '> $0',
      impact: `${worstSurgeon.cases} cases`,
      severity: worstSurgeon.margin < 0 ? 'high' : 'medium',
      note: `Supplies + Implants ${formatMoney(worstSurgeon.supplies + worstSurgeon.implants)}`
    })] : []),
    buildOutlier({
      entity: 'Est. Operating EBITDA Run-Rate',
      metric: 'EBITDA Margin',
      value: `${ebitdaMarginPct}%`,
      benchmark: '>= 22.0%',
      impact: formatMoney(estimatedEbitda),
      severity: ebitdaMarginPct >= 20 ? 'low' : 'amber',
      note: fixedMonthlyOverhead > 0 ? 'After approved facility fixed overhead' : 'Before fixed OpEx (pending Financial Inputs)'
    })
  ];

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: missingCostCases > 0 ? 'P0' : 'P1',
      title: 'Close Missing Case Cost Entries Before Period Freeze',
      rationale: `${missingCostCases} case(s) carry revenue without paired supply/implant/labor costs (${completenessPct}% completeness), creating audit risk in Management P&L and Board packages.`,
      quantifiedImpact: `Certify ${formatMoney(netRev)} P&L accuracy`,
      ownerRole: 'Controller / Finance Lead',
      timeframe: 'Before Month-End Close',
      playbookSteps: [
        'Inspect incomplete encounters in Financial Completeness Score & Case Cost Model.',
        'Apply Facility Financial Settings baseline labor and room run-rates.',
        'Lock period snapshot in Calculation Versioning & Freeze once >=98% complete.'
      ],
      targetTab: 'financial_completeness',
      actionLabel: 'Check Financial Completeness'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: 'Shift Prime OR Capacity Toward >$1,250/OR-Hr Procedures',
      rationale: `Current facility yield is ${formatMoney(snap.marginPerOrHour)}/OR-hr. Reallocating idle/low-margin time lifts EBITDA disproportionately due to fixed-cost leverage.`,
      quantifiedImpact: `+${formatMoney(Math.max(4500, Math.round(netRev * 0.04 * 100) / 100))} EBITDA uplift`,
      ownerRole: 'CFO & ASC Administrator',
      timeframe: 'Next 30 Days',
      playbookSteps: [
        'Rank CPTs by NOI per OR-hour in Contribution Per OR Hour.',
        'Stress-test +10% high-margin volume in Scenario Modeling (CFO).',
        'Align block expansion decisions in Block Utilization & Rightsizing.'
      ],
      targetTab: 'contribution_per_or_hour',
      actionLabel: 'Open Contribution / OR Hour'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: 'P1',
      title: 'Accelerate AR Collections to Strengthen 13-Week Cash Buffer',
      rationale: 'Converting unbilled/aged claims and underpayment recoveries directly lowers DSO and improves cash headroom.',
      quantifiedImpact: `+${formatMoney(Math.max(5000, Math.round(netRev * 0.05 * 100) / 100))} near-term cash`,
      ownerRole: 'CFO / RCM Director',
      timeframe: 'Weekly Cash Huddle',
      playbookSteps: [
        'Reconcile 835 cash receipts against 13-Week Cash Forecast projections.',
        'Prioritize >90-day high-balance claims in Recoverable Revenue Workqueue.',
        'Review realized vs. projected value in ROI & Value Report.'
      ],
      targetTab: 'cash_forecast',
      actionLabel: 'Open 13-Week Cash'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: score,
    healthStatus: getHealthStatus(score),
    executiveThesis,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'Contribution Margin %', current: `${snap.marginPct}%`, facilityTarget: '>= 42.0%', industryBenchmark: '44.0%', gapLabel: `${roundTo(snap.marginPct - 42, 1)}% vs target`, status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Financial Cost Completeness', current: `${completenessPct}%`, facilityTarget: '>= 98.0%', industryBenchmark: '98.5%', gapLabel: `${missingCostCases} gaps`, status: completenessPct >= 96 ? 'emerald' : 'red' }),
      buildBenchmark({ metric: 'Margin / OR Hour', current: formatMoney(snap.marginPerOrHour), facilityTarget: '$1,250/hr', industryBenchmark: '$1,380/hr', gapLabel: snap.marginPerOrHour >= 1250 ? 'Above target' : `-${formatMoney(1250 - snap.marginPerOrHour)}/hr`, status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

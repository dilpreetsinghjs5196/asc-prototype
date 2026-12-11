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
  const fixedMonthlyOverhead = 145000;
  const avgMarginPerCase = snap.activeCount > 0 ? snap.totalMargin / snap.activeCount : 1500;
  const breakEvenCases = avgMarginPerCase > 0 ? Math.ceil(fixedMonthlyOverhead / avgMarginPerCase) : 0;
  const estimatedEbitda = Math.round(snap.totalMargin - fixedMonthlyOverhead * 0.45);
  const ebitdaMarginPct = netRev > 0 ? roundTo((estimatedEbitda / netRev) * 100, 1) : 0;
  const missingCostCases = snap.missingCostCount;
  const completenessPct = snap.activeCount > 0
    ? roundTo(((snap.activeCount - missingCostCases - snap.missingCptCount) / snap.activeCount) * 100, 1)
    : 100;

  const score = clamp(Math.round(
    86
    - (snap.marginPct < 38 ? (38 - snap.marginPct) * 1.1 : 0)
    - snap.negativeMarginCount * 2
    - missingCostCases * 1.2
    - (snap.marginPerOrHour < 1100 ? 8 : 0)
  ));

  const kpis = [
    buildKpi({ label: 'Net Patient Revenue', value: formatMoney(netRev), target: 'Accrual basis', status: 'blue' }),
    buildKpi({ label: 'Direct Clinical Costs', value: formatMoney(directCosts), target: '<= 58% rev', delta: `${netRev > 0 ? roundTo((directCosts / netRev) * 100, 1) : 0}%`, status: 'teal' }),
    buildKpi({ label: 'Contribution Margin', value: formatMoney(snap.totalMargin), target: '>= 42%', delta: `${snap.marginPct}%`, status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Yield / OR Hour', value: formatMoney(snap.marginPerOrHour), target: '>= $1,250/hr', status: snap.marginPerOrHour >= 1250 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Break-Even Volume', value: `${breakEvenCases} cases/mo`, target: `${snap.activeCount} active`, status: snap.activeCount >= breakEvenCases ? 'emerald' : 'amber' })
  ];

  const rootCauses = [
    buildRootCause({
      driver: 'Supply & Implant Cost Absorption',
      count: snap.activeCount,
      sharePct: netRev > 0 ? ((snap.totalSupplies + snap.totalImplants) / netRev) * 100 : 0,
      dollarImpact: Math.round(snap.totalSupplies + snap.totalImplants),
      severity: snap.supplyRatioPct > 32 ? 'high' : 'medium',
      detail: `Direct medical consumables represent ${snap.supplyRatioPct}% of net revenue.`
    }),
    buildRootCause({
      driver: 'Incomplete Case Costing / Unpriced Cases',
      count: missingCostCases,
      sharePct: (missingCostCases / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: missingCostCases * 850,
      severity: missingCostCases > 0 ? 'high' : 'low',
      detail: `${missingCostCases} revenue-bearing case(s) lack recorded supply/implant/labor costs, skewing true EBITDA.`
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
      note: 'After prorated facility fixed overhead'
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
      rationale: `Current facility yield is ${formatMoney(snap.marginPerOrHour)}/OR-hr against ${breakEvenCases} monthly break-even cases. Reallocating idle/low-margin time lifts EBITDA disproportionately due to fixed-cost leverage.`,
      quantifiedImpact: `+${formatMoney(Math.max(4500, Math.round(netRev * 0.04)))} EBITDA uplift`,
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
      rationale: 'Converting unbilled/aged claims and underpayment recoveries directly lowers DSO and improves debt covenant headroom.',
      quantifiedImpact: `+${formatMoney(Math.max(5000, Math.round(netRev * 0.05)))} near-term cash`,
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
    executiveThesis: `${snap.facilityName} generated ${formatMoney(netRev)} in net patient revenue across ${snap.activeCount} active cases with ${formatMoney(snap.totalMargin)} contribution margin (${snap.marginPct}% yield, ${formatMoney(snap.marginPerOrHour)}/OR-hr). Break-even sits near ${breakEvenCases} cases/month, while ${missingCostCases} uncosted case(s) and ${snap.negativeMarginCount} negative-margin case(s) represent immediate governance priorities.`,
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

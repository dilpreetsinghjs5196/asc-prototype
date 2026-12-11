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

export function analyzePayerAndVendor(tabId, meta, snap) {
  const highMarginCpts = snap.cptStats.filter((c) => c.margin > 0).length;
  const negCpts = snap.cptStats.filter((c) => c.margin < 0);
  const estUnderpaymentLeak = Math.round(snap.totalRevenue * 0.032);
  const estVendorSpread = Math.round(snap.totalImplants * 0.11);
  const avgReimbPerCase = snap.activeCount > 0 ? Math.round(snap.totalRevenue / snap.activeCount) : 0;

  const score = clamp(Math.round(
    84
    - negCpts.length * 4
    - (snap.highImplantCount * 1.5)
    - (snap.marginPct < 38 ? (38 - snap.marginPct) * 0.9 : 0)
  ));

  const kpis = [
    buildKpi({ label: 'Avg Net Reimb / Case', value: formatMoney(avgReimbPerCase), target: '>= $3,200', status: avgReimbPerCase >= 3000 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Active CPT Portfolio', value: String(snap.cptStats.length || snap.cptRows.length), target: `${highMarginCpts} profitable`, status: 'blue' }),
    buildKpi({ label: 'Est. Contract Leakage', value: formatMoney(estUnderpaymentLeak), target: '< 1.5% rev', status: estUnderpaymentLeak > 5000 ? 'amber' : 'emerald' }),
    buildKpi({ label: 'Vendor Construct Spread', value: formatMoney(estVendorSpread), target: '< 5% spend', status: estVendorSpread > 3000 ? 'amber' : 'emerald' }),
    buildKpi({ label: 'Negative-Margin CPTs', value: String(negCpts.length), target: '0', status: negCpts.length === 0 ? 'emerald' : 'red' })
  ];

  const rootCauses = [
    buildRootCause({
      driver: 'Below-Contract Payer Adjudication & Missing Carve-Outs',
      count: Math.max(1, Math.round(snap.activeCount * 0.06)),
      sharePct: 45,
      dollarImpact: estUnderpaymentLeak,
      severity: 'high',
      detail: 'Estimated ~3.2% contractual allowed-fee leakage from MPPR misapplication and unbilled implant carve-outs.'
    }),
    buildRootCause({
      driver: 'Cross-Vendor Implant Price Dispersion',
      count: Math.max(1, snap.highImplantCount),
      sharePct: 35,
      dollarImpact: estVendorSpread,
      severity: snap.highImplantCount > 0 ? 'high' : 'medium',
      detail: 'Equivalent clinical constructs billed at higher non-preferred vendor contract tiers.'
    }),
    buildRootCause({
      driver: 'Commercial Payer Denial Friction & Days-to-Pay Lag',
      count: Math.max(1, Math.round(snap.activeCount * 0.05)),
      sharePct: 20,
      dollarImpact: Math.round(snap.totalRevenue * 0.018),
      severity: 'medium',
      detail: 'Medical necessity/prior-auth denials concentrated in high-value orthopedic and spine CPTs.'
    })
  ];

  const topCpt = [...snap.cptStats].sort((a, b) => b.rev - a.rev)[0];
  const outliers = [
    ...(negCpts.slice(0, 2).map((c) => buildOutlier({
      entity: `CPT ${c.code}`,
      metric: 'Negative Net Margin',
      value: formatMoney(c.margin),
      benchmark: '> $0',
      impact: `${c.cases} cases`,
      severity: 'high',
      note: 'Requires contract rate lift or implant cap'
    }))),
    ...(topCpt ? [buildOutlier({
      entity: `CPT ${topCpt.code}`,
      metric: 'Top Revenue Procedure',
      value: formatMoney(topCpt.rev),
      benchmark: `${topCpt.cases} cases`,
      impact: `Margin ${formatMoney(topCpt.margin)}`,
      severity: 'low',
      note: 'Prioritize contract escalator & carve-out protection'
    })] : [])
  ];

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: 'P0',
      title: 'Target Top Commercial Payers for Implant Carve-Out & Fee Escalators',
      rationale: `Contractual underpayment and absent device carve-outs account for ~${formatMoney(estUnderpaymentLeak)} in recoverable margin across current volume.`,
      quantifiedImpact: `Capture ${formatMoney(estUnderpaymentLeak)} / period`,
      ownerRole: 'Managed Care / Revenue Director',
      timeframe: 'Next 30 Days',
      playbookSteps: [
        'Pull Grade C/D/F payers in Payer Intelligence and Contract Performance.',
        'Extract underpaid CPT lines where reimbursement falls below 110% of Medicare ASC rates.',
        'Submit formal fee-schedule dispute & renewal renegotiation packet prior to evergreen notice deadline.'
      ],
      targetTab: 'payer_contract_performance',
      actionLabel: 'Review Contract Performance'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: 'Standardize High-Spread Implant Constructs via Dual-Vendor Caps',
      rationale: `Implant spend of ${formatMoney(snap.totalImplants)} carries ~${formatMoney(estVendorSpread)} in cross-vendor price dispersion across equivalent SKUs.`,
      quantifiedImpact: `Save ${formatMoney(estVendorSpread)} annually`,
      ownerRole: 'Value Analysis Committee / CFO',
      timeframe: '30–45 Days',
      playbookSteps: [
        'Compare lowest contracted vendor tiers in Vendor Cost Comparison.',
        'Share surgeon-specific price spread briefs with top-volume orthopedic/spine surgeons.',
        'Lock capitated construct pricing on renewal with primary vendor.'
      ],
      targetTab: 'vendor_cost_comparison',
      actionLabel: 'Open Vendor Comparison'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: 'P1',
      title: 'Eliminate Prior-Auth Denials on High-Friction CPT Codes',
      rationale: 'CPT-level denial spikes tie up working capital and push DSO above the 35-day ASC benchmark.',
      quantifiedImpact: `Accelerate ${formatMoney(Math.round(snap.totalRevenue * 0.04))} cash flow`,
      ownerRole: 'Billing & Prior-Auth Lead',
      timeframe: 'This Week',
      playbookSteps: [
        'Identify top denied CPT + Payer pairs in CPT Denial & Payment Performance.',
        'Embed payer-specific prior-auth checklists into Surgical Case Log scheduling.',
        'Batch-appeal underpaid MPPR and device-intensive claims.'
      ],
      targetTab: 'cpt_denial_payment',
      actionLabel: 'Inspect CPT Denials'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: score,
    healthStatus: getHealthStatus(score),
    executiveThesis: `At ${snap.facilityName}, average net reimbursement is ${formatMoney(avgReimbPerCase)} per case across ${snap.cptStats.length || snap.cptRows.length} active procedures (${negCpts.length} negative-margin). Estimated payer contract leakage (${formatMoney(estUnderpaymentLeak)}) and cross-vendor implant spread (${formatMoney(estVendorSpread)}) total ${formatMoney(estUnderpaymentLeak + estVendorSpread)} in actionable contract and sourcing upside.`,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'Contribution Margin %', current: `${snap.marginPct}%`, facilityTarget: '>= 42.0%', industryBenchmark: '44.0%', gapLabel: `${roundTo(snap.marginPct - 42, 1)}% vs target`, status: snap.marginPct >= 40 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Implant % of Net Revenue', current: `${snap.totalRevenue > 0 ? roundTo((snap.totalImplants / snap.totalRevenue) * 100, 1) : 0}%`, facilityTarget: '<= 18.0%', industryBenchmark: '16.5%', gapLabel: 'Monitor high-cost cases', status: snap.highImplantCount === 0 ? 'emerald' : 'amber' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

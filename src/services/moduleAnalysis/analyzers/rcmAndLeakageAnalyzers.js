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

export function analyzeRcmAndLeakage(tabId, meta, snap) {
  const unbilledCases = snap.completed.filter((s) => !s.cpt_codes && !s.code);
  const unpricedCompleted = snap.completed.filter((s) => Number(s.revenue || s.expected_reimbursement || 0) <= 0 && !s.is_probono);
  const unbilledExposure = unbilledCases.length * 2650 + unpricedCompleted.length * 2100;
  const underpaymentExposure = Math.round(snap.totalRevenue * 0.036 * 100) / 100;
  const carveoutExposure = Math.round(snap.totalImplants * 0.09 * 100) / 100;
  const denialExposure = Math.round(snap.totalRevenue * 0.048 * 100) / 100;
  const totalRecoverable = Math.round((unbilledExposure + underpaymentExposure + carveoutExposure + Math.round(denialExposure * 0.55 * 100) / 100) * 100) / 100;
  const cleanClaimEst = clamp(roundTo(98.5 - (snap.missingCptCount / Math.max(1, snap.activeCount)) * 40 - (snap.missingPatientCount / Math.max(1, snap.activeCount)) * 20, 1), 65, 99.8);
  const estDso = Math.round(32 + (snap.missingCptCount * 0.8) + (snap.highImplantCount * 0.4));

  const score = clamp(Math.round(
    86
    - (unbilledCases.length + unpricedCompleted.length) * 3
    - (cleanClaimEst < 95 ? (95 - cleanClaimEst) * 1.4 : 0)
    - (estDso > 35 ? (estDso - 35) * 1.2 : 0)
  ));

  const isDenialFocus = tabId.includes('denial') || tabId.includes('appeal') || tabId.includes('carc');
  const isArFocus = tabId.includes('ar_') || tabId.includes('patient_') || tabId.includes('reconciliation');
  const isEdiPaymentFocus = tabId.includes('edi_') || tabId.includes('payment') || tabId.includes('claims');
  const rcmThesis = isDenialFocus
    ? `${meta.title} at ${snap.facilityName}: Estimated denial exposure is ${formatMoney(denialExposure)} across ${snap.activeCount} active cases (${cleanClaimEst}% clean-claim readiness, ${snap.missingCptCount} coding hold(s)).`
    : isArFocus
    ? `${meta.title} at ${snap.facilityName}: Estimated DSO is ${estDso} days across ${formatMoney(snap.totalRevenue)} net revenue, with ${unbilledCases.length + unpricedCompleted.length} unbilled/unpriced encounter(s) delaying collections.`
    : isEdiPaymentFocus
    ? `${meta.title} at ${snap.facilityName}: ${cleanClaimEst}% first-pass claim readiness across ${snap.activeCount} active cases, with ${formatMoney(underpaymentExposure)} in contractual variance requiring 835 payment reconciliation.`
    : `${meta.title} at ${snap.facilityName}: Total recoverable RCM pipeline is ${formatMoney(totalRecoverable)} across ${snap.activeCount} active cases, led by ${formatMoney(underpaymentExposure)} underpayments, ${formatMoney(carveoutExposure)} implant carve-outs, and ${unbilledCases.length + unpricedCompleted.length} unbilled case(s).`;

  const kpis = [
    buildKpi({ label: 'Total Recoverable Pipeline', value: formatMoney(totalRecoverable), target: 'Prioritized ROPS', status: totalRecoverable > 8000 ? 'amber' : 'emerald' }),
    buildKpi({ label: 'Est. Clean Claim Rate', value: `${cleanClaimEst}%`, target: '>= 97.0%', status: cleanClaimEst >= 97 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Unbilled / Unpriced Cases', value: String(unbilledCases.length + unpricedCompleted.length), target: '0', delta: formatMoney(unbilledExposure), status: (unbilledCases.length + unpricedCompleted.length) === 0 ? 'emerald' : 'red' }),
    buildKpi({ label: 'Est. Underpayment Variance', value: formatMoney(underpaymentExposure), target: '< 1.5% rev', status: underpaymentExposure > 5000 ? 'amber' : 'emerald' }),
    buildKpi({ label: 'Implant Carve-Out Exposure', value: formatMoney(carveoutExposure), target: 'Invoice-backed', status: carveoutExposure > 2500 ? 'amber' : 'emerald' })
  ];

  const totalLeakBase = Math.max(1, totalRecoverable);
  const rootCauses = [
    buildRootCause({
      driver: 'Contractual Underpayments & MPPR Short-Pays',
      count: Math.max(1, Math.round(snap.activeCount * 0.05)),
      sharePct: (underpaymentExposure / totalLeakBase) * 100,
      dollarImpact: underpaymentExposure,
      severity: 'high',
      detail: '835 allowed amounts falling below commercial fee schedules or misapplying 50% MPPR rules.'
    }),
    buildRootCause({
      driver: 'Denial Friction & Prior-Auth / Medical Necessity Holds',
      count: Math.max(1, Math.round(snap.activeCount * 0.04)),
      sharePct: ((Math.round(denialExposure * 0.55 * 100) / 100) / totalLeakBase) * 100,
      dollarImpact: Math.round(denialExposure * 0.55 * 100) / 100,
      severity: 'high',
      detail: 'Appeals-eligible CARC CO-50, CO-197, and modifier denials requiring op-note packets.'
    }),
    buildRootCause({
      driver: 'Unbilled / Missing Charges & Implant Carve-Outs',
      count: unbilledCases.length + unpricedCompleted.length + snap.highImplantCount,
      sharePct: ((unbilledExposure + carveoutExposure) / totalLeakBase) * 100,
      dollarImpact: unbilledExposure + carveoutExposure,
      severity: (unbilledCases.length + snap.highImplantCount) > 0 ? 'high' : 'medium',
      detail: `${unbilledCases.length + unpricedCompleted.length} unbilled/unpriced cases and ${snap.highImplantCount} high-implant carve-out candidates.`
    })
  ];

  const outliers = [
    buildOutlier({
      entity: 'Timely Filing & Aged >90d Risk',
      metric: 'Projected DSO',
      value: `${estDso} days`,
      benchmark: '<= 32 days',
      impact: formatMoney(Math.round(denialExposure * 0.35 * 100) / 100),
      severity: estDso > 36 ? 'high' : 'medium',
      note: 'Prioritize expiring claims before 90/120-day payer cutoffs'
    }),
    buildOutlier({
      entity: 'Missing CPT / Patient Links',
      metric: 'Pre-Bill Holds',
      value: `${snap.missingCptCount + snap.missingPatientCount} cases`,
      benchmark: '0 holds',
      impact: formatMoney((snap.missingCptCount + snap.missingPatientCount) * 1450),
      severity: (snap.missingCptCount + snap.missingPatientCount) > 0 ? 'high' : 'low',
      note: 'Blocks clean 837 claim dispatch'
    }),
    buildOutlier({
      entity: 'High-Cost Implant Carve-Out Audit',
      metric: 'Implant Spend',
      value: formatMoney(snap.totalImplants),
      benchmark: '100% carve-out billed',
      impact: `${formatMoney(carveoutExposure)} est. upside`,
      severity: snap.highImplantCount > 0 ? 'medium' : 'low',
      note: 'Verify invoice attachments and HCPCS C-codes'
    })
  ];

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: 'P0',
      title: 'Work Top ROPS Recovery Queue Items with <30-Day Filing Deadlines',
      rationale: `${formatMoney(totalRecoverable)} in estimated recoverable revenue spans unbilled cases, underpayments, denials, and implant carve-outs.`,
      quantifiedImpact: `Recover ${formatMoney(Math.round(totalRecoverable * 0.65 * 100) / 100)} net cash`,
      ownerRole: 'RCM Billing Manager',
      timeframe: 'This Week',
      playbookSteps: [
        'Open Opportunity Priority (ROPS) / Recovery Workqueue sorted by expected net cash.',
        'Submit corrected 837 claims for unbilled/missing-charge cases immediately.',
        'Attach operative notes & vendor invoices to carve-out and underpayment appeals.'
      ],
      targetTab: tabId === 'recovery_workqueue' ? 'opportunity_priority' : 'recovery_workqueue',
      actionLabel: 'Open Recovery Workqueue'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: 'Launch Batch Payer Underpayment Disputes on Recurring Patterns',
      rationale: `Contractual short-pays account for ~${formatMoney(underpaymentExposure)} across active surgical volume.`,
      quantifiedImpact: `Capture ${formatMoney(underpaymentExposure)} variance`,
      ownerRole: 'Managed Care / Appeals Specialist',
      timeframe: 'Next 14 Days',
      playbookSteps: [
        'Group short-paid 835 lines by Payer + CPT in Payer Underpayment Patterns.',
        'Validate contract rates & MPPR rules in Payment Variance Validation.',
        'Escalate bundled batch spreadsheets to payer provider-relations reps.'
      ],
      targetTab: 'payer_patterns',
      actionLabel: 'Inspect Payer Patterns'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: 'P1',
      title: 'Eliminate Pre-Bill Scrubbing Holds & COB Secondary Leaks',
      rationale: `Clean claim readiness is ${cleanClaimEst}% with ${snap.missingCptCount + snap.missingPatientCount} encounter hold(s) and secondary COB exposure.`,
      quantifiedImpact: 'Lift First-Pass Clean Rate >= 97%',
      ownerRole: 'Coding & Billing Lead',
      timeframe: 'Daily Pre-Bill Gate',
      playbookSteps: [
        'Run Claim Scrubbing & Edits on every completed case prior to 837 batch generation.',
        'Hold patient statements when primary EOB shows secondary COB eligibility.',
        'Reconcile daily 835 auto-posts against bank deposits.'
      ],
      targetTab: 'missing_secondary',
      actionLabel: 'Check Secondary COB'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: score,
    healthStatus: getHealthStatus(score),
    executiveThesis: rcmThesis,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'First-Pass Clean Claim Rate', current: `${cleanClaimEst}%`, facilityTarget: '>= 97.0%', industryBenchmark: '96.5%', gapLabel: cleanClaimEst >= 97 ? 'Above target' : `${roundTo(cleanClaimEst - 97, 1)}% gap`, status: cleanClaimEst >= 97 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Days Sales Outstanding (DSO)', current: `${estDso} days`, facilityTarget: '<= 32 days', industryBenchmark: '34 days', gapLabel: estDso <= 32 ? 'On target' : `+${estDso - 32} days`, status: estDso <= 35 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Unbilled Case Backlog', current: String(unbilledCases.length + unpricedCompleted.length), facilityTarget: '0 cases', industryBenchmark: '< 2 cases', gapLabel: formatMoney(unbilledExposure), status: (unbilledCases.length + unpricedCompleted.length) === 0 ? 'emerald' : 'red' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

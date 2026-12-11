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

export function analyzeAiGovernance(tabId, meta, snap) {
  const highImpactActions =
    (snap.cancelled.length > 0 ? 1 : 0)
    + (snap.slowTurnoverCount > 2 ? 1 : 0)
    + (snap.highImplantCount > 0 ? 1 : 0)
    + (snap.missingCptCount > 0 ? 1 : 0)
    + (snap.negativeMarginCount > 0 ? 1 : 0);

  const addressableValue =
    snap.cancelledMargin
    + snap.slowTurnoverCount * 420
    + Math.round(snap.totalImplants * 0.08)
    + snap.missingCptCount * 1400
    + Math.round(snap.totalRevenue * 0.03);

  const groundingPct = snap.activeCount > 0
    ? roundTo(((snap.activeCount - snap.missingCptCount - snap.missingCostCount) / snap.activeCount) * 100, 1)
    : 100;

  const hasProxyWarning = !snap.facilityName;
  const score = clamp(Math.round(
    90
    - (groundingPct < 95 ? (95 - groundingPct) * 0.8 : 0)
    - (highImpactActions * 2.5)
    - (hasProxyWarning ? 8 : 0)
  ));

  const kpis = [
    buildKpi({ label: 'Addressable Action Value', value: formatMoney(addressableValue), target: 'NBFA pipeline', status: 'teal' }),
    buildKpi({ label: 'Deterministic Grounding', value: `${groundingPct}%`, target: '>= 98.0%', status: groundingPct >= 95 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Active Operational Signals', value: String(highImpactActions), target: 'Actionable queues', status: highImpactActions > 2 ? 'amber' : 'emerald' }),
    buildKpi({ label: 'PHI Redaction Policy', value: 'Safe Harbor', target: '18-identifier scrub', status: 'emerald' }),
    buildKpi({ label: 'HITL Quorum Gate', value: 'Required', target: 'Dual-key >$5k', status: 'emerald' })
  ];

  const rootCauses = [
    buildRootCause({
      driver: 'Unworked High-ROI Operational Signals',
      count: highImpactActions,
      sharePct: 50,
      dollarImpact: addressableValue,
      severity: highImpactActions >= 3 ? 'high' : 'medium',
      detail: 'Live facility telemetry indicates open scheduling, implant, and RCM recovery actions awaiting approval.'
    }),
    buildRootCause({
      driver: 'Data Grounding Gaps Affecting AI Precision',
      count: snap.missingCptCount + snap.missingCostCount,
      sharePct: 30,
      dollarImpact: (snap.missingCptCount + snap.missingCostCount) * 900,
      severity: (snap.missingCptCount + snap.missingCostCount) > 0 ? 'high' : 'low',
      detail: `${snap.missingCptCount} uncoded and ${snap.missingCostCount} uncosted cases limit deterministic citation coverage.`
    }),
    buildRootCause({
      driver: 'Human Approval & Outcome Attribution Latency',
      count: Math.max(1, snap.waitlist.length),
      sharePct: 20,
      dollarImpact: Math.round(addressableValue * 0.25),
      severity: 'medium',
      detail: 'Approved recommendations require closed-loop outcome attribution against 835/case ledger baselines.'
    })
  ];

  const outliers = [
    buildOutlier({
      entity: 'AI Numeric Grounding Guard',
      metric: 'Source Data Coverage',
      value: `${groundingPct}%`,
      benchmark: '>= 98.0%',
      impact: `${snap.missingCptCount + snap.missingCostCount} incomplete cases`,
      severity: groundingPct >= 95 ? 'low' : 'high',
      note: 'Zero generative arithmetic enforced across tool-gated answers'
    }),
    buildOutlier({
      entity: 'Top Addressable Opportunity',
      metric: 'Implant + OR + RCM Uplift',
      value: formatMoney(addressableValue),
      benchmark: 'Route to NBFA queue',
      impact: `${highImpactActions} active triggers`,
      severity: highImpactActions > 0 ? 'medium' : 'low',
      note: 'Ready for Human-in-the-Loop approval & Decision Ledger tracking'
    })
  ];

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: 'P0',
      title: 'Execute Top-Ranked Next Best Financial Actions with HITL Signoff',
      rationale: `${formatMoney(addressableValue)} in quantified operational upside is sitting across OR turnover, implant variance, and RCM leakage signals.`,
      quantifiedImpact: `Capture ${formatMoney(Math.round(addressableValue * 0.6))} realized uplift`,
      ownerRole: 'ASC Administrator & CFO',
      timeframe: 'This Week',
      playbookSteps: [
        'Review prioritized recommendations in Next Best Action (NBFA) with evidence citations.',
        'Approve P0 actions through Human Approval Workflow (dual-key for >$5,000 impact).',
        'Verify realized cash/savings after 30 days in Decision Ledger & Realized Value.'
      ],
      targetTab: tabId === 'next_best_financial_action' ? 'decision_ledger' : 'next_best_financial_action',
      actionLabel: 'Open Next Best Action'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: 'Enforce 100% Tool-Gated Grounding & Safe Harbor PHI Scrubbing',
      rationale: 'Unmasked clinical notes or ungrounded narrative calculations violate HIPAA and AI Hallucination Rules.',
      quantifiedImpact: 'Zero numeric drift & 100% audit trail',
      ownerRole: 'Compliance / AI Governance Lead',
      timeframe: 'Continuous',
      playbookSteps: [
        'Verify all AI endpoints route through server-side gemini-proxy with PHI redaction.',
        'Run AI Benchmark & Evaluation golden suite after any prompt or tool-contract edit.',
        'Inspect AI Evidence & Citations for 100% source-ID attribution.'
      ],
      targetTab: 'ai_benchmark_evaluation',
      actionLabel: 'Open AI Benchmarks'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: 'P1',
      title: 'Close Underlying Case Data Gaps to Boost AI Recommendation Confidence',
      rationale: `${snap.missingCptCount + snap.missingCostCount} incomplete cases lower deterministic scoring confidence.`,
      quantifiedImpact: `+${roundTo(100 - groundingPct, 1)}% data grounding`,
      ownerRole: 'Data Quality Steward',
      timeframe: 'Weekly',
      playbookSteps: [
        'Resolve missing CPT and cost entries in Case Completeness Score.',
        'Re-run AI Insights (Operations Analyst) once completeness exceeds 98%.',
        'Track attribution accuracy in Outcome Tracking & Attribution.'
      ],
      targetTab: 'case_completeness_score',
      actionLabel: 'Check Case Completeness'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: score,
    healthStatus: getHealthStatus(score),
    executiveThesis: `AI governance and decision intelligence for ${snap.facilityName} currently show ${groundingPct}% deterministic source-data grounding across ${snap.activeCount} active cases and surface ${formatMoney(addressableValue)} in addressable operational value across ${highImpactActions} active anomaly signal(s). Routing these through tool-gated evidence and dual-key approval protects both HIPAA compliance and realized ROI.`,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'Deterministic Source Grounding', current: `${groundingPct}%`, facilityTarget: '>= 98.0%', industryBenchmark: '96.0%', gapLabel: `${snap.missingCptCount + snap.missingCostCount} gaps`, status: groundingPct >= 96 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Addressable Value Pipeline', current: formatMoney(addressableValue), facilityTarget: 'Tracked in Ledger', industryBenchmark: '$15k+/mo', gapLabel: `${highImpactActions} signals`, status: 'blue' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

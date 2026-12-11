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

export function analyzeEnterpriseOps(tabId, meta, snap) {
  const totalCases = Math.max(1, snap.totalCases);
  const cptCompletePct = roundTo(((snap.activeCount - snap.missingCptCount) / Math.max(1, snap.activeCount)) * 100, 1);
  const costCompletePct = roundTo(((snap.activeCount - snap.missingCostCount) / Math.max(1, snap.activeCount)) * 100, 1);
  const patientCompletePct = roundTo(((snap.activeCount - snap.missingPatientCount) / Math.max(1, snap.activeCount)) * 100, 1);
  const compositeDqi = roundTo((cptCompletePct + costCompletePct + patientCompletePct) / 3, 1);

  const isQaOrSecurity = meta.domain === 'QA & Production' || tabId === 'rls_tenant_isolation' || tabId === 'security_test_plan' || tabId === 'release_checklist';
  const isReporting = meta.domain === 'Enterprise Reporting';
  const isIntegration = meta.domain === 'Enterprise Integrations';
  const isOnboarding = meta.domain === 'Operations (Phase 19)';

  const openGaps = snap.missingCptCount + snap.missingCostCount + snap.missingPatientCount;
  const exposureDollars = openGaps * 1150 + snap.cancelledMargin;

  const score = clamp(Math.round(
    compositeDqi * 0.72
    + (snap.surgeons.length > 0 ? 12 : 4)
    + (snap.patients.length > 0 ? 8 : 2)
    + (snap.cptCodes.length > 0 ? 8 : 2)
    - (snap.negativeMarginCount > 3 ? 6 : 0)
  ));

  const kpis = [
    buildKpi({ label: 'Data Quality Index (DQI)', value: `${compositeDqi}%`, target: '>= 95.0%', status: compositeDqi >= 95 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'CPT Coding Completeness', value: `${cptCompletePct}%`, target: '100%', status: cptCompletePct >= 98 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Cost Record Completeness', value: `${costCompletePct}%`, target: '>= 98.0%', status: costCompletePct >= 96 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Patient Linkage', value: `${patientCompletePct}%`, target: '100%', status: patientCompletePct >= 98 ? 'emerald' : 'amber' }),
    buildKpi({ label: 'Open Exception Exposure', value: formatMoney(exposureDollars), target: '$0', status: openGaps === 0 ? 'emerald' : 'amber' })
  ];

  const rootCauses = [
    buildRootCause({
      driver: isIntegration ? 'Inbound EHR / Invoice / EDI Sync Gaps' : 'Missing Case Cost & CPT Fields',
      count: snap.missingCptCount + snap.missingCostCount,
      sharePct: ( (snap.missingCptCount + snap.missingCostCount) / Math.max(1, openGaps || totalCases) ) * 100,
      dollarImpact: (snap.missingCptCount + snap.missingCostCount) * 1150,
      severity: (snap.missingCptCount + snap.missingCostCount) > 0 ? 'high' : 'low',
      detail: `${snap.missingCptCount} missing CPT(s) and ${snap.missingCostCount} missing direct-cost record(s).`
    }),
    buildRootCause({
      driver: isQaOrSecurity ? 'Release Gate, RLS & Test Coverage Drift' : 'Patient / Entity Matching Exceptions',
      count: snap.missingPatientCount,
      sharePct: (snap.missingPatientCount / Math.max(1, openGaps || totalCases)) * 100,
      dollarImpact: snap.missingPatientCount * 950,
      severity: snap.missingPatientCount > 0 ? 'medium' : 'low',
      detail: `${snap.missingPatientCount} surgical encounter(s) lack linked patient IDs.`
    }),
    buildRootCause({
      driver: isReporting ? 'Trust-Gate Watermark & Period Freeze Readiness' : (isOnboarding ? 'Configuration & Adoption Readiness' : 'Operational Margin & Capacity Variance'),
      count: snap.negativeMarginCount + snap.slowTurnoverCount,
      sharePct: ((snap.negativeMarginCount + snap.slowTurnoverCount) / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: snap.negativeMarginCount * 900 + snap.slowTurnoverCount * 420,
      severity: (snap.negativeMarginCount + snap.slowTurnoverCount) > 4 ? 'medium' : 'low',
      detail: `${snap.negativeMarginCount} negative-margin and ${snap.slowTurnoverCount} slow-turnover cases impact downstream KPIs.`
    })
  ];

  const outliers = [
    buildOutlier({
      entity: 'Master Reference Coverage',
      metric: 'Surgeons / Patients / CPTs',
      value: `${snap.surgeons.length} / ${snap.patients.length} / ${snap.cptCodes.length}`,
      benchmark: 'All populated',
      impact: `${snap.activeCount} active cases`,
      severity: (snap.surgeons.length > 0 && snap.patients.length > 0) ? 'low' : 'high',
      note: 'Core entities synced for active facility'
    }),
    buildOutlier({
      entity: 'Trust-Gate Readiness',
      metric: 'Composite DQI',
      value: `${compositeDqi}%`,
      benchmark: '>= 95.0%',
      impact: `${openGaps} open gaps`,
      severity: compositeDqi >= 95 ? 'low' : 'medium',
      note: compositeDqi >= 95 ? 'Safe for CFO & Board reporting' : 'Resolve exceptions prior to period sign-off'
    })
  ];

  const targetNextTab = isIntegration
    ? 'import_exception_queue'
    : isReporting
      ? 'dq_financial_completeness'
      : isQaOrSecurity
        ? 'release_checklist'
        : isOnboarding
          ? 'facility_configuration'
          : 'data_quality_framework';

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: openGaps > 0 ? 'P0' : 'P1',
      title: isQaOrSecurity
        ? 'Enforce Zero-Blocker CI, RLS & Security Gates Before Production Cutover'
        : 'Resolve Missing Case Cost, CPT & Patient Linkage Exceptions',
      rationale: isQaOrSecurity
        ? `Release readiness requires green lint, tests, RLS isolation, and ${compositeDqi}%+ data quality parity.`
        : `${openGaps} open record gap(s) create ${formatMoney(exposureDollars)} in reporting/billing uncertainty and lower facility DQI to ${compositeDqi}%.`,
      quantifiedImpact: isQaOrSecurity ? '100% P0 Release Gate Compliance' : `Protect ${formatMoney(Math.max(2500, exposureDollars))}`,
      ownerRole: isQaOrSecurity ? 'Release Manager / Security Lead' : 'Data Steward / Ops Admin',
      timeframe: 'Immediate',
      playbookSteps: [
        'Triage incomplete cases and failed payload rows in Import Exception Queue.',
        'Reconcile missing CPTs and direct supply/implant costs against EHR/invoice batches.',
        'Verify DQI exceeds 95% before certifying executive reports or go-live.'
      ],
      targetTab: targetNextTab === tabId ? 'case_completeness_score' : targetNextTab,
      actionLabel: 'Open Remediation Queue'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: isReporting
        ? 'Automate Scheduled Executive Briefs with DQ Trust Watermarks'
        : 'Standardize Automated Daily Sync & Reconciliation Checkpoints',
      rationale: 'Automated ingestion and scheduled brief distribution cut manual spreadsheet prep and catch revenue/cost drift within 24 hours.',
      quantifiedImpact: 'Save 6–10 admin hrs/wk',
      ownerRole: 'Operations / Finance Lead',
      timeframe: 'This Month',
      playbookSteps: [
        'Verify daily clearinghouse 835, SIS/HST schedule, and vendor invoice sync cadences.',
        'Enable Monday Weekly Leakage Report and 06:00 AM Daily Admin Brief huddles.',
        'Archive immutable SHA-256 provenance snapshots per batch.'
      ],
      targetTab: isReporting ? 'daily_admin_brief' : 'source_provenance',
      actionLabel: isReporting ? 'Open Daily Brief' : 'Inspect Provenance'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: 'P2',
      title: 'Tie Governance & Adoption Telemetry Directly to Realized EBITDA',
      rationale: `Connecting ${snap.facilityName} data quality and workflow adoption to realized margin ensures measurable software ROI.`,
      quantifiedImpact: `Track ${formatMoney(snap.totalMargin)} facility margin`,
      ownerRole: 'Executive Sponsor / CSM',
      timeframe: 'Quarterly QBR',
      playbookSteps: [
        'Audit high-value module usage across scheduling, implants, and RCM workqueues.',
        'Convert open leakage and capacity insights into tracked Decision Ledger items.',
        'Review ROI multiple and payback progress in Customer Success & ROI.'
      ],
      targetTab: 'customer_success_roi',
      actionLabel: 'View ROI & Adoption'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: score,
    healthStatus: getHealthStatus(score),
    executiveThesis: `${meta.title} for ${snap.facilityName} reflects a ${compositeDqi}% Composite Data Quality Index across ${snap.activeCount} active surgical records (${cptCompletePct}% CPT completeness, ${costCompletePct}% cost completeness, ${patientCompletePct}% patient linkage). Resolving ${openGaps} open record exception(s) strengthens downstream billing, CFO reporting, and audit readiness.`,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'Composite Data Quality Index', current: `${compositeDqi}%`, facilityTarget: '>= 95.0%', industryBenchmark: '94.0%', gapLabel: `${openGaps} open gaps`, status: compositeDqi >= 95 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'CPT Coding Completeness', current: `${cptCompletePct}%`, facilityTarget: '100%', industryBenchmark: '99.0%', gapLabel: `${snap.missingCptCount} missing`, status: snap.missingCptCount === 0 ? 'emerald' : 'red' }),
      buildBenchmark({ metric: 'Cost Record Completeness', current: `${costCompletePct}%`, facilityTarget: '>= 98.0%', industryBenchmark: '96.5%', gapLabel: `${snap.missingCostCount} uncosted`, status: snap.missingCostCount === 0 ? 'emerald' : 'amber' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

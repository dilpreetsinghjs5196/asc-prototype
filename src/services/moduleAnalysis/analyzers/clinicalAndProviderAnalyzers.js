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

export function analyzeClinicalAndProvider(tabId, meta, snap) {
  const isImplantFocus = [
    'supply', 'surgeon_implant_variance', 'implant_taxonomy', 'cpt_implant_matrix',
    'implant_vendors', 'implant_skus', 'vendor_component_mappings',
    'facility_vendor_contracts', 'facility_implant_pricing',
    'surgeon_preference_cards', 'case_implant_usage'
  ].includes(tabId);

  const isStaffFocus = tabId === 'staff_manage' || tabId === 'room_staffing';
  const isSurgeonScorecard = tabId === 'surgeon_financial_scorecard' || tabId === 'surgeon_scorecard_report';
  const isSurgeonProfile = tabId === 'surgeon_intelligence' || tabId === 'surgeons' || tabId === 'surgeons_manage';
  const isPatientOrCoding = ['patients', 'cpt', 'cpt_manage', 'medicare_rates', 'claim_scrubber', 'upload_code_files'].includes(tabId);

  const totalDirectSupply = snap.totalSupplies + snap.totalImplants;
  const avgSupplyPerCase = snap.activeCount > 0 ? Math.round(totalDirectSupply / snap.activeCount) : 0;
  const highestCostSurgeon = [...snap.surgeonStats].sort((a, b) => (b.supplies + b.implants) / Math.max(1, b.cases) - (a.supplies + a.implants) / Math.max(1, a.cases))[0];
  const lowestMarginCpt = [...snap.cptStats].sort((a, b) => a.margin / Math.max(1, a.cases) - b.margin / Math.max(1, b.cases))[0];
  const topMarginCpt = [...snap.cptStats].sort((a, b) => b.margin - a.margin)[0];
  const patientsMissingInsurance = snap.patients.filter((p) => !p.insurance && !p.primary_payer_id && !p.insurance_provider).length;
  const unpricedCpts = snap.cptCodes.filter((c) => !Number(c.estimated_reimbursement || c.medicare_rate || c.fee)).length;

  const estWasteLeak = Math.round(snap.totalImplants * 0.085 + snap.highImplantCount * 480);
  const score = clamp(Math.round(
    88
    - (snap.supplyRatioPct > 32 ? (snap.supplyRatioPct - 32) * 1.4 : 0)
    - snap.highImplantCount * 1.5
    - (isPatientOrCoding ? snap.missingCptCount * 2 + patientsMissingInsurance * 0.8 : 0)
    - snap.negativeMarginCount * 1.5
  ));

  const kpis = isPatientOrCoding
    ? [
        buildKpi({ label: 'Registered Patients', value: String(snap.patients.length), target: '100% insured', status: 'blue' }),
        buildKpi({ label: 'Active CPT Catalog', value: String(Math.max(snap.cptCodes.length, snap.cptRows.length)), target: 'Fee-mapped', status: 'teal' }),
        buildKpi({ label: 'Cases Missing CPT', value: String(snap.missingCptCount), target: '0', status: snap.missingCptCount === 0 ? 'emerald' : 'red' }),
        buildKpi({ label: 'Unpriced CPT Master', value: String(unpricedCpts), target: '0', status: unpricedCpts === 0 ? 'emerald' : 'amber' }),
        buildKpi({ label: 'Avg Case Margin', value: formatMoney(snap.activeCount > 0 ? snap.totalMargin / snap.activeCount : 0), target: '>= $1,500', status: 'emerald' })
      ]
    : [
        buildKpi({ label: 'Active Surgeons', value: String(Math.max(snap.surgeons.length, snap.surgeonStats.length)), target: `${snap.staff.length} staff`, status: 'blue' }),
        buildKpi({ label: 'Supply + Implant Spend', value: formatMoney(totalDirectSupply), target: '<= 30% rev', delta: `${snap.supplyRatioPct}% of rev`, status: snap.supplyRatioPct <= 32 ? 'emerald' : 'amber' }),
        buildKpi({ label: 'Avg Direct Cost / Case', value: formatMoney(avgSupplyPerCase), target: '<= $1,800', status: avgSupplyPerCase <= 2200 ? 'emerald' : 'amber' }),
        buildKpi({ label: 'High-Implant Outliers', value: String(snap.highImplantCount), target: '0 (>35% rev)', status: snap.highImplantCount === 0 ? 'emerald' : 'red' }),
        buildKpi({ label: 'Est. Standardization Uplift', value: formatMoney(estWasteLeak), target: 'Capture 60%+', status: 'teal' })
      ];

  const rootCauses = [
    buildRootCause({
      driver: isImplantFocus ? 'Implant Construct & Off-Contract Price Variance' : 'Supply & Implant Burden vs. Reimbursement',
      count: snap.highImplantCount || snap.surgeonStats.length,
      sharePct: clamp(snap.supplyRatioPct, 5, 95),
      dollarImpact: estWasteLeak || Math.round(totalDirectSupply * 0.08 * 100) / 100,
      severity: snap.supplyRatioPct > 32 ? 'high' : 'medium',
      detail: `${snap.highImplantCount} case(s) had implant costs exceeding 35% of case reimbursement.`,
      calculation: {
        whatItIs: 'Measures the share of surgical revenue consumed by direct supply and implant costs, flagging cases where implants alone exceed 35% of reimbursement.',
        formula: 'Supply Ratio % = ((Total Supplies + Total Implants) / Total Revenue) × 100; High-Implant Flag = (Implant Cost / Case Revenue) > 35%',
        dataSource: 'surgical_cases (supplies_cost, implants_cost, revenue)',
        inputs: [
          { label: 'Active Cases', value: String(snap.activeCount) },
          { label: 'High-Implant Cases (>35% rev)', value: String(snap.highImplantCount) },
          { label: 'Total Supplies', value: formatMoney(snap.totalSupplies) },
          { label: 'Total Implants', value: formatMoney(snap.totalImplants) },
          { label: 'Total Revenue', value: formatMoney(snap.totalRevenue) },
          { label: 'Supply + Implant % of Rev', value: `${snap.supplyRatioPct}%` },
          { label: 'Estimated Leakage Impact', value: formatMoney(estWasteLeak || Math.round(totalDirectSupply * 0.08 * 100) / 100) }
        ]
      }
    }),
    buildRootCause({
      driver: isPatientOrCoding ? 'Coding / Demographics / Fee Schedule Gaps' : 'Preference Card OPEN-vs-HOLD Over-Staging',
      count: isPatientOrCoding ? (snap.missingCptCount + patientsMissingInsurance + unpricedCpts) : Math.max(1, Math.round(snap.activeCount * 0.08)),
      sharePct: isPatientOrCoding ? 35 : 28,
      dollarImpact: isPatientOrCoding ? (snap.missingCptCount * 1400 + unpricedCpts * 650) : Math.round(snap.totalSupplies * 0.07 * 100) / 100,
      severity: (snap.missingCptCount + patientsMissingInsurance) > 0 ? 'high' : 'medium',
      detail: isPatientOrCoding
        ? `${snap.missingCptCount} cases without CPTs; ${patientsMissingInsurance} patient(s) missing payer details.`
        : 'Excess disposable opening without HOLD-tier staging drives avoidable sterile waste.',
      calculation: isPatientOrCoding
        ? {
            whatItIs: 'Identifies cases missing CPT codes, patient records missing insurance details, and unpriced fee-schedule codes.',
            formula: 'Impact = (Missing CPT Cases × $1,400) + (Unpriced CPTs × $650)',
            dataSource: 'surgical_cases, patients, cpt_codes',
            inputs: [
              { label: 'Cases Missing CPT', value: String(snap.missingCptCount) },
              { label: 'Patients Missing Insurance', value: String(patientsMissingInsurance) },
              { label: 'Unpriced CPTs', value: String(unpricedCpts) },
              { label: 'Estimated Revenue at Risk', value: formatMoney(snap.missingCptCount * 1400 + unpricedCpts * 650) }
            ]
          }
        : {
            whatItIs: 'Estimates avoidable sterile waste when conditional supplies are opened up-front (OPEN tier) instead of staged in sterile core (HOLD tier).',
            formula: 'Est. Cases = max(1, round(Active Cases × 8%)); Est. Impact = round(Total Supplies × 7%)',
            dataSource: 'surgical_cases (supplies_cost)',
            inputs: [
              { label: 'Active Cases', value: String(snap.activeCount) },
              { label: 'Estimated Affected Cases (8%)', value: String(Math.max(1, Math.round(snap.activeCount * 0.08))) },
              { label: 'Total Supplies Spend', value: formatMoney(snap.totalSupplies) },
              { label: 'Estimated 7% Waste Impact', value: formatMoney(Math.round(snap.totalSupplies * 0.07 * 100) / 100) }
            ]
          }
    }),
    buildRootCause({
      driver: 'Low-Margin / Negative-Margin Case Mix',
      count: snap.negativeMarginCount,
      sharePct: (snap.negativeMarginCount / Math.max(1, snap.activeCount)) * 100,
      dollarImpact: snap.negativeMarginCount * 900,
      severity: snap.negativeMarginCount > 0 ? 'high' : 'low',
      detail: `${snap.negativeMarginCount} case(s) closed below break-even after direct supply, implant, and room cost.`,
      calculation: {
        whatItIs: 'Counts active surgical cases where net margin closed below $0 after subtracting direct supplies, implants, labor, and room cost.',
        formula: 'Share % = (Negative-Margin Cases / Active Cases) × 100; Est. Impact = Negative-Margin Cases × $900',
        dataSource: 'surgical_cases (margin, revenue, supplies_cost, implants_cost, labor_cost, room_cost)',
        inputs: [
          { label: 'Negative-Margin Cases', value: String(snap.negativeMarginCount) },
          { label: 'Active Cases', value: String(snap.activeCount) },
          { label: 'Share of Active Cases', value: `${roundTo((snap.negativeMarginCount / Math.max(1, snap.activeCount)) * 100, 1)}%` },
          { label: 'Estimated Impact ($900/case)', value: formatMoney(snap.negativeMarginCount * 900) }
        ]
      }
    })
  ];

  const outliers = [];
  if (highestCostSurgeon) {
    const perCase = Math.round(((highestCostSurgeon.supplies + highestCostSurgeon.implants) / Math.max(1, highestCostSurgeon.cases)) * 100) / 100;
    outliers.push(buildOutlier({
      entity: highestCostSurgeon.doctor,
      metric: 'Highest Supply+Implant/Case',
      value: formatMoney(perCase),
      benchmark: formatMoney(avgSupplyPerCase),
      impact: `${highestCostSurgeon.cases} cases`,
      severity: perCase > avgSupplyPerCase * 1.25 ? 'high' : 'medium',
      note: `Total margin ${formatMoney(highestCostSurgeon.margin)}`,
      calculation: {
        whatItIs: 'Flags the surgeon with the highest average combined supply + implant spend per case compared against the facility average direct cost per case.',
        formula: '(Surgeon Total Supplies + Surgeon Total Implants) / Surgeon Case Count',
        dataSource: 'surgical_cases grouped by doctor_name',
        inputs: [
          { label: 'Surgeon', value: highestCostSurgeon.doctor },
          { label: 'Cases', value: String(highestCostSurgeon.cases) },
          { label: 'Total Supplies', value: formatMoney(highestCostSurgeon.supplies) },
          { label: 'Total Implants', value: formatMoney(highestCostSurgeon.implants) },
          { label: 'Direct Cost / Case', value: formatMoney(perCase) },
          { label: 'Facility Avg / Case', value: formatMoney(avgSupplyPerCase) },
          { label: 'Surgeon Total Margin', value: formatMoney(highestCostSurgeon.margin) }
        ]
      }
    }));
  }
  if (lowestMarginCpt) {
    const avgCptMargin = lowestMarginCpt.margin / Math.max(1, lowestMarginCpt.cases);
    outliers.push(buildOutlier({
      entity: `CPT ${lowestMarginCpt.code}`,
      metric: 'Lowest Avg Margin CPT',
      value: formatMoney(avgCptMargin),
      benchmark: '> $1,200/case',
      impact: `${lowestMarginCpt.cases} cases`,
      severity: lowestMarginCpt.margin < 0 ? 'high' : 'medium',
      note: `Implant spend ${formatMoney(lowestMarginCpt.implants)}`,
      calculation: {
        whatItIs: 'Identifies the primary CPT procedure group with the lowest average net margin per case against the > $1,200/case facility target.',
        formula: 'CPT Total Net Margin / CPT Case Count',
        dataSource: 'surgical_cases grouped by primary CPT code',
        inputs: [
          { label: 'CPT Code', value: lowestMarginCpt.code },
          { label: 'Cases', value: String(lowestMarginCpt.cases) },
          { label: 'CPT Total Revenue', value: formatMoney(lowestMarginCpt.rev) },
          { label: 'CPT Total Margin', value: formatMoney(lowestMarginCpt.margin) },
          { label: 'Avg Margin / Case', value: formatMoney(avgCptMargin) },
          { label: 'Implant Spend', value: formatMoney(lowestMarginCpt.implants) }
        ]
      }
    }));
  }
  if (topMarginCpt) {
    outliers.push(buildOutlier({
      entity: `CPT ${topMarginCpt.code}`,
      metric: 'Top Total Margin CPT',
      value: formatMoney(topMarginCpt.margin),
      benchmark: `${topMarginCpt.cases} cases`,
      impact: `${roundTo(topMarginCpt.mins / 60, 1)} OR hrs`,
      severity: 'low',
      note: 'Benchmark growth procedure for prime-time allocation',
      calculation: {
        whatItIs: 'Highlights the CPT procedure group generating the highest cumulative net margin across the selected period.',
        formula: 'Sum of Net Margin across all active cases in this CPT group',
        dataSource: 'surgical_cases grouped by primary CPT code',
        inputs: [
          { label: 'CPT Code', value: topMarginCpt.code },
          { label: 'Cases', value: String(topMarginCpt.cases) },
          { label: 'Total OR Hours', value: `${roundTo(topMarginCpt.mins / 60, 1)} hrs` },
          { label: 'CPT Total Revenue', value: formatMoney(topMarginCpt.rev) },
          { label: 'CPT Total Margin', value: formatMoney(topMarginCpt.margin) }
        ]
      }
    }));
  }

  const recommendations = [
    buildRecommendation({
      id: `${tabId}-1`,
      priority: snap.highImplantCount > 0 || snap.supplyRatioPct > 32 ? 'P0' : 'P1',
      title: 'Convert Top-Variance Preference Cards to OPEN vs. HOLD Tiers',
      rationale: `Supply + implant spend is ${snap.supplyRatioPct}% of revenue (${formatMoney(totalDirectSupply)}). Moving conditional sutures, anchors, and backup implants to HOLD reduces sterile waste by 6–10%.`,
      quantifiedImpact: `Save ${formatMoney(Math.max(2400, estWasteLeak))} / period`,
      ownerRole: 'Materials Manager & OR Director',
      timeframe: 'Next 2 Weeks',
      playbookSteps: [
        'Audit preference cards for the top 3 highest-spend surgeons in Surgeon Implant Variance.',
        'Reclassify items opened <30% of the time into sterile-core HOLD bins.',
        'Track opened-not-used waste weekly in Case Implant Usage.'
      ],
      targetTab: 'surgeon_preference_cards',
      actionLabel: 'Audit Preference Cards'
    }),
    buildRecommendation({
      id: `${tabId}-2`,
      priority: 'P1',
      title: 'Enforce Contracted Implant Pricing & Dual-Source Equivalency',
      rationale: `${snap.highImplantCount} case(s) incurred implant costs >35% of reimbursement. Cross-vendor construct alignment closes off-contract price leaks.`,
      quantifiedImpact: `Capture ${formatMoney(Math.max(3200, Math.round(snap.totalImplants * 0.06 * 100) / 100))} savings`,
      ownerRole: 'Supply Chain Lead / CFO',
      timeframe: '30 Days',
      playbookSteps: [
        'Compare equivalent constructs in Vendor Cost Comparison & Supplier Matrix.',
        'Flag any invoice price exceeding negotiated contract rates in Implant Pricing & Costs.',
        'Ensure commercial payer carve-outs cover high-cost device thresholds.'
      ],
      targetTab: 'vendor_cost_comparison',
      actionLabel: 'Compare Vendor Costs'
    }),
    buildRecommendation({
      id: `${tabId}-3`,
      priority: (snap.missingCptCount + patientsMissingInsurance) > 0 ? 'P0' : 'P1',
      title: 'Close Pre-Bill Coding, Modifier & Payer Verification Gaps',
      rationale: `${snap.missingCptCount} case(s) lack CPT codes and ${patientsMissingInsurance} patient(s) lack insurance records, creating immediate claim rejection and unbilled revenue risk.`,
      quantifiedImpact: `Protect ${formatMoney(Math.max(2800, (snap.missingCptCount + patientsMissingInsurance) * 1200))}`,
      ownerRole: 'Coding Lead / Pre-Bill Coordinator',
      timeframe: 'Before Claim Submission',
      playbookSteps: [
        'Run Claim Scrubbing & Edits on pending completed encounters.',
        'Verify CMS device-intensive C-codes and MPPR modifiers (50/59/LT/RT).',
        'Update unpriced CPT master entries against Medicare ASC base rates.'
      ],
      targetTab: 'claim_scrubber',
      actionLabel: 'Open Claim Scrubber'
    })
  ];

  return {
    tabId,
    title: meta.title,
    domain: meta.domain,
    subtitle: meta.subtitle,
    healthScore: score,
    healthStatus: getHealthStatus(score),
    executiveThesis: isStaffFocus
      ? `${meta.title} at ${snap.facilityName}: ${snap.staff.length} clinical staff member(s) supporting ${snap.activeCount} active surgical cases (${formatMoney(snap.totalLabor)} direct case labor).`
      : isSurgeonScorecard
      ? `${meta.title} at ${snap.facilityName}: ${snap.surgeonStats.length || snap.surgeons.length} active surgeon(s) generated ${formatMoney(snap.totalRevenue)} net revenue and ${formatMoney(snap.totalMargin)} contribution margin (${snap.marginPct}% yield).`
      : isSurgeonProfile
      ? `${meta.title} at ${snap.facilityName}: Tracking ${snap.surgeons.length || snap.surgeonStats.length} surgeon(s) across ${snap.activeCount} cases (avg turnover ${snap.avgTurnover} min, ${snap.marginPct}% net yield).`
      : isPatientOrCoding
      ? `${meta.title} at ${snap.facilityName}: ${snap.patients.length} registered patient(s) and ${Math.max(snap.cptCodes.length, snap.cptRows.length)} CPT code(s); ${snap.missingCptCount} case(s) missing CPT coding and ${patientsMissingInsurance} patient(s) missing payer linkage.`
      : `${meta.title} at ${snap.facilityName}: Direct supply and implant spend totals ${formatMoney(totalDirectSupply)} (${snap.supplyRatioPct}% of revenue, avg ${formatMoney(avgSupplyPerCase)}/case) with ${snap.highImplantCount} high-implant outlier(s) and ~${formatMoney(estWasteLeak)} standardization upside.`,
    kpis,
    rootCauses,
    outliersAndAnomalies: outliers,
    benchmarkVariances: [
      buildBenchmark({ metric: 'Supply + Implant % of Revenue', current: `${snap.supplyRatioPct}%`, facilityTarget: '<= 30.0%', industryBenchmark: '28.5%', gapLabel: snap.supplyRatioPct <= 30 ? 'Within target' : `+${roundTo(snap.supplyRatioPct - 30, 1)}% over target`, status: snap.supplyRatioPct <= 30 ? 'emerald' : 'amber' }),
      buildBenchmark({ metric: 'Pre-Bill CPT Completeness', current: `${roundTo(((snap.activeCount - snap.missingCptCount) / Math.max(1, snap.activeCount)) * 100, 1)}%`, facilityTarget: '100%', industryBenchmark: '99.2%', gapLabel: `${snap.missingCptCount} missing`, status: snap.missingCptCount === 0 ? 'emerald' : 'red' }),
      buildBenchmark({ metric: 'Avg Direct Spend / Case', current: formatMoney(avgSupplyPerCase), facilityTarget: '<= $1,800', industryBenchmark: '$1,650', gapLabel: avgSupplyPerCase <= 1800 ? 'Competitive' : `+${formatMoney(avgSupplyPerCase - 1800)}/case`, status: avgSupplyPerCase <= 1800 ? 'emerald' : 'amber' })
    ],
    recommendations,
    howItWorks: meta.howItWorks
  };
}

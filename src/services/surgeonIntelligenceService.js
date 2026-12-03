/**
 * ==============================================================================
 * Phase B0: Surgeon Intelligence Framework Service
 * Module 11: Surgeon & Clinical Intelligence
 * Description: Deterministic mathematical engine for surgeon operational, clinical,
 *              and financial intelligence, 5-pillar scoring, tier classification,
 *              and anomaly detection.
 * ==============================================================================
 */

export const PERFORMANCE_TIERS = {
  PINNACLE: {
    key: 'PINNACLE',
    label: 'Pinnacle',
    minScore: 90.0,
    color: '#059669', // Emerald
    badgeBg: 'rgba(5, 150, 105, 0.12)',
    badgeBorder: 'rgba(5, 150, 105, 0.35)',
    badgeText: '#059669',
    description: 'High-margin, highly punctual, optimal block utilization. Priority block allocations.'
  },
  CORE_PERFORMER: {
    key: 'CORE_PERFORMER',
    label: 'Core Performer',
    minScore: 75.0,
    color: '#0284c7', // Medical Blue
    badgeBg: 'rgba(2, 132, 199, 0.12)',
    badgeBorder: 'rgba(2, 132, 199, 0.35)',
    badgeText: '#0284c7',
    description: 'Consistent, dependable surgical throughput with strong operational compliance.'
  },
  OPPORTUNITY: {
    key: 'OPPORTUNITY',
    label: 'Opportunity',
    minScore: 60.0,
    color: '#d97706', // Amber
    badgeBg: 'rgba(217, 119, 6, 0.12)',
    badgeBorder: 'rgba(217, 119, 6, 0.35)',
    badgeText: '#d97706',
    description: 'High clinical quality with addressable operational bottlenecks (tardiness, cost, turnover).'
  },
  AT_RISK: {
    key: 'AT_RISK',
    label: 'At Risk',
    minScore: 0.0,
    color: '#dc2626', // Crimson
    badgeBg: 'rgba(220, 38, 38, 0.12)',
    badgeBorder: 'rgba(220, 38, 38, 0.35)',
    badgeText: '#dc2626',
    description: 'Frequent late cancellations, chronic start delays, low margin yield, or block underutilization.'
  }
};

export const SCORING_WEIGHTS = {
  FINANCIAL: 0.30,
  OPERATIONAL: 0.25,
  BLOCK: 0.20,
  QUALITY: 0.15,
  SUPPLY: 0.10
};

export const ALERT_TYPES = {
  VOLUME_CHURN_RISK: {
    key: 'VOLUME_CHURN_RISK',
    label: 'Volume Churn Risk',
    severity: 'CRITICAL',
    badgeColor: '#dc2626'
  },
  CHRONIC_START_DELAY: {
    key: 'CHRONIC_START_DELAY',
    label: 'Chronic Start Delay',
    severity: 'WARNING',
    badgeColor: '#d97706'
  },
  SUPPLY_COST_OUTLIER: {
    key: 'SUPPLY_COST_OUTLIER',
    label: 'Supply Cost Outlier',
    severity: 'WARNING',
    badgeColor: '#d97706'
  },
  BLOCK_UNDERUTILIZATION: {
    key: 'BLOCK_UNDERUTILIZATION',
    label: 'Block Underutilization',
    severity: 'CRITICAL',
    badgeColor: '#dc2626'
  },
  EXCESSIVE_TURNOVER: {
    key: 'EXCESSIVE_TURNOVER',
    label: 'Excessive Turnover Delay',
    severity: 'INFO',
    badgeColor: '#0284c7'
  }
};

/**
 * Pillar 1: Financial Margin & Economic Yield (0 to 100)
 */
export function calculateFinancialScore(metrics = {}) {
  const {
    marginPerHour = 0,
    netCollections = 0,
    billedCharges = 1,
    commercialRatio = 0.5
  } = metrics;

  // Margin per OR-hour (Target: $1,800/hr = 60 pts)
  const marginScore = Math.min(60, (marginPerHour / 1800) * 60);

  // Collections Realization Rate (Target: 70%+ = 25 pts)
  const realizationPct = billedCharges > 0 ? (netCollections / billedCharges) * 100 : 0;
  const realizationScore = Math.min(25, (realizationPct / 70) * 25);

  // Commercial Payer Mix (Target: 75%+ = 15 pts)
  const commercialScore = Math.min(15, (commercialRatio / 0.75) * 15);

  const total = marginScore + realizationScore + commercialScore;
  return Math.max(0, Math.min(100, Number(total.toFixed(2))));
}

/**
 * Pillar 2: OR Operational Efficiency & Punctuality (0 to 100)
 */
export function calculateOperationalScore(metrics = {}) {
  const {
    firstCaseOnTimePct = 85,
    durationVarianceMinutes = 0,
    avgTurnoverMinutes = 25
  } = metrics;

  // On-time start rate (Target: 85%+ = 40 pts)
  const onTimeScore = Math.min(40, (firstCaseOnTimePct / 85) * 40);

  // Duration variance against P80 (Within 10m = 35 pts, -2 pts per min over 10m)
  const excessDurationVariance = Math.max(0, Math.abs(durationVarianceMinutes) - 10);
  const durationScore = Math.max(0, 35 - excessDurationVariance * 2);

  // Turnover efficiency (Target: 25m same-surgeon = 25 pts, -1 pt per min over 25m)
  const excessTurnover = Math.max(0, avgTurnoverMinutes - 25);
  const turnoverScore = Math.max(0, 25 - excessTurnover * 1);

  const total = onTimeScore + durationScore + turnoverScore;
  return Math.max(0, Math.min(100, Number(total.toFixed(2))));
}

/**
 * Pillar 3: Block Utilization & Schedule Reliability (0 to 100)
 */
export function calculateBlockScore(metrics = {}) {
  const {
    blockUtilizationPct = 75,
    releaseNoticeHours = 72,
    addonCasesCount = 2
  } = metrics;

  // Block Utilization (Target: 75%+ = 60 pts)
  const utilScore = Math.min(60, (blockUtilizationPct / 75) * 60);

  // Release Notice Compliance (>= 72h = 25 pts, 48-71h = 18 pts, < 48h = 10 pts, < 24h = 0 pts)
  let releaseScore;
  if (releaseNoticeHours >= 72) {
    releaseScore = 25;
  } else if (releaseNoticeHours >= 48) {
    releaseScore = 18;
  } else if (releaseNoticeHours >= 24) {
    releaseScore = 10;
  } else {
    releaseScore = 0;
  }

  // Add-on utilization (Short notice case uptake: 5 pts per case, max 15 pts)
  const addonScore = Math.min(15, addonCasesCount * 5);

  const total = utilScore + releaseScore + addonScore;
  return Math.max(0, Math.min(100, Number(total.toFixed(2))));
}

/**
 * Pillar 4: Clinical Quality & Schedule Integrity (0 to 100)
 */
export function calculateQualityScore(metrics = {}) {
  const {
    lateCancellationRate = 3.0,
    docCompletenessPct = 95,
    hospitalTransfersCount = 0
  } = metrics;

  // Late cancellation rate (Target <= 3% = 50 pts; >= 15% = 0 pts)
  const excessCancel = Math.max(0, lateCancellationRate - 3.0);
  const cancelScore = Math.max(0, 50 - excessCancel * 4.16);

  // Documentation completeness (Target 100% = 30 pts)
  const docScore = Math.min(30, (docCompletenessPct / 100) * 30);

  // Safety & Complication (Zero hospital transfer/admissions = 20 pts, -10 pts per incident)
  const safetyScore = Math.max(0, 20 - hospitalTransfersCount * 10);

  const total = cancelScore + docScore + safetyScore;
  return Math.max(0, Math.min(100, Number(total.toFixed(2))));
}

/**
 * Pillar 5: Supply Chain & Waste Discipline (0 to 100)
 */
export function calculateSupplyScore(metrics = {}) {
  const {
    costVariancePct = 0,
    unusedWastePct = 1.5,
    daysSincePrefCardReview = 60
  } = metrics;

  // Cost variance vs specialty peer benchmark (Within 5% = 50 pts, -2 pts per % excess)
  const excessCostVariance = Math.max(0, costVariancePct - 5);
  const costScore = Math.max(0, 50 - excessCostVariance * 2);

  // Unused sterile waste rate (Target <= 2% = 30 pts, -5 pts per % excess)
  const excessWaste = Math.max(0, unusedWastePct - 2);
  const wasteScore = Math.max(0, 30 - excessWaste * 5);

  // Preference card review currency (Reviewed within 180 days = 20 pts, else 10 pts)
  const prefCardScore = daysSincePrefCardReview <= 180 ? 20 : 10;

  const total = costScore + wasteScore + prefCardScore;
  return Math.max(0, Math.min(100, Number(total.toFixed(2))));
}

/**
 * Composite Score Calculation
 */
export function calculateCompositeScore(scores = {}) {
  const {
    financialScore = 0,
    operationalScore = 0,
    blockScore = 0,
    qualityScore = 0,
    supplyScore = 0
  } = scores;

  const composite =
    financialScore * SCORING_WEIGHTS.FINANCIAL +
    operationalScore * SCORING_WEIGHTS.OPERATIONAL +
    blockScore * SCORING_WEIGHTS.BLOCK +
    qualityScore * SCORING_WEIGHTS.QUALITY +
    supplyScore * SCORING_WEIGHTS.SUPPLY;

  return Math.max(0, Math.min(100, Number(composite.toFixed(2))));
}

/**
 * Classify Tier based on Composite Score
 */
export function classifyPerformanceTier(compositeScore) {
  if (compositeScore >= PERFORMANCE_TIERS.PINNACLE.minScore) {
    return 'PINNACLE';
  }
  if (compositeScore >= PERFORMANCE_TIERS.CORE_PERFORMER.minScore) {
    return 'CORE_PERFORMER';
  }
  if (compositeScore >= PERFORMANCE_TIERS.OPPORTUNITY.minScore) {
    return 'OPPORTUNITY';
  }
  return 'AT_RISK';
}

/**
 * Anomaly Alert Detection Engine
 */
export function detectSurgeonAlerts(surgeon = {}) {
  const alerts = [];

  // 1. Volume Churn Risk (Drop >= 20%)
  if (surgeon.volumeGrowthPct !== undefined && surgeon.volumeGrowthPct <= -20) {
    alerts.push({
      id: `alert-churn-${surgeon.id}`,
      surgeonId: surgeon.id,
      surgeonName: surgeon.name,
      alertType: 'VOLUME_CHURN_RISK',
      severity: 'CRITICAL',
      metricName: '60-Day Case Volume Growth',
      observedValue: surgeon.volumeGrowthPct,
      benchmarkThreshold: 0,
      variancePct: surgeon.volumeGrowthPct,
      message: `Case volume dropped ${Math.abs(surgeon.volumeGrowthPct)}% over rolling 60 days. Risk of volume loss to competing facilities.`,
      recommendedAction: 'Schedule executive retention review and review block scheduling availability.',
      status: 'OPEN'
    });
  }

  // 2. Chronic Start Delay (First case on-time start < 60% with >= 8 cases)
  if (surgeon.firstCaseOnTimePct < 60 && (surgeon.totalCases || 0) >= 8) {
    alerts.push({
      id: `alert-delay-${surgeon.id}`,
      surgeonId: surgeon.id,
      surgeonName: surgeon.name,
      alertType: 'CHRONIC_START_DELAY',
      severity: 'WARNING',
      metricName: 'First-Case On-Time Start Rate',
      observedValue: surgeon.firstCaseOnTimePct,
      benchmarkThreshold: 85,
      variancePct: Number(((surgeon.firstCaseOnTimePct - 85) / 85 * 100).toFixed(1)),
      message: `First-case on-time start rate is ${surgeon.firstCaseOnTimePct}%, below the 85% facility benchmark.`,
      recommendedAction: 'Coordinate with pre-op nursing and surgeon office to audit patient arrival and surgical consent lead-times.',
      status: 'OPEN'
    });
  }

  // 3. Supply Cost Outlier (Cost variance >= 20% over peer benchmark)
  if (surgeon.supplyCostVariancePct >= 20) {
    alerts.push({
      id: `alert-supply-${surgeon.id}`,
      surgeonId: surgeon.id,
      surgeonName: surgeon.name,
      alertType: 'SUPPLY_COST_OUTLIER',
      severity: 'WARNING',
      metricName: 'Supply Cost Variance vs Peer Median',
      observedValue: surgeon.supplyCostVariancePct,
      benchmarkThreshold: 5,
      variancePct: surgeon.supplyCostVariancePct,
      message: `Supply and implant costs are ${surgeon.supplyCostVariancePct}% higher than specialty peer median ($${surgeon.avgSupplyCostPerCase?.toLocaleString()} / case).`,
      recommendedAction: 'Conduct preference card audit to identify open-vs-hold items and standardize vendor constructs.',
      status: 'OPEN'
    });
  }

  // 4. Block Underutilization (Utilization < 70% with allocated block hours)
  if (surgeon.blockUtilizationPct < 70 && (surgeon.allocatedBlockHours || 0) > 0) {
    alerts.push({
      id: `alert-block-${surgeon.id}`,
      surgeonId: surgeon.id,
      surgeonName: surgeon.name,
      alertType: 'BLOCK_UNDERUTILIZATION',
      severity: 'CRITICAL',
      metricName: 'Block Schedule Utilization',
      observedValue: surgeon.blockUtilizationPct,
      benchmarkThreshold: 75,
      variancePct: Number(((surgeon.blockUtilizationPct - 75) / 75 * 100).toFixed(1)),
      message: `Block utilization is ${surgeon.blockUtilizationPct}%, failing the 75% retention threshold.`,
      recommendedAction: 'Initiate 90-day block clawback review to release underutilized block hours to the open pool.',
      status: 'OPEN'
    });
  }

  return alerts;
}

/**
 * Aggregate Facility-Wide KPI Metrics
 */
export function calculateFacilitySurgeonKpis(profiles = []) {
  if (!profiles || profiles.length === 0) {
    return {
      totalSurgeons: 0,
      avgCompositeScore: 0,
      topPerformerMargin: 0,
      atRiskCount: 0,
      avgOnTimeStartPct: 0
    };
  }

  let totalScore = 0;
  let maxMargin = 0;
  let atRiskCount = 0;
  let totalOnTime = 0;

  profiles.forEach(p => {
    totalScore += p.compositeScore || 0;
    if ((p.marginPerOrHour || 0) > maxMargin) {
      maxMargin = p.marginPerOrHour;
    }
    if (p.tier === 'AT_RISK') {
      atRiskCount += 1;
    }
    totalOnTime += p.firstCaseOnTimePct || 0;
  });

  return {
    totalSurgeons: profiles.length,
    avgCompositeScore: Number((totalScore / profiles.length).toFixed(1)),
    topPerformerMargin: Math.round(maxMargin),
    atRiskCount,
    avgOnTimeStartPct: Number((totalOnTime / profiles.length).toFixed(1))
  };
}

function parseMinutesFromTime(timeStr) {
  if (!timeStr) return null;
  const parts = String(timeStr).trim().split(':');
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function normalizeSurgeonKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^dr\.?\s*/i, '')
    .replace(/\(md\)|\(do\)/gi, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function filterSurgeriesByHorizon(surgeries, timeHorizon) {
  if (!Array.isArray(surgeries) || surgeries.length === 0) return [];
  if (!timeHorizon || timeHorizon === 'ALL') return surgeries;

  const now = new Date();
  const currentYear = now.getFullYear();

  if (timeHorizon === 'YTD') {
    return surgeries.filter((s) => {
      if (!s.date) return false;
      const d = new Date(s.date);
      return !Number.isNaN(d.getTime()) && d.getFullYear() === currentYear;
    });
  }

  const daysMap = { '30D': 30, '90D': 90, '180D': 180, '365D': 365 };
  const days = daysMap[timeHorizon] || 90;
  const msWindow = days * 24 * 60 * 60 * 1000;
  const nowMs = now.getTime();

  return surgeries.filter((s) => {
    if (!s.date) return false;
    const d = new Date(s.date);
    if (Number.isNaN(d.getTime())) return false;
    return Math.abs(d.getTime() - nowMs) <= msWindow;
  });
}

/**
 * Build live Surgeon Intelligence Profiles deterministically from DB surgeons + surgeries
 */
export function buildSurgeonIntelligenceProfiles({
  surgeons = [],
  surgeries = [],
  orBlocks = [],
  timeHorizon = '90D',
} = {}) {
  const scopedSurgeries = filterSurgeriesByHorizon(surgeries, timeHorizon);
  const activeSurgeons = (surgeons || []).filter(
    (s) => !s.status || String(s.status).toLowerCase() === 'active'
  );

  const allNonCancelled = scopedSurgeries.filter(
    (s) => String(s.status || '').toLowerCase() !== 'cancelled'
  );
  const totalFacilitySupply = allNonCancelled.reduce(
    (acc, s) =>
      acc +
      Number(s.supplies_cost || 0) +
      Number(s.implants_cost || 0) +
      Number(s.medications_cost || 0) +
      Number(s.tray_cost || 0),
    0
  );
  const facilityAvgSupplyPerCase =
    allNonCancelled.length > 0 ? totalFacilitySupply / allNonCancelled.length : 0;

  return activeSurgeons.map((surgeon) => {
    const fullName = `${surgeon.firstname || ''} ${surgeon.lastname || ''}`.trim();
    const displayName = fullName
      ? fullName.toLowerCase().startsWith('dr.')
        ? fullName
        : `Dr. ${fullName}`
      : surgeon.name || `Surgeon #${surgeon.id}`;

    const normFull = normalizeSurgeonKey(fullName);
    const normReversed = normalizeSurgeonKey(`${surgeon.lastname || ''} ${surgeon.firstname || ''}`);

    const surgeonCases = scopedSurgeries.filter((s) => {
      if (s.surgeon_id != null && String(s.surgeon_id) === String(surgeon.id)) return true;
      const docNorm = normalizeSurgeonKey(s.doctor_name);
      return docNorm && (docNorm === normFull || docNorm === normReversed);
    });

    const cancelledCases = surgeonCases.filter(
      (s) => String(s.status || '').toLowerCase() === 'cancelled'
    );
    const activeCases = surgeonCases.filter(
      (s) => String(s.status || '').toLowerCase() !== 'cancelled'
    );

    const totalCases = activeCases.length;
    const totalOrMinutes = activeCases.reduce(
      (acc, s) => acc + Number(s.actual_duration_minutes || s.duration_minutes || s.scheduled_duration_minutes || 0),
      0
    );

    const totalRevenue = activeCases.reduce((acc, s) => {
      const rev =
        s.payment_model === 'Cosmetic_Fixed'
          ? Number(s.cosmetic_facility_fee || s.expected_reimbursement || 0)
          : Number(s.expected_reimbursement || 0);
      return acc + rev;
    }, 0);

    const totalSupplies = activeCases.reduce(
      (acc, s) =>
        acc +
        Number(s.supplies_cost || 0) +
        Number(s.implants_cost || 0) +
        Number(s.medications_cost || 0) +
        Number(s.tray_cost || 0),
      0
    );
    const totalRoomLabor = activeCases.reduce(
      (acc, s) => acc + Number(s.actual_room_cost || 0) + Number(s.actual_labor_cost || 0),
      0
    );
    const contributionMargin = Math.round(totalRevenue - totalSupplies - totalRoomLabor);
    const marginPerOrHour =
      totalOrMinutes > 0 ? Math.round(contributionMargin / (totalOrMinutes / 60)) : 0;

    const casesWithActualStart = activeCases.filter((s) => s.start_time && s.actual_start_time);
    let firstCaseOnTimePct = totalCases > 0 ? 100 : 0;
    if (casesWithActualStart.length > 0) {
      const onTimeCount = casesWithActualStart.filter((s) => {
        const sched = parseMinutesFromTime(s.scheduled_start_time || s.start_time);
        const actual = parseMinutesFromTime(s.actual_start_time);
        return sched != null && actual != null && actual <= sched + 5;
      }).length;
      firstCaseOnTimePct = Math.round((onTimeCount / casesWithActualStart.length) * 100);
    }

    const durationVarianceMinutes =
      totalCases > 0
        ? Math.round(
            activeCases.reduce(
              (acc, s) =>
                acc +
                Math.abs(
                  Number(s.actual_duration_minutes || s.duration_minutes || 0) -
                    Number(s.scheduled_duration_minutes || s.duration_minutes || 0)
                ),
              0
            ) / totalCases
          )
        : 0;

    const avgTurnoverMinutes =
      totalCases > 0
        ? Math.round(
            activeCases.reduce(
              (acc, s) => acc + Number(s.turnover_time || s.scheduled_turnover_minutes || 20),
              0
            ) / totalCases
          )
        : 0;

    const surgeonBlocks = (orBlocks || []).filter(
      (b) => b.surgeon_id != null && String(b.surgeon_id) === String(surgeon.id)
    );
    const allocatedBlockHours =
      surgeonBlocks.length > 0
        ? Math.max(
            1,
            Math.round(
              surgeonBlocks.reduce((acc, b) => acc + Number(b.allocated_minutes || 480), 0) / 60
            )
          )
        : Math.max(1, Math.round(totalOrMinutes / 60 / 0.85) || 0);
    const blockUtilizationPct =
      totalOrMinutes > 0 && allocatedBlockHours > 0
        ? Math.min(100, Math.round(((totalOrMinutes / 60) / allocatedBlockHours) * 100))
        : 0;

    const lateCancellationRate =
      totalCases + cancelledCases.length > 0
        ? Number(((cancelledCases.length / (totalCases + cancelledCases.length)) * 100).toFixed(1))
        : 0;

    const documentedCases = activeCases.filter(
      (s) =>
        Boolean(s.pre_op_diagnosis) ||
        (Array.isArray(s.cpt_codes) && s.cpt_codes.length > 0) ||
        s.payment_model === 'Cosmetic_Fixed'
    ).length;
    const docCompletenessPct =
      totalCases > 0 ? Math.round((documentedCases / totalCases) * 100) : 100;

    const avgSupplyCostPerCase = totalCases > 0 ? Math.round(totalSupplies / totalCases) : 0;
    const supplyCostVariancePct =
      facilityAvgSupplyPerCase > 0 && avgSupplyCostPerCase > 0
        ? Number(
            (((avgSupplyCostPerCase - facilityAvgSupplyPerCase) / facilityAvgSupplyPerCase) * 100).toFixed(1)
          )
        : 0;

    const commercialCases = activeCases.filter(
      (s) => s.payment_model === 'Insurance' || s.payment_model === 'Cosmetic_Fixed'
    ).length;
    const commercialRatio = totalCases > 0 ? commercialCases / totalCases : 0.5;

    const financialScore =
      totalCases > 0
        ? calculateFinancialScore({
            marginPerHour: Math.max(0, marginPerOrHour),
            netCollections: Math.max(0, totalRevenue),
            billedCharges: Math.max(1, totalRevenue),
            commercialRatio,
          })
        : 0;
    const operationalScore =
      totalCases > 0
        ? calculateOperationalScore({
            firstCaseOnTimePct,
            durationVarianceMinutes,
            avgTurnoverMinutes,
          })
        : 0;
    const blockScore =
      totalCases > 0
        ? calculateBlockScore({
            blockUtilizationPct,
            releaseNoticeHours: 72,
            addonCasesCount: 0,
          })
        : 0;
    const qualityScore =
      totalCases > 0
        ? calculateQualityScore({
            lateCancellationRate,
            docCompletenessPct,
            hospitalTransfersCount: 0,
          })
        : 0;
    const supplyScore =
      totalCases > 0
        ? calculateSupplyScore({
            costVariancePct: Math.max(0, supplyCostVariancePct),
            unusedWastePct: 1.5,
            daysSincePrefCardReview: 60,
          })
        : 0;

    const compositeScore =
      totalCases > 0
        ? calculateCompositeScore({
            financialScore,
            operationalScore,
            blockScore,
            qualityScore,
            supplyScore,
          })
        : 0;

    const tier = classifyPerformanceTier(compositeScore);

    return {
      id: surgeon.id,
      name: displayName,
      specialty: surgeon.specialty || 'General Surgery',
      npi: surgeon.npi || '—',
      tier,
      compositeScore,
      financialScore,
      operationalScore,
      blockScore,
      qualityScore,
      supplyScore,
      totalCases,
      totalOrMinutes,
      totalRevenue: Math.round(totalRevenue),
      contributionMargin,
      marginPerOrHour,
      firstCaseOnTimePct,
      durationVarianceMinutes,
      avgTurnoverMinutes,
      blockUtilizationPct,
      allocatedBlockHours,
      releaseNoticeHours: 72,
      lateCancellationRate,
      docCompletenessPct,
      supplyCostVariancePct,
      avgSupplyCostPerCase,
      volumeGrowthPct: 0,
    };
  });
}

export const SEED_SURGEON_INTELLIGENCE_PROFILES = [];

export default {
  PERFORMANCE_TIERS,
  SCORING_WEIGHTS,
  ALERT_TYPES,
  calculateFinancialScore,
  calculateOperationalScore,
  calculateBlockScore,
  calculateQualityScore,
  calculateSupplyScore,
  calculateCompositeScore,
  classifyPerformanceTier,
  detectSurgeonAlerts,
  calculateFacilitySurgeonKpis,
  buildSurgeonIntelligenceProfiles,
  SEED_SURGEON_INTELLIGENCE_PROFILES
};

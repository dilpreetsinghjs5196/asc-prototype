/**
 * ==============================================================================
 * Phase B2: Surgeon Implant Variance Service
 * Module 11: Surgeon & Clinical Intelligence
 * Description: Deterministic calculations for procedure-level surgeon implant cost
 *              variance, construct substitution savings, sterile waste quantification,
 *              and preference card harmonization.
 * ==============================================================================
 */

export const VARIANCE_STATUSES = {
  EFFICIENT: {
    key: 'EFFICIENT',
    label: 'Efficient (≤ 5%)',
    color: '#059669', // Emerald
    badgeBg: 'rgba(5, 150, 105, 0.12)',
    badgeBorder: 'rgba(5, 150, 105, 0.35)',
    badgeText: '#059669'
  },
  MODERATE_VARIANCE: {
    key: 'MODERATE_VARIANCE',
    label: 'Moderate (5% - 20%)',
    color: '#d97706', // Amber
    badgeBg: 'rgba(217, 119, 6, 0.12)',
    badgeBorder: 'rgba(217, 119, 6, 0.35)',
    badgeText: '#d97706'
  },
  HIGH_VARIANCE_OUTLIER: {
    key: 'HIGH_VARIANCE_OUTLIER',
    label: 'High Outlier (> 20%)',
    color: '#dc2626', // Crimson
    badgeBg: 'rgba(220, 38, 38, 0.12)',
    badgeBorder: 'rgba(220, 38, 38, 0.35)',
    badgeText: '#dc2626'
  }
};

export const IMPLANT_STANDARDS = {
  MAX_ACCEPTABLE_VARIANCE_PCT: 5.0,
  CRITICAL_OUTLIER_THRESHOLD_PCT: 20.0,
  MAX_STERILE_WASTE_PCT: 3.0
};

/**
 * Calculate Unit Cost Variance ($)
 */
export function calculateUnitVariance(surgeonCost = 0, peerMedianCost = 0) {
  const delta = surgeonCost - peerMedianCost;
  return Number(delta.toFixed(2));
}

/**
 * Calculate Variance Percentage (%)
 */
export function calculateVariancePct(surgeonCost = 0, peerMedianCost = 0) {
  if (peerMedianCost <= 0) return 0.0;
  const pct = ((surgeonCost - peerMedianCost) / peerMedianCost) * 100;
  return Number(pct.toFixed(2));
}

/**
 * Classify Variance Status
 */
export function classifyVarianceStatus(variancePct = 0) {
  if (variancePct <= IMPLANT_STANDARDS.MAX_ACCEPTABLE_VARIANCE_PCT) {
    return 'EFFICIENT';
  }
  if (variancePct < IMPLANT_STANDARDS.CRITICAL_OUTLIER_THRESHOLD_PCT) {
    return 'MODERATE_VARIANCE';
  }
  return 'HIGH_VARIANCE_OUTLIER';
}

/**
 * Calculate Total Excess Spend ($)
 */
export function calculateTotalExcessSpend(unitVariance = 0, caseCount = 0) {
  if (unitVariance <= 0 || caseCount <= 0) return 0.0;
  const total = unitVariance * caseCount;
  return Number(total.toFixed(2));
}

/**
 * Calculate Potential Savings from Construct Substitution ($)
 */
export function calculatePotentialSavings(surgeonCost = 0, substituteCost = 0, caseCount = 0) {
  if (caseCount <= 0) {
    return { unitSavings: 0.0, totalSavings: 0.0 };
  }
  const unitSavings = Math.max(0, surgeonCost - substituteCost);
  const totalSavings = unitSavings * caseCount;
  return {
    unitSavings: Number(unitSavings.toFixed(2)),
    totalSavings: Number(totalSavings.toFixed(2))
  };
}

/**
 * Calculate Sterile Waste Metrics
 */
export function calculateSterileWaste(wastedCost = 0, totalStagedCost = 0) {
  if (totalStagedCost <= 0) {
    return { wasteRatePct: 0.0, isExcessive: false };
  }
  const rate = (wastedCost / totalStagedCost) * 100;
  const wasteRatePct = Number(rate.toFixed(2));
  return {
    wasteRatePct,
    isExcessive: wasteRatePct > IMPLANT_STANDARDS.MAX_STERILE_WASTE_PCT
  };
}

/**
 * Aggregate Facility-Wide Implant Variance KPIs
 */
export function calculateFacilityImplantKpis(variances = []) {
  if (!variances || variances.length === 0) {
    return {
      totalProcedures: 0,
      totalImplantSpend: 0,
      totalExcessSpend: 0,
      totalRealizableSavings: 0,
      avgSterileWastePct: 0,
      outliersCount: 0
    };
  }

  let totalSpend = 0;
  let totalExcess = 0;
  let totalSavings = 0;
  let totalWasteRate = 0;
  let outliersCount = 0;

  variances.forEach(v => {
    totalSpend += (v.surgeonAvgImplantCost || 0) * (v.caseCount || 0);
    totalExcess += v.totalExcessSpend || 0;
    totalSavings += v.potentialTotalSavings || 0;
    totalWasteRate += v.wasteRatePct || 0;
    if (v.varianceStatus === 'HIGH_VARIANCE_OUTLIER') {
      outliersCount += 1;
    }
  });

  return {
    totalProcedures: variances.length,
    totalImplantSpend: Math.round(totalSpend),
    totalExcessSpend: Math.round(totalExcess),
    totalRealizableSavings: Math.round(totalSavings),
    avgSterileWastePct: Number((totalWasteRate / variances.length).toFixed(1)),
    outliersCount
  };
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
  const days = daysMap[timeHorizon] || 365;
  const msWindow = days * 24 * 60 * 60 * 1000;
  const nowMs = now.getTime();

  return surgeries.filter((s) => {
    if (!s.date) return false;
    const d = new Date(s.date);
    if (Number.isNaN(d.getTime())) return false;
    return Math.abs(d.getTime() - nowMs) <= msWindow;
  });
}

function parseCptList(rawCpt) {
  if (Array.isArray(rawCpt)) return rawCpt.map(String).filter(Boolean);
  if (typeof rawCpt === 'string' && rawCpt.trim()) {
    try {
      const parsed = JSON.parse(rawCpt);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      return rawCpt.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

/**
 * Build live Surgeon Implant & Supply Variance records from DB surgeons + surgeries
 */
export function buildSurgeonImplantVariances({
  surgeons = [],
  surgeries = [],
  cptCodes = [],
  timeHorizon = '365D',
} = {}) {
  const scopedSurgeries = filterSurgeriesByHorizon(surgeries, timeHorizon);
  const activeSurgeons = (surgeons || []).filter(
    (s) => !s.status || String(s.status).toLowerCase() === 'active'
  );
  const cptDescMap = new Map(
    (cptCodes || []).map((c) => [String(c.code || c.cpt_code), c.description || c.short_description || 'Surgical Procedure'])
  );

  const pairMap = new Map();
  const cptCostsMap = new Map();

  scopedSurgeries.forEach((s) => {
    if (String(s.status || '').toLowerCase() === 'cancelled') return;

    const implantAndSupply =
      Number(s.implants_cost || 0) +
      Number(s.supplies_cost || 0) +
      Number(s.tray_cost || 0);

    // Resolve surgeon
    let matchedSurgeon = activeSurgeons.find(
      (sr) => s.surgeon_id != null && String(sr.id) === String(s.surgeon_id)
    );
    if (!matchedSurgeon && s.doctor_name) {
      const docNorm = normalizeSurgeonKey(s.doctor_name);
      matchedSurgeon = activeSurgeons.find((sr) => {
        const f1 = normalizeSurgeonKey(`${sr.firstname || ''} ${sr.lastname || ''}`);
        const f2 = normalizeSurgeonKey(`${sr.lastname || ''} ${sr.firstname || ''}`);
        return docNorm && (docNorm === f1 || docNorm === f2);
      });
    }
    if (!matchedSurgeon) return;

    const fullName = `${matchedSurgeon.firstname || ''} ${matchedSurgeon.lastname || ''}`.trim();
    const surgeonName = fullName
      ? fullName.toLowerCase().startsWith('dr.')
        ? fullName
        : `Dr. ${fullName}`
      : matchedSurgeon.name || `Surgeon #${matchedSurgeon.id}`;

    const codes = parseCptList(s.cpt_codes);
    const cptCode = codes[0] || (s.payment_model === 'Cosmetic_Fixed' ? 'COSMETIC' : 'UNSPEC');
    if (implantAndSupply <= 0 && cptCode === 'UNSPEC') return;

    const key = `${matchedSurgeon.id}::${cptCode}`;
    const entry = pairMap.get(key) || {
      id: `var-${matchedSurgeon.id}-${cptCode}`,
      surgeonId: matchedSurgeon.id,
      surgeonName,
      specialty: matchedSurgeon.specialty || 'General Surgery',
      cptCode,
      procedureName:
        cptCode === 'COSMETIC'
          ? 'Cosmetic / Self-Pay Flat-Rate Case'
          : cptDescMap.get(cptCode) || `CPT ${cptCode}`,
      caseCount: 0,
      totalImplantCost: 0,
    };
    entry.caseCount += 1;
    entry.totalImplantCost += implantAndSupply;
    pairMap.set(key, entry);

    if (implantAndSupply > 0) {
      const list = cptCostsMap.get(cptCode) || [];
      list.push(implantAndSupply);
      cptCostsMap.set(cptCode, list);
    }
  });

  const rows = [];
  pairMap.forEach((entry) => {
    const avgCost = entry.caseCount > 0 ? Number((entry.totalImplantCost / entry.caseCount).toFixed(2)) : 0;
    const cptSamples = (cptCostsMap.get(entry.cptCode) || []).slice().sort((a, b) => a - b);
    const peerMedian =
      cptSamples.length > 0
        ? Number(cptSamples[Math.floor(cptSamples.length / 2)].toFixed(2))
        : avgCost;
    const contractBaseline = Number((peerMedian * 0.9).toFixed(2));
    const unitVar = calculateUnitVariance(avgCost, peerMedian);
    const varPct = calculateVariancePct(avgCost, peerMedian);
    const status = classifyVarianceStatus(varPct);
    const excessSpend = calculateTotalExcessSpend(unitVar, entry.caseCount);
    const potSav = calculatePotentialSavings(avgCost, contractBaseline, entry.caseCount);

    if (entry.totalImplantCost > 0 || entry.caseCount >= 3) {
      rows.push({
        id: entry.id,
        surgeonId: entry.surgeonId,
        surgeonName: entry.surgeonName,
        specialty: entry.specialty,
        cptCode: entry.cptCode,
        procedureName: entry.procedureName,
        caseCount: entry.caseCount,
        surgeonAvgImplantCost: avgCost,
        peerMedianImplantCost: peerMedian,
        contractBaselineCost: contractBaseline,
        unitCostVariance: unitVar,
        variancePct: varPct,
        totalExcessSpend: excessSpend,
        primaryVendorName: 'Facility Formulary',
        primaryConstructName: entry.procedureName,
        recommendedSubstitute: `Contracted ${entry.cptCode} Formulary Standard`,
        potentialUnitSavings: potSav.unitSavings,
        potentialTotalSavings: potSav.totalSavings,
        wasteRatePct: 0,
        wasteCostTotal: 0,
        varianceStatus: status,
      });
    }
  });

  return rows.sort((a, b) => b.totalExcessSpend - a.totalExcessSpend || b.caseCount - a.caseCount);
}

export const SEED_SURGEON_IMPLANT_VARIANCES = [];

export default {
  VARIANCE_STATUSES,
  IMPLANT_STANDARDS,
  calculateUnitVariance,
  calculateVariancePct,
  classifyVarianceStatus,
  calculateTotalExcessSpend,
  calculatePotentialSavings,
  calculateSterileWaste,
  calculateFacilityImplantKpis,
  buildSurgeonImplantVariances,
  SEED_SURGEON_IMPLANT_VARIANCES
};

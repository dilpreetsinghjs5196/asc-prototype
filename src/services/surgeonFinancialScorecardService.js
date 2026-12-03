/**
 * ==============================================================================
 * Phase B1: Surgeon Financial Scorecard Service
 * Module 11: Surgeon & Clinical Intelligence
 * Description: Deterministic financial calculations for surgeon volume, billed charges,
 *              net collections, direct costs, contribution margin per OR-hour,
 *              payer mix, and CPT procedural economics.
 * ==============================================================================
 */

export const PAYER_CATEGORIES = {
  COMMERCIAL: { key: 'COMMERCIAL', label: 'Commercial PPO/HMO', color: '#0284c7' },
  MEDICARE: { key: 'MEDICARE', label: 'Medicare ASC', color: '#059669' },
  MEDICAID: { key: 'MEDICAID', label: 'Managed Medicaid', color: '#d97706' },
  WORKERS_COMP: { key: 'WORKERS_COMP', label: 'Workers Compensation', color: '#475569' },
  SELF_PAY: { key: 'SELF_PAY', label: 'Self-Pay / Cosmetic', color: '#dc2626' }
};

export const FINANCIAL_BENCHMARKS = {
  TARGET_COLLECTION_REALIZATION_PCT: 70.0,
  TARGET_MARGIN_PER_OR_HOUR: 1800.0,
  TARGET_CONTRIBUTION_MARGIN_PCT: 60.0,
  MAX_DIRECT_COST_RATIO_PCT: 40.0
};

/**
 * Calculate Net Collection Realization Rate (%)
 */
export function calculateRealizationRate(netCollections = 0, grossBilled = 0) {
  if (grossBilled <= 0) return 0.0;
  const rate = (netCollections / grossBilled) * 100;
  return Number(rate.toFixed(2));
}

/**
 * Calculate Total Direct Case Cost ($)
 */
export function calculateTotalDirectCost(costs = {}) {
  const {
    laborCost = 0,
    implantCost = 0,
    supplyCost = 0,
    sterileCost = 0
  } = costs;

  const total = laborCost + implantCost + supplyCost + sterileCost;
  return Number(total.toFixed(2));
}

/**
 * Calculate Net Contribution Margin ($)
 */
export function calculateContributionMargin(netCollections = 0, totalDirectCost = 0) {
  const cm = netCollections - totalDirectCost;
  return Number(cm.toFixed(2));
}

/**
 * Calculate Contribution Margin Percentage (%)
 */
export function calculateContributionMarginPct(netContributionMargin = 0, netCollections = 0) {
  if (netCollections <= 0) return 0.0;
  const pct = (netContributionMargin / netCollections) * 100;
  return Number(pct.toFixed(2));
}

/**
 * Calculate Contribution Margin per OR-Hour ($/OR-hr)
 */
export function calculateMarginPerOrHour(netContributionMargin = 0, totalOrMinutes = 0) {
  if (totalOrMinutes <= 0) return 0.0;
  const orHours = totalOrMinutes / 60;
  const yieldPerHour = netContributionMargin / orHours;
  return Number(yieldPerHour.toFixed(2));
}

/**
 * Calculate Percentile Rank of a value in a dataset
 */
export function calculatePercentileRank(value, allValues = []) {
  if (!allValues || allValues.length === 0) return 50.0;
  const sorted = [...allValues].sort((a, b) => a - b);
  const below = sorted.filter(v => v < value).length;
  const rank = (below / sorted.length) * 100;
  return Number(rank.toFixed(1));
}

/**
 * Flag Negative-Margin Loss Leaders
 */
export function flagNegativeMarginCpts(cptList = []) {
  return cptList.filter(c => (c.avgContributionMargin || 0) < 0);
}

/**
 * Aggregate Facility-Wide Financial KPIs
 */
export function calculateFacilityFinancialKpis(scorecards = []) {
  if (!scorecards || scorecards.length === 0) {
    return {
      totalCases: 0,
      totalGrossBilled: 0,
      totalNetCollections: 0,
      totalContributionMargin: 0,
      avgMarginPerOrHour: 0,
      facilityRealizationPct: 0
    };
  }

  let totalCases = 0;
  let totalBilled = 0;
  let totalCollected = 0;
  let totalCm = 0;
  let totalMinutes = 0;

  scorecards.forEach(s => {
    totalCases += s.totalCases || 0;
    totalBilled += s.grossBilledCharges || 0;
    totalCollected += s.netCollections || 0;
    totalCm += s.netContributionMargin || 0;
    totalMinutes += s.totalOrMinutes || 0;
  });

  const realizationPct = totalBilled > 0 ? (totalCollected / totalBilled) * 100 : 0;
  const avgMarginPerHour = totalMinutes > 0 ? totalCm / (totalMinutes / 60) : 0;

  return {
    totalCases,
    totalGrossBilled: Math.round(totalBilled),
    totalNetCollections: Math.round(totalCollected),
    totalContributionMargin: Math.round(totalCm),
    avgMarginPerOrHour: Math.round(avgMarginPerHour),
    facilityRealizationPct: Number(realizationPct.toFixed(1))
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

function classifyPayerCategory(surgery) {
  if (surgery.payment_model === 'Cosmetic_Fixed' || surgery.payment_model === 'Self_Pay') {
    return 'SELF_PAY';
  }
  if (surgery.payment_model === 'Workers_Comp') {
    return 'WORKERS_COMP';
  }
  const prov = String(surgery.patients?.insurance_provider || surgery.patients?.insurance_type || '').toLowerCase();
  if (prov.includes('medicare')) return 'MEDICARE';
  if (prov.includes('medicaid')) return 'MEDICAID';
  if (prov.includes('worker')) return 'WORKERS_COMP';
  if (prov.includes('self')) return 'SELF_PAY';
  return 'COMMERCIAL';
}

/**
 * Build live Surgeon Financial Scorecards deterministically from DB surgeons + surgeries
 */
export function buildSurgeonFinancialScorecards({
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

  const rawCards = activeSurgeons.map((surgeon) => {
    const fullName = `${surgeon.firstname || ''} ${surgeon.lastname || ''}`.trim();
    const surgeonName = fullName
      ? fullName.toLowerCase().startsWith('dr.')
        ? fullName
        : `Dr. ${fullName}`
      : surgeon.name || `Surgeon #${surgeon.id}`;

    const normFull = normalizeSurgeonKey(fullName);
    const normReversed = normalizeSurgeonKey(`${surgeon.lastname || ''} ${surgeon.firstname || ''}`);

    const activeCases = scopedSurgeries.filter((s) => {
      if (String(s.status || '').toLowerCase() === 'cancelled') return false;
      if (s.surgeon_id != null && String(s.surgeon_id) === String(surgeon.id)) return true;
      const docNorm = normalizeSurgeonKey(s.doctor_name);
      return docNorm && (docNorm === normFull || docNorm === normReversed);
    });

    const totalCases = activeCases.length;
    const totalOrMinutes = activeCases.reduce(
      (acc, s) => acc + Number(s.actual_duration_minutes || s.duration_minutes || s.scheduled_duration_minutes || 0),
      0
    );
    const avgCaseMinutes = totalCases > 0 ? Number((totalOrMinutes / totalCases).toFixed(2)) : 0;

    let netCollections = 0;
    let grossBilledCharges = 0;
    let directLaborCost = 0;
    let directImplantCost = 0;
    let directSupplyCost = 0;
    let directSterileCost = 0;
    let roomCostTotal = 0;

    const payerMap = new Map();
    const cptMap = new Map();

    activeCases.forEach((s) => {
      const net =
        s.payment_model === 'Cosmetic_Fixed'
          ? Number(s.cosmetic_facility_fee || s.expected_reimbursement || 0)
          : Number(s.expected_reimbursement || 0);
      const writeOff = Number(s.write_off || 0);
      const gross = net + writeOff;

      const labor = Number(s.actual_labor_cost || 0);
      const implant = Number(s.implants_cost || 0);
      const supply = Number(s.supplies_cost || 0) + Number(s.medications_cost || 0);
      const sterile = Number(s.tray_cost || 0);
      const room = Number(s.actual_room_cost || 0);
      const caseDirect = calculateTotalDirectCost({
        laborCost: labor,
        implantCost: implant,
        supplyCost: supply,
        sterileCost: sterile + room,
      });

      netCollections += net;
      grossBilledCharges += gross;
      directLaborCost += labor;
      directImplantCost += implant;
      directSupplyCost += supply;
      directSterileCost += sterile;
      roomCostTotal += room;

      const pCat = classifyPayerCategory(s);
      const pEntry = payerMap.get(pCat) || { payerCategory: pCat, caseCount: 0, collected: 0 };
      pEntry.caseCount += 1;
      pEntry.collected += net;
      payerMap.set(pCat, pEntry);

      const caseMins = Number(s.actual_duration_minutes || s.duration_minutes || s.scheduled_duration_minutes || 60);
      const codes = parseCptList(s.cpt_codes);
      const primaryCode = codes[0] || (s.payment_model === 'Cosmetic_Fixed' ? 'COSMETIC' : 'UNSPEC');
      const cEntry = cptMap.get(primaryCode) || {
        cptCode: primaryCode,
        description:
          primaryCode === 'COSMETIC'
            ? 'Cosmetic / Self-Pay Flat-Rate Case'
            : cptDescMap.get(primaryCode) || `CPT ${primaryCode}`,
        cases: 0,
        totalDuration: 0,
        totalBilled: 0,
        totalCollected: 0,
        totalDirect: 0,
      };
      cEntry.cases += 1;
      cEntry.totalDuration += caseMins;
      cEntry.totalBilled += gross;
      cEntry.totalCollected += net;
      cEntry.totalDirect += caseDirect;
      cptMap.set(primaryCode, cEntry);
    });

    const totalDirectCost = calculateTotalDirectCost({
      laborCost: directLaborCost,
      implantCost: directImplantCost,
      supplyCost: directSupplyCost,
      sterileCost: directSterileCost + roomCostTotal,
    });
    const contractualAdjustments = Math.max(0, Math.round(grossBilledCharges - netCollections));
    const collectionRealizationPct = calculateRealizationRate(netCollections, grossBilledCharges);
    const netContributionMargin = calculateContributionMargin(netCollections, totalDirectCost);
    const contributionMarginPct = calculateContributionMarginPct(netContributionMargin, netCollections);
    const marginPerOrHour = calculateMarginPerOrHour(netContributionMargin, totalOrMinutes);

    const payerMix = Array.from(payerMap.values())
      .map((p) => ({
        payerCategory: p.payerCategory,
        caseCount: p.caseCount,
        collected: Math.round(p.collected),
        sharePct: totalCases > 0 ? Number(((p.caseCount / totalCases) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.caseCount - a.caseCount);

    const cptEconomics = Array.from(cptMap.values())
      .map((c) => {
        const avgDur = c.cases > 0 ? Math.round(c.totalDuration / c.cases) : 0;
        const avgBill = c.cases > 0 ? Math.round(c.totalBilled / c.cases) : 0;
        const avgColl = c.cases > 0 ? Math.round(c.totalCollected / c.cases) : 0;
        const avgDir = c.cases > 0 ? Math.round(c.totalDirect / c.cases) : 0;
        const avgCm = avgColl - avgDir;
        const mPerHr = c.totalDuration > 0 ? Number(((c.totalCollected - c.totalDirect) / (c.totalDuration / 60)).toFixed(2)) : 0;
        return {
          cptCode: c.cptCode,
          description: c.description,
          cases: c.cases,
          avgDuration: avgDur,
          avgBilled: avgBill,
          avgCollected: avgColl,
          avgDirectCost: avgDir,
          avgContributionMargin: avgCm,
          marginPerOrHour: mPerHr,
        };
      })
      .sort((a, b) => b.cases - a.cases);

    return {
      surgeonId: surgeon.id,
      surgeonName,
      specialty: surgeon.specialty || 'General Surgery',
      npi: surgeon.npi || '—',
      totalCases,
      totalOrMinutes,
      avgCaseMinutes,
      grossBilledCharges: Math.round(grossBilledCharges),
      contractualAdjustments,
      netCollections: Math.round(netCollections),
      collectionRealizationPct,
      directLaborCost: Math.round(directLaborCost),
      directImplantCost: Math.round(directImplantCost),
      directSupplyCost: Math.round(directSupplyCost),
      directSterileCost: Math.round(directSterileCost),
      totalDirectCost: Math.round(totalDirectCost),
      netContributionMargin: Math.round(netContributionMargin),
      contributionMarginPct,
      marginPerOrHour,
      facilityPercentileRank: 50.0,
      payerMix,
      cptEconomics,
    };
  });

  const allMargins = rawCards.filter((c) => c.totalCases > 0).map((c) => c.marginPerOrHour);
  return rawCards.map((c) => ({
    ...c,
    facilityPercentileRank: c.totalCases > 0 ? calculatePercentileRank(c.marginPerOrHour, allMargins) : 0,
  }));
}

export const SEED_SURGEON_FINANCIAL_SCORECARDS = [];

export default {
  PAYER_CATEGORIES,
  FINANCIAL_BENCHMARKS,
  calculateRealizationRate,
  calculateTotalDirectCost,
  calculateContributionMargin,
  calculateContributionMarginPct,
  calculateMarginPerOrHour,
  calculatePercentileRank,
  flagNegativeMarginCpts,
  calculateFacilityFinancialKpis,
  buildSurgeonFinancialScorecards,
  SEED_SURGEON_FINANCIAL_SCORECARDS
};

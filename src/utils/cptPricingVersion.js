/**
 * Pure, zero-dependency, timezone-safe Quarterly CPT Date-of-Service (DOS) pricing resolver.
 *
 * Resolves the exact CPT version active on a surgery's `date` (YYYY-MM-DD) within
 * `[effective_date, termination_date]`, preferring facility-specific overrides over
 * national/global rows (`facility_id IS NULL`). Never falls back blindly to another
 * quarter's price when a date is outside all known version windows.
 */

const pad2 = (n) => String(n).padStart(2, '0');

export const QUARTER_OPTIONS = [
  { quarter: 'Q1', label: 'Q1 (Jan–Mar)', startMonth: 1, endMonth: 3 },
  { quarter: 'Q2', label: 'Q2 (Apr–Jun)', startMonth: 4, endMonth: 6 },
  { quarter: 'Q3', label: 'Q3 (Jul–Sep)', startMonth: 7, endMonth: 9 },
  { quarter: 'Q4', label: 'Q4 (Oct–Dec)', startMonth: 10, endMonth: 12 }
];

export function normalizeIsoDate(value) {
  const s = String(value || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

export function normalizeCptCode(code) {
  return String(code || '').trim().toUpperCase();
}

export function getQuarterDateBounds(year, quarter) {
  const y = Number(year);
  const q = String(quarter || '').trim().toUpperCase();
  const def = QUARTER_OPTIONS.find((item) => item.quarter === q);
  if (!Number.isInteger(y) || y < 1990 || y > 2100 || !def) return null;
  const lastDay = new Date(Date.UTC(y, def.endMonth, 0, 12)).getUTCDate();
  return {
    year: y,
    quarter: def.quarter,
    label: `${y} ${def.quarter}`,
    effectiveDate: `${y}-${pad2(def.startMonth)}-01`,
    terminationDate: `${y}-${pad2(def.endMonth)}-${pad2(lastDay)}`
  };
}

export function getQuarterForDate(isoDate) {
  const clean = normalizeIsoDate(isoDate);
  if (!clean) return null;
  const year = Number(clean.slice(0, 4));
  const month = Number(clean.slice(5, 7));
  if (!year || month < 1 || month > 12) return null;
  const qNum = Math.ceil(month / 3);
  return getQuarterDateBounds(year, `Q${qNum}`);
}

export function getDayBeforeIso(isoDate) {
  const clean = normalizeIsoDate(isoDate);
  if (!clean) return '';
  const dt = new Date(`${clean}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Formats a concise human-readable badge label for a CPT version row (e.g. "2026 Q4").
 */
export function formatCptVersionBadge(row) {
  if (!row || typeof row !== 'object') return '';
  const eff = normalizeIsoDate(row.effective_date);
  const term = normalizeIsoDate(row.termination_date);
  if (!eff) {
    return row.version_year ? `${row.version_year}` : '';
  }
  const effQ = getQuarterForDate(eff);
  if (!effQ) return eff;
  if (eff === effQ.effectiveDate && term === effQ.terminationDate) {
    return effQ.label;
  }
  if (!term) {
    return `From ${effQ.label}`;
  }
  const termQ = getQuarterForDate(term);
  if (termQ && termQ.label !== effQ.label) {
    return `${effQ.label}–${termQ.label}`;
  }
  return effQ.label;
}

/**
 * Builds a multi-version lookup index `Map<CODE, version[]>` sorted newest `effective_date` first.
 * Facility-specific rows sort ahead of national/global rows on ties.
 */
export function buildCptVersionIndex(cptCodes = []) {
  const map = new Map();
  if (cptCodes instanceof Map) return cptCodes;
  for (const row of (Array.isArray(cptCodes) ? cptCodes : [])) {
    if (!row || typeof row !== 'object') continue;
    const code = normalizeCptCode(row.code || row.cpt_code);
    if (!code) continue;
    if (!map.has(code)) map.set(code, []);
    map.get(code).push(row);
  }
  for (const [, versions] of map) {
    versions.sort((a, b) => {
      const aFac = a?.facility_id ? 1 : 0;
      const bFac = b?.facility_id ? 1 : 0;
      const aEff = normalizeIsoDate(a?.effective_date);
      const bEff = normalizeIsoDate(b?.effective_date);
      if (aEff !== bEff) return bEff.localeCompare(aEff);
      if (aFac !== bFac) return bFac - aFac;
      const aTerm = normalizeIsoDate(a?.termination_date) || '9999-12-31';
      const bTerm = normalizeIsoDate(b?.termination_date) || '9999-12-31';
      return bTerm.localeCompare(aTerm);
    });
  }
  return map;
}

/**
 * Checks whether a single CPT version row covers `dos` (YYYY-MM-DD).
 */
export function doesVersionCoverDate(row, dos) {
  if (!row || typeof row !== 'object') return false;
  const cleanDos = normalizeIsoDate(dos);
  if (!cleanDos) return true;
  const eff = normalizeIsoDate(row.effective_date);
  const term = normalizeIsoDate(row.termination_date);
  if (eff && eff > cleanDos) return false;
  if (term && term < cleanDos) return false;
  return true;
}

/**
 * Resolves the exact CPT version row active on `dos` (YYYY-MM-DD) for `facilityId`.
 * Returns `null` when `dos` is provided and NO version covers that date (fails closed
 * instead of silently returning another quarter's price).
 */
export function resolveCptVersionForDate(cptIndexOrList, code, dos = null, facilityId = null) {
  const normCode = normalizeCptCode(code);
  if (!normCode) return null;
  const index = cptIndexOrList instanceof Map
    ? cptIndexOrList
    : buildCptVersionIndex(cptIndexOrList);
  const versions = index.get(normCode);
  if (!versions || versions.length === 0) return null;

  const cleanDos = normalizeIsoDate(dos);
  const targetFac = facilityId ? String(facilityId) : null;

  const candidates = versions.filter((row) => {
    if (targetFac && row.facility_id && String(row.facility_id) !== targetFac) return false;
    return cleanDos ? doesVersionCoverDate(row, cleanDos) : true;
  });

  if (candidates.length === 0) {
    // Only fall back to an undated legacy row when DOS is omitted; never return another quarter!
    return null;
  }

  // Prefer facility override matching targetFac over national/global row
  if (targetFac) {
    const facMatch = candidates.find((row) => String(row.facility_id || '') === targetFac);
    if (facMatch) return facMatch;
  }

  // If no DOS supplied, prefer currently open (null termination_date) version
  if (!cleanDos) {
    const openMatch = candidates.find((row) => !normalizeIsoDate(row.termination_date));
    if (openMatch) return openMatch;
  }

  return candidates[0];
}

/**
 * Extracts numeric Medicare/base reimbursement rate from a resolved CPT version row.
 */
export function extractCptVersionRate(row) {
  if (!row || typeof row !== 'object') return 0;
  const raw = row.wage_adjusted_rate ?? row.reimbursement ?? row.medicare_rate ?? row.contracted_reimbursement ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Convenience helper returning `{ version, rate, quarterLabel, matchedByDos }`.
 */
export function getCptRateForDate(cptIndexOrList, code, dos = null, facilityId = null) {
  const version = resolveCptVersionForDate(cptIndexOrList, code, dos, facilityId);
  return {
    version,
    rate: extractCptVersionRate(version),
    quarterLabel: formatCptVersionBadge(version),
    matchedByDos: Boolean(version && normalizeIsoDate(dos))
  };
}

/**
 * Deduplicates a list of multi-version CPT rows to at most 1 row per CPT code
 * active on `dos` (for dropdown selectors in SurgeryScheduler).
 */
export function selectActiveCptsForDate(cptCodes = [], dos = null, facilityId = null) {
  const index = buildCptVersionIndex(cptCodes);
  const result = [];
  for (const [code, versions] of index) {
    const active = resolveCptVersionForDate(index, code, dos, facilityId);
    if (active) {
      result.push(active);
    } else if (!normalizeIsoDate(dos) && versions[0]) {
      result.push(versions[0]);
    }
  }
  result.sort((a, b) => normalizeCptCode(a.code || a.cpt_code).localeCompare(normalizeCptCode(b.code || b.cpt_code)));
  return result;
}

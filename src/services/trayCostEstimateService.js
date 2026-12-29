/**
 * src/services/trayCostEstimateService.js
 * Zero-PHI CPT surgical tray cost estimation & provenance service.
 *
 * Guarantees:
 * - Zero PHI outbound: only allowlisted { cptCode, description, specialty } fields leave the client.
 * - No fabricated prices: returns structured errors/warnings if Edge Function invocation is unavailable.
 * - Zero silent overwrites: non-zero actual tray costs are preserved unless allowOverride is explicitly true.
 * - Full provenance: approved AI estimates record cpt_expenses._cost_provenance with source: 'AI_ESTIMATED'.
 */

import { deidentifyTextForAI } from '../utils/phiMasking.js';
import { extractSurgeryCptCodes, isCancelledSurgery } from '../agents/agentHelpers.js';

export const CPT_CODE_REGEX = /^[A-Z0-9]{4,5}$/;
export const MAX_TRAY_COST_BATCH_SIZE = 15;
export const TRAY_COST_DISCLAIMER =
  'AI-estimated surgical instrument tray processing/reprocessing benchmark only — NOT actual vendor invoice, contract pricing, or implant cost. Verify with sterile processing or materials management before approving.';

const ALLOWED_CONFIDENCE_LEVELS = new Set(['HIGH', 'MEDIUM', 'LOW']);
const MAX_DESCRIPTION_CHARS = 240;
const MAX_SPECIALTY_CHARS = 80;

function roundMoney(value) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

function sanitizeShortText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return deidentifyTextForAI(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseCptExpensesObject(cptExpenses) {
  if (!cptExpenses) return {};
  if (typeof cptExpenses === 'object' && !Array.isArray(cptExpenses)) {
    return { ...cptExpenses };
  }
  if (typeof cptExpenses === 'string') {
    try {
      const parsed = JSON.parse(cptExpenses);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...parsed };
      }
    } catch {
      return {};
    }
  }
  return {};
}

function extractActualTrayCost(surgery) {
  if (!surgery || typeof surgery !== 'object') return 0;
  const direct = Number(surgery.tray_cost);
  if (Number.isFinite(direct) && direct > 0) return roundMoney(direct);

  if (typeof surgery.notes === 'string') {
    const match = surgery.notes.match(/\[Tray Cost:\s*([\d.]+)\]/i);
    if (match) {
      const fromNote = Number(match[1]);
      if (Number.isFinite(fromNote) && fromNote > 0) return roundMoney(fromNote);
    }
  }
  return 0;
}

function normalizeEstimateRecord(raw, fallbackTimestamp) {
  if (!raw || typeof raw !== 'object') return null;
  const cptCode = String(raw.cptCode ?? raw.cpt_code ?? '').trim().toUpperCase();
  if (!CPT_CODE_REGEX.test(cptCode)) return null;

  const rawTrayCost = raw.trayCost ?? raw.tray_cost;
  const parsedTrayCost = Number(rawTrayCost);
  const trayCost = Number.isFinite(parsedTrayCost) && parsedTrayCost > 0 ? roundMoney(parsedTrayCost) : 0;
  const lowCandidate = raw.lowEstimate ?? raw.low_estimate;
  const highCandidate = raw.highEstimate ?? raw.high_estimate;
  const lowEstimate = Math.min(
    Number.isFinite(Number(lowCandidate)) && Number(lowCandidate) >= 0 ? roundMoney(lowCandidate) : trayCost,
    trayCost
  );
  const highEstimate = Math.max(
    Number.isFinite(Number(highCandidate)) && Number(highCandidate) >= 0 ? roundMoney(highCandidate) : trayCost,
    trayCost
  );

  const rawConfidence = String(raw.confidence ?? 'LOW').trim().toUpperCase();
  const confidence = ALLOWED_CONFIDENCE_LEVELS.has(rawConfidence) ? rawConfidence : 'LOW';
  const rationale = sanitizeShortText(raw.rationale, 500);
  const items = Array.isArray(raw.items)
    ? raw.items
        .filter((it) => it && typeof it === 'object')
        .slice(0, 12)
        .map((it) => ({
          name: sanitizeShortText(it.name, 140) || 'Surgical tray component',
          estimatedCost: roundMoney(it.estimatedCost ?? it.estimated_cost ?? it.cost),
        }))
    : [];

  return {
    cptCode,
    trayCost,
    lowEstimate,
    highEstimate,
    confidence,
    rationale,
    items,
    source: 'AI_ESTIMATED',
    disclaimer:
      typeof raw.disclaimer === 'string' && raw.disclaimer.trim()
        ? raw.disclaimer.trim()
        : TRAY_COST_DISCLAIMER,
    estimatedAt:
      typeof raw.estimatedAt === 'string' && raw.estimatedAt.trim()
        ? raw.estimatedAt.trim()
        : fallbackTimestamp,
  };
}

/**
 * Strictly validates and strips procedures to the Zero-PHI allowlist:
 * { cptCode, description, specialty }.
 *
 * @param {Array<Object|string>} procedures
 * @returns {{ valid: Array<{cptCode: string, description: string, specialty: string}>, rejected: Array<{input: any, reason: string}> }}
 */
export function validateZeroPhiCptPayload(procedures = []) {
  const valid = [];
  const rejected = [];
  const seen = new Map();

  if (!Array.isArray(procedures)) {
    return { valid, rejected: [{ input: null, reason: 'procedures must be an array.' }] };
  }

  for (const item of procedures) {
    if (item == null) {
      rejected.push({ input: item, reason: 'Null or undefined procedure entry.' });
      continue;
    }

    const isObj = typeof item === 'object';
    const rawCode = isObj
      ? (item.cptCode ?? item.cpt_code ?? item.code ?? '')
      : item;
    const cptCode = String(rawCode ?? '').trim().toUpperCase();

    if (!CPT_CODE_REGEX.test(cptCode)) {
      rejected.push({
        input: isObj ? (rawCode || '[missing-cpt]') : String(rawCode),
        reason: 'Invalid CPT code format (expected 4-5 alphanumeric characters).',
      });
      continue;
    }

    const description = isObj
      ? sanitizeShortText(item.description ?? item.name ?? '', MAX_DESCRIPTION_CHARS)
      : '';
    const specialty = isObj
      ? sanitizeShortText(item.specialty ?? item.category ?? item.body_part ?? '', MAX_SPECIALTY_CHARS)
      : '';

    if (seen.has(cptCode)) {
      const existing = seen.get(cptCode);
      if (!existing.description && description) existing.description = description;
      if (!existing.specialty && specialty) existing.specialty = specialty;
      continue;
    }

    const cleanEntry = { cptCode, description, specialty };
    seen.set(cptCode, cleanEntry);
    valid.push(cleanEntry);
  }

  return { valid, rejected };
}

/**
 * Extracts cost provenance metadata from surgery.cpt_expenses._cost_provenance.
 * Safely handles JSON-serialized strings.
 *
 * @param {Object} surgery
 * @returns {Object|null}
 */
export function getTrayCostProvenance(surgery) {
  if (!surgery || typeof surgery !== 'object') return null;
  const expenses = parseCptExpensesObject(surgery.cpt_expenses);
  const prov = expenses._cost_provenance;
  return prov && typeof prov === 'object' && !Array.isArray(prov) ? prov : null;
}

/**
 * Scans active (non-cancelled) surgeries to preserve actual tray costs, match existing
 * OT extra cost catalog rows, and deduplicate unique missing CPT codes for estimation.
 *
 * @param {Array<Object>} surgeries
 * @param {Array<Object>} cptCodes
 * @param {Array<Object>} otExtraCosts
 * @returns {{ actualKeptCount: number, catalogMatches: Array<Object>, missingCpts: Array<Object>, casesMissingTray: Array<Object> }}
 */
export function deduplicateMissingTrayCpts(surgeries = [], cptCodes = [], otExtraCosts = []) {
  const safeSurgeries = Array.isArray(surgeries) ? surgeries : [];
  const safeCptCatalog = Array.isArray(cptCodes) ? cptCodes : [];
  const safeOtCosts = Array.isArray(otExtraCosts) ? otExtraCosts : [];

  // Build CPT metadata lookup (description / specialty)
  const cptMetaMap = new Map();
  for (const row of safeCptCatalog) {
    if (!row || typeof row !== 'object') continue;
    const code = String(row.code ?? row.cpt_code ?? '').trim().toUpperCase();
    if (!CPT_CODE_REGEX.test(code)) continue;
    cptMetaMap.set(code, {
      description: sanitizeShortText(row.description ?? row.name ?? row.procedure_name ?? '', MAX_DESCRIPTION_CHARS),
      specialty: sanitizeShortText(row.specialty ?? row.category ?? row.body_part ?? '', MAX_SPECIALTY_CHARS),
    });
  }

  // Build OT extra cost lookup where tray_cost > 0
  const otCostMap = new Map();
  for (const row of safeOtCosts) {
    if (!row || typeof row !== 'object') continue;
    const trayCost = Number(row.tray_cost);
    if (!Number.isFinite(trayCost) || trayCost <= 0) continue;
    const code = String(row.cpt_codes ?? row.cpt_code ?? '').trim().toUpperCase();
    if (!CPT_CODE_REGEX.test(code)) continue;
    if (!otCostMap.has(code)) {
      otCostMap.set(code, row);
    }
  }

  let actualKeptCount = 0;
  const catalogMatches = [];
  const casesMissingTray = [];
  const missingMap = new Map();

  for (const surgery of safeSurgeries) {
    if (!surgery || isCancelledSurgery(surgery)) continue;

    // 1. Preserve non-zero actual tray cost first (column or [Tray Cost: X] note)
    if (extractActualTrayCost(surgery) > 0) {
      actualKeptCount += 1;
      continue;
    }

    const rawCodes = extractSurgeryCptCodes(surgery);
    const validCodes = [];
    const seenForCase = new Set();
    for (const c of rawCodes) {
      const normalized = String(c || '').trim().toUpperCase();
      if (CPT_CODE_REGEX.test(normalized) && !seenForCase.has(normalized)) {
        seenForCase.add(normalized);
        validCodes.push(normalized);
      }
    }

    // 2. Check OT extra cost catalog match second
    let matchedCode = null;
    let matchedRow = null;
    for (const code of validCodes) {
      if (otCostMap.has(code)) {
        matchedCode = code;
        matchedRow = otCostMap.get(code);
        break;
      }
    }

    if (matchedRow) {
      catalogMatches.push({
        surgeryId: surgery.id,
        cptCode: matchedCode,
        trayCost: roundMoney(matchedRow.tray_cost),
        catalogRow: matchedRow,
      });
      continue;
    }

    // 3. Otherwise record case as missing tray cost and deduplicate CPTs
    casesMissingTray.push(surgery);
    for (const code of validCodes) {
      if (!missingMap.has(code)) {
        const meta = cptMetaMap.get(code) || {};
        missingMap.set(code, {
          cptCode: code,
          description: meta.description || '',
          specialty: meta.specialty || sanitizeShortText(surgery.specialty || '', MAX_SPECIALTY_CHARS),
          surgeryIds: [],
          count: 0,
        });
      }
      const entry = missingMap.get(code);
      if (surgery.id !== undefined && surgery.id !== null) {
        entry.surgeryIds.push(surgery.id);
      }
      entry.count += 1;
    }
  }

  const missingCpts = Array.from(missingMap.values()).sort((a, b) => b.count - a.count || a.cptCode.localeCompare(b.cptCode));

  return {
    actualKeptCount,
    catalogMatches,
    missingCpts,
    casesMissingTray,
  };
}

/**
 * Invokes the gemini-proxy Edge Function in cpt-tray-cost-estimate mode in Zero-PHI batches of <= 15 CPTs.
 * Never fabricates fallback dollar estimates when the Edge Function is unavailable.
 *
 * @param {Array<Object|string>} procedures
 * @param {Object} [options]
 * @param {string} [options.facilityId]
 * @param {Function} [options.invokeFn] - Optional custom invoker `(fnName, options) => Promise<{ data, error }>`
 * @param {number} [options.batchSize=15]
 */
export async function estimateCptTrayCosts(
  procedures = [],
  { facilityId, invokeFn, batchSize = MAX_TRAY_COST_BATCH_SIZE } = {}
) {
  const { valid, rejected } = validateZeroPhiCptPayload(procedures);
  const safeBatchSize = Math.max(1, Math.min(MAX_TRAY_COST_BATCH_SIZE, Math.floor(Number(batchSize) || MAX_TRAY_COST_BATCH_SIZE)));
  const estimatedAt = new Date().toISOString();

  if (valid.length === 0) {
    return {
      success: false,
      source: 'AI_ESTIMATED',
      estimates: [],
      rejected,
      warnings: ['No valid CPT codes provided for tray cost estimation.'],
      errors: [],
      estimatedAt,
      disclaimer: TRAY_COST_DISCLAIMER,
    };
  }

  let invoker = typeof invokeFn === 'function' ? invokeFn : null;
  let resolvedFacilityId = facilityId || null;

  if (!invoker) {
    try {
      const supabaseModule = await import('../lib/supabase.js');
      const client = supabaseModule.supabase;
      if (!resolvedFacilityId && supabaseModule.db?.getActiveFacility) {
        resolvedFacilityId = supabaseModule.db.getActiveFacility()?.id || null;
      }
      if (client && client.functions && typeof client.functions.invoke === 'function') {
        invoker = (fnName, opts) => client.functions.invoke(fnName, opts);
      }
    } catch (err) {
      return {
        success: false,
        source: 'AI_ESTIMATED',
        estimates: [],
        rejected,
        warnings: ['Supabase Edge Function client is unavailable in this environment; no estimates were generated.'],
        errors: [err?.message || 'Unable to initialize Supabase Edge Function client.'],
        estimatedAt,
        disclaimer: TRAY_COST_DISCLAIMER,
      };
    }
  }

  if (!invoker) {
    return {
      success: false,
      source: 'AI_ESTIMATED',
      estimates: [],
      rejected,
      warnings: ['Edge Function invoker is unavailable; no estimates were generated.'],
      errors: ['gemini-proxy invoker is not configured.'],
      estimatedAt,
      disclaimer: TRAY_COST_DISCLAIMER,
    };
  }

  const estimates = [];
  const warnings = [];
  const errors = [];
  const seenReturnedCodes = new Set();

  for (let i = 0; i < valid.length; i += safeBatchSize) {
    const batch = valid.slice(i, i + safeBatchSize);
    try {
      const response = await invoker('gemini-proxy', {
        body: {
          mode: 'cpt-tray-cost-estimate',
          facilityId: resolvedFacilityId,
          procedures: batch,
        },
      });

      const data = response?.data;
      const error = response?.error;

      if (error || data?.success === false) {
        const message = error?.message || data?.error || 'Tray cost estimation request failed.';
        errors.push(`Batch ${Math.floor(i / safeBatchSize) + 1}: ${message}`);
        continue;
      }

      const rawList = Array.isArray(data?.estimates) ? data.estimates : [];
      if (rawList.length === 0) {
        warnings.push(`Batch ${Math.floor(i / safeBatchSize) + 1} returned no tray cost estimates.`);
        continue;
      }

      const requestedCodes = new Set(batch.map((p) => p.cptCode));
      for (const raw of rawList) {
        const normalized = normalizeEstimateRecord(raw, data?.estimatedAt || estimatedAt);
        if (!normalized) continue;
        if (!requestedCodes.has(normalized.cptCode)) continue;
        if (seenReturnedCodes.has(normalized.cptCode)) continue;
        seenReturnedCodes.add(normalized.cptCode);
        estimates.push(normalized);
      }
    } catch (err) {
      errors.push(`Batch ${Math.floor(i / safeBatchSize) + 1}: ${err?.message || 'Edge Function invocation failed.'}`);
    }
  }

  if (rejected.length > 0) {
    warnings.push(`${rejected.length} procedure entry(s) were skipped due to invalid CPT format.`);
  }
  if (estimates.length === 0 && errors.length > 0) {
    warnings.push('No AI estimates could be retrieved; no placeholder dollar values were fabricated.');
  }

  return {
    success: errors.length === 0 && estimates.length > 0,
    source: 'AI_ESTIMATED',
    estimates,
    rejected,
    warnings,
    errors,
    estimatedAt,
    disclaimer: TRAY_COST_DISCLAIMER,
  };
}

/**
 * Builds a non-destructive surgery patch for an approved AI tray cost estimate.
 * Never overwrites non-zero actual tray costs unless allowOverride is explicitly true.
 * Preserves all existing keys inside surgery.cpt_expenses while recording _cost_provenance.
 *
 * @param {Object} surgery
 * @param {Object} estimate
 * @param {Object} [options]
 * @param {string} [options.actor='user']
 * @param {boolean} [options.allowOverride=false]
 * @param {string} [options.nowIso]
 * @returns {{ skipped: boolean, reason?: string, patch?: { tray_cost: number, cpt_expenses: Object } }}
 */
export function buildApprovedTrayCostPatch(
  surgery,
  estimate,
  { actor = 'user', allowOverride = false, nowIso = new Date().toISOString() } = {}
) {
  if (!surgery || typeof surgery !== 'object') {
    return { skipped: true, reason: 'Invalid surgery record.' };
  }

  const existingTrayCost = extractActualTrayCost(surgery);
  if (existingTrayCost > 0 && !allowOverride) {
    return {
      skipped: true,
      reason: 'Existing non-zero actual tray cost preserved (allowOverride is false).',
    };
  }

  const normalized = normalizeEstimateRecord(estimate, nowIso);
  if (!normalized) {
    return {
      skipped: true,
      reason: 'Invalid tray cost estimate payload.',
    };
  }

  const existingExpenses = parseCptExpensesObject(surgery.cpt_expenses);
  const nextExpenses = {
    ...existingExpenses,
    _cost_provenance: {
      source: 'AI_ESTIMATED',
      trayCost: normalized.trayCost,
      lowEstimate: normalized.lowEstimate,
      highEstimate: normalized.highEstimate,
      confidence: normalized.confidence,
      rationale: normalized.rationale,
      items: normalized.items,
      disclaimer: normalized.disclaimer,
      estimatedAt: normalized.estimatedAt,
      approvedBy: String(actor || 'user'),
      approvedAt: nowIso,
    },
  };

  return {
    skipped: false,
    patch: {
      tray_cost: normalized.trayCost,
      cpt_expenses: nextExpenses,
    },
  };
}

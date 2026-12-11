import { buildCPTProfiles } from '../services/aiOperations/HistoricalIntelligence.js';
import { hasSurgeonPerformedCpt } from '../services/aiOperations/SurgeonIntelligence.js';
import { calculateMedicareRevenue } from '../utils/hospitalUtils.js';
import {
    extractSurgeryCptCodes,
    isCancelledSurgery,
    resolveSurgeonRecord
} from './agentHelpers.js';

/**
 * CPT Codes Agent
 * Matches procedure descriptions & explicit CPT codes against live CPT registry and surgeon history,
 * surfacing reimbursement, cost, and multi-CPT MPPR pricing.
 */
const scoreSingleDescription = (descriptionText, bodyPart, cpt, cptProfiles, surgeries, surgeonInfo) => {
    let score = 0;
    let historicalMatch = false;
    let surgeonHistoryMatch = false;

    const procLower = descriptionText.toLowerCase();
    const descLower = String(cpt.description || '').toLowerCase();
    const codeStr = String(cpt.code || '').trim();

    // Direct code mention
    if (codeStr && procLower.includes(codeStr.toLowerCase())) {
        score += 55;
    }

    // Procedure Match (Max 40 + keyword up to 15)
    if (descLower && descLower === procLower) {
        score += 40;
    } else if (descLower && (descLower.includes(procLower) || procLower.includes(descLower))) {
        score += 25;
    }

    const keywords = procLower.split(/[\s,;+/]+/);
    let matches = 0;
    keywords.forEach((word) => {
        if (word.length > 3) {
            let stem = word.replace(/(ment|plasty|scopy|ectomy|otomy|ostomy|ation|ing|ed|es|s)$/, '');
            if (stem.length < 4) stem = word;
            if (descLower.includes(word) || (stem !== word && descLower.includes(stem))) {
                matches++;
            }
        }
    });
    if (matches > 0) score += Math.min(15, matches * 5);

    // Body Part Match (Max 20)
    if (bodyPart && (descLower.includes(bodyPart.toLowerCase()) || String(cpt.body_part || '').toLowerCase().includes(bodyPart.toLowerCase()))) {
        score += 20;
    }

    // Historical Match (Max 10)
    const profile = cptProfiles[codeStr];
    if (profile && profile.casesPerformed > 0) {
        historicalMatch = true;
        score += 10;
    }

    // Surgeon History (Max 10) — prefer surgeon_id match, then formatted/firstLast name match
    if (surgeonInfo && (surgeonInfo.id != null || (surgeonInfo.formattedName && surgeonInfo.formattedName !== 'All'))) {
        if (surgeonInfo.id != null) {
            surgeonHistoryMatch = surgeries.some((s) =>
                !isCancelledSurgery(s) &&
                String(s.surgeon_id) === String(surgeonInfo.id) &&
                extractSurgeryCptCodes(s).includes(codeStr)
            );
        }
        if (!surgeonHistoryMatch && surgeonInfo.formattedName) {
            surgeonHistoryMatch = hasSurgeonPerformedCpt(surgeries, surgeonInfo.formattedName, codeStr);
        }
        if (!surgeonHistoryMatch && surgeonInfo.firstLastName) {
            surgeonHistoryMatch = hasSurgeonPerformedCpt(surgeries, surgeonInfo.firstLastName, codeStr);
        }
        if (!surgeonHistoryMatch && surgeonInfo.rawName) {
            surgeonHistoryMatch = hasSurgeonPerformedCpt(surgeries, surgeonInfo.rawName, codeStr);
        }
        if (surgeonHistoryMatch) {
            score += 10;
        }
    }

    const reimbursement = parseFloat(cpt.reimbursement ?? cpt.contracted_reimbursement ?? 0);
    const grossCharge = parseFloat(cpt.gross_charge || (reimbursement > 0 ? Math.round(reimbursement * 3.5) : 0));
    const cost = parseFloat(cpt.cost || 0);

    return {
        code: codeStr,
        description: cpt.description || `CPT ${codeStr}`,
        category: cpt.category || null,
        score: Math.min(100, score) / 100,
        reimbursement,
        grossCharge,
        cost,
        averageDuration: parseFloat(cpt.average_duration || 0) || null,
        turnoverTime: parseFloat(cpt.turnover_time || 0) || null,
        paymentIndicator: cpt.payment_indicator || cpt.procedure_indicator || null,
        evidence: {
            registryMatch: true,
            historicalMatch,
            surgeonHistoryMatch
        }
    };
};

export const executeCPTTask = async (taskContext = {}, systemContext = {}) => {
    const procedure = taskContext.procedure || {};
    const surgeonInput = taskContext.surgeon || taskContext.input?.surgeon || null;
    const cptCodes = Array.isArray(systemContext.cptCodes) ? systemContext.cptCodes : [];
    const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
    const surgeonsList = Array.isArray(systemContext.surgeons) ? systemContext.surgeons : [];

    const explicitCodesRaw = taskContext.cptCodes || procedure.cptCodes || (taskContext.cptCode?.code ? [taskContext.cptCode.code] : null);
    const procedureDescription = procedure.description || (Array.isArray(explicitCodesRaw) ? explicitCodesRaw.join(', ') : '');

    const warnings = [];
    let requiresHumanReview = false;

    if (!procedureDescription && (!Array.isArray(explicitCodesRaw) || explicitCodesRaw.length === 0)) {
        return {
            agent: 'cpt',
            status: 'failed',
            requestId: taskContext.requestId || `REQ-${Date.now()}`,
            result: null,
            confidence: 0,
            warnings: ['Missing procedure.description'],
            requiresHumanReview: true,
            nextRecommendedAgents: []
        };
    }

    const surgeonInfo = resolveSurgeonRecord(surgeonInput, surgeonsList);
    if (!surgeonInfo || (!surgeonInfo.id && !surgeonInfo.formattedName)) {
        warnings.push('No surgeon provided; falling back to generalized CPT matching.');
    }

    if (cptCodes.length === 0) {
        warnings.push('CPT registry (systemContext.cptCodes) is empty; unable to map procedure codes.');
        return {
            agent: 'cpt',
            status: 'completed',
            requestId: taskContext.requestId || `REQ-${Date.now()}`,
            result: null,
            confidence: 0,
            warnings,
            requiresHumanReview: true,
            nextRecommendedAgents: ['cost', 'orTime', 'staff']
        };
    }

    const cptProfiles = buildCPTProfiles(cptCodes, surgeries);
    const candidates = cptCodes
        .map((cpt) => scoreSingleDescription(procedureDescription, procedure.bodyPart, cpt, cptProfiles, surgeries, surgeonInfo))
        .filter((c) => c.score > 0)
        .sort((a, b) => b.score - a.score);

    let confidence = 0;
    let primaryCpt = null;
    let alternatives = [];

    if (candidates.length === 0) {
        warnings.push(`No CPT codes matched the description: "${procedureDescription}"`);
        requiresHumanReview = true;
    } else {
        const top = candidates[0];
        primaryCpt = {
            code: top.code,
            description: top.description,
            category: top.category,
            score: top.score,
            reimbursement: top.reimbursement,
            grossCharge: top.grossCharge,
            cost: top.cost,
            averageDuration: top.averageDuration,
            turnoverTime: top.turnoverTime,
            paymentIndicator: top.paymentIndicator
        };

        confidence = top.score;
        alternatives = candidates.slice(1, 3).map((c) => ({
            code: c.code,
            description: c.description,
            category: c.category,
            score: c.score,
            reimbursement: c.reimbursement,
            grossCharge: c.grossCharge,
            cost: c.cost,
            averageDuration: c.averageDuration,
            turnoverTime: c.turnoverTime
        }));

        if (candidates.length > 1 && (candidates[0].score - candidates[1].score < 0.1)) {
            warnings.push('Ambiguous CPT mapping. Multiple procedures closely match.');
            requiresHumanReview = true;
            confidence -= 0.15;
        }

        if (confidence < 0.75) {
            requiresHumanReview = true;
            warnings.push('Low confidence match. Review recommended.');
        }

        if (primaryCpt.reimbursement > 0 && primaryCpt.cost > primaryCpt.reimbursement) {
            warnings.push(
                `Financial margin alert: CPT ${primaryCpt.code} baseline cost ($${primaryCpt.cost.toLocaleString()}) exceeds allowable reimbursement ($${primaryCpt.reimbursement.toLocaleString()}).`
            );
        }
    }

    // Multi-CPT resolution & MPPR pricing
    const resolvedCodes = [];
    if (Array.isArray(explicitCodesRaw) && explicitCodesRaw.length > 0) {
        explicitCodesRaw.forEach((raw) => {
            const code = typeof raw === 'object' ? String(raw.code || raw.cpt_code || '').trim() : String(raw || '').trim();
            if (code && !resolvedCodes.includes(code)) resolvedCodes.push(code);
        });
    } else if (Array.isArray(procedure.additionalDescriptions) && procedure.additionalDescriptions.length > 0) {
        if (primaryCpt?.code) resolvedCodes.push(primaryCpt.code);
        procedure.additionalDescriptions.forEach((extraDesc) => {
            const extraRanked = cptCodes
                .map((cpt) => scoreSingleDescription(String(extraDesc || ''), procedure.bodyPart, cpt, cptProfiles, surgeries, surgeonInfo))
                .filter((c) => c.score > 0)
                .sort((a, b) => b.score - a.score);
            if (extraRanked[0]?.code && !resolvedCodes.includes(extraRanked[0].code)) {
                resolvedCodes.push(extraRanked[0].code);
            }
        });
    } else if (primaryCpt?.code) {
        resolvedCodes.push(primaryCpt.code);
    }

    let multiCptPricing = null;
    if (resolvedCodes.length > 0) {
        const matchedItems = resolvedCodes
            .map((code) => cptCodes.find((c) => String(c.code) === String(code)))
            .filter(Boolean);

        if (matchedItems.length > 0) {
            const payerType = taskContext.patient?.payer?.payerCategory || 'Medicare';
            const applyMPPR = matchedItems.length > 1;
            const totalReimbursement = calculateMedicareRevenue(matchedItems, cptCodes, applyMPPR, {
                payerType,
                strictPayerCheck: false
            });
            const unreducedReimbursement = matchedItems.reduce((sum, item) => sum + parseFloat(item.reimbursement ?? item.contracted_reimbursement ?? 0), 0);
            const totalGrossCharge = matchedItems.reduce((sum, item) => {
                const reimb = parseFloat(item.reimbursement ?? item.contracted_reimbursement ?? 0);
                return sum + parseFloat(item.gross_charge || (reimb > 0 ? Math.round(reimb * 3.5) : 0));
            }, 0);
            const totalCost = matchedItems.reduce((sum, item) => sum + parseFloat(item.cost || 0), 0);

            multiCptPricing = {
                codes: resolvedCodes,
                lineCount: matchedItems.length,
                mpprApplied: applyMPPR,
                unreducedReimbursement: Number(unreducedReimbursement.toFixed(2)),
                totalReimbursement: Number(totalReimbursement.toFixed(2)),
                totalGrossCharge: Number(totalGrossCharge.toFixed(2)),
                totalCost: Number(totalCost.toFixed(2))
            };

            if (applyMPPR && unreducedReimbursement > totalReimbursement) {
                warnings.push(
                    `Multi-CPT MPPR applied across ${matchedItems.length} codes (${resolvedCodes.join(', ')}): allowable reduced from $${unreducedReimbursement.toLocaleString()} to $${totalReimbursement.toLocaleString()}.`
                );
            }
        }
    }

    confidence = Math.max(0, parseFloat(confidence.toFixed(2)));

    return {
        agent: 'cpt',
        status: 'completed',
        requestId: taskContext.requestId || `REQ-${Date.now()}`,
        result: primaryCpt ? {
            primaryCpt,
            alternatives,
            multiCptPricing,
            surgeonMatched: surgeonInfo ? { id: surgeonInfo.id, name: surgeonInfo.formattedName } : null,
            evidence: candidates[0].evidence
        } : null,
        confidence,
        warnings,
        requiresHumanReview,
        nextRecommendedAgents: ['cost', 'orTime', 'staff']
    };
};

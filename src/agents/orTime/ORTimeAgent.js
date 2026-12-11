import { predictDuration } from '../../services/aiOperations/PredictionEngine.js';
import {
    extractSurgeryCptCodes,
    isCancelledSurgery,
    normalizeText,
    resolveSurgeonRecord
} from '../agentHelpers.js';

/**
 * OR Time Agent
 * Predicts surgical duration & turnover using upstream CPT metadata and live surgical history.
 */
export const executeORTimeTask = async (taskContext = {}, systemContext = {}) => {
    const cptCodes = Array.isArray(systemContext.cptCodes) ? systemContext.cptCodes : [];
    const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
    const surgeonsList = Array.isArray(systemContext.surgeons) ? systemContext.surgeons : [];
    const warnings = [];

    const upstreamPrimary = taskContext.cpt?.primaryCpt || null;
    const explicitCpt = taskContext.cptCode || null;
    const rawCode = String(
        (typeof explicitCpt === 'string' ? explicitCpt : explicitCpt?.code)
        || upstreamPrimary?.code
        || ''
    ).trim();

    const matchedCptRecord = rawCode
        ? cptCodes.find((c) => String(c.code) === rawCode) || null
        : null;

    const cptObj = {
        ...(matchedCptRecord || {}),
        ...(upstreamPrimary || {}),
        ...(typeof explicitCpt === 'object' && explicitCpt !== null ? explicitCpt : {}),
        code: rawCode || (typeof explicitCpt === 'object' ? explicitCpt?.code : undefined)
    };

    const surgeonInfo = resolveSurgeonRecord(taskContext.surgeon || taskContext.input?.surgeon, surgeonsList);

    // Compute real historical average duration & turnover from live surgeries
    const matchingCptSurgeries = rawCode
        ? surgeries.filter((s) => !isCancelledSurgery(s) && extractSurgeryCptCodes(s).includes(rawCode))
        : [];

    const durations = matchingCptSurgeries
        .map((s) => parseFloat(s.actual_duration_minutes ?? s.duration_minutes ?? s.durationMinutes ?? 0))
        .filter((d) => Number.isFinite(d) && d > 0);

    const turnovers = matchingCptSurgeries
        .map((s) => parseFloat(s.turnover_time ?? s.turnoverTime ?? s.turnover_minutes ?? s.turnoverMinutes ?? 0))
        .filter((t) => Number.isFinite(t) && t > 0);

    const surgeonMatchingSurgeries = surgeonInfo
        ? matchingCptSurgeries.filter((s) => {
            if (surgeonInfo.id != null && String(s.surgeon_id) === String(surgeonInfo.id)) return true;
            const sName = normalizeText(s.doctor_name || s.doctor || s.surgeon_name || (s.surgeons ? `${s.surgeons.firstname} ${s.surgeons.lastname}` : ''));
            return Boolean(
                (surgeonInfo.firstLastName && sName.includes(normalizeText(surgeonInfo.firstLastName))) ||
                (surgeonInfo.formattedName && sName === normalizeText(surgeonInfo.formattedName))
            );
        })
        : [];

    const surgeonDurations = surgeonMatchingSurgeries
        .map((s) => parseFloat(s.actual_duration_minutes ?? s.duration_minutes ?? s.durationMinutes ?? 0))
        .filter((d) => Number.isFinite(d) && d > 0);

    const facilityAvgDuration = durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : null;
    const surgeonAvgDuration = surgeonDurations.length > 0
        ? Math.round(surgeonDurations.reduce((a, b) => a + b, 0) / surgeonDurations.length)
        : null;
    const historicalAvgTurnover = turnovers.length > 0
        ? Math.round(turnovers.reduce((a, b) => a + b, 0) / turnovers.length)
        : null;

    const historicalAvgMap = { ...(systemContext.historicalAvg || {}) };
    if (rawCode) {
        if (surgeonDurations.length >= 2 && surgeonAvgDuration) {
            historicalAvgMap[rawCode] = surgeonAvgDuration;
        } else if (facilityAvgDuration) {
            historicalAvgMap[rawCode] = facilityAvgDuration;
        }
    }

    const cptAvgDuration = parseFloat(cptObj.average_duration ?? cptObj.averageDuration ?? 0) || null;
    const predictInput = {
        ...cptObj,
        average_duration: cptAvgDuration || undefined
    };

    const predictedMin = predictDuration(predictInput, historicalAvgMap);
    const setupTimeMinutes = parseFloat(cptObj.setup_time ?? cptObj.setupTime ?? 15) || 15;
    const turnoverTimeMinutes = historicalAvgTurnover
        ?? (parseFloat(cptObj.turnover_time ?? cptObj.turnoverTime ?? 0) || 20);

    if (cptAvgDuration && surgeonAvgDuration && surgeonDurations.length >= 2) {
        const variancePct = Math.abs(surgeonAvgDuration - cptAvgDuration) / cptAvgDuration;
        if (variancePct >= 0.2) {
            warnings.push(
                `Surgeon historical average (${surgeonAvgDuration} min across ${surgeonDurations.length} cases) differs by ${Math.round(variancePct * 100)}% from CPT baseline (${cptAvgDuration} min).`
            );
        }
    }

    if (!rawCode) {
        warnings.push('No CPT code resolved for OR time prediction; using default 60-minute baseline.');
    }

    const basis = surgeonDurations.length >= 2
        ? `Surgeon + CPT live history (${surgeonDurations.length} cases)`
        : (durations.length > 0
            ? `Facility CPT live history (${durations.length} cases)`
            : (cptAvgDuration ? 'CPT catalog average_duration' : 'Default 60-minute baseline'));

    return {
        agent: 'orTime',
        status: 'completed',
        requestId: taskContext.requestId || null,
        result: {
            cptCode: rawCode || null,
            predictedDurationMinutes: predictedMin,
            setupTimeMinutes,
            turnoverTimeMinutes,
            totalBlockMinutesNeeded: predictedMin + turnoverTimeMinutes,
            facilityAvgDuration,
            surgeonAvgDuration,
            historicalSampleSize: durations.length,
            surgeonSpecificSampleSize: surgeonDurations.length,
            basis
        },
        confidence: surgeonDurations.length >= 3 ? 0.96 : (durations.length > 0 || cptAvgDuration ? 0.92 : 0.72),
        warnings,
        requiresHumanReview: !rawCode,
        nextRecommendedAgents: ['scheduling']
    };
};

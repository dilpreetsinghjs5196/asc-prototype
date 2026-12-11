import { optimizeSchedule } from '../../services/aiOperations/OptimizationEngine.js';
import { estimateFinancials } from '../../services/aiOperations/FinancialEngine.js';
import {
    extractSurgeryCptCodes,
    isCancelledSurgery,
    normalizeDateStr
} from '../agentHelpers.js';

const BACKLOG_STATUSES = new Set(['waitlist', 'pending', 'unscheduled', 'cancelled', 'canceled', 'backlog', 'deferred']);

/**
 * OR Optimization Agent
 * Derives OR capacity from live operatingRooms & roomStaffingWindows and builds candidate cases
 * from backlog/live surgeries using live CPT economics before running 0-1 Knapsack optimization.
 */
export const executeOROptimizationTask = async (taskContext = {}, systemContext = {}) => {
    const operatingRooms = Array.isArray(systemContext.operatingRooms) ? systemContext.operatingRooms : [];
    const roomStaffingWindows = Array.isArray(systemContext.roomStaffingWindows) ? systemContext.roomStaffingWindows : [];
    const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
    const cptCodes = Array.isArray(systemContext.cptCodes) ? systemContext.cptCodes : [];
    const otExtraCosts = Array.isArray(systemContext.otExtraCosts) ? systemContext.otExtraCosts : [];
    const warnings = [];

    const activeRooms = operatingRooms.filter((r) => r.is_active !== false);
    const numberOfORs = taskContext.numberOfORs || (activeRooms.length > 0 ? activeRooms.length : 2);

    // Derive targetMinutes from live roomStaffingWindows for targetDate day-of-week
    const targetDate = normalizeDateStr(taskContext.date || taskContext.input?.date || new Date());
    const dt = targetDate ? new Date(`${targetDate}T00:00:00Z`) : null;
    const dow = dt && !Number.isNaN(dt.getTime()) ? dt.getUTCDay() : 1;

    let derivedMinutes = 0;
    if (roomStaffingWindows.length > 0) {
        const dayWindows = roomStaffingWindows.filter((w) => w.is_active !== false && w.day_of_week === dow);
        const windowsToSum = dayWindows.length > 0
            ? dayWindows
            : roomStaffingWindows.filter((w) => w.is_active !== false).slice(0, numberOfORs);
        derivedMinutes = windowsToSum.reduce((sum, w) => sum + Number(w.gross_staffed_minutes || 480), 0);
    }

    const targetMinutes = Math.max(
        60,
        Math.min(
            10000,
            Number(taskContext.targetMinutes || (derivedMinutes > 0 ? derivedMinutes : numberOfORs * 480))
        )
    );

    const cptMap = new Map(cptCodes.map((c) => [String(c.code), c]));
    const extraCostMap = new Map(otExtraCosts.map((c) => [String(c.cpt_codes), c]));

    const buildCandidateFromCase = (code, rawSurgery = null, idx = 0) => {
        const cpt = cptMap.get(String(code)) || { code: String(code), description: rawSurgery?.procedure_name || `CPT ${code}`, reimbursement: 0 };
        const extra = extraCostMap.get(String(code));
        const duration = Math.max(
            15,
            Number(rawSurgery?.duration_minutes || rawSurgery?.durationMinutes || cpt.average_duration || 60)
        );
        const avgSupplies = Number(
            rawSurgery?.supplies_cost ?? extra?.supply_cost ?? 200
        );
        const avgImplant = Number(
            rawSurgery?.implants_cost ?? extra?.implant_cost ?? 0
        );

        const financials = estimateFinancials(cpt, duration, avgSupplies, avgImplant);
        const optimizationScore = Math.max(1, Number(financials.estimatedProfit || 0));

        return {
            id: rawSurgery?.id ?? `CAND-${code}-${idx + 1}`,
            code: String(code),
            description: cpt.description || rawSurgery?.procedure_name || `CPT ${code}`,
            duration,
            ...financials,
            optimizationScore,
            sourceStatus: rawSurgery?.status || 'catalog_template'
        };
    };

    let candidateSurgeries = [];
    let candidateSource = 'explicit_candidates';

    if (Array.isArray(taskContext.candidates) && taskContext.candidates.length > 0) {
        candidateSurgeries = taskContext.candidates.map((cand, idx) => {
            if (cand.optimizationScore != null && cand.duration != null && cand.estimatedProfit != null) {
                return cand;
            }
            const code = cand.code || cand.cptCode || '29881';
            return {
                ...buildCandidateFromCase(code, cand, idx),
                ...cand
            };
        });
    } else if (surgeries.length > 0) {
        // 1. Prefer waitlist / unscheduled / cancelled backlog cases
        const backlog = surgeries.filter((s) => {
            const st = String(s.status || '').trim().toLowerCase();
            return BACKLOG_STATUSES.has(st) || isCancelledSurgery(s);
        });

        if (backlog.length > 0) {
            candidateSource = 'live_backlog_surgeries';
            candidateSurgeries = backlog.slice(0, 40).map((s, idx) => {
                const codes = extractSurgeryCptCodes(s);
                const primaryCode = codes[0] || '29881';
                return buildCandidateFromCase(primaryCode, s, idx);
            });
        } else {
            // 2. Otherwise build candidates from historical procedure mix in live surgeries
            candidateSource = 'live_procedure_mix';
            const seenCounts = new Map();
            surgeries.filter((s) => !isCancelledSurgery(s)).forEach((s) => {
                const codes = extractSurgeryCptCodes(s);
                if (codes[0]) {
                    const key = codes[0];
                    if (!seenCounts.has(key)) seenCounts.set(key, s);
                }
            });
            candidateSurgeries = Array.from(seenCounts.entries())
                .slice(0, 30)
                .map(([code, sample], idx) => buildCandidateFromCase(code, sample, idx));
        }
    } else if (cptCodes.length > 0) {
        candidateSource = 'live_cpt_catalog';
        candidateSurgeries = cptCodes.slice(0, 25).map((cpt, idx) => buildCandidateFromCase(cpt.code, null, idx));
    } else {
        candidateSource = 'none';
        warnings.push('No candidate surgeries, live surgeries, or CPT catalog provided for OR optimization.');
    }

    const optRes = optimizeSchedule(candidateSurgeries, targetMinutes, numberOfORs);

    return {
        agent: 'optimization',
        status: 'completed',
        requestId: taskContext.requestId || null,
        result: {
            ...optRes,
            numberOfORs,
            targetMinutes,
            candidateCount: candidateSurgeries.length,
            candidateSource,
            basis: activeRooms.length > 0 ? 'Live operatingRooms + roomStaffingWindows + cptCodes' : 'Task/default parameters'
        },
        confidence: candidateSurgeries.length > 0 ? 0.95 : 0.55,
        warnings,
        requiresHumanReview: candidateSurgeries.length === 0,
        nextRecommendedAgents: ['billing']
    };
};

import { calculateNetProfit } from '../../services/aiOperations/FinancialEngine.js';
import { extractSurgeryCptCodes, isCancelledSurgery, normalizeText } from '../agentHelpers.js';

/**
 * Cost Agent
 * Integrates upstream CPT reimbursement & OR duration with live operatingRooms rates,
 * otExtraCosts, and historical surgical cost benchmarks.
 */
export const executeCostTask = async (taskContext = {}, systemContext = {}) => {
    const input = taskContext.input || {};
    const cptCodes = Array.isArray(systemContext.cptCodes) ? systemContext.cptCodes : [];
    const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
    const operatingRooms = Array.isArray(systemContext.operatingRooms) ? systemContext.operatingRooms : [];
    const otExtraCosts = Array.isArray(systemContext.otExtraCosts) ? systemContext.otExtraCosts : [];
    const warnings = [];

    const primaryCpt = taskContext.cpt?.primaryCpt || null;
    const targetCptCode = String(
        input.cptCode || taskContext.cptCode?.code || primaryCpt?.code || ''
    ).trim();

    const matchedCptRecord = targetCptCode
        ? cptCodes.find((c) => String(c.code) === targetCptCode) || null
        : null;

    // 1. Historical cost & revenue benchmarks from live surgeries matching CPT
    let histCount = 0;
    let histSuppliesSum = 0;
    let histImplantSum = 0;
    let histReimbSum = 0;
    let histReimbCount = 0;
    if (targetCptCode && surgeries.length > 0) {
        const matchingSurgeries = surgeries.filter((s) =>
            !isCancelledSurgery(s) && extractSurgeryCptCodes(s).includes(targetCptCode)
        );
        histCount = matchingSurgeries.length;
        matchingSurgeries.forEach((s) => {
            histSuppliesSum += parseFloat(s.supplies_cost || 0) + parseFloat(s.medications_cost || 0) + parseFloat(s.tray_cost || 0);
            histImplantSum += parseFloat(s.implants_cost || 0);
            const sReimb = parseFloat(s.revenue ?? s.expected_reimbursement ?? 0);
            if (sReimb > 0) {
                histReimbSum += sReimb;
                histReimbCount++;
            }
        });
    }
    const histAvgSupplies = histCount > 0 ? histSuppliesSum / histCount : 0;
    const histAvgImplant = histCount > 0 ? histImplantSum / histCount : 0;
    const histAvgReimbursement = histReimbCount > 0 ? histReimbSum / histReimbCount : 0;

    // 2. Live otExtraCosts lookup for CPT
    const extraCostRecord = targetCptCode
        ? otExtraCosts.find((c) => {
            const raw = String(c.cpt_codes || '');
            return raw === targetCptCode || raw.split(/[,;]+/).map((x) => x.trim()).includes(targetCptCode);
        }) || null
        : null;

    const extraSupplies = extraCostRecord
        ? parseFloat(extraCostRecord.supply_cost || 0) + parseFloat(extraCostRecord.medications_cost || extraCostRecord.medication_cost || 0) + parseFloat(extraCostRecord.tray_cost || 0)
        : 0;
    const extraImplants = extraCostRecord ? parseFloat(extraCostRecord.implant_cost || 0) : 0;

    // 3. Resolve duration, supplies, implants
    const durationMinutes = parseFloat(
        input.durationMinutes
        ?? taskContext.orTime?.predictedDurationMinutes
        ?? primaryCpt?.averageDuration
        ?? matchedCptRecord?.average_duration
        ?? 60
    );

    const suppliesCost = parseFloat(
        input.suppliesCost
        ?? (extraSupplies > 0 ? extraSupplies : (histAvgSupplies > 0 ? Math.round(histAvgSupplies) : 200))
    );

    const implantCost = parseFloat(
        input.implantCost
        ?? (extraImplants > 0 ? extraImplants : (histAvgImplant > 0 ? Math.round(histAvgImplant) : 0))
    );

    // 4. Resolve grossCharge & expectedRevenue (reimbursement ?? grossCharge)
    const grossCharge = parseFloat(
        input.grossCharge
        ?? taskContext.cpt?.multiCptPricing?.totalGrossCharge
        ?? primaryCpt?.grossCharge
        ?? matchedCptRecord?.gross_charge
        ?? 1200
    );

    const resolvedReimbursementCandidate = (
        input.expectedRevenue
        ?? input.reimbursement
        ?? (taskContext.cpt?.multiCptPricing?.totalReimbursement > 0 ? taskContext.cpt.multiCptPricing.totalReimbursement : null)
        ?? (primaryCpt?.reimbursement > 0 ? primaryCpt.reimbursement : null)
        ?? (matchedCptRecord?.reimbursement > 0 ? parseFloat(matchedCptRecord.reimbursement) : null)
        ?? (matchedCptRecord?.contracted_reimbursement > 0 ? parseFloat(matchedCptRecord.contracted_reimbursement) : null)
        ?? (histAvgReimbursement > 0 ? Math.round(histAvgReimbursement) : null)
    );

    const expectedRevenue = resolvedReimbursementCandidate ?? grossCharge;
    if (resolvedReimbursementCandidate == null) {
        warnings.push('No allowable reimbursement rate resolved; falling back to grossCharge for expected revenue.');
    }

    const baseBreakdown = calculateNetProfit({
        grossCharge,
        reimbursement: resolvedReimbursementCandidate,
        expectedRevenue,
        durationMinutes,
        suppliesCost,
        implantCost
    });

    // 5. Apply live operatingRooms hourly_cost_rate if available
    const requestedRoom = input.orRoom
        || taskContext.orRoom
        || taskContext.schedule?.feasibleSlots?.[0]?.orRoom
        || null;
    const activeRooms = operatingRooms.filter((r) => r.is_active !== false);
    const matchedRoom = requestedRoom
        ? activeRooms.find((r) =>
            String(r.id) === String(requestedRoom) ||
            normalizeText(r.name || r.room_name || `OR ${r.room_number}`) === normalizeText(requestedRoom)
        ) || activeRooms[0] || null
        : (activeRooms[0] || null);

    let breakDown = { ...baseBreakdown };
    if (matchedRoom && parseFloat(matchedRoom.hourly_cost_rate || 0) > 0) {
        const roomHourlyRate = parseFloat(matchedRoom.hourly_cost_rate);
        const liveOrCost = Number(((durationMinutes / 60) * roomHourlyRate).toFixed(2));
        const totalCost = Number((
            liveOrCost +
            baseBreakdown.laborCost +
            baseBreakdown.suppliesCost +
            baseBreakdown.implantCost +
            baseBreakdown.recoveryCost +
            baseBreakdown.cleaningCost
        ).toFixed(2));
        breakDown = {
            ...baseBreakdown,
            orCost: liveOrCost,
            orRoomUsed: matchedRoom.name || matchedRoom.room_name || `OR ${matchedRoom.room_number}`,
            orHourlyRate: roomHourlyRate,
            totalCost,
            grossMargin: Number((grossCharge - totalCost).toFixed(2)),
            netProfit: Number((baseBreakdown.resolvedRevenue - totalCost).toFixed(2))
        };
    }

    if (breakDown.netProfit < 0) {
        warnings.push(
            `Negative projected margin ($${breakDown.netProfit.toLocaleString()}): total case cost ($${breakDown.totalCost.toLocaleString()}) exceeds expected revenue ($${breakDown.resolvedRevenue.toLocaleString()}).`
        );
    }

    return {
        agent: 'cost',
        status: 'completed',
        requestId: taskContext.requestId || null,
        result: {
            cptCode: targetCptCode || null,
            durationMinutes,
            expectedRevenue: breakDown.resolvedRevenue,
            totalCost: breakDown.totalCost,
            netProfit: breakDown.netProfit,
            breakDown,
            benchmarks: {
                historicalCasesMatched: histCount,
                otExtraCostMatched: Boolean(extraCostRecord),
                operatingRoomRateApplied: Boolean(matchedRoom && parseFloat(matchedRoom.hourly_cost_rate || 0) > 0)
            }
        },
        confidence: resolvedReimbursementCandidate != null ? 0.96 : 0.82,
        warnings,
        requiresHumanReview: breakDown.netProfit < 0,
        nextRecommendedAgents: ['billing']
    };
};

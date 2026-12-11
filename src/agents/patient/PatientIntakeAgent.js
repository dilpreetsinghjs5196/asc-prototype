import {
    isCancelledSurgery,
    normalizeDateStr,
    normalizeText,
    resolvePayerAndContract
} from '../agentHelpers.js';

/**
 * Patient Intake & Data Agent
 * Matches live patient registry, checks duplicate bookings, and surfaces pre-op clearance & payer link.
 */
export const executePatientIntake = async (taskContext = {}, systemContext = {}) => {
    const patientData = taskContext.patient || {};
    const procedureData = taskContext.procedure || { description: 'Total Knee Replacement' };
    const patientsList = Array.isArray(systemContext.patients) ? systemContext.patients : [];
    const surgeriesList = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
    const payersList = Array.isArray(systemContext.payers) ? systemContext.payers : [];
    const payerContracts = Array.isArray(systemContext.payerContracts) ? systemContext.payerContracts : [];

    const warnings = [];
    let requiresHumanReview = false;

    const targetName = patientData.name
        || `${patientData.firstname || patientData.first_name || ''} ${patientData.lastname || patientData.last_name || ''}`.trim();
    const targetMrn = patientData.mrn ? String(patientData.mrn).trim() : '';
    const targetId = patientData.id ?? patientData.patientId ?? null;
    const targetDate = normalizeDateStr(
        taskContext.date || taskContext.input?.date || procedureData.date || patientData.targetDate || ''
    );

    if (!targetName && !targetMrn && targetId == null) {
        warnings.push('Intake check: Missing patient name, MRN, or ID.');
        requiresHumanReview = true;
    }

    // 1. Match against live systemContext.patients by id -> mrn -> exact name
    let matchedPatient = null;
    let matchedBy = null;
    if (patientsList.length > 0) {
        if (targetId != null) {
            matchedPatient = patientsList.find((p) => String(p.id) === String(targetId)) || null;
            if (matchedPatient) matchedBy = 'id';
        }
        if (!matchedPatient && targetMrn) {
            const mrnNorm = normalizeText(targetMrn);
            matchedPatient = patientsList.find((p) => normalizeText(p.mrn) === mrnNorm) || null;
            if (matchedPatient) matchedBy = 'mrn';
        }
        if (!matchedPatient && targetName) {
            const nameNorm = normalizeText(targetName);
            matchedPatient = patientsList.find((p) => {
                const pFull = normalizeText(p.name);
                const pFirstLast = normalizeText(`${p.firstname || p.first_name || ''} ${p.lastname || p.last_name || ''}`);
                const pLastFirst = normalizeText(`${p.lastname || p.last_name || ''} ${p.firstname || p.first_name || ''}`);
                return (pFull && pFull === nameNorm) || (pFirstLast && pFirstLast === nameNorm) || (pLastFirst && pLastFirst === nameNorm);
            }) || null;
            if (matchedPatient) matchedBy = 'name';
        }

        if (!matchedPatient) {
            warnings.push(
                `Patient "${targetName || targetMrn || targetId || 'Unknown'}" not found in facility patient registry (UNMATCHED).`
            );
            requiresHumanReview = true;
        }
    }

    const resolvedName = matchedPatient?.name
        || `${matchedPatient?.firstname || ''} ${matchedPatient?.lastname || ''}`.trim()
        || targetName
        || 'Unknown Patient';
    const resolvedMrn = matchedPatient?.mrn || targetMrn || 'N/A';
    const resolvedPatientId = matchedPatient?.id ?? targetId ?? null;
    const matchStatus = matchedPatient ? 'MATCHED' : 'UNMATCHED';

    // 2. Duplicate same-day / same-MRN booking check in live surgeries
    const activeSurgeries = surgeriesList.filter((s) => !isCancelledSurgery(s));
    const patientMatchingSurgeries = activeSurgeries.filter((s) => {
        if (matchedPatient?.id != null && (String(s.patient_id) === String(matchedPatient.id) || String(s.patients?.id) === String(matchedPatient.id))) {
            return true;
        }
        if (resolvedMrn && resolvedMrn !== 'N/A') {
            const sMrn = normalizeText(s.mrn || s.patients?.mrn);
            if (sMrn && sMrn === normalizeText(resolvedMrn)) return true;
        }
        if (resolvedName && resolvedName !== 'Unknown Patient') {
            const sPatName = normalizeText(s.patient_name || s.patients?.name);
            if (sPatName && sPatName === normalizeText(resolvedName)) return true;
        }
        return false;
    });

    const sameDayDuplicates = targetDate
        ? patientMatchingSurgeries.filter((s) => normalizeDateStr(s.date) === targetDate)
        : [];
    const scheduledSameMrn = !targetDate && resolvedMrn && resolvedMrn !== 'N/A'
        ? patientMatchingSurgeries.filter((s) => String(s.status || '').toLowerCase() === 'scheduled')
        : [];

    const duplicateHits = sameDayDuplicates.length > 0 ? sameDayDuplicates : scheduledSameMrn;
    const possibleDuplicate = duplicateHits.length > 0;

    if (possibleDuplicate) {
        const hitSummary = duplicateHits
            .map((s) => `#${s.id} (${s.date || 'unscheduled'}${s.or_room ? `, ${s.or_room}` : ''})`)
            .join('; ');
        warnings.push(
            sameDayDuplicates.length > 0
                ? `Potential duplicate same-day booking detected for ${resolvedName} on ${targetDate}: ${hitSummary}.`
                : `Existing active scheduled case(s) found for MRN ${resolvedMrn}: ${hitSummary}.`
        );
        requiresHumanReview = true;
    }

    const duplicateCheck = {
        possibleDuplicate,
        sameDayMatches: sameDayDuplicates.length,
        activeMatches: patientMatchingSurgeries.length,
        matchingSurgeryIds: duplicateHits.map((s) => s.id),
        confidence: matchedPatient ? 0.99 : 0.85
    };

    // 3. Surface Pre-op Clearance (hp_cleared, labs_cleared, prior_auth_status)
    const contextSurgery = (taskContext.surgeryId != null
        ? surgeriesList.find((s) => String(s.id) === String(taskContext.surgeryId))
        : null) || sameDayDuplicates[0] || patientMatchingSurgeries[0] || null;

    const hpCleared = patientData.hp_cleared ?? contextSurgery?.hp_cleared ?? matchedPatient?.hp_cleared ?? null;
    const labsCleared = patientData.labs_cleared ?? contextSurgery?.labs_cleared ?? matchedPatient?.labs_cleared ?? null;
    const priorAuthStatus = (
        patientData.prior_auth_status ?? contextSurgery?.prior_auth_status ?? matchedPatient?.prior_auth_status ?? null
    );
    const normalizedPriorAuth = priorAuthStatus ? String(priorAuthStatus).trim().toUpperCase() : null;

    if (hpCleared === false) {
        warnings.push('Pre-op clearance alert: History & Physical (H&P) is NOT cleared.');
        requiresHumanReview = true;
    }
    if (labsCleared === false) {
        warnings.push('Pre-op clearance alert: Pre-op labs are NOT cleared.');
        requiresHumanReview = true;
    }
    if (normalizedPriorAuth && ['DENIED', 'PENDING', 'REQUIRED', 'MISSING'].includes(normalizedPriorAuth)) {
        warnings.push(`Prior authorization status is ${normalizedPriorAuth}.`);
        requiresHumanReview = true;
    }

    // 4. Payer & Contract Link
    const payerSource = {
        payer_id: patientData.payer_id ?? patientData.payerId ?? contextSurgery?.payer_id ?? matchedPatient?.payer_id ?? null,
        payerName: patientData.payerName ?? patientData.insurance_provider ?? contextSurgery?.insurance_provider ?? matchedPatient?.insurance_provider ?? null,
        payer_type: patientData.payer_type ?? contextSurgery?.payer_type ?? matchedPatient?.payer_type ?? matchedPatient?.insurance_type ?? null,
        payer_category: patientData.payer_category ?? contextSurgery?.payer_category ?? matchedPatient?.payer_category ?? null
    };
    const payerLink = resolvePayerAndContract(payerSource, payersList, payerContracts);

    return {
        agent: 'patient',
        status: 'completed',
        requestId: taskContext.requestId || null,
        result: {
            patient: {
                validated: !requiresHumanReview,
                patientId: resolvedPatientId,
                matched: Boolean(matchedPatient),
                unmatched: !matchedPatient,
                matchStatus,
                matchedBy,
                name: resolvedName,
                mrn: resolvedMrn,
                dob: matchedPatient?.dob || patientData.dob || null,
                hp_cleared: hpCleared,
                labs_cleared: labsCleared,
                prior_auth_status: normalizedPriorAuth,
                preOpClearance: {
                    hpCleared,
                    labsCleared,
                    priorAuthStatus: normalizedPriorAuth,
                    isCleared: hpCleared === true && labsCleared === true && (!normalizedPriorAuth || normalizedPriorAuth === 'APPROVED' || normalizedPriorAuth === 'NOT_REQUIRED')
                },
                payer: payerLink,
                duplicateCheck
            },
            procedure: procedureData
        },
        confidence: requiresHumanReview ? 0.55 : (matchedPatient ? 0.98 : 0.85),
        warnings,
        requiresHumanReview,
        nextRecommendedAgents: ['cpt']
    };
};

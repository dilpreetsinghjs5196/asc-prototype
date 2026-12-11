import {
    isCancelledSurgery,
    normalizeDateStr,
    normalizeText,
    parseTimeToMinutes,
    resolveSurgeonRecord
} from '../agentHelpers.js';

const REQUIRED_ROLES = [
    { key: 'Surgeon', label: 'Surgeon', matcher: () => false },
    {
        key: 'Anesthesiologist',
        label: 'Anesthesiologist / CRNA',
        matcher: (s) => /anesthes|crna|mda/i.test(`${s.role || ''} ${s.staff_type || ''} ${s.department || ''} ${s.credentials || ''}`)
    },
    {
        key: 'Circulator Nurse',
        label: 'Circulator Nurse',
        matcher: (s) => /circulat|operating room rn|registered_nurse|\brn\b/i.test(`${s.role || ''} ${s.staff_type || ''} ${s.department || ''} ${s.credentials || ''}`)
            && !/scrub|tech/i.test(`${s.role || ''} ${s.staff_type || ''}`)
    },
    {
        key: 'Scrub Tech',
        label: 'Scrub Tech',
        matcher: (s) => /scrub|surgical tech|surg tech|\bcst\b|technologist/i.test(`${s.role || ''} ${s.staff_type || ''} ${s.department || ''} ${s.credentials || ''}`)
    }
];

const formatStaffName = (s) => {
    if (!s) return 'Unknown';
    if (s.firstname && s.lastname) return `${s.firstname} ${s.lastname}`.trim();
    if (s.first_name && s.last_name) return `${s.first_name} ${s.last_name}`.trim();
    return s.name || `Staff #${s.id}`;
};

const isOnTimeOff = (staffId, targetDate, staffTimeOff) => {
    if (!targetDate || !Array.isArray(staffTimeOff) || staffTimeOff.length === 0) return null;
    return staffTimeOff.find((to) => {
        if (String(to.staff_id) !== String(staffId)) return false;
        const status = String(to.status || 'approved').toLowerCase();
        if (status === 'denied' || status === 'cancelled' || status === 'rejected') return false;
        const start = normalizeDateStr(to.start_date);
        const end = normalizeDateStr(to.end_date || to.start_date);
        return start && end && targetDate >= start && targetDate <= end;
    }) || null;
};

const getExpiredCredentials = (staffMember, targetDate, staffCredentials) => {
    const checkDate = targetDate || normalizeDateStr(new Date());
    const directCreds = Array.isArray(staffMember.credentials_records) ? staffMember.credentials_records : [];
    const externalCreds = Array.isArray(staffCredentials)
        ? staffCredentials.filter((c) => String(c.staff_id) === String(staffMember.id))
        : [];
    const allCreds = [...directCreds, ...externalCreds];

    return allCreds.filter((c) => {
        const status = String(c.verification_status || '').toUpperCase();
        if (status === 'EXPIRED' || status === 'REVOKED') return true;
        const exp = normalizeDateStr(c.expiration_date);
        return Boolean(exp && checkDate && exp < checkDate);
    });
};

const matchesShiftWindow = (staffId, targetDate, startMin, endMin, staffShifts) => {
    if (!targetDate || !Array.isArray(staffShifts) || staffShifts.length === 0) return { hasShiftSchedule: false, onShift: true, shift: null };
    const dateShifts = staffShifts.filter((sh) => normalizeDateStr(sh.shift_date) === targetDate);
    if (dateShifts.length === 0) return { hasShiftSchedule: false, onShift: true, shift: null };

    const staffDayShifts = dateShifts.filter((sh) => String(sh.staff_id) === String(staffId));
    if (staffDayShifts.length === 0) return { hasShiftSchedule: true, onShift: false, shift: null };

    if (startMin == null || endMin == null) {
        return { hasShiftSchedule: true, onShift: true, shift: staffDayShifts[0] };
    }

    const matchingShift = staffDayShifts.find((sh) => {
        const sStart = parseTimeToMinutes(sh.start_time || sh.shift_start);
        const sEnd = parseTimeToMinutes(sh.end_time || sh.shift_end);
        if (sStart == null || sEnd == null) return true;
        return sStart <= startMin && sEnd >= endMin;
    });

    return {
        hasShiftSchedule: true,
        onShift: Boolean(matchingShift),
        shift: matchingShift || staffDayShifts[0]
    };
};

/**
 * Staff Agent
 * Evaluates live staff roster, shifts, time-off, and credentials for target date/time/role.
 */
export const executeStaffTask = async (taskContext = {}, systemContext = {}) => {
    const staffList = Array.isArray(systemContext.staffList) ? systemContext.staffList : [];
    const staffShifts = Array.isArray(systemContext.staffShifts) ? systemContext.staffShifts : [];
    const staffTimeOff = Array.isArray(systemContext.staffTimeOff) ? systemContext.staffTimeOff : [];
    const staffCredentials = Array.isArray(systemContext.staffCredentials) ? systemContext.staffCredentials : [];
    const surgeonsList = Array.isArray(systemContext.surgeons) ? systemContext.surgeons : [];
    const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];

    const targetDate = normalizeDateStr(
        taskContext.date || taskContext.input?.date || taskContext.procedure?.date || taskContext.schedule?.feasibleSlots?.[0]?.date || ''
    );
    const durationMinutes = Number(
        taskContext.durationMinutes || taskContext.input?.durationMinutes || taskContext.orTime?.predictedDurationMinutes || 60
    );
    const reqStartMin = parseTimeToMinutes(taskContext.startTime || taskContext.input?.startTime);
    const reqEndMin = reqStartMin != null ? reqStartMin + durationMinutes : null;

    if (staffList.length === 0) {
        return {
            agent: 'staff',
            status: 'completed',
            requestId: taskContext.requestId || null,
            result: {
                requiredStaff: REQUIRED_ROLES.map((r) => r.key),
                availabilityConfirmed: true,
                basis: 'No live roster provided',
                coverageGaps: [],
                shiftConflicts: []
            },
            confidence: 0.70,
            warnings: ['No live staff roster provided in systemContext; returning baseline role template.'],
            requiresHumanReview: false,
            nextRecommendedAgents: ['scheduling']
        };
    }

    const warnings = [];
    const activeStaff = staffList.filter((s) => s.is_active !== false);
    const surgeonInfo = resolveSurgeonRecord(taskContext.surgeon || taskContext.input?.surgeon, surgeonsList);

    const roleAssignments = {};
    const coverageGaps = [];
    const shiftConflicts = [];
    const timeOffConflicts = [];
    const credentialIssues = [];

    // Check Surgeon availability
    if (surgeonInfo?.formattedName) {
        let surgeonConflict = null;
        if (targetDate && reqStartMin != null && reqEndMin != null) {
            const conflictingCase = surgeries.find((s) => {
                if (isCancelledSurgery(s) || normalizeDateStr(s.date) !== targetDate) return false;
                const sameId = surgeonInfo.id != null && String(s.surgeon_id) === String(surgeonInfo.id);
                const sName = normalizeText(s.doctor_name || s.doctor || s.surgeon_name || (s.surgeons ? `${s.surgeons.firstname} ${s.surgeons.lastname}` : ''));
                const sameName = surgeonInfo.firstLastName && sName.includes(normalizeText(surgeonInfo.firstLastName));
                if (!sameId && !sameName) return false;
                const sStart = parseTimeToMinutes(s.start_time || s.startTime);
                const sEnd = sStart != null ? sStart + Number(s.duration_minutes || s.durationMinutes || 60) : null;
                return sStart != null && sEnd != null && reqStartMin < sEnd && sStart < reqEndMin;
            });
            if (conflictingCase) {
                surgeonConflict = `Surgeon ${surgeonInfo.formattedName} is already booked in case #${conflictingCase.id} at ${conflictingCase.start_time}.`;
                shiftConflicts.push(surgeonConflict);
                warnings.push(surgeonConflict);
            }
        }
        roleAssignments.Surgeon = surgeonConflict ? [] : [{ id: surgeonInfo.id, name: surgeonInfo.formattedName, role: 'Surgeon' }];
        if (surgeonConflict) coverageGaps.push('Surgeon');
    } else {
        roleAssignments.Surgeon = surgeonsList.slice(0, 3).map((s) => ({
            id: s.id,
            name: formatStaffName(s),
            role: 'Surgeon'
        }));
    }

    // Check clinical roles from live staffList
    for (const roleSpec of REQUIRED_ROLES.filter((r) => r.key !== 'Surgeon')) {
        const candidates = activeStaff.filter(roleSpec.matcher);
        const available = [];

        for (const member of candidates) {
            const memberName = formatStaffName(member);
            const timeOff = isOnTimeOff(member.id, targetDate, staffTimeOff);
            if (timeOff) {
                timeOffConflicts.push(`${memberName} (${roleSpec.key}) on ${timeOff.time_off_type || 'time off'} on ${targetDate}.`);
                continue;
            }

            const expired = getExpiredCredentials(member, targetDate, staffCredentials);
            if (expired.length > 0) {
                credentialIssues.push(`${memberName} (${roleSpec.key}) has expired/revoked credential (${expired[0].credential_type || 'License'}).`);
                continue;
            }

            const shiftCheck = matchesShiftWindow(member.id, targetDate, reqStartMin, reqEndMin, staffShifts);
            if (shiftCheck.hasShiftSchedule && !shiftCheck.onShift) {
                shiftConflicts.push(`${memberName} (${roleSpec.key}) is not scheduled on shift for ${targetDate}${reqStartMin != null ? ` (${taskContext.startTime})` : ''}.`);
                continue;
            }

            available.push({
                id: member.id,
                name: memberName,
                role: member.role || member.staff_type || roleSpec.key,
                credentials: member.credentials || null
            });
        }

        roleAssignments[roleSpec.key] = available;
        if (available.length === 0) {
            coverageGaps.push(roleSpec.key);
            warnings.push(
                `Staffing gap: No available ${roleSpec.label} found${targetDate ? ` on ${targetDate}` : ''} (${candidates.length} total in roster).`
            );
        }
    }

    if (timeOffConflicts.length > 0) warnings.push(...timeOffConflicts.slice(0, 3));
    if (credentialIssues.length > 0) warnings.push(...credentialIssues.slice(0, 3));
    if (shiftConflicts.length > 0 && coverageGaps.length > 0) warnings.push(...shiftConflicts.slice(0, 3));

    const availabilityConfirmed = coverageGaps.length === 0 && shiftConflicts.length === 0;

    return {
        agent: 'staff',
        status: 'completed',
        requestId: taskContext.requestId || null,
        result: {
            requiredStaff: REQUIRED_ROLES.map((r) => r.key),
            availabilityConfirmed,
            basis: 'Live facility staff roster',
            targetDate: targetDate || null,
            roleAssignments,
            coverageGaps,
            shiftConflicts,
            timeOffConflicts,
            credentialIssues
        },
        confidence: availabilityConfirmed ? 0.94 : 0.65,
        warnings,
        requiresHumanReview: !availabilityConfirmed || credentialIssues.length > 0,
        nextRecommendedAgents: ['scheduling']
    };
};

import {
    formatMinutesTo12h,
    formatMinutesTo24h,
    getSurgerySurgeonName,
    isCancelledSurgery,
    normalizeDateStr,
    normalizeText,
    parseTimeToMinutes,
    resolveSurgeonRecord
} from '../agentHelpers.js';

const getNthWeekdayOccurrence = (dateStr) => {
    const dt = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(dt.getTime())) return { dow: null, nth: null, isoWeek: null };
    const dow = dt.getUTCDay();
    const dayOfMonth = dt.getUTCDate();
    const nth = Math.floor((dayOfMonth - 1) / 7) + 1;

    // ISO week number for bi-weekly A/B parity
    const temp = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
    const dayNum = temp.getUTCDay() || 7;
    temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
    const isoWeek = Math.ceil((((temp - yearStart) / 86400000) + 1) / 7);

    return { dow, nth, isoWeek };
};

const doesRecurringBlockApply = (def, targetDate, dow, nth, isoWeek) => {
    if (!def || def.is_active === false) return false;
    if (typeof def.day_of_week === 'number' && def.day_of_week !== dow) return false;
    const rec = String(def.recurrence_type || 'WEEKLY').toUpperCase();
    if (rec === 'WEEKLY') return true;
    if (rec === 'EVERY_OTHER_WEEK_A') return isoWeek % 2 === 1;
    if (rec === 'EVERY_OTHER_WEEK_B') return isoWeek % 2 === 0;
    if (rec === 'MONTHLY_1ST') return nth === 1;
    if (rec === 'MONTHLY_2ND') return nth === 2;
    if (rec === 'MONTHLY_3RD') return nth === 3;
    if (rec === 'MONTHLY_4TH') return nth === 4;
    if (rec === 'ONE_TIME') return normalizeDateStr(def.effective_date || def.date) === targetDate;
    return true;
};

const doesSurgeonMatchBlock = (blockOwnerName, blockOwnerId, surgeonInfo) => {
    if (!surgeonInfo) return false;
    if (blockOwnerId != null && surgeonInfo.id != null && String(blockOwnerId) === String(surgeonInfo.id)) {
        return true;
    }
    const ownerNorm = normalizeText(blockOwnerName).replace(/^dr\.?\s*/i, '');
    if (!ownerNorm) return false;
    const candidates = [surgeonInfo.formattedName, surgeonInfo.firstLastName, surgeonInfo.rawName]
        .filter(Boolean)
        .map((n) => normalizeText(n).replace(/^dr\.?\s*/i, ''));
    return candidates.some((c) => c === ownerNorm || ownerNorm.includes(c) || c.includes(ownerNorm));
};

const intervalsOverlap = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/**
 * Scheduling Agent
 * Evaluates live operatingRooms, roomStaffingWindows, orBlockSchedule, orBlockDefinitions,
 * and existing surgeries to compute real open OR slots and detect scheduling conflicts.
 */
export const executeSchedulingTask = async (taskContext = {}, systemContext = {}) => {
    const operatingRooms = Array.isArray(systemContext.operatingRooms) ? systemContext.operatingRooms : [];
    const surgeries = Array.isArray(systemContext.surgeries) ? systemContext.surgeries : [];
    const orBlockSchedule = Array.isArray(systemContext.orBlockSchedule) ? systemContext.orBlockSchedule : [];
    const orBlockDefinitions = Array.isArray(systemContext.orBlockDefinitions) ? systemContext.orBlockDefinitions : [];
    const roomStaffingWindows = Array.isArray(systemContext.roomStaffingWindows) ? systemContext.roomStaffingWindows : [];
    const surgeonsList = Array.isArray(systemContext.surgeons) ? systemContext.surgeons : [];

    const targetDate = normalizeDateStr(
        taskContext.date || taskContext.input?.date || taskContext.procedure?.date || new Date()
    );
    const durationMinutes = Math.max(15, Number(
        taskContext.durationMinutes
        || taskContext.input?.durationMinutes
        || taskContext.orTime?.predictedDurationMinutes
        || taskContext.cpt?.primaryCpt?.averageDuration
        || 60
    ));
    const turnoverMinutes = Math.max(0, Number(
        taskContext.turnoverMinutes
        || taskContext.input?.turnoverMinutes
        || taskContext.orTime?.turnoverTimeMinutes
        || 20
    ));
    const requestedRoom = taskContext.orRoom || taskContext.operatingRoomId || taskContext.input?.orRoom || null;
    const requestedStartMin = parseTimeToMinutes(taskContext.startTime || taskContext.input?.startTime);
    const surgeonInfo = resolveSurgeonRecord(taskContext.surgeon || taskContext.input?.surgeon, surgeonsList);

    const warnings = [];
    const activeRooms = operatingRooms.filter((r) => r.is_active !== false);

    if (activeRooms.length === 0) {
        return {
            agent: 'scheduling',
            status: 'completed',
            requestId: taskContext.requestId || null,
            result: {
                targetDate,
                durationMinutes,
                feasibleSlots: [],
                conflictsDetected: false,
                conflicts: [],
                basis: 'No live operating rooms provided'
            },
            confidence: 0.4,
            warnings: ['No active operating rooms available in systemContext.operatingRooms to evaluate open slots.'],
            requiresHumanReview: true,
            nextRecommendedAgents: ['optimization']
        };
    }

    const candidateRooms = requestedRoom
        ? activeRooms.filter((r) => {
            const roomLabel = normalizeText(r.name || r.room_name || `OR ${r.room_number}`);
            const reqNorm = normalizeText(requestedRoom);
            return String(r.id) === String(requestedRoom) || roomLabel === reqNorm || String(r.room_number) === String(requestedRoom);
        })
        : activeRooms;

    if (requestedRoom && candidateRooms.length === 0) {
        warnings.push(`Requested OR "${requestedRoom}" not found among active facility operating rooms.`);
    }

    const { dow, nth, isoWeek } = getNthWeekdayOccurrence(targetDate);
    const activeSurgeriesOnDate = surgeries.filter((s) => !isCancelledSurgery(s) && normalizeDateStr(s.date) === targetDate);

    // Surgeon existing busy intervals across all rooms on targetDate
    const surgeonBusyIntervals = surgeonInfo
        ? activeSurgeriesOnDate
            .filter((s) => {
                if (surgeonInfo.id != null && String(s.surgeon_id) === String(surgeonInfo.id)) return true;
                const sName = normalizeText(getSurgerySurgeonName(s, surgeonsList)).replace(/^dr\.?\s*/i, '');
                return Boolean(
                    sName && [surgeonInfo.formattedName, surgeonInfo.firstLastName, surgeonInfo.rawName]
                        .filter(Boolean)
                        .some((n) => normalizeText(n).replace(/^dr\.?\s*/i, '') === sName)
                );
            })
            .map((s) => {
                const start = parseTimeToMinutes(s.start_time || s.startTime);
                const dur = Number(s.duration_minutes || s.durationMinutes || 60);
                return start != null ? { id: s.id, room: s.or_room || s.or || 'Unknown OR', start, end: start + dur } : null;
            })
            .filter(Boolean)
        : [];

    const hasConfiguredWindows = roomStaffingWindows.length > 0;
    const feasibleSlots = [];
    const conflicts = [];

    for (const room of candidateRooms) {
        const roomName = room.name || room.room_name || `OR ${room.room_number}`;
        const roomNorm = normalizeText(roomName);

        // 1. Determine staffed operating window
        let windowsForRoom = roomStaffingWindows.filter((w) =>
            w.is_active !== false &&
            w.day_of_week === dow &&
            (String(w.operating_room_id) === String(room.id) || normalizeText(w.room_name) === roomNorm)
        );

        if (hasConfiguredWindows && windowsForRoom.length === 0) {
            // Room is unstaffed on this day of week
            continue;
        }

        if (windowsForRoom.length === 0) {
            windowsForRoom = [{
                start_time: '07:30',
                end_time: '16:30',
                source: 'default_hours'
            }];
        }

        // 2. Gather room surgeries on targetDate
        const roomSurgeries = activeSurgeriesOnDate
            .filter((s) =>
                String(s.operating_room_id) === String(room.id) ||
                normalizeText(s.or_room || s.or || s.operating_rooms?.name) === roomNorm
            )
            .map((s) => {
                const start = parseTimeToMinutes(s.start_time || s.startTime);
                const dur = Number(s.duration_minutes || s.durationMinutes || 60);
                const turn = Number(s.turnover_time || s.turnoverTime || turnoverMinutes);
                return start != null ? { id: s.id, start, end: start + dur, endWithTurnover: start + dur + turn } : null;
            })
            .filter(Boolean)
            .sort((a, b) => a.start - b.start);

        // 3. Gather blocks for this room on targetDate
        const roomDateBlocks = orBlockSchedule
            .filter((b) => normalizeDateStr(b.date) === targetDate && normalizeText(b.room_name || b.or) === roomNorm)
            .map((b) => ({
                ownerName: b.provider_name || b.surgeon || '',
                ownerId: b.surgeon_id || null,
                ownerType: 'INDIVIDUAL_SURGEON',
                start: parseTimeToMinutes(b.start_time) ?? 450,
                end: parseTimeToMinutes(b.end_time) ?? 990
            }));

        const roomDefBlocks = orBlockDefinitions
            .filter((def) =>
                (String(def.operating_room_id) === String(room.id) || normalizeText(def.room_name) === roomNorm) &&
                doesRecurringBlockApply(def, targetDate, dow, nth, isoWeek)
            )
            .map((def) => ({
                ownerName: def.owner_name || '',
                ownerId: def.owner_surgeon_id || null,
                ownerType: def.owner_type || 'INDIVIDUAL_SURGEON',
                start: parseTimeToMinutes(def.start_time) ?? 450,
                end: parseTimeToMinutes(def.end_time) ?? 990
            }));

        const allRoomBlocks = [...roomDateBlocks, ...roomDefBlocks];

        // 4. Evaluate requested startTime conflict if provided
        if (requestedStartMin != null) {
            const reqEnd = requestedStartMin + durationMinutes;
            const withinAnyWindow = windowsForRoom.some((w) => {
                const wStart = parseTimeToMinutes(w.start_time) ?? 450;
                const wEnd = parseTimeToMinutes(w.end_time) ?? 990;
                return requestedStartMin >= wStart && reqEnd <= wEnd;
            });
            if (!withinAnyWindow) {
                conflicts.push({
                    type: 'OUTSIDE_STAFFING_WINDOW',
                    orRoom: roomName,
                    message: `${formatMinutesTo12h(requestedStartMin)}-${formatMinutesTo12h(reqEnd)} exceeds ${roomName} staffed operating hours on ${targetDate}.`
                });
            }

            const roomOverlap = roomSurgeries.find((s) => intervalsOverlap(requestedStartMin, reqEnd, s.start, s.endWithTurnover));
            if (roomOverlap) {
                conflicts.push({
                    type: 'OR_ROOM_OVERLAP',
                    orRoom: roomName,
                    surgeryId: roomOverlap.id,
                    message: `${roomName} has overlapping case #${roomOverlap.id} (${formatMinutesTo12h(roomOverlap.start)}-${formatMinutesTo12h(roomOverlap.end)} + turnover).`
                });
            }

            const surgOverlap = surgeonBusyIntervals.find((s) => intervalsOverlap(requestedStartMin, reqEnd, s.start, s.end));
            if (surgOverlap) {
                conflicts.push({
                    type: 'SURGEON_DOUBLE_BOOKED',
                    orRoom: surgOverlap.room,
                    surgeryId: surgOverlap.id,
                    message: `Surgeon is double-booked in ${surgOverlap.room} (case #${surgOverlap.id}, ${formatMinutesTo12h(surgOverlap.start)}-${formatMinutesTo12h(surgOverlap.end)}).`
                });
            }
        }

        // 5. Find open gaps within each staffed window
        for (const win of windowsForRoom) {
            const wStart = parseTimeToMinutes(win.start_time) ?? 450;
            const wEnd = parseTimeToMinutes(win.end_time) ?? 990;
            if (wEnd - wStart < durationMinutes) continue;

            // Merge busy intervals
            let cursor = wStart;
            const gaps = [];
            for (const busy of roomSurgeries) {
                if (busy.endWithTurnover <= cursor) continue;
                if (busy.start > cursor) {
                    const gapEnd = Math.min(busy.start, wEnd);
                    if (gapEnd - cursor >= durationMinutes) {
                        gaps.push({ start: cursor, end: gapEnd });
                    }
                }
                cursor = Math.max(cursor, busy.endWithTurnover);
                if (cursor >= wEnd) break;
            }
            if (cursor < wEnd && (wEnd - cursor) >= durationMinutes) {
                gaps.push({ start: cursor, end: wEnd });
            }

            for (const gap of gaps) {
                // Skip if surgeon is already booked for the entire gap start
                let slotStart = gap.start;
                for (const sBusy of surgeonBusyIntervals.sort((a, b) => a.start - b.start)) {
                    if (intervalsOverlap(slotStart, slotStart + durationMinutes, sBusy.start, sBusy.end)) {
                        slotStart = Math.max(slotStart, sBusy.end);
                    }
                }
                if (slotStart + durationMinutes > gap.end) continue;

                const slotEnd = slotStart + durationMinutes;
                const overlappingBlocks = allRoomBlocks.filter((b) => intervalsOverlap(slotStart, slotEnd, b.start, b.end));
                let blockOwnership = 'OPEN_TIME';
                if (overlappingBlocks.length > 0) {
                    const ownBlock = overlappingBlocks.find((b) =>
                        b.ownerType === 'OPEN_TIME' || doesSurgeonMatchBlock(b.ownerName, b.ownerId, surgeonInfo)
                    );
                    if (ownBlock) {
                        blockOwnership = ownBlock.ownerType === 'OPEN_TIME' ? 'OPEN_TIME' : 'SURGEON_BLOCK';
                    } else {
                        blockOwnership = 'OTHER_SURGEON_BLOCK';
                    }
                }

                feasibleSlots.push({
                    operatingRoomId: room.id,
                    orRoom: roomName,
                    date: targetDate,
                    start: formatMinutesTo12h(slotStart),
                    end: formatMinutesTo12h(slotEnd),
                    startTime24: formatMinutesTo24h(slotStart),
                    endTime24: formatMinutesTo24h(slotEnd),
                    availableGapMinutes: gap.end - slotStart,
                    blockOwnership,
                    requiresBlockRelease: blockOwnership === 'OTHER_SURGEON_BLOCK',
                    withinStaffingWindow: true,
                    windowSource: win.source === 'default_hours' ? 'default_hours' : 'room_staffing_windows'
                });
            }
        }
    }

    // Prioritize surgeon's own block -> open time -> other surgeon block, then earliest time
    const ownershipRank = { SURGEON_BLOCK: 0, OPEN_TIME: 1, OTHER_SURGEON_BLOCK: 2 };
    feasibleSlots.sort((a, b) => {
        const rankDiff = (ownershipRank[a.blockOwnership] ?? 9) - (ownershipRank[b.blockOwnership] ?? 9);
        if (rankDiff !== 0) return rankDiff;
        return a.startTime24.localeCompare(b.startTime24);
    });

    const conflictsDetected = conflicts.length > 0;
    if (conflictsDetected) {
        conflicts.forEach((c) => warnings.push(c.message));
    }
    if (feasibleSlots.length === 0) {
        warnings.push(`No open OR slots of ${durationMinutes} min found on ${targetDate}.`);
    }

    return {
        agent: 'scheduling',
        status: 'completed',
        requestId: taskContext.requestId || null,
        result: {
            targetDate,
            durationMinutes,
            turnoverMinutes,
            feasibleSlots: feasibleSlots.slice(0, 12),
            totalOpenSlotsFound: feasibleSlots.length,
            conflictsDetected,
            conflicts,
            basis: hasConfiguredWindows ? 'Live OR schedule + room_staffing_windows' : 'Live OR schedule + facility default hours'
        },
        confidence: conflictsDetected ? 0.78 : (feasibleSlots.length > 0 ? 0.94 : 0.65),
        warnings,
        requiresHumanReview: conflictsDetected || feasibleSlots.length === 0,
        nextRecommendedAgents: ['optimization']
    };
};

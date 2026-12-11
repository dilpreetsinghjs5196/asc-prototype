/**
 * Block schedule guard for case booking.
 *
 * Produces soft (overridable) warnings when a case is booked:
 *  - OUT_OF_BLOCK: the surgeon has no block time on that date (open-pool booking).
 *  - OTHER_SURGEON_BLOCK: the room/time overlaps another surgeon's block on that date.
 */

const toMinutes = (t) => {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const roomDigits = (v) => {
  const m = String(v ?? '').match(/\d+/);
  return m ? m[0] : null;
};

const surgeonNameVariants = (surgeon) => {
  if (!surgeon) return [];
  const first = String(surgeon.firstname || '').trim();
  const last = String(surgeon.lastname || '').trim();
  return [
    surgeon.name,
    `${first} ${last}`,
    `Dr. ${last} ${first}`,
    `Dr. ${first} ${last}`
  ]
    .map((n) => String(n || '').trim().toLowerCase())
    .filter((n) => n && n !== 'dr.');
};

export const isBlockForSurgeon = (block, surgeon) => {
  if (!block || !surgeon) return false;
  if (block.surgeon_id != null && surgeon.id != null) {
    return String(block.surgeon_id) === String(surgeon.id);
  }
  const provider = String(block.provider_name || '').trim().toLowerCase();
  return Boolean(provider) && surgeonNameVariants(surgeon).includes(provider);
};

export const isBlockInRoom = (block, { roomId = null, roomLabel = null } = {}) => {
  if (!block) return false;
  if (roomId && block.operating_room_id) return String(block.operating_room_id) === String(roomId);
  const a = roomDigits(block.room_name);
  const b = roomDigits(roomLabel);
  return Boolean(a && b && a === b);
};

/**
 * @returns {Array<{type: 'OUT_OF_BLOCK'|'OTHER_SURGEON_BLOCK', message: string, block?: object}>}
 */
export function findBlockScheduleWarnings({
  blocks = [],
  date,
  startTime,
  durationMinutes = 60,
  surgeon,
  surgeonHasBlock,
  roomId = null,
  roomLabel = null
} = {}) {
  const warnings = [];
  if (!date || !surgeon) return warnings;

  const dayBlocks = (Array.isArray(blocks) ? blocks : []).filter((b) => String(b.date || '').slice(0, 10) === date);

  const hasBlock = typeof surgeonHasBlock === 'boolean'
    ? surgeonHasBlock
    : dayBlocks.some((b) => isBlockForSurgeon(b, surgeon));

  if (!hasBlock) {
    warnings.push({
      type: 'OUT_OF_BLOCK',
      message: `${surgeon.name || 'This surgeon'} has no block time on ${date}. The case will be booked as open-pool (out-of-block) time.`
    });
  }

  const caseStart = toMinutes(startTime);
  const caseEnd = caseStart != null ? caseStart + (Number(durationMinutes) || 60) : null;

  for (const b of dayBlocks) {
    if (isBlockForSurgeon(b, surgeon)) continue;
    if (!isBlockInRoom(b, { roomId, roomLabel })) continue;
    const bStart = toMinutes(b.start_time);
    const bEnd = toMinutes(b.end_time);
    // Unknown times on either side → treat as overlapping the whole day.
    const overlaps = caseStart == null || bStart == null || bEnd == null
      ? true
      : caseStart < bEnd && caseEnd > bStart;
    if (!overlaps) continue;
    const window = bStart != null && bEnd != null
      ? `${String(b.start_time).slice(0, 5)}–${String(b.end_time).slice(0, 5)}`
      : 'all day';
    warnings.push({
      type: 'OTHER_SURGEON_BLOCK',
      message: `${b.room_name || 'This room'} is blocked for ${b.provider_name || 'another surgeon'} (${window}) on ${date}.`,
      block: b
    });
  }

  return warnings;
}

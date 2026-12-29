import { getUsHolidayInfo } from './usHolidays.js';

/**
 * Block schedule guard for case booking.
 *
 * Produces soft (overridable) warnings when a case is booked:
 *  - OUT_OF_BLOCK: a block-holding surgeon has no block time on that date (open-pool booking).
 *    Skipped for Open-Pool / non-block surgeons (isBlockHolder: false) so they aren't nagged on every save.
 *  - OTHER_SURGEON_BLOCK: the room/time overlaps another surgeon's dedicated block on that date.
 *    OPEN_TIME / released-pool blocks never trigger OTHER_SURGEON_BLOCK.
 *  - US_HOLIDAY: the selected date is an actual or observed US Federal Holiday (5 U.S.C. § 6103).
 */

const DAY_NAME_TO_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6
};

const WEEK_TO_MULTIPLIER = {
  first: 0,
  second: 1,
  third: 2,
  fourth: 3,
  fifth: 4
};

const OPEN_TIME_LABEL_RE = /^(open\s*time|open\s*pool|released\s*pool|open\s*scheduling)(\s*\/.*)?$/i;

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
    `${last} ${first}`,
    `Dr. ${last} ${first}`,
    `Dr. ${first} ${last}`
  ]
    .map((n) => String(n || '').trim().toLowerCase())
    .filter((n) => n && n !== 'dr.');
};

export const isOpenTimeBlock = (block) => {
  if (!block) return false;
  if (String(block.owner_type || block.ownerType || '').toUpperCase() === 'OPEN_TIME') return true;
  if (block.isOpenTime === true || block.is_released === true) return true;
  const label = String(block.provider_name || block.owner_name || block.surgeon || '').trim();
  return Boolean(label && OPEN_TIME_LABEL_RE.test(label));
};

export const isBlockForSurgeon = (block, surgeon) => {
  if (!block || !surgeon || isOpenTimeBlock(block)) return false;
  if (block.surgeon_id != null && surgeon.id != null) {
    return String(block.surgeon_id) === String(surgeon.id);
  }
  const provider = String(block.provider_name || block.owner_name || '').trim().toLowerCase();
  return Boolean(provider) && surgeonNameVariants(surgeon).includes(provider);
};

export const isBlockInRoom = (block, { roomId = null, roomLabel = null } = {}) => {
  if (!block) return false;
  if (roomId && block.operating_room_id) return String(block.operating_room_id) === String(roomId);
  const a = roomDigits(block.room_name);
  const b = roomDigits(roomLabel);
  return Boolean(a && b && a === b);
};

export const parseBlockTemplates = (surgeon) => {
  let templates = surgeon?.block_templates;
  if (typeof templates === 'string') {
    try {
      templates = JSON.parse(templates);
    } catch {
      templates = [];
    }
  }
  return Array.isArray(templates) ? templates : [];
};

export const isTemplateOnDate = (template, date) => {
  if (!template || !date) return false;
  const cleanDate = String(date).slice(0, 10);
  const parts = cleanDate.split('-');
  if (parts.length !== 3) return false;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (!year || !month || !day) return false;

  const weekRaw = String(template.week || '').trim();
  if (weekRaw.toLowerCase() === 'specific date') {
    return String(template.day || '').slice(0, 10) === cleanDate;
  }

  const targetDay = DAY_NAME_TO_INDEX[String(template.day || '').trim().toLowerCase()];
  if (targetDay === undefined) return false;

  const actualDate = new Date(year, month - 1, day);
  if (actualDate.getDay() !== targetDay) return false;

  if (!weekRaw || /^every/i.test(weekRaw)) {
    return true;
  }

  const multiplier = WEEK_TO_MULTIPLIER[weekRaw.toLowerCase()];
  if (multiplier === undefined) return false;

  const firstDayOfMonth = new Date(year, month - 1, 1).getDay();
  let offset = targetDay - firstDayOfMonth;
  if (offset < 0) offset += 7;
  return 1 + offset + multiplier * 7 === day;
};

export const surgeonHoldsAnyBlock = (surgeon, blocks = [], masterDefinitions = []) => {
  if (!surgeon) return false;
  if (parseBlockTemplates(surgeon).length > 0) return true;
  if ((Array.isArray(blocks) ? blocks : []).some((b) => isBlockForSurgeon(b, surgeon))) return true;
  if ((Array.isArray(masterDefinitions) ? masterDefinitions : []).some(
    (def) => def?.is_active !== false && isBlockForSurgeon(def, surgeon)
  )) return true;
  return false;
};

export const surgeonHasBlockOnDate = (surgeon, date, blocks = [], masterDefinitions = []) => {
  if (!surgeon || !date) return false;
  const cleanDate = String(date).slice(0, 10);
  const dayBlocks = (Array.isArray(blocks) ? blocks : []).filter(
    (b) => String(b.date || '').slice(0, 10) === cleanDate
  );
  if (dayBlocks.some((b) => isBlockForSurgeon(b, surgeon))) return true;

  if (parseBlockTemplates(surgeon).some((tpl) => isTemplateOnDate(tpl, cleanDate))) return true;

  const parts = cleanDate.split('-');
  if (parts.length === 3 && Array.isArray(masterDefinitions) && masterDefinitions.length > 0) {
    const dt = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const dow = dt.getDay();
    const occurrence = Math.floor((dt.getDate() - 1) / 7);
    const hasDef = masterDefinitions.some((def) => {
      if (!def || def.is_active === false || def.day_of_week !== dow) return false;
      if (!isBlockForSurgeon(def, surgeon)) return false;
      const rec = String(def.recurrence_type || 'WEEKLY').toUpperCase();
      if (rec === 'ONE_TIME') return false;
      if (rec === 'MONTHLY_1ST') return occurrence === 0;
      if (rec === 'MONTHLY_2ND') return occurrence === 1;
      if (rec === 'MONTHLY_3RD') return occurrence === 2;
      if (rec === 'MONTHLY_4TH') return occurrence === 3;
      if (rec === 'EVERY_OTHER_WEEK_A') return occurrence % 2 === 0;
      if (rec === 'EVERY_OTHER_WEEK_B') return occurrence % 2 === 1;
      return true;
    });
    if (hasDef) return true;
  }

  return false;
};

/**
 * @returns {Array<{type: 'OUT_OF_BLOCK'|'OTHER_SURGEON_BLOCK'|'US_HOLIDAY', message: string, block?: object, holiday?: object}>}
 */
export function findBlockScheduleWarnings({
  blocks = [],
  date,
  startTime,
  durationMinutes = 60,
  surgeon,
  surgeonHasBlock,
  isBlockHolder = true,
  roomId = null,
  roomLabel = null
} = {}) {
  const warnings = [];
  if (!date) return warnings;

  const holiday = getUsHolidayInfo(date);
  if (holiday) {
    warnings.push({
      type: 'US_HOLIDAY',
      message: `${date} is a US Federal Holiday (${holiday.label}). Confirm the facility is open and staffed before finalizing this booking.`,
      holiday
    });
  }

  if (!surgeon) return warnings;

  const dayBlocks = (Array.isArray(blocks) ? blocks : []).filter((b) => String(b.date || '').slice(0, 10) === date);

  const hasBlock = typeof surgeonHasBlock === 'boolean'
    ? surgeonHasBlock
    : dayBlocks.some((b) => isBlockForSurgeon(b, surgeon));

  if (!hasBlock && isBlockHolder !== false) {
    warnings.push({
      type: 'OUT_OF_BLOCK',
      message: `${surgeon.name || 'This surgeon'} has no block time on ${date}. The case will be booked as open-pool (out-of-block) time.`
    });
  }

  const caseStart = toMinutes(startTime);
  const caseEnd = caseStart != null ? caseStart + (Number(durationMinutes) || 60) : null;

  for (const b of dayBlocks) {
    if (isOpenTimeBlock(b)) continue;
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

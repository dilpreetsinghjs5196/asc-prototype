import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, X, Edit2, Trash2, Loader2, Building2, Download, CheckCircle2, AlertCircle, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import ModuleOverviewAnalysisView from './ModuleOverviewAnalysisView';
import { db } from '../lib/supabase';
import { normalizeShiftTime, OWNER_TYPES } from '../services/blockScheduleModelService';
import { isOpenTimeBlock } from '../utils/blockScheduleGuard';
import { getUsHolidayInfo, getUsHolidaysInRange } from '../utils/usHolidays';
import {
  normalizeSisBlockDateRange,
  requestSisBlockScheduleExtract,
  stageSisBlocksForCalendar,
  readStagedSisBlocksForCalendar,
  clearStagedSisBlocksForCalendar
} from '../services/sisLiveAgentBridge';
import {
  parseSisCompleteRawPayload,
  computeSisStagingDiff,
  commitApprovedSisSync
} from '../services/sisChromeExtractorService';
import './ORBlockSchedule.css';

const mapDBToBlock = (dbBlock) => {
  const start = normalizeShiftTime(dbBlock.start_time)?.hhmm || (dbBlock.start_time ? String(dbBlock.start_time).slice(0, 5) : '');
  const end = normalizeShiftTime(dbBlock.end_time)?.hhmm || (dbBlock.end_time ? String(dbBlock.end_time).slice(0, 5) : '');
  const openTime = isOpenTimeBlock(dbBlock);
  return {
    id: dbBlock.id,
    source: 'or_block_schedule',
    dateStr: dbBlock.date,
    or: dbBlock.room_name,
    surgeon: openTime ? 'Open Time' : dbBlock.provider_name,
    surgeon_id: dbBlock.surgeon_id ?? null,
    facility_id: dbBlock.facility_id ?? null,
    ownerType: openTime ? 'OPEN_TIME' : 'INDIVIDUAL_SURGEON',
    isOpenTime: openTime,
    type: (start && end) ? `${start} - ${end}` : 'Full Day Block (Untimed)'
  };
};

const EMPTY_FACILITIES = [];

const ORBlockSchedule = ({ activeFacility, facilities = EMPTY_FACILITIES, isSuperAdmin: propIsSuperAdmin, onBlocksChange }) => {
  // Use a dynamic Date object initialized to the 1st day of the current month
  const [currentMonthDate, setCurrentMonthDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  
  const [blocks, setBlocks] = useState([]);
  const [rawOrBlockSchedule, setRawOrBlockSchedule] = useState([]);
  const [masterDefinitions, setMasterDefinitions] = useState([]);
  const [roomsList, setRoomsList] = useState([]);
  const [surgeonsList, setSurgeonsList] = useState([]);
  const [surgeonsData, setSurgeonsData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [facilitiesList, setFacilitiesList] = useState(facilities || []);
  const [newFacilityId, setNewFacilityId] = useState('');
  const [showOverview, setShowOverview] = useState(false);
  const [layoutView, setLayoutView] = useState('daywise'); // 'daywise' | 'weekwise'

  // SIS Block Schedule Sync State (Day / Week / Full Month + 1-Click Load)
  const [sisPeriod, setSisPeriod] = useState('month'); // 'day' | 'week' | 'month'
  const [sisAnchorDate, setSisAnchorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sisPullBusy, setSisPullBusy] = useState(false);
  const [sisCommitBusy, setSisCommitBusy] = useState(false);
  const [sisNotice, setSisNotice] = useState('');
  const [sisError, setSisError] = useState('');
  const [stagedSisEnvelope, setStagedSisEnvelope] = useState(() => readStagedSisBlocksForCalendar());
  const [surgeonOverrides, setSurgeonOverrides] = useState({});
  const [showSisPreview, setShowSisPreview] = useState(false);
  const [replaceConflicts, setReplaceConflicts] = useState(false);

  const session = db.getSession();
  const isSuperAdmin = propIsSuperAdmin !== undefined ? propIsSuperAdmin : (session?.role === 'super_admin');

  useEffect(() => {
    if (Array.isArray(facilities) && facilities.length > 0) {
      setFacilitiesList(facilities);
      return;
    }
    let cancelled = false;
    db.getFacilities().then((res) => {
      if (!cancelled && Array.isArray(res) && res.length > 0) {
        setFacilitiesList(res);
      }
    }).catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [facilities]);

  const loadScheduleData = useCallback(async () => {
    try {
      setIsLoading(true);
      const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
      const [blocksData, surgeonsRes, roomsData, defsData] = await Promise.all([
        db.getORBlockSchedule(targetFac),
        db.getSurgeons(targetFac),
        db.getOperatingRooms(targetFac).catch(() => []),
        db.getORBlockDefinitions ? db.getORBlockDefinitions(targetFac).catch(() => []) : Promise.resolve([])
      ]);
      const safeBlocks = Array.isArray(blocksData) ? blocksData : [];
      const safeSurgeons = Array.isArray(surgeonsRes) ? surgeonsRes : [];
      setRawOrBlockSchedule(safeBlocks);
      setBlocks(safeBlocks.map(mapDBToBlock));
      setMasterDefinitions(Array.isArray(defsData) ? defsData : []);
      setRoomsList(Array.isArray(roomsData) ? roomsData : []);
      setSurgeonsData(safeSurgeons);
      setSurgeonsList(safeSurgeons.map((s) => `${s.firstname || ''} ${s.lastname || ''}`.trim() || s.name || '').filter(Boolean));
    } catch (err) {
      console.error('Failed to fetch schedule data:', err);
    } finally {
      setIsLoading(false);
    }
  }, [activeFacility?.id]);

  useEffect(() => {
    loadScheduleData();
  }, [loadScheduleData]);

  // Listen for SIS blocks staged by Assistant SHA or SIS Integration panel
  useEffect(() => {
    const onStaged = (event) => {
      const next = event?.detail ?? readStagedSisBlocksForCalendar();
      setStagedSisEnvelope(next || null);
      setSurgeonOverrides({});
      setReplaceConflicts(false);
      setSisError('');
      if (next?.stagedMeta?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(next.stagedMeta.startDate)) {
        const [y, m] = next.stagedMeta.startDate.split('-').map(Number);
        if (y && m) setCurrentMonthDate(new Date(y, m - 1, 1));
      }
    };
    window.addEventListener('asc_sis_blocks_staged', onStaged);
    return () => window.removeEventListener('asc_sis_blocks_staged', onStaged);
  }, []);

  const sisBlockDiff = useMemo(() => {
    if (!stagedSisEnvelope) return null;
    const normalized = parseSisCompleteRawPayload(stagedSisEnvelope);
    if (!Array.isArray(normalized.blocks) || normalized.blocks.length === 0) return null;
    const diff = computeSisStagingDiff(normalized, {
      orBlockDefinitions: masterDefinitions,
      orBlockSchedule: rawOrBlockSchedule,
      operatingRooms: roomsList,
      surgeons: surgeonsData
    });
    const rows = (diff.blocks || []).map((item) => {
      const isSkippedNonBlock = item.status === 'SKIPPED_NON_BLOCK';
      const overrideName = isSkippedNonBlock ? '' : (surgeonOverrides[item.stagingId] || '');
      const matchedName = isSkippedNonBlock ? '' : (overrideName || item.resolvedSurgeonName || '');
      const isMatched = !isSkippedNonBlock && Boolean(matchedName);
      return {
        ...item,
        overrideSurgeonName: overrideName,
        effectiveSurgeonName: matchedName || item.raw?.ownerName || '',
        isMatched,
        isSkippedNonBlock
      };
    });
    const matchedRows = rows.filter((r) => r.isMatched);
    const matchedConflictRows = rows.filter((r) => r.isMatched && r.status === 'CONFLICT');
    const loadableRows = rows.filter(
      (r) => r.isMatched && (r.status === 'NEW' || r.status === 'UPDATE' || (replaceConflicts && r.status === 'CONFLICT'))
    );
    const newCount = rows.filter((r) => r.status === 'NEW').length;
    const updateCount = rows.filter((r) => r.status === 'UPDATE').length;
    const unchangedCount = rows.filter((r) => r.status === 'UNCHANGED').length;
    const conflictCount = rows.filter((r) => r.status === 'CONFLICT').length;
    const skippedNonBlockCount = rows.filter((r) => r.status === 'SKIPPED_NON_BLOCK').length;
    const unmatchedCount = rows.filter((r) => !r.isMatched && !r.isSkippedNonBlock).length;
    return {
      diff: { ...diff, blocks: rows },
      rows,
      matchedCount: matchedRows.length,
      matchedConflictRows,
      loadableRows,
      newCount,
      updateCount,
      unchangedCount,
      conflictCount,
      skippedNonBlockCount,
      unmatchedCount,
      startDate: stagedSisEnvelope.stagedMeta?.startDate || stagedSisEnvelope.dateRange?.startDate || rows[0]?.raw?.date || '',
      endDate: stagedSisEnvelope.stagedMeta?.endDate || stagedSisEnvelope.dateRange?.endDate || rows[rows.length - 1]?.raw?.date || ''
    };
  }, [stagedSisEnvelope, masterDefinitions, rawOrBlockSchedule, roomsList, surgeonsData, surgeonOverrides, replaceConflicts]);

  const handlePullSisBlocks = async () => {
    setSisPullBusy(true);
    setSisError('');
    setSisNotice('');
    try {
      const range = normalizeSisBlockDateRange(
        sisPeriod === 'month'
          ? {
            period: 'month',
            year: currentMonthDate.getFullYear(),
            month: currentMonthDate.getMonth() + 1
          }
          : { period: sisPeriod, date: sisAnchorDate }
      );
      if (!range.ok) {
        setSisError(range.error);
        return;
      }
      // SIS Block Schedule disables weekends (Sat/Sun) — snap start/end to nearest weekdays
      const snapStartWeekday = (iso) => {
        const d = new Date(`${iso}T00:00:00`);
        if (Number.isNaN(d.getTime())) return iso;
        if (d.getDay() === 6) d.setDate(d.getDate() + 2);
        else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      };
      const safeStart = snapStartWeekday(range.startDate);
      const targetFac = activeFacility?.id || db.getActiveFacility()?.id || null;
      const res = await requestSisBlockScheduleExtract(safeStart, range.endDate, { facilityId: targetFac });
      if (!res?.ok || !res.rawPayload) {
        setSisError(res?.error || 'Could not extract Block Schedule from SIS. Ensure SIS is open and the v6.5.1 extension is active.');
        return;
      }
      const count = Array.isArray(res.rawPayload.blocks) ? res.rawPayload.blocks.length : 0;
      stageSisBlocksForCalendar(res.rawPayload, {
        source: res.source,
        period: range.period,
        startDate: range.startDate,
        endDate: range.endDate,
        facilityId: targetFac
      });
      setSurgeonOverrides({});
      setReplaceConflicts(false);
      setShowSisPreview(true);
      setSisNotice(`Extracted ${count} surgeon block(s) from SIS (${range.startDate} to ${range.endDate}). Review and click Load into Block Calendar.`);
    } catch (err) {
      setSisError(err?.message || 'Unexpected error pulling SIS Block Schedule.');
    } finally {
      setSisPullBusy(false);
    }
  };

  const notifyBlocksChanged = useCallback(() => {
    const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
    window.dispatchEvent(new CustomEvent('asc_or_blocks_updated', { detail: { facilityId: targetFac } }));
    if (typeof onBlocksChange === 'function') {
      onBlocksChange(targetFac);
    }
  }, [activeFacility?.id, onBlocksChange]);

  const handleOneClickLoadSisBlocks = async () => {
    if (!sisBlockDiff || sisBlockDiff.loadableRows.length === 0) return;
    setSisCommitBusy(true);
    setSisError('');
    setSisNotice('');
    try {
      const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
      const selectedIds = new Set(sisBlockDiff.loadableRows.map((r) => r.stagingId));
      const receipt = await commitApprovedSisSync({
        facilityId: targetFac,
        stagedDiff: sisBlockDiff.diff,
        selectedIds,
        db,
        existingData: { surgeons: surgeonsData }
      });
      if (receipt.errors && receipt.errors.length > 0) {
        setSisError(`Some blocks failed: ${receipt.errors.slice(0, 2).join('; ')}`);
        setSisNotice(`Partial sync: ${receipt.inserted} new and ${receipt.updated} updated (${receipt.skipped} skipped). Staged rows kept for review.`);
        return;
      }
      const firstDate = sisBlockDiff.loadableRows[0]?.raw?.date || sisBlockDiff.startDate;
      clearStagedSisBlocksForCalendar();
      setStagedSisEnvelope(null);
      setSurgeonOverrides({});
      setReplaceConflicts(false);
      setShowSisPreview(false);
      await loadScheduleData();
      notifyBlocksChanged();
      if (firstDate && /^\d{4}-\d{2}-\d{2}$/.test(firstDate)) {
        const [y, m] = firstDate.split('-').map(Number);
        if (y && m) setCurrentMonthDate(new Date(y, m - 1, 1));
      }
      const conflictText = receipt.conflictsResolved > 0
        ? ` (${receipt.conflictsResolved} conflict${receipt.conflictsResolved === 1 ? '' : 's'} replaced cleanly)`
        : '';
      setSisNotice(`Loaded ${receipt.inserted} new and ${receipt.updated} updated surgeon block(s)${conflictText} into Block Calendar.`);
    } catch (err) {
      setSisError(err?.message || 'Failed to load blocks into Block Calendar.');
    } finally {
      setSisCommitBusy(false);
    }
  };

  const handleClearStagedBlocks = () => {
    clearStagedSisBlocksForCalendar();
    setStagedSisEnvelope(null);
    setSurgeonOverrides({});
    setReplaceConflicts(false);
    setShowSisPreview(false);
    setSisNotice('');
    setSisError('');
  };

  const allActiveBlocks = useMemo(() => {
    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const dayNameToIndex = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
    const weekToMultiplier = { First: 0, Second: 1, Third: 2, Fourth: 3, Fifth: 4 };
    const roomById = new Map((roomsList || []).map((r) => [String(r.id), r.room_name || r.name || `OR ${r.room_number}`]));

    const combined = [...blocks];
    const seenKeys = new Set(
      blocks.map((b) => `${b.dateStr}__${String(b.or || '').trim().toLowerCase()}__${String(b.surgeon || '').trim().toLowerCase()}`)
    );

    const pushIfUnique = (item) => {
      const key = `${item.dateStr}__${String(item.or || '').trim().toLowerCase()}__${String(item.surgeon || '').trim().toLowerCase()}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      combined.push(item);
    };

    const getMatchingDatesInMonth = (targetDow, nthOccurrence = null, biweeklyParity = null) => {
      const out = [];
      let occurrenceCount = 0;
      for (let d = 1; d <= daysInMonth; d += 1) {
        const dt = new Date(year, month, d);
        if (dt.getDay() !== targetDow) continue;
        if (nthOccurrence === null || nthOccurrence === occurrenceCount) {
          if (biweeklyParity === null || (occurrenceCount % 2) === biweeklyParity) {
            out.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
          }
        }
        occurrenceCount += 1;
      }
      return out;
    };

    // 1. Expand standing master block definitions (`or_block_definitions`) onto this month
    (masterDefinitions || []).forEach((def) => {
      if (!def || def.is_active === false || typeof def.day_of_week !== 'number') return;
      const roomName = def.room_name || roomById.get(String(def.operating_room_id)) || 'OR 1';
      const rec = String(def.recurrence_type || 'WEEKLY').toUpperCase();
      const nth = rec === 'MONTHLY_1ST' ? 0 : rec === 'MONTHLY_2ND' ? 1 : rec === 'MONTHLY_3RD' ? 2 : rec === 'MONTHLY_4TH' ? 3 : null;
      const biweekly = rec === 'EVERY_OTHER_WEEK_A' ? 0 : rec === 'EVERY_OTHER_WEEK_B' ? 1 : null;
      const start = normalizeShiftTime(def.start_time)?.hhmm || String(def.start_time || '').slice(0, 5);
      const end = normalizeShiftTime(def.end_time)?.hhmm || String(def.end_time || '').slice(0, 5);
      const dates = rec === 'ONE_TIME' ? [] : getMatchingDatesInMonth(def.day_of_week, nth, biweekly);

      const ownerType = String(def.owner_type || 'INDIVIDUAL_SURGEON').toUpperCase();
      const openTime = ownerType === 'OPEN_TIME';
      dates.forEach((dateStr) => {
        pushIfUnique({
          id: `master-${def.id}-${dateStr}`,
          source: 'or_block_definitions',
          dateStr,
          or: roomName,
          surgeon: openTime ? 'Open Time' : (def.owner_name || def.block_name || 'Assigned Block'),
          ownerType,
          isOpenTime: openTime,
          type: (start && end) ? `${start} - ${end}` : 'Full Day Block (Untimed)',
          isTemplate: true,
          ruleLabel: OWNER_TYPES[ownerType]?.label || 'Standing Master Rule'
        });
      });
    });

    // 2. Expand surgeon templates (`surgeons[].block_templates`), including Every Week + First..Fifth
    surgeonsData.forEach((surgeon) => {
      if (!Array.isArray(surgeon.block_templates)) return;
      const surgeonName = `${surgeon.firstname || ''} ${surgeon.lastname || ''}`.trim();
      surgeon.block_templates.forEach((template, tIdx) => {
        const start = normalizeShiftTime(template.startTime)?.hhmm || (template.startTime ? String(template.startTime).slice(0, 5) : '');
        const end = normalizeShiftTime(template.endTime)?.hhmm || (template.endTime ? String(template.endTime).slice(0, 5) : '');
        const typeStr = (start && end) ? `${start} - ${end}` : 'Full Day Block (Untimed)';

        if (template.week === 'Specific Date') {
          pushIfUnique({
            id: `template-${surgeon.id}-${tIdx}`,
            source: 'surgeon_template',
            dateStr: template.day,
            or: template.room,
            surgeon: surgeonName,
            type: typeStr,
            isTemplate: true,
            ruleLabel: 'Surgeon Template'
          });
          return;
        }

        const targetDay = dayNameToIndex[template.day];
        if (targetDay === undefined) return;
        const weekKey = String(template.week || 'Every').trim();
        const isEveryWeek = /^every/i.test(weekKey);
        const nth = isEveryWeek ? null : (weekToMultiplier[weekKey] ?? null);
        if (!isEveryWeek && nth === null) return;

        getMatchingDatesInMonth(targetDay, nth, null).forEach((dateStr) => {
          pushIfUnique({
            id: `template-${surgeon.id}-${tIdx}-${dateStr}`,
            source: 'surgeon_template',
            dateStr,
            or: template.room,
            surgeon: surgeonName,
            type: typeStr,
            isTemplate: true,
            ruleLabel: 'Surgeon Template'
          });
        });
      });
    });

    return combined;
  }, [blocks, masterDefinitions, surgeonsData, roomsList, currentMonthDate]);

  const activeRooms = useMemo(() => {
    const roomSet = new Set();
    roomsList.forEach((r, idx) => {
      const label = r.room_name || (r.room_number != null ? `OR ${r.room_number}` : r.name) || `OR ${idx + 1}`;
      if (label) roomSet.add(label);
    });
    allActiveBlocks.forEach((b) => {
      if (b.or) roomSet.add(b.or);
    });
    if (roomSet.size === 0) {
      return ['OR 1', 'OR 2', 'OR 3', 'OR 4'];
    }
    return Array.from(roomSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [roomsList, allActiveBlocks]);

  // Dynamic Calendar Engine
  const calendarLayout = useMemo(() => {
    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const monthName = currentMonthDate.toLocaleString('default', { month: 'short' }).toUpperCase();
    
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    
    const dayGroupsMap = {
      'MONDAYS': [],
      'TUESDAYS': [],
      'WEDNESDAYS': [],
      'THURSDAYS': [],
      'FRIDAYS': []
    };

    const dayNames = ['SUNDAYS', 'MONDAYS', 'TUESDAYS', 'WEDNESDAYS', 'THURSDAYS', 'FRIDAYS', 'SATURDAYS'];

    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      const dayOfWeek = date.getDay(); // 0 is Sunday, 6 is Saturday
      
      // Only include Monday-Friday
      if (dayOfWeek >= 1 && dayOfWeek <= 5) {
        const groupName = dayNames[dayOfWeek];
        const weekStr = `WEEK ${dayGroupsMap[groupName].length + 1}`;
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        
        dayGroupsMap[groupName].push({
          dateStr,
          month: monthName,
          day: d,
          week: weekStr
        });
      }
    }

    // Convert map to array and only return days that actually exist in this month
    return Object.keys(dayGroupsMap).map(key => ({
      dayGroup: key,
      weeks: dayGroupsMap[key]
    })).filter(g => g.weeks.length > 0);
  }, [currentMonthDate]);

  const handlePrevMonth = () => {
    setCurrentMonthDate(new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonthDate(new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() + 1, 1));
  };



  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('list'); // 'list' or 'add'
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedOR, setSelectedOR] = useState('OR 1');

  // Form State
  const [newBlockOwnerType, setNewBlockOwnerType] = useState('INDIVIDUAL_SURGEON');
  const [newSurgeon, setNewSurgeon] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [editingBlockId, setEditingBlockId] = useState(null);

  const openModal = (dateStr, orRoom) => {
    setSelectedDate(dateStr);
    setSelectedOR(orRoom);
    setNewFacilityId(activeFacility?.id || (facilitiesList[0]?.id || ''));
    setNewBlockOwnerType('INDIVIDUAL_SURGEON');
    setModalMode('list');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setNewBlockOwnerType('INDIVIDUAL_SURGEON');
    setNewSurgeon('');
    setNewStart('');
    setNewEnd('');
    setNewFacilityId('');
    setEditingBlockId(null);
  };

  const handleEditOpen = (block) => {
    setEditingBlockId(block.id);
    const openTime = Boolean(block.isOpenTime || isOpenTimeBlock(block));
    setNewBlockOwnerType(openTime ? 'OPEN_TIME' : 'INDIVIDUAL_SURGEON');
    setNewSurgeon(openTime ? '' : block.surgeon);
    setNewFacilityId(block.facility_id || activeFacility?.id || (facilitiesList[0]?.id || ''));
    
    let start = '';
    let end = '';
    if (block.type && block.type.includes(' - ')) {
      const parts = block.type.split(' - ');
      if (parts.length === 2) {
        start = parts[0].trim();
        end = parts[1].trim();
      }
    }
    
    setNewStart(start);
    setNewEnd(end);
    setModalMode('add');
  };

  const handleDelete = async (id) => {
    try {
      await db.deleteORBlockSchedule(id);
      setBlocks(blocks.filter(b => b.id !== id));
      notifyBlocksChanged();
    } catch (err) {
      console.error("Failed to delete block:", err);
      alert("Failed to delete block. Please check your permissions.");
    }
  };

  const handleAddSubmit = async () => {
    const isOpenTime = newBlockOwnerType === 'OPEN_TIME';
    if (!isOpenTime && !newSurgeon) return;

    const matchedSurgeon = isOpenTime
      ? null
      : surgeonsData.find((s) => `${s.firstname || ''} ${s.lastname || ''}`.trim().toLowerCase() === String(newSurgeon).trim().toLowerCase());

    try {
      const schedule = {
        date: selectedDate,
        room_name: selectedOR,
        provider_name: isOpenTime ? 'Open Time' : newSurgeon,
        surgeon_id: isOpenTime ? null : (matchedSurgeon?.id ?? null),
        start_time: newStart || null,
        end_time: newEnd || null,
        facility_id: newFacilityId || activeFacility?.id || (facilitiesList[0]?.id || '')
      };

      if (editingBlockId) {
        const updatedDbBlock = await db.updateORBlockSchedule(editingBlockId, schedule);
        if (updatedDbBlock) {
          setBlocks(blocks.map(b => b.id === editingBlockId ? mapDBToBlock(updatedDbBlock) : b));
        }
      } else {
        const newDbBlock = await db.addORBlockSchedule(schedule);
        if (newDbBlock) {
          setBlocks([...blocks, mapDBToBlock(newDbBlock)]);
        }
      }

      notifyBlocksChanged();
      setModalMode('list');
      setNewBlockOwnerType('INDIVIDUAL_SURGEON');
      setNewSurgeon('');
      setNewStart('');
      setNewEnd('');
      setEditingBlockId(null);
    } catch (err) {
      console.error("Failed to save block:", err);
      alert("Failed to save block. Please check your permissions.");
    }
  };

  const selectedDateBlocks = allActiveBlocks.filter(b => b.dateStr === selectedDate && b.or === selectedOR);
  const selectedDateHoliday = selectedDate ? getUsHolidayInfo(selectedDate) : null;
  const monthHolidays = useMemo(() => {
    const y = currentMonthDate.getFullYear();
    const m = currentMonthDate.getMonth();
    const pad = (n) => String(n).padStart(2, '0');
    const start = `${y}-${pad(m + 1)}-01`;
    const lastDay = new Date(y, m + 1, 0).getDate();
    const end = `${y}-${pad(m + 1)}-${pad(lastDay)}`;
    return getUsHolidaysInRange(start, end);
  }, [currentMonthDate]);

  if (showOverview) {
    return (
      <ModuleOverviewAnalysisView
        tabId="or_block_schedule"
        appContext={{ activeFacility, surgeonsList }}
        onBack={() => setShowOverview(false)}
        backLabel="Back to OR Block Schedule"
      />
    );
  }

  return (
    <div className="or-block-container">
      {/* Header */}
      <div className="or-block-header-top">
        <div className="or-block-title-section">
          <h1>OR Block Schedule</h1>
          <div className="or-block-stats">
            <span className="stat-badge">Total Blocks: {allActiveBlocks.length}</span>
            <span className="stat-badge">Daily Pie chart</span>
            {monthHolidays.length > 0 && (
              <span
                className="stat-badge"
                style={{
                  background: 'var(--status-warning-bg, rgba(217, 119, 6, 0.1))',
                  borderColor: '#fcd34d',
                  color: 'var(--warning-color, #b45309)'
                }}
                title={monthHolidays.map((h) => `${h.label} (${h.matchedDate})`).join(', ')}
              >
                US Holidays: {monthHolidays.map((h) => `${h.shortName} ${h.matchedDate.slice(5)}`).join(' · ')}
              </span>
            )}
          </div>
        </div>

        <div className="month-navigator">
          <button className="nav-btn" onClick={handlePrevMonth}>
            <ChevronLeft size={18} />
          </button>
          <span className="month-label">
            {currentMonthDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
          </span>
          <button className="nav-btn" onClick={handleNextMonth}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* SIS Block Schedule Pull Toolbar */}
      <div className="sis-block-sync-bar">
        <div className="sis-block-sync-left">
          <span className="sis-block-sync-label">SIS Block Schedule Sync</span>
          <div className="sis-block-period-pills" role="group" aria-label="Calendar layout mode">
            {[
              { id: 'daywise', label: 'Daywise' },
              { id: 'weekwise', label: 'Weekwise Matrix' }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                className={`sis-period-pill${layoutView === m.id ? ' active' : ''}`}
                onClick={() => setLayoutView(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="sis-block-period-pills" role="group" aria-label="SIS extraction window">
            {[
              { id: 'day', label: 'Day' },
              { id: 'week', label: 'Week' },
              { id: 'month', label: 'Full Month' }
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                className={`sis-period-pill${sisPeriod === p.id ? ' active' : ''}`}
                onClick={() => setSisPeriod(p.id)}
                disabled={sisPullBusy}
              >
                {p.label}
              </button>
            ))}
          </div>
          {sisPeriod !== 'month' ? (
            <input
              type="date"
              className="sis-anchor-date-input"
              value={sisAnchorDate}
              onChange={(e) => setSisAnchorDate(e.target.value)}
              disabled={sisPullBusy}
              aria-label="SIS anchor date"
            />
          ) : (
            <span className="sis-month-hint">
              {currentMonthDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
            </span>
          )}
        </div>
        <button
          type="button"
          className="sis-block-pull-btn"
          onClick={handlePullSisBlocks}
          disabled={sisPullBusy || sisCommitBusy}
        >
          {sisPullBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          <span>{sisPullBusy ? 'Pulling from SIS...' : 'Pull SIS Blocks'}</span>
        </button>
      </div>

      {sisError && (
        <div className="sis-block-feedback sis-block-feedback-error" role="alert">
          <AlertCircle size={15} />
          <span>{sisError}</span>
        </div>
      )}

      {sisNotice && !sisError && (
        <div className="sis-block-feedback sis-block-feedback-ok" role="status">
          <CheckCircle2 size={15} />
          <span>{sisNotice}</span>
        </div>
      )}

      {/* 1-Click SIS Staged Blocks Review & Load Card */}
      {sisBlockDiff && (
        <div className="sis-block-review-card">
          <div className="sis-block-review-top">
            <div>
              <div className="sis-block-review-title">
                SIS Block Schedule Ready ({sisBlockDiff.startDate} to {sisBlockDiff.endDate})
              </div>
              <div className="sis-block-review-pills">
                <span className="sis-status-pill pill-slate">{sisBlockDiff.rows.length} Extracted</span>
                <span className="sis-status-pill pill-teal">{sisBlockDiff.matchedCount} Matched Surgeons</span>
                <span className="sis-status-pill pill-teal-outline">{sisBlockDiff.newCount} New</span>
                <span className="sis-status-pill pill-amber">{sisBlockDiff.updateCount} Updates</span>
                {sisBlockDiff.unchangedCount > 0 && (
                  <span className="sis-status-pill pill-slate">{sisBlockDiff.unchangedCount} Already Synced</span>
                )}
                {sisBlockDiff.unmatchedCount > 0 && (
                  <span className="sis-status-pill pill-red">{sisBlockDiff.unmatchedCount} Unmatched</span>
                )}
                {sisBlockDiff.conflictCount > 0 && (
                  <span className="sis-status-pill pill-amber">{sisBlockDiff.conflictCount} Conflicts</span>
                )}
                {sisBlockDiff.skippedNonBlockCount > 0 && (
                  <span className="sis-status-pill pill-slate">{sisBlockDiff.skippedNonBlockCount} Skipped (Vacation/Off)</span>
                )}
              </div>
            </div>
            <div className="sis-block-review-actions">
              {sisBlockDiff.matchedConflictRows.length > 0 && (
                <label className="sis-conflict-toggle">
                  <input
                    type="checkbox"
                    checked={replaceConflicts}
                    onChange={(e) => setReplaceConflicts(e.target.checked)}
                    disabled={sisCommitBusy}
                  />
                  <span>Replace {sisBlockDiff.matchedConflictRows.length} conflicting block{sisBlockDiff.matchedConflictRows.length === 1 ? '' : 's'} with SIS</span>
                </label>
              )}
              <button
                type="button"
                className="sis-block-toggle-btn"
                onClick={() => setShowSisPreview((v) => !v)}
              >
                {showSisPreview ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                <span>{showSisPreview ? 'Hide Details' : `Review Blocks (${sisBlockDiff.rows.length})`}</span>
              </button>
              <button
                type="button"
                className="sis-block-clear-btn"
                onClick={handleClearStagedBlocks}
                disabled={sisCommitBusy}
              >
                Clear Staged
              </button>
              <button
                type="button"
                className="sis-block-load-btn"
                onClick={handleOneClickLoadSisBlocks}
                disabled={sisCommitBusy || sisBlockDiff.loadableRows.length === 0}
              >
                {sisCommitBusy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                <span>
                  {sisCommitBusy
                    ? 'Loading...'
                    : replaceConflicts && sisBlockDiff.matchedConflictRows.length > 0
                      ? `Load ${sisBlockDiff.loadableRows.length} Matched Blocks (incl. ${sisBlockDiff.matchedConflictRows.length} Conflict Fix${sisBlockDiff.matchedConflictRows.length === 1 ? '' : 'es'}) into Block Calendar`
                      : `Load ${sisBlockDiff.loadableRows.length} Matched Block${sisBlockDiff.loadableRows.length === 1 ? '' : 's'} into Block Calendar`}
                </span>
              </button>
            </div>
          </div>

          {showSisPreview && (
            <div className="sis-block-preview-wrap">
              <table className="sis-block-preview-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>OR</th>
                    <th>SIS Name</th>
                    <th>Matched Surgeon</th>
                    <th>Time</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sisBlockDiff.rows.map((row) => (
                    <tr key={row.stagingId}>
                      <td>{row.raw?.date || '—'}</td>
                      <td>{row.resolvedRoom?.room_name || row.raw?.roomName || '—'}</td>
                      <td className="sis-name-cell">{row.raw?.ownerName || '—'}</td>
                      <td>
                        <select
                          className={`sis-surgeon-select${row.isMatched || row.isSkippedNonBlock ? '' : ' unmatched'}`}
                          value={row.overrideSurgeonName || row.resolvedSurgeonName || ''}
                          disabled={row.isSkippedNonBlock}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSurgeonOverrides((prev) => ({ ...prev, [row.stagingId]: val }));
                          }}
                          aria-label={`Match surgeon for ${row.raw?.ownerName || 'block'}`}
                        >
                          <option value="">{row.isSkippedNonBlock ? 'Skipped (non-operative)' : '-- Select Surgeon --'}</option>
                          {surgeonsList.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="sis-time-cell">
                        {row.raw?.startTime || '?'} – {row.raw?.endTime || '?'}
                      </td>
                      <td>
                        <span className={`sis-status-pill ${
                          row.status === 'NEW' ? 'pill-teal-outline'
                            : row.status === 'UPDATE' ? 'pill-amber'
                              : row.status === 'CONFLICT' ? 'pill-red'
                                : 'pill-slate'
                        }`}>
                          {row.status === 'SKIPPED_NON_BLOCK' ? 'SKIPPED (VACATION / NON-BLOCK)' : row.status}
                        </span>
                        {row.status === 'CONFLICT' && Array.isArray(row.conflictingBlocks) && row.conflictingBlocks.length > 0 && (
                          <div className="sis-conflict-subnote">
                            Replaces {row.conflictingBlocks.map((c) => `${c.provider_name} (${c.start_time}-${c.end_time})`).join(', ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Main Table */}
      <div className="or-schedule-table">
        {isLoading ? (
          <div style={{ padding: '3rem', display: 'flex', flexDirection: 'column', alignItems: 'center', color: '#94a3b8' }}>
            <Loader2 className="animate-spin" size={32} style={{ marginBottom: '1rem' }} />
            <span>Loading schedule from database...</span>
          </div>
        ) : layoutView === 'weekwise' ? (
          (() => {
            const palette = [
              { bg: '#e9d5ff', text: '#581c87' }, // purple
              { bg: '#bae6fd', text: '#0c4a6e' }, // sky
              { bg: '#bbf7d0', text: '#14532d' }, // green
              { bg: '#fed7aa', text: '#7c2d12' }, // peach
              { bg: '#fecaca', text: '#7f1d1d' }, // rose
              { bg: '#fde68a', text: '#78350f' }, // amber
              { bg: '#c7d2fe', text: '#312e81' }, // indigo
              { bg: '#99f6e4', text: '#134e4a' }  // teal
            ];
            const colorFor = (name) => {
              let h = 0;
              const s = String(name || '');
              for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
              return palette[Math.abs(h) % palette.length];
            };
            const weekCols = [
              { wd: 1, label: 'MONDAY' },
              { wd: 2, label: 'TUESDAY' },
              { wd: 3, label: 'WEDNESDAY' },
              { wd: 4, label: 'THURSDAY' },
              { wd: 5, label: 'FRIDAY' }
            ];
            const parseMinutes = (hhmm) => {
              const m = String(hhmm || '').match(/(\d{1,2}):(\d{2})/);
              return m ? Number(m[1]) * 60 + Number(m[2]) : null;
            };
            const getCellBlocks = (roomName, weekNum, wd, half) => (
              allActiveBlocks.filter((b) => {
                if (b.or !== roomName || !b.dateStr) return false;
                const d = new Date(`${b.dateStr}T00:00:00`);
                if (Number.isNaN(d.getTime()) || d.getDay() !== wd) return false;
                if (d.getFullYear() !== currentMonthDate.getFullYear() || d.getMonth() !== currentMonthDate.getMonth()) return false;
                const wk = Math.ceil(d.getDate() / 7);
                if (wk !== weekNum) return false;
                const parts = String(b.type || '').split('-');
                const startM = parseMinutes(parts[0]);
                const endM = parseMinutes(parts[1]);
                if (startM === null || endM === null) return true;
                return half === 'AM' ? startM < 12 * 60 : endM > 12 * 60;
              })
            );

            const populatedRooms = activeRooms.filter((roomName) => (
              [1, 2, 3, 4, 5].some((weekNum) => (
                weekCols.some((col) => (
                  ['AM', 'PM'].some((half) => getCellBlocks(roomName, weekNum, col.wd, half).length > 0)
                ))
              ))
            ));

            return (
              <div style={{ overflowX: 'auto', width: '100%' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem', minWidth: '1040px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                      <th style={{ padding: '7px 8px', textAlign: 'left', border: '1px solid #cbd5e1', width: '82px' }}>OR</th>
                      {weekCols.map((col) => (
                        <React.Fragment key={col.wd}>
                          <th style={{ padding: '7px 6px', textAlign: 'center', border: '1px solid #cbd5e1' }}>{col.label} AM</th>
                          <th style={{ padding: '7px 6px', textAlign: 'center', border: '1px solid #cbd5e1' }}>{col.label} PM</th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {populatedRooms.map((roomName) => (
                      <React.Fragment key={roomName}>
                        <tr style={{ background: '#e2e8f0' }}>
                          <td colSpan={11} style={{ padding: '4px 8px', fontWeight: 800, color: '#0f172a', border: '1px solid #cbd5e1' }}>
                            {roomName}
                          </td>
                        </tr>
                        {[1, 2, 3, 4, 5].map((weekNum) => (
                          <tr key={`${roomName}-w${weekNum}`}>
                            <td style={{ padding: '4px 8px', fontWeight: 700, color: '#475569', background: '#f8fafc', border: '1px solid #cbd5e1', whiteSpace: 'nowrap' }}>
                              WEEK {weekNum}
                            </td>
                            {weekCols.map((col) => (
                              ['AM', 'PM'].map((half) => {
                                const matches = getCellBlocks(roomName, weekNum, col.wd, half);
                                const primary = matches[0];
                                const rawName = primary ? (primary.isOpenTime ? 'OPEN' : String(primary.surgeon || '').replace(/^Dr\.\s*/i, '').trim()) : '';
                                const shortLabel = rawName ? rawName.split(/\s+/).slice(-1)[0].toUpperCase() : 'CLOSED';
                                const colStyle = primary && !primary.isOpenTime ? colorFor(rawName) : { bg: '#ffffff', text: '#94a3b8' };
                                return (
                                  <td
                                    key={`${col.wd}-${half}`}
                                    title={primary ? `${primary.surgeon} (${primary.type}) — ${primary.dateStr}` : 'Open / Closed — Click to add'}
                                    onClick={() => openModal(primary?.dateStr || sisAnchorDate, roomName)}
                                    style={{
                                      padding: '7px 8px',
                                      border: '1px solid #cbd5e1',
                                      background: colStyle.bg,
                                      color: colStyle.text,
                                      fontWeight: primary ? 800 : 500,
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    {shortLabel}
                                  </td>
                                );
                              })
                            ))}
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()
        ) : (
          <>
            <div
              className="table-header"
              style={{ gridTemplateColumns: `108px repeat(${activeRooms.length}, minmax(165px, 1fr))` }}
            >
              <div className="th-cell">Date</div>
              {activeRooms.map((roomName) => (
                <div key={roomName} className="th-cell">{roomName}</div>
              ))}
            </div>

            {/* Day Groups */}
            {calendarLayout.map((dayData, index) => (
              <div key={index} className="day-group">
                <div className="day-title">{dayData.dayGroup}</div>
                
                {/* Week Rows */}
                {dayData.weeks.map((weekData, wIndex) => {
                  const dateStr = weekData.dateStr;
                  const dateHoliday = getUsHolidayInfo(dateStr);
                  
                  return (
                    <div
                      key={wIndex}
                      className="week-row"
                      style={{ gridTemplateColumns: `108px repeat(${activeRooms.length}, minmax(165px, 1fr))` }}
                    >
                      {/* Date Cell */}
                      <div className="date-cell">
                        <span className="date-month">{weekData.month}</span>
                        <span className="date-day">{weekData.day}</span>
                        <span className="date-week">{weekData.week}</span>
                        {dateHoliday && (
                          <span
                            title={`US Federal Holiday: ${dateHoliday.label}`}
                            style={{
                              marginTop: '4px',
                              padding: '1px 6px',
                              borderRadius: '9999px',
                              background: 'var(--status-warning-bg, rgba(217, 119, 6, 0.1))',
                              border: '1px solid var(--status-warning-border, rgba(217, 119, 6, 0.3))',
                              color: 'var(--warning-color, #b45309)',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              lineHeight: 1.3,
                              textAlign: 'center',
                              maxWidth: '96px'
                            }}
                          >
                            {dateHoliday.shortName}
                          </span>
                        )}
                      </div>
                      
                      {/* Room Block Cells (Multi-Room) */}
                      {activeRooms.map((roomName) => {
                        const roomBlocks = allActiveBlocks.filter(
                          b => b.dateStr === dateStr && b.or === roomName
                        );
                        return (
                          <div
                            key={roomName}
                            className="blocks-cell"
                            onClick={() => openModal(weekData.dateStr, roomName)}
                          >
                            {roomBlocks.map(block => (
                              <div key={block.id} className={`block-card${block.isOpenTime ? ' is-open-time' : ''}`}>
                                <span className="surgeon-name">
                                  {block.isOpenTime ? 'Open Time' : block.surgeon}
                                  {block.isOpenTime && <span className="open-time-pill">Open Pool</span>}
                                </span>
                                <span className="block-time">{block.type}</span>
                              </div>
                            ))}
                            {roomBlocks.length === 0 && (
                              <div className="empty-block-state">Open / Unblocked · + Add block</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        )}
      </div>

      {/* MODAL */}
      {isModalOpen && (
        <div className="or-modal-overlay">
          <div className="or-modal-content">
            <div className="or-modal-header">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <h2>{selectedDate} - {selectedOR}</h2>
                {selectedDateHoliday && (
                  <span
                    role="status"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      width: 'fit-content',
                      padding: '2px 8px',
                      borderRadius: '9999px',
                      background: 'var(--status-warning-bg, rgba(217, 119, 6, 0.1))',
                      border: '1px solid var(--status-warning-border, rgba(217, 119, 6, 0.3))',
                      color: 'var(--warning-color, #b45309)',
                      fontSize: '0.78rem',
                      fontWeight: 600
                    }}
                  >
                    <AlertCircle size={12} />
                    US Federal Holiday: {selectedDateHoliday.label}
                  </span>
                )}
              </div>
              <button className="close-btn" onClick={closeModal}><X size={18} /></button>
            </div>

            {modalMode === 'list' ? (
              <div className="or-modal-body-list">
                {selectedDateBlocks.length > 0 ? (
                  <div className="modal-block-list">
                    {selectedDateBlocks.map(b => (
                      <div key={b.id} className={`modal-block-item${b.isOpenTime ? ' is-open-time' : ''}`}>
                        <div className="modal-block-info">
                          <span className="modal-surgeon-name">
                            {b.isOpenTime ? OWNER_TYPES.OPEN_TIME.label : b.surgeon}
                          </span>
                          <span className="modal-block-type">
                            {b.type} {b.isTemplate ? `· ${b.ruleLabel || 'Template'}` : b.isOpenTime ? '· Available to all surgeons' : '· Date Override'}
                          </span>
                        </div>
                        <div className="modal-block-actions">
                          {!b.isTemplate && (
                            <>
                              <button className="icon-btn" onClick={(e) => { e.stopPropagation(); handleEditOpen(b); }} title="Edit Block">
                                <Edit2 size={16} />
                              </button>
                              <button className="icon-btn" onClick={(e) => { e.stopPropagation(); handleDelete(b.id); }} title="Delete Block">
                                <Trash2 size={16} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="no-blocks-msg">No blocks scheduled for this date.</div>
                )}
                
                <button
                  className="add-block-dashed-btn"
                  onClick={() => {
                    setNewBlockOwnerType('INDIVIDUAL_SURGEON');
                    setModalMode('add');
                  }}
                >
                  + Add Surgeon Block / Open Time
                </button>
              </div>
            ) : (
              <div className="or-modal-body-form">
                {isSuperAdmin && (
                  <div className="form-group" style={{ 
                    padding: '12px 14px', 
                    background: 'rgba(59, 130, 246, 0.06)', 
                    borderRadius: '8px', 
                    border: '1px solid rgba(59, 130, 246, 0.2)',
                    marginBottom: '12px' 
                  }}>
                    <label style={{ 
                      fontSize: '0.8125rem', 
                      fontWeight: '700', 
                      color: 'var(--color-blue, #3b82f6)', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '6px',
                      marginBottom: '6px'
                    }}>
                      <Building2 size={14} /> Assign Facility (Super Admin)
                    </label>
                    <select
                      value={newFacilityId}
                      onChange={(e) => setNewFacilityId(e.target.value)}
                      className="form-control"
                      style={{ background: 'var(--bg-card, #1e293b)', color: 'var(--text-primary, #fff)', fontWeight: '600' }}
                    >
                      <option value="">Select Facility...</option>
                      {facilitiesList.map(f => (
                        <option key={f.id} value={f.id}>{f.name} ({f.location || f.code})</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="form-group">
                  <label>Allocation Type</label>
                  <div className="block-type-toggle">
                    <button
                      type="button"
                      className={`block-type-btn${newBlockOwnerType === 'INDIVIDUAL_SURGEON' ? ' active' : ''}`}
                      onClick={() => setNewBlockOwnerType('INDIVIDUAL_SURGEON')}
                    >
                      Surgeon Block
                    </button>
                    <button
                      type="button"
                      className={`block-type-btn open-time${newBlockOwnerType === 'OPEN_TIME' ? ' active' : ''}`}
                      onClick={() => {
                        setNewBlockOwnerType('OPEN_TIME');
                        setNewSurgeon('');
                      }}
                    >
                      Open Time (Any Surgeon)
                    </button>
                  </div>
                </div>

                {newBlockOwnerType === 'OPEN_TIME' ? (
                  <div className="open-time-helper-note">
                    {OWNER_TYPES.OPEN_TIME.description} No surgeon selection required — any credentialed surgeon can book here without an out-of-block warning.
                  </div>
                ) : (
                  <div className="form-group">
                    <label>Surgeon / Provider</label>
                    <select value={newSurgeon} onChange={(e) => setNewSurgeon(e.target.value)} className="form-control">
                      <option value="">Select Surgeon</option>
                      {surgeonsList.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                )}
                
                <div className="form-row">
                  <div className="form-group">
                    <label>Start Time</label>
                    <div className="time-input-wrapper">
                      <input type="time" value={newStart} onChange={(e) => setNewStart(e.target.value)} className="form-control" />
                    </div>
                  </div>
                  <div className="form-group">
                    <label>End Time</label>
                    <div className="time-input-wrapper">
                      <input type="time" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className="form-control" />
                    </div>
                  </div>
                </div>

                <div className="modal-footer-actions">
                  <button className="btn-back" onClick={() => { setModalMode('list'); setEditingBlockId(null); setNewBlockOwnerType('INDIVIDUAL_SURGEON'); setNewSurgeon(''); setNewStart(''); setNewEnd(''); }}>Back</button>
                  <button
                    className="btn-primary"
                    disabled={newBlockOwnerType !== 'OPEN_TIME' && !newSurgeon}
                    onClick={handleAddSubmit}
                  >
                    {editingBlockId ? 'Save Changes' : (newBlockOwnerType === 'OPEN_TIME' ? 'Add Open Time' : 'Add Block')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ORBlockSchedule;

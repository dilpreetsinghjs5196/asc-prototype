import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  CalendarDays,
  Clock,
  Plus,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Search,
  Edit2,
  Trash2,
  RefreshCw,
  Info,
  Calendar,
  Grid,
  List,
  UserCheck,
  Sliders,
  Sparkles,
  ArrowLeft
} from 'lucide-react';
import {
  OWNER_TYPES,
  RECURRENCE_TYPES,
  DAYS_OF_WEEK,
  CLINICAL_SPECIALTIES,
  DEFAULT_AUTO_RELEASE_LEAD_DAYS,
  DEFAULT_TARGET_UTILIZATION_PCT,
  calculateShiftMinutes,
  formatMinutesToHours,
  detectBlockCollisions,
  validateBlockStaffingContainment,
  calculateFacilityBlockKpis,
  filterBlockDefinitions
} from '../services/blockScheduleModelService';
import { db } from '../lib/supabase';
import './BlockScheduleModelView.css';

const DAY_NAME_TO_INDEX = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6
};

const WEEK_TO_RECURRENCE = {
  First: 'MONTHLY_1ST',
  Second: 'MONTHLY_2ND',
  Third: 'MONTHLY_3RD',
  Fourth: 'MONTHLY_4TH',
  Every: 'WEEKLY'
};

const normalizeRoom = (r) => ({
  id: r.id,
  room_number: r.room_number != null ? String(r.room_number) : (r.name || r.room_name || 'OR'),
  room_name: r.room_name || r.name || `OR ${r.room_number || ''}`.trim(),
  suite_designation: r.suite_designation || r.room_type || 'Surgical Suite',
  operating_status: r.operating_status || 'OPERATIONAL'
});

const matchRoomByNameOrNumber = (rooms, rawRoom) => {
  if (!rawRoom || !rooms.length) return rooms[0] || null;
  const target = String(rawRoom).trim().toLowerCase();
  const digits = target.replace(/\D/g, '');
  return (
    rooms.find((r) => {
      const rn = String(r.room_name || '').trim().toLowerCase();
      const rnum = String(r.room_number || '').trim().toLowerCase();
      const rnumDigits = rnum.replace(/\D/g, '');
      return (
        rn === target ||
        rnum === target ||
        `or ${rnum}` === target ||
        `or-${rnum}` === target ||
        (digits && rnumDigits && digits === rnumDigits)
      );
    }) || rooms[0]
  );
};

const mapSpecialtyCode = (rawSpec) => {
  if (!rawSpec) return 'GENERAL';
  const upper = String(rawSpec).toUpperCase();
  const matched = CLINICAL_SPECIALTIES.find(
    (s) => upper.includes(s.code) || upper.includes(s.label.toUpperCase())
  );
  if (matched) return matched.code;
  if (upper.includes('COSMETIC') || upper.includes('PLASTIC')) return 'PLASTICS';
  if (upper.includes('ORTHO')) return 'ORTHOPEDICS';
  if (upper.includes('SPINE')) return 'SPINE';
  if (upper.includes('EYE') || upper.includes('OPHTH')) return 'OPHTHALMOLOGY';
  if (upper.includes('GI') || upper.includes('ENDO')) return 'GASTROENTEROLOGY';
  if (upper.includes('PAIN')) return 'PAIN_MGMT';
  if (upper.includes('ENT')) return 'ENT';
  if (upper.includes('URO')) return 'UROLOGY';
  if (upper.includes('POD')) return 'PODIATRY';
  if (upper.includes('GYN')) return 'GYNECOLOGY';
  return 'GENERAL';
};

export default function BlockScheduleModelView({ activeFacility }) {
  const [operatingRooms, setOperatingRooms] = useState([]);
  const [staffingWindows, setStaffingWindows] = useState([]);
  const [surgeonsList, setSurgeonsList] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showOverview, setShowOverview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'
  const [toastMessage, setToastMessage] = useState(null);

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [ownerTypeFilter, setOwnerTypeFilter] = useState('ALL');
  const [specialtyFilter, setSpecialtyFilter] = useState('ALL');
  const [dayFilter, setDayFilter] = useState('ALL');
  const [recurrenceFilter] = useState('ALL');

  // Modal States
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingBlock, setEditingBlock] = useState(null);
  const [modalFormData, setModalFormData] = useState({
    block_name: '',
    operating_room_id: '',
    owner_type: 'INDIVIDUAL_SURGEON',
    owner_name: '',
    surgeon_id: '',
    specialty_code: 'ORTHOPEDICS',
    day_of_week: 1,
    recurrence_type: 'WEEKLY',
    start_time: '07:00',
    end_time: '15:00',
    auto_release_lead_days: DEFAULT_AUTO_RELEASE_LEAD_DAYS,
    target_utilization_pct: DEFAULT_TARGET_UTILIZATION_PCT,
    notes: ''
  });

  const showToast = (text) => {
    setToastMessage(text);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const facId = activeFacility?.id || db.getActiveFacility()?.id;
      const [roomsRes, windowsRes, defsRes, surgeonsRes, schedRes] = await Promise.all([
        db.getOperatingRooms(facId),
        db.getRoomStaffingWindows(facId),
        db.getORBlockDefinitions(facId),
        db.getSurgeons(facId),
        db.getORBlockSchedule(facId)
      ]);

      const normRooms = (roomsRes || []).map(normalizeRoom);
      setOperatingRooms(normRooms);
      setStaffingWindows(windowsRes || []);
      setSurgeonsList(surgeonsRes || []);

      const roomMap = new Map(normRooms.map((r) => [r.id, r]));

      // 1. Saved Master Block Definitions from `or_block_definitions`
      const dbBlocks = (defsRes || []).map((b) => {
        const room = roomMap.get(b.operating_room_id);
        return {
          ...b,
          source: 'or_block_definitions',
          room_number: room?.room_number || '1',
          room_name: room?.room_name || 'OR 1',
          start_time: String(b.start_time || '07:00').slice(0, 5),
          end_time: String(b.end_time || '15:00').slice(0, 5),
          target_utilization_pct: Number(b.target_utilization_pct || DEFAULT_TARGET_UTILIZATION_PCT)
        };
      });

      // 2. Recurring Block Templates from `surgeons.block_templates` (synced with OR Block Schedule)
      const templateBlocks = [];
      const seenKeys = new Set(
        dbBlocks.map(
          (b) => `${b.operating_room_id}_${b.day_of_week}_${String(b.owner_name || '').toLowerCase()}_${b.start_time}`
        )
      );

      (surgeonsRes || []).forEach((surgeon) => {
        if (!Array.isArray(surgeon.block_templates)) return;
        const surgeonName = `Dr. ${surgeon.firstname || ''} ${surgeon.lastname || ''}`.replace(/\s+/g, ' ').trim();
        const specCode = mapSpecialtyCode(surgeon.specialty);

        surgeon.block_templates.forEach((tpl, idx) => {
          let dayIdx = DAY_NAME_TO_INDEX[tpl.day];
          if (dayIdx === undefined && tpl.week === 'Specific Date' && tpl.day) {
            const parsed = new Date(`${tpl.day}T00:00:00`);
            if (!Number.isNaN(parsed.getTime())) dayIdx = parsed.getDay();
          }
          if (dayIdx === undefined) return;

          const matchedRoom = matchRoomByNameOrNumber(normRooms, tpl.room);
          if (!matchedRoom) return;

          const start = tpl.startTime ? String(tpl.startTime).slice(0, 5) : '07:00';
          const end = tpl.endTime ? String(tpl.endTime).slice(0, 5) : '16:00';
          const duration = calculateShiftMinutes(start, end) || 480;
          const recurrence = tpl.week === 'Specific Date'
            ? 'ONE_TIME'
            : (WEEK_TO_RECURRENCE[tpl.week] || 'WEEKLY');

          const dedupeKey = `${matchedRoom.id}_${dayIdx}_${surgeonName.toLowerCase()}_${start}`;
          if (seenKeys.has(dedupeKey)) return;
          seenKeys.add(dedupeKey);

          templateBlocks.push({
            id: `surgeon-tpl-${surgeon.id}-${idx}`,
            source: 'surgeon_template',
            facility_id: facId,
            operating_room_id: matchedRoom.id,
            room_number: matchedRoom.room_number,
            room_name: matchedRoom.room_name,
            block_name: `${surgeonName} — ${surgeon.specialty || 'Surgical Block'}`,
            owner_type: 'INDIVIDUAL_SURGEON',
            surgeon_id: surgeon.id,
            owner_name: surgeonName,
            specialty_code: specCode,
            day_of_week: dayIdx,
            recurrence_type: recurrence,
            start_time: start,
            end_time: end,
            allocated_minutes: duration,
            auto_release_lead_days: DEFAULT_AUTO_RELEASE_LEAD_DAYS,
            auto_release_lead_hours: DEFAULT_AUTO_RELEASE_LEAD_DAYS * 24,
            target_utilization_pct: DEFAULT_TARGET_UTILIZATION_PCT,
            is_active: true,
            notes: `Synced from Surgeon Block Template (${tpl.week || 'Recurring'})`
          });
        });
      });

      // 3. Date-specific entries from `or_block_schedule` not already represented
      const scheduleBlocks = [];
      (schedRes || []).forEach((s) => {
        if (!s.date) return;
        const parsed = new Date(`${s.date}T00:00:00`);
        if (Number.isNaN(parsed.getTime())) return;
        const dayIdx = parsed.getDay();
        const matchedRoom = matchRoomByNameOrNumber(normRooms, s.room_name);
        if (!matchedRoom) return;

        const start = s.start_time ? String(s.start_time).slice(0, 5) : '07:00';
        const end = s.end_time ? String(s.end_time).slice(0, 5) : '16:00';
        const owner = s.provider_name || 'Assigned Surgeon';
        const dedupeKey = `${matchedRoom.id}_${dayIdx}_${owner.toLowerCase()}_${start}`;
        if (seenKeys.has(dedupeKey)) return;
        seenKeys.add(dedupeKey);

        scheduleBlocks.push({
          id: `or-sched-${s.id}`,
          source: 'or_block_schedule',
          db_schedule_id: s.id,
          facility_id: facId,
          operating_room_id: matchedRoom.id,
          room_number: matchedRoom.room_number,
          room_name: matchedRoom.room_name,
          block_name: `${owner} (${s.date})`,
          owner_type: 'INDIVIDUAL_SURGEON',
          surgeon_id: null,
          owner_name: owner,
          specialty_code: 'GENERAL',
          day_of_week: dayIdx,
          recurrence_type: 'ONE_TIME',
          start_time: start,
          end_time: end,
          allocated_minutes: calculateShiftMinutes(start, end) || 480,
          auto_release_lead_days: DEFAULT_AUTO_RELEASE_LEAD_DAYS,
          auto_release_lead_hours: DEFAULT_AUTO_RELEASE_LEAD_DAYS * 24,
          target_utilization_pct: DEFAULT_TARGET_UTILIZATION_PCT,
          is_active: true,
          notes: `Synced from OR Block Schedule (${s.date})`
        });
      });

      setBlocks([...dbBlocks, ...templateBlocks, ...scheduleBlocks]);
    } catch (err) {
      console.error('Failed to load Block Schedule Master data:', err);
    } finally {
      setIsLoading(false);
    }
  }, [activeFacility?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // KPI Metrics Calculation
  const kpis = useMemo(() => {
    return calculateFacilityBlockKpis(blocks, staffingWindows);
  }, [blocks, staffingWindows]);

  // Filtered Blocks
  const filteredBlocks = useMemo(() => {
    return filterBlockDefinitions(blocks, {
      search: searchQuery,
      operatingRoomId: roomFilter,
      ownerType: ownerTypeFilter,
      specialtyCode: specialtyFilter,
      dayOfWeek: dayFilter,
      recurrenceType: recurrenceFilter,
      activeOnly: false
    });
  }, [blocks, searchQuery, roomFilter, ownerTypeFilter, specialtyFilter, dayFilter, recurrenceFilter]);

  // Handle Form Change with Real-Time Collision and Staffing Verification
  const candidateValidation = useMemo(() => {
    if (!showEditModal) return null;
    const candidate = {
      id: editingBlock?.id,
      operating_room_id: modalFormData.operating_room_id,
      day_of_week: Number(modalFormData.day_of_week),
      recurrence_type: modalFormData.recurrence_type,
      start_time: modalFormData.start_time,
      end_time: modalFormData.end_time,
      allocated_minutes: calculateShiftMinutes(modalFormData.start_time, modalFormData.end_time),
      is_active: true
    };

    const collision = detectBlockCollisions(candidate, blocks);
    const staffing = validateBlockStaffingContainment(candidate, staffingWindows);

    return { collision, staffing };
  }, [showEditModal, editingBlock, modalFormData, blocks, staffingWindows]);

  const handleOpenCreateModal = () => {
    setEditingBlock(null);
    setModalFormData({
      block_name: '',
      operating_room_id: operatingRooms[0]?.id || '',
      owner_type: 'INDIVIDUAL_SURGEON',
      owner_name: '',
      surgeon_id: '',
      specialty_code: 'ORTHOPEDICS',
      day_of_week: 1,
      recurrence_type: 'WEEKLY',
      start_time: '07:00',
      end_time: '15:00',
      auto_release_lead_days: DEFAULT_AUTO_RELEASE_LEAD_DAYS,
      target_utilization_pct: DEFAULT_TARGET_UTILIZATION_PCT,
      notes: ''
    });
    setShowEditModal(true);
  };

  const handleOpenEditModal = (blk) => {
    setEditingBlock(blk);
    setModalFormData({
      block_name: blk.block_name,
      operating_room_id: blk.operating_room_id,
      owner_type: blk.owner_type,
      owner_name: blk.owner_name,
      surgeon_id: blk.surgeon_id || '',
      specialty_code: blk.specialty_code,
      day_of_week: blk.day_of_week,
      recurrence_type: blk.recurrence_type,
      start_time: String(blk.start_time || '07:00').slice(0, 5),
      end_time: String(blk.end_time || '15:00').slice(0, 5),
      auto_release_lead_days: blk.auto_release_lead_days,
      target_utilization_pct: blk.target_utilization_pct,
      notes: blk.notes || ''
    });
    setShowEditModal(true);
  };

  const handleSaveModal = async (e) => {
    e.preventDefault();
    const duration = calculateShiftMinutes(modalFormData.start_time, modalFormData.end_time);
    if (duration <= 0) {
      alert('Error: End time must be after start time.');
      return;
    }

    if (candidateValidation?.collision?.hasCollision) {
      alert(`Cannot save block: ${candidateValidation.collision.reason}`);
      return;
    }

    const facId = activeFacility?.id || db.getActiveFacility()?.id;
    const selectedRoom = operatingRooms.find((r) => r.id === modalFormData.operating_room_id);
    const matchedSurgeon = surgeonsList.find(
      (s) => `Dr. ${s.firstname} ${s.lastname}`.trim().toLowerCase() === modalFormData.owner_name.trim().toLowerCase()
    );

    setIsSaving(true);
    try {
      const payload = {
        facility_id: facId,
        operating_room_id: modalFormData.operating_room_id,
        block_name: modalFormData.block_name.trim(),
        owner_type: modalFormData.owner_type,
        surgeon_id: modalFormData.surgeon_id ? Number(modalFormData.surgeon_id) : (matchedSurgeon?.id || null),
        owner_name: modalFormData.owner_name.trim(),
        specialty_code: modalFormData.specialty_code,
        day_of_week: Number(modalFormData.day_of_week),
        recurrence_type: modalFormData.recurrence_type,
        start_time: `${modalFormData.start_time.slice(0, 5)}:00`,
        end_time: `${modalFormData.end_time.slice(0, 5)}:00`,
        allocated_minutes: duration,
        auto_release_lead_days: Number(modalFormData.auto_release_lead_days) || 0,
        auto_release_lead_hours: (Number(modalFormData.auto_release_lead_days) || 0) * 24,
        target_utilization_pct: Number(modalFormData.target_utilization_pct) || DEFAULT_TARGET_UTILIZATION_PCT,
        is_active: true,
        notes: modalFormData.notes || ''
      };

      if (editingBlock && editingBlock.source === 'or_block_definitions') {
        const saved = await db.updateORBlockDefinition(editingBlock.id, payload);
        if (saved) {
          setBlocks((prev) =>
            prev.map((b) =>
              b.id === editingBlock.id
                ? {
                    ...saved,
                    source: 'or_block_definitions',
                    room_number: selectedRoom?.room_number || b.room_number,
                    room_name: selectedRoom?.room_name || b.room_name,
                    start_time: String(saved.start_time).slice(0, 5),
                    end_time: String(saved.end_time).slice(0, 5)
                  }
                : b
            )
          );
        }
        showToast('Block allocation updated in database.');
      } else {
        const saved = await db.addORBlockDefinition(payload);
        if (saved) {
          const newEntry = {
            ...saved,
            source: 'or_block_definitions',
            room_number: selectedRoom?.room_number || '1',
            room_name: selectedRoom?.room_name || 'OR 1',
            start_time: String(saved.start_time).slice(0, 5),
            end_time: String(saved.end_time).slice(0, 5)
          };
          setBlocks((prev) =>
            editingBlock
              ? prev.map((b) => (b.id === editingBlock.id ? newEntry : b))
              : [...prev, newEntry]
          );
        }
        showToast('New block allocation saved to database.');
      }

      setShowEditModal(false);
    } catch (err) {
      console.error('Failed to save block definition:', err);
      alert(`Failed to save block allocation: ${err.message || 'Database error'}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteBlock = async (blk) => {
    if (!window.confirm('Are you sure you want to release and delete this block allocation?')) return;
    try {
      if (blk.source === 'or_block_definitions') {
        await db.deleteORBlockDefinition(blk.id);
      } else if (blk.source === 'or_block_schedule' && blk.db_schedule_id) {
        await db.deleteORBlockSchedule(blk.db_schedule_id);
      }
      setBlocks((prev) => prev.filter((b) => b.id !== blk.id));
      showToast('Block allocation deleted.');
    } catch (err) {
      console.error('Failed to delete block allocation:', err);
      alert(`Failed to delete block allocation: ${err.message || 'Database error'}`);
    }
  };

  // Schedule Days Mon-Sat for Matrix View
  const operatingDays = DAYS_OF_WEEK.filter((d) => d.day >= 1 && d.day <= 6);

  if (showOverview) {
    return (
      <div className="or-block-container">
        <div className="or-block-header">
          <div className="header-titles">
            <div className="badge-ribbon">
              <span className="clinical-badge badge-teal">MODULE 10: OR SCHEDULING</span>
              <span className="clinical-badge badge-blue">OVERVIEW & AI ANALYSIS</span>
            </div>
            <h1>Operating Room Block Schedule Master — Overview & AI Analysis</h1>
            <p className="subtitle">
              Operational guide and live AI synthesis of block allocations, staffed-hour coverage, and owner distribution.
            </p>
          </div>
          <div className="header-actions">
            <button type="button" className="btn-secondary" onClick={() => setShowOverview(false)}>
              <ArrowLeft size={14} />
              <span>Back to Block Schedule Master</span>
            </button>
            <button type="button" className="btn-secondary" onClick={() => window.print()}>
              <span>Print</span>
            </button>
          </div>
        </div>

        <div className="metrics-ribbon" style={{ marginBottom: '20px' }}>
          <div className="metric-card card-accent-blue">
            <div className="metric-header">
              <span className="metric-title">Active Block Allocations</span>
              <CalendarDays size={18} className="text-blue" />
            </div>
            <div className="metric-value">{kpis.totalActiveBlocks}</div>
            <div className="metric-footer">Across {kpis.blockedRoomsCount} surgical suites</div>
          </div>
          <div className="metric-card card-accent-teal">
            <div className="metric-header">
              <span className="metric-title">Total Blocked Hours</span>
              <Clock size={18} className="text-teal" />
            </div>
            <div className="metric-value">{kpis.totalBlockedHours} hrs</div>
            <div className="metric-footer">{kpis.totalBlockedMinutes.toLocaleString()} allocated minutes/wk</div>
          </div>
          <div className="metric-card card-accent-emerald">
            <div className="metric-header">
              <span className="metric-title">Block vs Staffed Ratio</span>
              <ShieldCheck size={18} className="text-emerald" />
            </div>
            <div className="metric-value">{kpis.blockAllocationRatioPct}%</div>
            <div className="metric-footer">Of {kpis.totalStaffedHours} total staffed room hrs</div>
          </div>
          <div className="metric-card card-accent-amber">
            <div className="metric-header">
              <span className="metric-title">Unique Block Owners</span>
              <UserCheck size={18} className="text-amber" />
            </div>
            <div className="metric-value">{kpis.uniqueOwnersCount}</div>
            <div className="metric-footer">Surgeons, groups, and service lines</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '12px', padding: '20px', marginBottom: '20px' }}>
          <h4 style={{ margin: '0 0 10px', fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
            How Operating Room Block Schedule Master Works
          </h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <li><strong>Authoritative Block Registry:</strong> Manages recurring surgical block allocations across surgeons, groups, and service lines.</li>
            <li><strong>Collision & Staffing Validation:</strong> Detects overlapping room/time blocks and checks containment against Room Staffing Windows.</li>
            <li><strong>Auto-Release Lead Times:</strong> Configures release-day thresholds so unused block time flows into the open pool on schedule.</li>
          </ul>
        </div>

        <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderLeft: '4px solid #6366f1', borderRadius: '12px', padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={18} color="#6366f1" />
            <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
              AI Block Allocation & Capacity Analysis
            </h4>
          </div>
          <p style={{ margin: '0 0 10px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            Currently <strong>{kpis.totalActiveBlocks}</strong> active block allocation(s) are assigned across <strong>{kpis.blockedRoomsCount}</strong> surgical suite(s) and <strong>{kpis.uniqueOwnersCount}</strong> unique owner(s), totaling <strong>{kpis.totalBlockedHours} hrs</strong> ({kpis.blockAllocationRatioPct}% of staffed room hours).
          </p>
          <p style={{ margin: 0, color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <strong>Recommendation:</strong> {kpis.totalStaffedHours === 0
              ? 'Define Room Staffing Windows for your operating suites so the Block vs Staffed Ratio denominator reflects true facility capacity.'
              : 'Monitor high-allocation owners and enforce auto-release lead times to prevent unutilized block hours.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="or-block-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="or-block-toast">
          <CheckCircle2 size={16} className="text-emerald" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="or-block-header">
        <div className="header-titles">
          <div className="badge-ribbon">
            <span className="clinical-badge badge-teal">MODULE 10: OR SCHEDULING</span>
            <span className="clinical-badge badge-blue">PHASE A2 SPECIFICATION</span>
            <span className="clinical-badge badge-emerald">LIVE DB BLOCK ENGINE</span>
          </div>
          <h1>Operating Room Block Schedule Master</h1>
          <p className="subtitle">
            Authoritative surgical block allocations synced with live Operating Rooms, Surgeon Block Templates, and OR Block Schedule.
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn-secondary" onClick={() => setShowOverview(true)}>
            <Sparkles size={14} />
            <span>Overview & AI Analysis</span>
          </button>
          <button type="button" className="btn-secondary" onClick={loadData} disabled={isLoading}>
            <RefreshCw size={14} />
            <span>{isLoading ? 'Syncing...' : 'Refresh DB'}</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleOpenCreateModal}
            disabled={operatingRooms.length === 0}
          >
            <Plus size={16} />
            <span>New Block Allocation</span>
          </button>
        </div>
      </div>

      {/* 5-Card Metrics Ribbon */}
      <div className="metrics-ribbon">
        <div className="metric-card card-accent-blue" style={{ cursor: 'help' }} title="Active Block Allocations: Total number of active recurring surgical block allocations across all operating rooms.">
          <div className="metric-header">
            <span className="metric-title">Active Block Allocations</span>
            <CalendarDays size={18} className="text-blue" />
          </div>
          <div className="metric-value">{kpis.totalActiveBlocks}</div>
          <div className="metric-footer">
            Across {kpis.blockedRoomsCount} surgical suites
          </div>
        </div>

        <div className="metric-card card-accent-teal" style={{ cursor: 'help' }} title="Total Blocked Hours: Cumulative operating room hours reserved under active block allocations.">
          <div className="metric-header">
            <span className="metric-title">Total Blocked Hours</span>
            <Clock size={18} className="text-teal" />
          </div>
          <div className="metric-value">{kpis.totalBlockedHours} hrs</div>
          <div className="metric-footer">
            {kpis.totalBlockedMinutes.toLocaleString()} allocated minutes/wk
          </div>
        </div>

        <div className="metric-card card-accent-emerald" style={{ cursor: 'help' }} title="Block vs Staffed Ratio: Percentage of total staffed OR hours currently allocated to surgeon/group blocks.">
          <div className="metric-header">
            <span className="metric-title">Block vs Staffed Ratio</span>
            <ShieldCheck size={18} className="text-emerald" />
          </div>
          <div className="metric-value">{kpis.blockAllocationRatioPct}%</div>
          <div className="metric-footer">
            Of {kpis.totalStaffedHours} total staffed room hrs
          </div>
        </div>

        <div className="metric-card card-accent-amber" style={{ cursor: 'help' }} title="Unique Block Owners: Number of distinct surgeons, medical groups, or service lines holding OR block time.">
          <div className="metric-header">
            <span className="metric-title">Unique Block Owners</span>
            <UserCheck size={18} className="text-amber" />
          </div>
          <div className="metric-value">{kpis.uniqueOwnersCount}</div>
          <div className="metric-footer">
            Surgeons, groups, and service lines
          </div>
        </div>

        <div className="metric-card card-accent-slate" style={{ cursor: 'help' }} title="Avg Release Lead Time: Average number of days before surgery that unused block time is automatically released to the open pool.">
          <div className="metric-header">
            <span className="metric-title">Avg Release Lead Time</span>
            <Sliders size={18} className="text-slate" />
          </div>
          <div className="metric-value">{kpis.avgReleaseLeadDays} days</div>
          <div className="metric-footer">
            Avg target util: {kpis.avgTargetUtilizationPct}%
          </div>
        </div>
      </div>

      {/* Controls & Filter Bar */}
      <div className="block-filter-bar">
        <div className="search-box">
          <Search size={16} className="text-slate" />
          <input
            type="text"
            placeholder="Search blocks by name, surgeon, practice, or specialty..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="filters-group">
          <select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
            <option value="ALL">All Operating Rooms</option>
            {operatingRooms.map((r) => (
              <option key={r.id} value={r.id}>{r.room_name || r.room_number}</option>
            ))}
          </select>

          <select value={ownerTypeFilter} onChange={(e) => setOwnerTypeFilter(e.target.value)}>
            <option value="ALL">All Ownership Types</option>
            {Object.values(OWNER_TYPES).map((t) => (
              <option key={t.code} value={t.code}>{t.label}</option>
            ))}
          </select>

          <select value={specialtyFilter} onChange={(e) => setSpecialtyFilter(e.target.value)}>
            <option value="ALL">All Specialties</option>
            {CLINICAL_SPECIALTIES.map((s) => (
              <option key={s.code} value={s.code}>{s.label}</option>
            ))}
          </select>

          <select value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}>
            <option value="ALL">All Days of Week</option>
            {DAYS_OF_WEEK.map((d) => (
              <option key={d.day} value={d.day}>{d.label}</option>
            ))}
          </select>

          <div className="view-mode-toggle">
            <button
              type="button"
              className={`toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title="Weekly Matrix Grid View"
            >
              <Grid size={15} />
              <span>Grid Matrix</span>
            </button>
            <button
              type="button"
              className={`toggle-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Block Inventory Table View"
            >
              <List size={15} />
              <span>Table</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area: Grid View or Table View */}
      {viewMode === 'grid' ? (
        <div className="matrix-card">
          <div className="matrix-header-info">
            <Calendar size={18} className="text-teal" />
            <h3>Weekly Operating Room Block Allocation Matrix</h3>
            <span className="matrix-hint">Showing scheduled blocks across active operating rooms (Monday - Saturday).</span>
          </div>

          <div className="matrix-table-wrapper">
            {isLoading ? (
              <div style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>
                Loading live operating rooms and block allocations from database...
              </div>
            ) : operatingRooms.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>
                No active operating rooms found for this facility.
              </div>
            ) : (
              <table className="or-block-matrix-table">
                <thead>
                  <tr>
                    <th className="room-column-th">Operating Suite</th>
                    {operatingDays.map((d) => (
                      <th key={d.day} className="day-column-th">
                        <div className="day-th-title">{d.short}</div>
                        <div className="day-th-subtitle">{d.label}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {operatingRooms.map((room) => {
                    return (
                      <tr key={room.id}>
                        <td className="room-cell">
                          <div className="room-cell-box">
                            <span className="room-badge">
                              {room.room_number ? (room.room_number.toUpperCase().startsWith('OR') ? room.room_number : `OR ${room.room_number}`) : 'OR'}
                            </span>
                            <span className="room-name-label">{room.room_name}</span>
                            <span className="room-type-label">{room.suite_designation}</span>
                          </div>
                        </td>
                        {operatingDays.map((d) => {
                          const cellBlocks = filteredBlocks.filter(
                            (b) =>
                              (b.operating_room_id === room.id ||
                                b.room_number === room.room_number ||
                                b.room_number === room.room_number?.replace('OR-', '')) &&
                              b.day_of_week === d.day
                          );

                          return (
                            <td key={d.day} className="matrix-day-cell">
                              {cellBlocks.length === 0 ? (
                                <div className="cell-empty-slot">Open Scheduling</div>
                              ) : (
                                <div className="cell-blocks-stack">
                                  {cellBlocks.map((blk) => {
                                    const ownerMeta = OWNER_TYPES[blk.owner_type] || OWNER_TYPES.INDIVIDUAL_SURGEON;
                                    return (
                                      <div key={blk.id} className="block-card">
                                        <div className="block-card-header">
                                          <span className={`block-owner-pill ${ownerMeta.badgeClass}`}>
                                            {ownerMeta.label.split(' ')[0]}
                                          </span>
                                          <div className="block-card-actions">
                                            <button
                                              type="button"
                                              className="btn-card-action"
                                              onClick={() => handleOpenEditModal(blk)}
                                              title="Edit Block"
                                            >
                                              <Edit2 size={12} />
                                            </button>
                                            <button
                                              type="button"
                                              className="btn-card-action text-crimson"
                                              onClick={() => handleDeleteBlock(blk)}
                                              title="Delete Block"
                                            >
                                              <Trash2 size={12} />
                                            </button>
                                          </div>
                                        </div>
                                        <div className="block-card-title">{blk.block_name}</div>
                                        <div className="block-card-owner">{blk.owner_name}</div>
                                        <div className="block-card-time">
                                          <Clock size={12} className="inline-icon" />
                                          <span>{blk.start_time.slice(0, 5)} - {blk.end_time.slice(0, 5)}</span>
                                          <span className="block-hours-tag">({(blk.allocated_minutes / 60).toFixed(1)}h)</span>
                                        </div>
                                        <div className="block-card-footer">
                                          <span className="block-target-pill">{blk.target_utilization_pct}% Target</span>
                                          <span className="block-release-pill">{blk.auto_release_lead_days}d Lead</span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="table-card">
          <div className="table-header-info">
            <List size={18} className="text-teal" />
            <h3>Master Block Allocation Inventory</h3>
            <span className="table-hint">Detailed inventory of all defined recurring blocks with configuration parameters.</span>
          </div>

          <div className="table-responsive">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Operating Room</th>
                  <th>Block Name & Description</th>
                  <th>Owner & Hierarchy</th>
                  <th>Clinical Specialty</th>
                  <th>Day & Recurrence</th>
                  <th>Time Window</th>
                  <th>Allocated Hours</th>
                  <th>Release Lead</th>
                  <th>Target Util</th>
                  <th>Status</th>
                  <th className="actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBlocks.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="empty-table-cell">
                      No block allocations match the selected filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredBlocks.map((blk) => {
                    const ownerMeta = OWNER_TYPES[blk.owner_type] || OWNER_TYPES.INDIVIDUAL_SURGEON;
                    const dayMeta = DAYS_OF_WEEK.find((d) => d.day === blk.day_of_week);
                    const recMeta = RECURRENCE_TYPES[blk.recurrence_type];

                    return (
                      <tr key={blk.id}>
                        <td>
                          <div className="room-cell-simple">
                            <span className="badge-room">{blk.room_number}</span>
                            <span className="room-subname">{blk.room_name}</span>
                          </div>
                        </td>
                        <td>
                          <div className="block-name-cell">
                            <strong>{blk.block_name}</strong>
                            {blk.notes && <span className="block-notes-hint">{blk.notes}</span>}
                          </div>
                        </td>
                        <td>
                          <div className="owner-cell">
                            <span className={`block-owner-pill ${ownerMeta.badgeClass}`}>{ownerMeta.label}</span>
                            <span className="owner-name-bold">{blk.owner_name}</span>
                          </div>
                        </td>
                        <td>
                          <span className="specialty-badge">{blk.specialty_code}</span>
                        </td>
                        <td>
                          <div className="recurrence-cell">
                            <strong>{dayMeta?.label || 'Monday'}</strong>
                            <span className="rec-subtext">{recMeta?.label || 'Weekly'}</span>
                          </div>
                        </td>
                        <td>
                          <span className="time-badge">
                            {blk.start_time.slice(0, 5)} - {blk.end_time.slice(0, 5)}
                          </span>
                        </td>
                        <td>
                          <strong>{formatMinutesToHours(blk.allocated_minutes)}</strong>
                        </td>
                        <td>
                          <span className="lead-tag">{blk.auto_release_lead_days} days ({blk.auto_release_lead_hours || blk.auto_release_lead_days * 24}h)</span>
                        </td>
                        <td>
                          <span className="util-tag">{blk.target_utilization_pct}%</span>
                        </td>
                        <td>
                          <span className="status-pill active">Active</span>
                        </td>
                        <td className="actions-col">
                          <div className="actions-row">
                            <button
                              type="button"
                              className="btn-action-icon"
                              onClick={() => handleOpenEditModal(blk)}
                              title="Edit Block"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn-action-icon text-crimson"
                              onClick={() => handleDeleteBlock(blk)}
                              title="Delete Block"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Block Allocation */}
      {showEditModal && (
        <div className="or-block-modal-backdrop">
          <div className="or-block-modal-container">
            <div className="or-block-modal-header">
              <div className="or-block-modal-title-group">
                <CalendarDays size={18} className="text-teal" />
                <h3 className="or-block-modal-title">
                  {editingBlock ? 'Edit Block Allocation' : 'Create New Block Allocation'}
                </h3>
              </div>
              <button
                type="button"
                className="or-block-modal-close-btn"
                onClick={() => setShowEditModal(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveModal}>
              <div className="or-block-modal-body">
                {/* Collision Alert Banner */}
                {candidateValidation?.collision?.hasCollision && (
                  <div className="collision-alert-banner">
                    <AlertTriangle size={18} className="text-crimson" />
                    <div>
                      <strong>Schedule Conflict Detected:</strong>
                      <p>{candidateValidation.collision.reason}</p>
                    </div>
                  </div>
                )}

                {/* Staffing Containment Banner */}
                {candidateValidation?.staffing && !candidateValidation.staffing.fitsWithinStaffing && (
                  <div className="staffing-alert-banner">
                    <Info size={18} className="text-amber" />
                    <div>
                      <strong>Staffing Window Exception:</strong>
                      <p>{candidateValidation.staffing.message}</p>
                    </div>
                  </div>
                )}

                <div className="block-form-group">
                  <label>Block Name / Title <span className="text-crimson">*</span></label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Dr. Mark Prysi — Cosmetic & Reconstructive"
                    value={modalFormData.block_name}
                    onChange={(e) => setModalFormData({ ...modalFormData, block_name: e.target.value })}
                    className="block-form-control"
                  />
                </div>

                <div className="form-grid-2">
                  <div className="block-form-group">
                    <label>Operating Room Suite <span className="text-crimson">*</span></label>
                    <select
                      value={modalFormData.operating_room_id}
                      onChange={(e) => setModalFormData({ ...modalFormData, operating_room_id: e.target.value })}
                      className="block-form-control"
                    >
                      {operatingRooms.map((r) => (
                        <option key={r.id} value={r.id}>{r.room_name || r.room_number}</option>
                      ))}
                    </select>
                  </div>

                  <div className="block-form-group">
                    <label>Ownership Tier <span className="text-crimson">*</span></label>
                    <select
                      value={modalFormData.owner_type}
                      onChange={(e) => setModalFormData({ ...modalFormData, owner_type: e.target.value })}
                      className="block-form-control"
                    >
                      {Object.values(OWNER_TYPES).map((t) => (
                        <option key={t.code} value={t.code}>{t.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="block-form-group">
                    <label>Owner Name / Entity <span className="text-crimson">*</span></label>
                    <input
                      type="text"
                      required
                      list="block-surgeons-datalist"
                      placeholder="Select or type surgeon / group name"
                      value={modalFormData.owner_name}
                      onChange={(e) => setModalFormData({ ...modalFormData, owner_name: e.target.value })}
                      className="block-form-control"
                    />
                    <datalist id="block-surgeons-datalist">
                      {surgeonsList.map((s) => (
                        <option key={s.id} value={`Dr. ${s.firstname} ${s.lastname}`.trim()} />
                      ))}
                    </datalist>
                  </div>

                  <div className="block-form-group">
                    <label>Clinical Specialty <span className="text-crimson">*</span></label>
                    <select
                      value={modalFormData.specialty_code}
                      onChange={(e) => setModalFormData({ ...modalFormData, specialty_code: e.target.value })}
                      className="block-form-control"
                    >
                      {CLINICAL_SPECIALTIES.map((s) => (
                        <option key={s.code} value={s.code}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="block-form-group">
                    <label>Day of Week <span className="text-crimson">*</span></label>
                    <select
                      value={modalFormData.day_of_week}
                      onChange={(e) => setModalFormData({ ...modalFormData, day_of_week: Number(e.target.value) })}
                      className="block-form-control"
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d.day} value={d.day}>{d.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="block-form-group">
                    <label>Recurrence Pattern <span className="text-crimson">*</span></label>
                    <select
                      value={modalFormData.recurrence_type}
                      onChange={(e) => setModalFormData({ ...modalFormData, recurrence_type: e.target.value })}
                      className="block-form-control"
                    >
                      {Object.values(RECURRENCE_TYPES).map((r) => (
                        <option key={r.code} value={r.code}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="block-form-group">
                    <label>Start Time (HH:MM) <span className="text-crimson">*</span></label>
                    <input
                      type="time"
                      required
                      value={modalFormData.start_time}
                      onChange={(e) => setModalFormData({ ...modalFormData, start_time: e.target.value })}
                      className="block-form-control"
                    />
                  </div>

                  <div className="block-form-group">
                    <label>End Time (HH:MM) <span className="text-crimson">*</span></label>
                    <input
                      type="time"
                      required
                      value={modalFormData.end_time}
                      onChange={(e) => setModalFormData({ ...modalFormData, end_time: e.target.value })}
                      className="block-form-control"
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="block-form-group">
                    <label>Auto-Release Lead Time (Days)</label>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={modalFormData.auto_release_lead_days}
                      onChange={(e) => setModalFormData({ ...modalFormData, auto_release_lead_days: Number(e.target.value) })}
                      className="block-form-control"
                    />
                    <span className="field-hint">Days before surgery date before unbooked time is released to open pool.</span>
                  </div>

                  <div className="block-form-group">
                    <label>Target Utilization Benchmark (%)</label>
                    <input
                      type="number"
                      min="50"
                      max="100"
                      step="1"
                      value={modalFormData.target_utilization_pct}
                      onChange={(e) => setModalFormData({ ...modalFormData, target_utilization_pct: Number(e.target.value) })}
                      className="block-form-control"
                    />
                    <span className="field-hint">Facility target utilization threshold (default: 75.0%).</span>
                  </div>
                </div>

                <div className="block-form-group">
                  <label>Clinical & Equipment Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Optional equipment, staffing, or scheduling notes."
                    value={modalFormData.notes}
                    onChange={(e) => setModalFormData({ ...modalFormData, notes: e.target.value })}
                    className="block-form-control"
                  />
                </div>
              </div>

              <div className="or-block-modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowEditModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={isSaving || candidateValidation?.collision?.hasCollision}
                >
                  {isSaving ? 'Saving...' : (editingBlock ? 'Save Block Changes' : 'Confirm & Allocate Block')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

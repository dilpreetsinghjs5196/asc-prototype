import React, { useState, useMemo, useEffect } from 'react';
import { ChevronLeft, ChevronRight, X, Edit2, Trash2, Loader2, Building2, Sparkles } from 'lucide-react';
import ModuleOverviewAnalysisView from './ModuleOverviewAnalysisView';
import { db } from '../lib/supabase';
import { normalizeShiftTime } from '../services/blockScheduleModelService';
import './ORBlockSchedule.css';

const mapDBToBlock = (dbBlock) => {
  const start = normalizeShiftTime(dbBlock.start_time)?.hhmm || (dbBlock.start_time ? String(dbBlock.start_time).slice(0, 5) : '');
  const end = normalizeShiftTime(dbBlock.end_time)?.hhmm || (dbBlock.end_time ? String(dbBlock.end_time).slice(0, 5) : '');
  return {
    id: dbBlock.id,
    source: 'or_block_schedule',
    dateStr: dbBlock.date,
    or: dbBlock.room_name,
    surgeon: dbBlock.provider_name,
    type: (start && end) ? `${start} - ${end}` : 'Full Day Block (Untimed)'
  };
};

const ORBlockSchedule = ({ activeFacility, facilities = [], isSuperAdmin: propIsSuperAdmin }) => {
  // Use a dynamic Date object initialized to the 1st day of the current month
  const [currentMonthDate, setCurrentMonthDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  
  const [blocks, setBlocks] = useState([]);
  const [masterDefinitions, setMasterDefinitions] = useState([]);
  const [roomsList, setRoomsList] = useState([]);
  const [surgeonsList, setSurgeonsList] = useState([]);
  const [surgeonsData, setSurgeonsData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [facilitiesList, setFacilitiesList] = useState(facilities || []);
  const [newFacilityId, setNewFacilityId] = useState('');
  const [showOverview, setShowOverview] = useState(false);

  const session = db.getSession();
  const isSuperAdmin = propIsSuperAdmin !== undefined ? propIsSuperAdmin : (session?.role === 'super_admin');

  useEffect(() => {
    if (facilities && facilities.length > 0) {
      setFacilitiesList(facilities);
    } else {
      db.getFacilities().then(res => {
        if (res && res.length > 0) setFacilitiesList(res);
      }).catch(console.error);
    }
  }, [facilities]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setIsLoading(true);
        const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
        const [blocksData, surgeonsData, roomsData, defsData] = await Promise.all([
          db.getORBlockSchedule(targetFac),
          db.getSurgeons(targetFac),
          db.getOperatingRooms(targetFac).catch(() => []),
          db.getORBlockDefinitions ? db.getORBlockDefinitions(targetFac).catch(() => []) : Promise.resolve([])
        ]);
        setBlocks(blocksData.map(mapDBToBlock));
        setMasterDefinitions(Array.isArray(defsData) ? defsData : []);
        setRoomsList(Array.isArray(roomsData) ? roomsData : []);
        setSurgeonsData(surgeonsData);
        setSurgeonsList(surgeonsData.map(s => `${s.firstname} ${s.lastname}`.trim()));
      } catch (err) {
        console.error("Failed to fetch schedule data:", err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [activeFacility?.id]);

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

      dates.forEach((dateStr) => {
        pushIfUnique({
          id: `master-${def.id}-${dateStr}`,
          source: 'or_block_definitions',
          dateStr,
          or: roomName,
          surgeon: def.owner_name || def.block_name || 'Assigned Block',
          type: (start && end) ? `${start} - ${end}` : 'Full Day Block (Untimed)',
          isTemplate: true,
          ruleLabel: 'Standing Master Rule'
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
  const [newSurgeon, setNewSurgeon] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [editingBlockId, setEditingBlockId] = useState(null);

  const openModal = (dateStr, orRoom) => {
    setSelectedDate(dateStr);
    setSelectedOR(orRoom);
    setNewFacilityId(activeFacility?.id || (facilitiesList[0]?.id || ''));
    setModalMode('list');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setNewSurgeon('');
    setNewStart('');
    setNewEnd('');
    setNewFacilityId('');
    setEditingBlockId(null);
  };

  const handleEditOpen = (block) => {
    setEditingBlockId(block.id);
    setNewSurgeon(block.surgeon);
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
    } catch (err) {
      console.error("Failed to delete block:", err);
      alert("Failed to delete block. Please check your permissions.");
    }
  };

  const handleAddSubmit = async () => {
    if (!newSurgeon) return;
    
    try {
      const schedule = {
        date: selectedDate,
        room_name: selectedOR,
        provider_name: newSurgeon,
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
      
      setModalMode('list');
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
            <button
              type="button"
              className="stat-badge"
              onClick={() => setShowOverview(true)}
              style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: '600' }}
            >
              <Sparkles size={14} />
              <span>Overview & AI Analysis</span>
            </button>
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

      {/* Main Table */}
      <div className="or-schedule-table">
        {isLoading ? (
          <div style={{ padding: '3rem', display: 'flex', flexDirection: 'column', alignItems: 'center', color: '#94a3b8' }}>
            <Loader2 className="animate-spin" size={32} style={{ marginBottom: '1rem' }} />
            <span>Loading schedule from database...</span>
          </div>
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
                              <div key={block.id} className="block-card">
                                <span className="surgeon-name">{block.surgeon}</span>
                                <span className="block-time">{block.type}</span>
                              </div>
                            ))}
                            {roomBlocks.length === 0 && (
                              <div className="empty-block-state">+ Add {roomName} block</div>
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
              <h2>{selectedDate} - {selectedOR}</h2>
              <button className="close-btn" onClick={closeModal}><X size={18} /></button>
            </div>

            {modalMode === 'list' ? (
              <div className="or-modal-body-list">
                {selectedDateBlocks.length > 0 ? (
                  <div className="modal-block-list">
                    {selectedDateBlocks.map(b => (
                      <div key={b.id} className="modal-block-item">
                        <div className="modal-block-info">
                          <span className="modal-surgeon-name">{b.surgeon}</span>
                          <span className="modal-block-type">
                            {b.type} {b.isTemplate ? `· ${b.ruleLabel || 'Template'}` : '· Date Override'}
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
                
                <button className="add-block-dashed-btn" onClick={() => setModalMode('add')}>
                  + Add Surgeon Block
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
                      fontSize: '0.78rem', 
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
                  <label>Surgeon / Provider</label>
                  <select value={newSurgeon} onChange={(e) => setNewSurgeon(e.target.value)} className="form-control">
                    <option value="">Select Surgeon</option>
                    {surgeonsList.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                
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
                  <button className="btn-back" onClick={() => { setModalMode('list'); setEditingBlockId(null); setNewSurgeon(''); setNewStart(''); setNewEnd(''); }}>Back</button>
                  <button className="btn-primary" onClick={handleAddSubmit}>
                    {editingBlockId ? 'Save Changes' : 'Add Block'}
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

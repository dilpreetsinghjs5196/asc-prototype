import React, { useMemo, useState } from 'react';
import { AgentOrchestrator } from '../agents/AgentOrchestrator';
import {
  Play,
  Bot,
  Cpu,
  FileText,
  AlertTriangle,
  RotateCcw,
  ArrowRight,
  ShieldCheck
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../lib/supabase.js';
import { rbacService } from '../lib/rbacService.js';
import { maskPatientName, maskMRN } from '../utils/phiMasking.js';

const ALL_AGENTS = [
  { key: 'patient', label: 'Patient' },
  { key: 'cpt', label: 'CPT' },
  { key: 'cost', label: 'Cost' },
  { key: 'orTime', label: 'OR Time' },
  { key: 'staff', label: 'Staff' },
  { key: 'scheduling', label: 'Schedule' },
  { key: 'optimization', label: 'Optimize' },
  { key: 'billing', label: 'Billing' }
];

const INITIAL_AGENT_STATUSES = {
  patient: 'pending',
  cpt: 'pending',
  cost: 'pending',
  orTime: 'pending',
  staff: 'pending',
  scheduling: 'pending',
  optimization: 'pending',
  billing: 'pending'
};

const formatSurgeonDisplayName = (surgeon) => {
  if (!surgeon) return '';
  const last = surgeon.lastname ? surgeon.lastname.trim() : '';
  const first = surgeon.firstname ? surgeon.firstname.trim() : '';
  if (last || first) return `Dr. ${last} ${first}`.trim();
  return surgeon.name || `Surgeon #${surgeon.id}`;
};

const formatRoomDisplayName = (room) => {
  if (!room) return '';
  return room.name || room.room_name || (room.room_number != null ? `OR ${room.room_number}` : `OR ${room.id}`);
};

const getCptGrossCharge = (cpt) => {
  const explicitGross = Number(cpt?.gross_charge ?? cpt?.fee ?? 0);
  if (explicitGross > 0) return explicitGross;
  const reimb = Number(cpt?.reimbursement ?? cpt?.contracted_reimbursement ?? 0);
  return reimb > 0 ? Math.round(reimb * 3.5) : 0;
};

const getCptSuppliesCost = (cpt) => Number(cpt?.supplies_cost ?? cpt?.supplies ?? cpt?.cost ?? 0);
const getCptImplantsCost = (cpt) => Number(cpt?.implants_cost ?? cpt?.implants ?? 0);

const recomputeCptTotals = (cpts) => cpts.reduce(
  (acc, item) => ({
    gross: acc.gross + getCptGrossCharge(item),
    supplies: acc.supplies + getCptSuppliesCost(item),
    implants: acc.implants + getCptImplantsCost(item)
  }),
  { gross: 0, supplies: 0, implants: 0 }
);

export default function MultiAgentConsole({
  surgeries = [],
  cptCodes = [],
  patients = [],
  surgeons = [],
  staffList = [],
  operatingRooms = [],
  orBlockSchedule = [],
  orBlockDefinitions = [],
  roomStaffingWindows = [],
  payers = [],
  payerContracts = [],
  activeFacility = null,
  authUser = null,
  realtimeStatus = null,
  onSchedule
}) {
  const session = authUser || db.getSession();
  const userRole = rbacService.normalizeRole(session?.role);
  const canCommitSchedule = !['viewer', 'biller', 'coder'].includes(userRole);
  const canViewPHI = ['super_admin', 'org_admin', 'facility_admin', 'clinical_manager', 'scheduler', 'surgeon'].includes(userRole);

  const activeRooms = useMemo(
    () => (Array.isArray(operatingRooms) ? operatingRooms.filter((r) => r.is_active !== false) : []),
    [operatingRooms]
  );

  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [patientName, setPatientName] = useState('');
  const [mrn, setMrn] = useState('');
  const [selectedSurgeonId, setSelectedSurgeonId] = useState('');
  const [selectedPayerId, setSelectedPayerId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [selectedCpts, setSelectedCpts] = useState([]);
  const [procedureDesc, setProcedureDesc] = useState('');
  const [grossCharge, setGrossCharge] = useState(0);
  const [suppliesCost, setSuppliesCost] = useState(0);
  const [implantCost, setImplantCost] = useState(0);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedTime, setSelectedTime] = useState('08:00');

  const [isRunning, setIsRunning] = useState(false);
  const [logs, setLogs] = useState([]);
  const [agentStatuses, setAgentStatuses] = useState(INITIAL_AGENT_STATUSES);
  const [finalContext, setFinalContext] = useState(null);
  const [approved, setApproved] = useState(false);
  const [pendingCommit, setPendingCommit] = useState(null);
  const [isCommitting, setIsCommitting] = useState(false);

  const selectedSurgeonObj = useMemo(
    () => surgeons.find((s) => String(s.id) === String(selectedSurgeonId)) || null,
    [surgeons, selectedSurgeonId]
  );

  const selectedPayerObj = useMemo(
    () => payers.find((p) => String(p.id) === String(selectedPayerId)) || null,
    [payers, selectedPayerId]
  );

  const selectedRoomObj = useMemo(
    () => activeRooms.find((r) => String(r.id) === String(selectedRoomId)) || null,
    [activeRooms, selectedRoomId]
  );

  const handlePatientChange = (id) => {
    setSelectedPatientId(id);
    if (!id) {
      setPatientName('');
      setMrn('');
      return;
    }
    const p = patients.find((x) => String(x.id) === String(id));
    if (p) {
      const rawName = p.name || `${p.firstname || p.first_name || ''} ${p.lastname || p.last_name || ''}`.trim() || 'Unknown Patient';
      const rawMrn = p.mrn || '';
      setPatientName(canViewPHI ? rawName : maskPatientName(rawName));
      setMrn(rawMrn ? (canViewPHI ? rawMrn : maskMRN(rawMrn)) : '');
      if (!selectedPayerId && p.payer_id) {
        const matchedPayer = payers.find((py) => String(py.id) === String(p.payer_id));
        if (matchedPayer) setSelectedPayerId(String(matchedPayer.id));
      }
    }
  };

  const handleCptChange = (code) => {
    const c = cptCodes.find((x) => String(x.code) === String(code));
    if (c && !selectedCpts.find((x) => String(x.code) === String(c.code))) {
      const newCpts = [...selectedCpts, c];
      setSelectedCpts(newCpts);
      setProcedureDesc(newCpts.map((x) => `${x.code} - ${x.description || 'Procedure'}`).join(', '));
      const totals = recomputeCptTotals(newCpts);
      setGrossCharge(totals.gross);
      setSuppliesCost(totals.supplies);
      setImplantCost(totals.implants);
    }
  };

  const removeCpt = (code) => {
    const c = selectedCpts.find((x) => String(x.code) === String(code));
    if (c) {
      const newCpts = selectedCpts.filter((x) => String(x.code) !== String(code));
      setSelectedCpts(newCpts);
      setProcedureDesc(newCpts.map((x) => `${x.code} - ${x.description || 'Procedure'}`).join(', '));
      const totals = recomputeCptTotals(newCpts);
      setGrossCharge(totals.gross);
      setSuppliesCost(totals.supplies);
      setImplantCost(totals.implants);
    }
  };

  const appendLog = (message, type = 'info') => {
    setLogs((prev) => [...prev, { text: message, type, time: new Date().toLocaleTimeString() }]);
  };

  const runSimulation = async () => {
    const selectedRoomName = formatRoomDisplayName(selectedRoomObj);
    const hasConflict = Array.isArray(surgeries) && surgeries.some((s) => {
      if (s.date !== selectedDate || String(s.status || '').toLowerCase() === 'cancelled') return false;
      const sameTime = s.start_time === selectedTime || (s.actual_start_time && s.actual_start_time.startsWith(selectedTime));
      if (!sameTime) return false;
      if (selectedRoomName) {
        const sRoom = s.or_room || s.or || '';
        return String(sRoom).toLowerCase() === selectedRoomName.toLowerCase();
      }
      return true;
    });

    if (hasConflict) {
      Swal.fire({
        title: 'Schedule Conflict',
        text: selectedRoomName
          ? `${selectedRoomName} is already booked on ${selectedDate} at ${selectedTime}. Please choose another slot or room.`
          : 'Schedule slot already booked. Please change date or time.',
        icon: 'warning',
        background: 'var(--bg-card)',
        color: 'var(--text-primary)'
      });
      return;
    }

    if (selectedCpts.length === 0 && !procedureDesc.trim()) {
      Swal.fire({
        title: 'Procedure Required',
        text: 'Select at least one CPT procedure from the live catalog before running the 8-agent pipeline.',
        icon: 'info',
        background: 'var(--bg-card)',
        color: 'var(--text-primary)'
      });
      return;
    }

    setIsRunning(true);
    setApproved(false);
    setPendingCommit(null);
    setFinalContext(null);
    setLogs([]);
    setAgentStatuses({
      patient: 'running',
      cpt: 'pending',
      cost: 'pending',
      orTime: 'pending',
      staff: 'pending',
      scheduling: 'pending',
      optimization: 'pending',
      billing: 'pending'
    });

    appendLog(
      `Starting 8-Agent Live Orchestrator for ${activeFacility?.name || 'Active Facility'} (${realtimeStatus || 'LIVE'})...`,
      'system'
    );

    const matchedPatientObj = patients.find((x) => String(x.id) === String(selectedPatientId))
      || (mrn ? patients.find((x) => x.mrn && String(x.mrn) === String(mrn)) : null)
      || null;
    const rawPatientName = matchedPatientObj
      ? (matchedPatientObj.name || `${matchedPatientObj.firstname || matchedPatientObj.first_name || ''} ${matchedPatientObj.lastname || matchedPatientObj.last_name || ''}`.trim())
      : patientName;
    const rawMrn = matchedPatientObj?.mrn || mrn;
    const surgeonDisplayName = formatSurgeonDisplayName(selectedSurgeonObj);
    const codeMatches = selectedCpts.map((c) => String(c.code));

    const systemContext = {
      facilityId: activeFacility?.id || null,
      activeFacility,
      patients,
      cptCodes,
      surgeries,
      surgeons,
      staffList,
      operatingRooms,
      orBlockSchedule,
      orBlockDefinitions,
      roomStaffingWindows,
      payers,
      payerContracts
    };

    const orchestrator = new AgentOrchestrator('REQ-SIM-990', 'manual_form');
    const tasks = [
      {
        taskId: 'T1',
        agent: 'patient',
        action: 'intake',
        date: selectedDate,
        patient: {
          id: matchedPatientObj?.id ?? null,
          name: rawPatientName,
          mrn: rawMrn,
          payer_id: selectedPayerObj?.id ?? matchedPatientObj?.payer_id ?? null
        },
        procedure: {
          description: procedureDesc,
          cptCodes: codeMatches,
          date: selectedDate
        },
        dependsOn: []
      },
      {
        taskId: 'T2',
        agent: 'cpt',
        action: 'identify_cpt',
        surgeon: selectedSurgeonObj || surgeonDisplayName || null,
        cptCodes: codeMatches,
        procedure: {
          description: procedureDesc,
          cptCodes: codeMatches
        },
        dependsOn: ['patient']
      },
      {
        taskId: 'T3',
        agent: 'cost',
        action: 'calculate_costs',
        orRoom: selectedRoomName || undefined,
        input: {
          cptCode: codeMatches[0] || undefined,
          grossCharge: grossCharge > 0 ? grossCharge : undefined,
          suppliesCost: suppliesCost > 0 ? suppliesCost : undefined,
          implantCost: implantCost > 0 ? implantCost : undefined,
          orRoom: selectedRoomName || undefined
        },
        dependsOn: ['cpt']
      },
      {
        taskId: 'T4',
        agent: 'orTime',
        action: 'predict_duration',
        surgeon: selectedSurgeonObj || surgeonDisplayName || null,
        cptCode: codeMatches[0] ? { code: codeMatches[0] } : undefined,
        dependsOn: ['cpt']
      },
      {
        taskId: 'T5',
        agent: 'staff',
        action: 'check_staffing',
        date: selectedDate,
        startTime: selectedTime,
        surgeon: selectedSurgeonObj || surgeonDisplayName || null,
        dependsOn: ['cpt']
      },
      {
        taskId: 'T6',
        agent: 'scheduling',
        action: 'find_slots',
        date: selectedDate,
        startTime: selectedTime,
        orRoom: selectedRoomName || undefined,
        operatingRoomId: selectedRoomObj?.id ?? undefined,
        surgeon: selectedSurgeonObj || surgeonDisplayName || null,
        dependsOn: ['orTime', 'staff']
      },
      {
        taskId: 'T7',
        agent: 'optimization',
        action: 'optimize_block',
        date: selectedDate,
        dependsOn: ['scheduling', 'cost']
      },
      {
        taskId: 'T8',
        agent: 'billing',
        action: 'verify_billing',
        date: selectedDate,
        payerId: selectedPayerObj?.id ?? null,
        payerName: selectedPayerObj?.name || selectedPayerObj?.payer_name || null,
        cptCodes: codeMatches,
        billedAmount: grossCharge > 0 ? grossCharge : undefined,
        dependsOn: ['cost']
      }
    ];

    try {
      const final = await orchestrator.executePipeline(tasks, systemContext);
      setFinalContext(final);

      const resolvedStatuses = { ...INITIAL_AGENT_STATUSES };
      (final.agentHistory || []).forEach((entry) => {
        if (entry?.agentName && entry.status) {
          resolvedStatuses[entry.agentName] = entry.status;
        }
      });
      setAgentStatuses(resolvedStatuses);

      // Emit real logs directly from actual returned agent context
      const pat = final.patient || {};
      const patDisplayMrn = canViewPHI ? (pat.mrn || 'N/A') : maskMRN(pat.mrn || 'N/A');
      appendLog(
        `Patient Agent [${resolvedStatuses.patient}]: Status ${pat.matchStatus || (pat.validated ? 'VALIDATED' : 'UNMATCHED')} (MRN ${patDisplayMrn})${pat.duplicateCheck?.possibleDuplicate ? ' — Duplicate booking alert' : ''}.`,
        resolvedStatuses.patient === 'completed' ? 'success' : 'warning'
      );

      const primaryCpt = final.cpt?.primaryCpt;
      appendLog(
        `CPT Agent [${resolvedStatuses.cpt}]: Primary ${primaryCpt?.code || codeMatches[0] || 'N/A'} (${primaryCpt?.description || 'Procedure'}) · Match ${Math.round((primaryCpt?.score || 0) * 100)}% · ${final.cpt?.multiCptPricing ? `${final.cpt.multiCptPricing.codes?.length || codeMatches.length} CPT MPPR applied` : 'Single CPT'}.`,
        resolvedStatuses.cpt === 'completed' ? 'success' : 'warning'
      );

      const costs = final.costs || {};
      appendLog(
        `Cost Agent [${resolvedStatuses.cost}]: Total Cost $${Number(costs.totalCost || 0).toLocaleString()} (Supplies $${Number(costs.suppliesCost || 0).toLocaleString()}, Implants $${Number(costs.implantCost || 0).toLocaleString()}, OR $${Number(costs.orCost || 0).toLocaleString()}) · Est. Net Profit $${Number(costs.netProfit || 0).toLocaleString()}.`,
        resolvedStatuses.cost === 'completed' ? 'success' : 'warning'
      );

      const orTime = final.orTime || {};
      appendLog(
        `OR Time Agent [${resolvedStatuses.orTime}]: Predicted ${orTime.predictedDurationMinutes || 60} mins (Setup ${orTime.setupTimeMinutes ?? 15}m, Turnover ${orTime.turnoverTimeMinutes ?? 20}m) · Basis: ${orTime.basis || 'Live history'}.`,
        resolvedStatuses.orTime === 'completed' ? 'success' : 'warning'
      );

      const staff = final.staff || {};
      const gapsCount = Array.isArray(staff.coverageGaps) ? staff.coverageGaps.length : 0;
      appendLog(
        `Staff Agent [${resolvedStatuses.staff}]: Availability ${staff.availabilityConfirmed ? 'Confirmed' : 'Review Needed'} · Coverage gaps: ${gapsCount} · Shift conflicts: ${Array.isArray(staff.shiftConflicts) ? staff.shiftConflicts.length : 0}.`,
        staff.availabilityConfirmed ? 'success' : 'warning'
      );

      const sched = final.schedule || {};
      const slotCount = Array.isArray(sched.feasibleSlots) ? sched.feasibleSlots.length : 0;
      const topSlot = sched.feasibleSlots?.[0];
      appendLog(
        `Scheduling Agent [${resolvedStatuses.scheduling}]: ${slotCount} feasible OR slot(s) on ${sched.targetDate || selectedDate}${topSlot ? ` (Top: ${topSlot.orRoom} @ ${topSlot.startTime || selectedTime})` : ''} · Conflicts: ${sched.conflictsDetected ? sched.conflicts?.length || 1 : 0}.`,
        sched.conflictsDetected ? 'warning' : 'success'
      );

      const opt = final.optimization || {};
      appendLog(
        `Optimization Agent [${resolvedStatuses.optimization}]: Capacity utilization ${opt.utilizationPercent ?? 0}% · Projected daily profit $${Number(opt.projectedDailyProfit ?? opt.totalProjectedProfit ?? 0).toLocaleString()}.`,
        resolvedStatuses.optimization === 'completed' ? 'success' : 'warning'
      );

      const bill = final.billing || {};
      appendLog(
        `Billing Agent [${resolvedStatuses.billing}]: Payer ${bill.payerName || selectedPayerObj?.name || 'Default'} · Expected Reimbursement $${Number(bill.expectedReimbursement || 0).toLocaleString()} · Claim readiness: ${bill.cleanClaimRatePct ?? (bill.scrubStatus || 'Validated')}.`,
        resolvedStatuses.billing === 'completed' ? 'success' : 'warning'
      );

      const resolvedRoom = selectedRoomObj
        || activeRooms.find((r) => formatRoomDisplayName(r) === topSlot?.orRoom)
        || null;
      const resolvedRoomName = selectedRoomName || formatRoomDisplayName(resolvedRoom) || topSlot?.orRoom || 'OR 1';
      const resolvedRoomNumber = resolvedRoom?.room_number != null
        ? (parseInt(String(resolvedRoom.room_number).replace(/\D/g, ''), 10) || null)
        : (parseInt(String(resolvedRoomName || '').replace(/\D/g, ''), 10) || null);
      const patient_id = matchedPatientObj ? matchedPatientObj.id : null;
      const resolvedDuration = Number(orTime.predictedDurationMinutes || 60);
      const resolvedTurnover = Number(orTime.turnoverTimeMinutes ?? 20);
      const resolvedReimbursement = Number(bill.expectedReimbursement || costs.resolvedRevenue || 0);
      const resolvedPayerId = selectedPayerObj?.id ?? pat.payer?.payerId ?? matchedPatientObj?.payer_id ?? null;

      setPendingCommit({
        roomLabel: resolvedRoomName,
        canCommit: canCommitSchedule && Boolean(onSchedule) && (Boolean(selectedSurgeonObj) || surgeons.length === 0),
        surgeryPayload: {
          facility_id: activeFacility?.id || undefined,
          patient_id,
          surgeon_id: selectedSurgeonObj?.id ?? null,
          doctor_name: surgeonDisplayName,
          operating_room_id: resolvedRoom?.id ?? null,
          or_room: resolvedRoomNumber,
          primary_payer_id: resolvedPayerId,
          date: selectedDate,
          start_time: selectedTime,
          duration_minutes: resolvedDuration,
          turnover_time: resolvedTurnover,
          expected_reimbursement: resolvedReimbursement,
          cpt_codes: codeMatches,
          status: 'scheduled',
          supplies_cost: Number(costs.suppliesCost ?? suppliesCost ?? 0),
          implants_cost: Number(costs.implantCost ?? implantCost ?? 0),
          actual_labor_cost: Number(costs.laborCost ?? 0),
          actual_room_cost: Number(costs.orCost ?? 0),
          medications_cost: 0,
          notes: `Scheduled by 8-Agent Live Pipeline (${primaryCpt?.code || codeMatches.join(', ')})`
        },
        auditMetadata: {
          simulation_date: selectedDate,
          simulation_time: selectedTime,
          surgeon_id: selectedSurgeonObj?.id ?? null,
          or_room: resolvedRoomName,
          cpt_codes: codeMatches,
          estimated_duration: resolvedDuration,
          estimated_cost: Number(costs.totalCost || 0),
          expected_reimbursement: resolvedReimbursement,
          gross_charge: grossCharge,
          model_version: 'asc-multiagent-v2.4'
        }
      });

      if (!canCommitSchedule) {
        appendLog(`Simulation completed in Read-Only Preview. User role "${userRole}" lacks scheduling permissions.`, 'warning');
      } else if (!selectedSurgeonObj && surgeons.length > 0) {
        appendLog('Simulation preview ready. Select a Surgeon if you intend to commit this surgery via "Approve & Commit Transaction".', 'warning');
      } else {
        appendLog('Simulation preview ready (no database writes performed). Review Shared Context Contract Output and click "Approve & Commit Transaction" to schedule.', 'system');
      }

      appendLog('8-Agent Pipeline completed. Shared Context Contract generated.', 'system');
    } catch (err) {
      appendLog(`Pipeline error: ${err.message}`, 'danger');
    } finally {
      setIsRunning(false);
    }
  };

  const handleApprove = async () => {
    if (approved || isCommitting) return;
    if (!canCommitSchedule) {
      appendLog(`Commit blocked: User role "${userRole}" lacks scheduling permissions.`, 'warning');
      setApproved(true);
      return;
    }
    if (!onSchedule || !pendingCommit?.surgeryPayload) {
      setApproved(true);
      appendLog('Shared Context Contract Manually Acknowledged.', 'success');
      return;
    }
    if (!pendingCommit.canCommit) {
      appendLog('Commit skipped: Please select a Surgeon before committing a live surgery.', 'warning');
      return;
    }

    setIsCommitting(true);
    appendLog('Agent Action: Committing approved Shared Context Contract to live surgeries table...', 'system');
    try {
      const scheduledResult = await onSchedule(pendingCommit.surgeryPayload);

      // Record AI Multi-Agent Provenance Audit Telemetry
      try {
        await db.logAuditEvent({
          action: 'AI_ANALYSIS',
          table_name: 'surgeries',
          record_id: scheduledResult?.id
            ? String(scheduledResult.id)
            : (pendingCommit.surgeryPayload.patient_id ? `patient-${pendingCommit.surgeryPayload.patient_id}` : 'simulation-commit'),
          source: 'AI_AGENT',
          change_reason: 'Human-approved case booking commit from MultiAgent simulation pipeline',
          correlation_id: 'REQ-SIM-990',
          metadata: pendingCommit.auditMetadata
        });
      } catch {
        // Non-blocking telemetry fallback
      }

      appendLog(`Agent Action: Surgery successfully scheduled in ${pendingCommit.roomLabel}.`, 'success');
      Swal.fire({
        title: 'Scheduled',
        text: 'Surgery successfully scheduled with approved multi-agent outputs!',
        icon: 'success',
        background: 'var(--bg-card)',
        color: 'var(--text-primary)',
        timer: 2000,
        showConfirmButton: false
      });
      setApproved(true);
    } catch (err) {
      appendLog('Error scheduling surgery: ' + err.message, 'danger');
    } finally {
      setIsCommitting(false);
    }
  };

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case 'completed': return 'badge-success';
      case 'running': return 'badge-running';
      case 'failed': return 'badge-danger';
      default: return 'badge-pending';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', marginTop: '16px' }}>
      {/* Simulation Inputs Card */}
      <div className="dashboard-card" style={{ padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: '700', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cpu size={18} style={{ color: 'var(--color-blue)' }} />
            Multi-Agent Analyst Simulation Parameters
          </h3>
          {activeFacility?.name && (
            <span className="badge badge-success" style={{ fontSize: '0.78rem' }}>
              {activeFacility.name} · {surgeries.length} Live Cases
            </span>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Select Patient</label>
            <select
              className="date-range-selector"
              style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }}
              disabled={isRunning}
              value={selectedPatientId || patients.find((p) => p.name === patientName)?.id || ''}
              onChange={(e) => handlePatientChange(e.target.value)}
            >
              <option value="">-- Select Patient --</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {canViewPHI ? (p.name || 'Unknown Patient') : maskPatientName(p.name)} ({canViewPHI ? (p.mrn || p.id) : maskMRN(p.mrn || p.id)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Patient Name</label>
            <input type="text" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }} value={patientName} onChange={(e) => setPatientName(e.target.value)} disabled={isRunning} />
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>MRN Number</label>
            <input type="text" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }} value={mrn} onChange={(e) => setMrn(e.target.value)} disabled={isRunning} />
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Select Surgeon</label>
            <select
              className="date-range-selector"
              style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }}
              disabled={isRunning}
              value={selectedSurgeonId}
              onChange={(e) => setSelectedSurgeonId(e.target.value)}
            >
              <option value="">-- Select Surgeon --</option>
              {surgeons.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatSurgeonDisplayName(s)}{s.specialty ? ` (${s.specialty})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Primary Payer</label>
            <select
              className="date-range-selector"
              style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }}
              disabled={isRunning}
              value={selectedPayerId}
              onChange={(e) => setSelectedPayerId(e.target.value)}
            >
              <option value="">-- Select Payer --</option>
              {payers.map((py) => (
                <option key={py.id} value={py.id}>
                  {py.name || py.payer_name || py.code || `Payer #${py.id}`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Operating Room</label>
            <select
              className="date-range-selector"
              style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }}
              disabled={isRunning}
              value={selectedRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value)}
            >
              <option value="">-- Auto-Select Best OR --</option>
              {activeRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRoomDisplayName(r)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Search Procedure Template</label>
            <input
              list="cpt-codes-list"
              className="date-range-selector"
              style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }}
              disabled={isRunning}
              placeholder="Type to search CPT or description..."
              onChange={(e) => {
                const val = e.target.value;
                if (val.includes(' - ')) {
                  const codeMatch = val.split(' - ')[0];
                  handleCptChange(codeMatch);
                  e.target.value = '';
                }
              }}
            />
            <datalist id="cpt-codes-list">
              {cptCodes && cptCodes.map((c) => {
                const gross = getCptGrossCharge(c);
                const priceStr = gross > 0 ? ` - $${gross}` : '';
                return (
                  <option key={c.code} value={`${c.code} - ${c.description || 'Procedure'}${priceStr}`} />
                );
              })}
            </datalist>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Selected Procedures</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px', minHeight: '36px', padding: '6px', border: '1px solid var(--border-light)', borderRadius: '6px', backgroundColor: 'var(--bg-input)' }}>
              {selectedCpts.map((c) => {
                const gross = getCptGrossCharge(c);
                return (
                  <span key={c.code} style={{ backgroundColor: 'var(--color-blue)', color: 'white', padding: '4px 10px', borderRadius: '16px', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {c.code} - {c.description || 'Procedure'} {gross > 0 ? `- $${gross}` : ''}
                    <button onClick={() => removeCpt(c.code)} disabled={isRunning} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white', cursor: isRunning ? 'not-allowed' : 'pointer', padding: '0', width: '18px', height: '18px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>&times;</button>
                  </span>
                );
              })}
              {selectedCpts.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.8125rem', padding: '4px' }}>No procedures selected</span>}
            </div>
            <input type="hidden" value={procedureDesc} />
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Gross Charge ($)</label>
            <input type="number" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }} value={grossCharge} onChange={(e) => setGrossCharge(Number(e.target.value))} disabled={isRunning} />
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Selected Date</label>
            <input type="date" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }} value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} disabled={isRunning} />
          </div>
          <div>
            <label className="styled-label" style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Start Time</label>
            <input type="time" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px', marginTop: '4px' }} value={selectedTime} onChange={(e) => setSelectedTime(e.target.value)} disabled={isRunning} />
          </div>
        </div>

        <div style={{ marginTop: '16px', display: 'flex', gap: '10px' }}>
          <button className="btn-primary" onClick={runSimulation} disabled={isRunning} style={{ height: '38px', display: 'flex', alignItems: 'center', gap: '8px', padding: '0 16px' }}>
            <Play size={14} /> {isRunning ? 'Running 8-Agent Pipeline...' : 'Run Simulation'}
          </button>

          {(isRunning || logs.length > 0) && (
            <button className="btn-header" onClick={() => { setLogs([]); setFinalContext(null); setApproved(false); setPendingCommit(null); setAgentStatuses(INITIAL_AGENT_STATUSES); }} disabled={isRunning || isCommitting} style={{ height: '38px', display: 'flex', alignItems: 'center', gap: '8px', padding: '0 16px' }}>
              <RotateCcw size={14} /> Clear console
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: '20px' }}>
        {/* Step-by-Step Execution Map & Live Logs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* 8-Agent Status Map */}
          <div className="dashboard-card" style={{ padding: '16px' }}>
            <h4 style={{ fontSize: '0.9rem', fontWeight: '700', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Bot size={16} style={{ color: 'var(--color-blue)' }} />
              Active Agents Status Map (8-Agent Pipeline)
            </h4>

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              {ALL_AGENTS.map((ag, idx) => (
                <React.Fragment key={ag.key}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', flex: '1', minWidth: '68px' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase' }}>{ag.label}</span>
                    <span className={`badge ${getStatusBadgeClass(agentStatuses[ag.key])}`}>{agentStatuses[ag.key]}</span>
                  </div>
                  {idx < ALL_AGENTS.length - 1 && (
                    <ArrowRight size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* Console Output Term */}
          <div className="dashboard-card" style={{ flex: '1', display: 'flex', flexDirection: 'column', minHeight: '300px', backgroundColor: '#1e1e1e', borderColor: '#333' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #333', padding: '10px 14px', backgroundColor: '#181818' }}>
              <span style={{ fontSize: '0.8125rem', fontFamily: 'monospace', color: '#888', fontWeight: '600' }}>AGENT TERMINAL LOGS</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#ff5f56' }}></span>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#ffbd2e' }}></span>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#27c93f' }}></span>
              </div>
            </div>
            <div style={{ flex: '1', overflowY: 'auto', padding: '14px', fontFamily: 'monospace', fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '8px', color: '#d4d4d4' }}>
              {logs.map((log, i) => {
                let color = '#d4d4d4';
                if (log.type === 'system') color = '#569cd6';
                if (log.type === 'success') color = '#4ec9b0';
                if (log.type === 'warning') color = '#f59e0b';
                if (log.type === 'danger') color = '#ef4444';
                return (
                  <div key={i} style={{ display: 'flex', gap: '8px' }}>
                    <span style={{ color: '#858585' }}>[{log.time}]</span>
                    <span style={{ color }}>{log.text}</span>
                  </div>
                );
              })}
              {logs.length === 0 && (
                <div style={{ color: '#6a9955', fontStyle: 'italic', textAlign: 'center', marginTop: '60px' }}>
                  // Select patient, surgeon, payer, OR room, and CPT(s), then click "Run Simulation".
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Output Context Details */}
        <div className="dashboard-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', minHeight: '400px' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0' }}>
            <FileText size={18} style={{ color: 'var(--color-blue)' }} />
            Shared Context Contract Output
          </h3>

          {!finalContext ? (
            <div style={{ flex: '1', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.85rem', textAlign: 'center', padding: '20px' }}>
              <Bot size={40} style={{ opacity: 0.15, marginBottom: '12px' }} />
              <span>Pipeline outputs will be loaded here.</span>
            </div>
          ) : (
            <div style={{ flex: '1', display: 'flex', flexDirection: 'column', gap: '12px' }} className="fade-in">
              <div style={{ fontSize: '0.8rem', border: '1px solid var(--border-light)', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: 'var(--bg-card)' }}>
                <div><strong>Request ID:</strong> <span style={{ fontFamily: 'monospace' }}>{finalContext.requestId}</span></div>
                <div><strong>Patient MRN:</strong> {canViewPHI ? (finalContext.patient?.mrn || 'N/A') : maskMRN(finalContext.patient?.mrn || 'N/A')}</div>
                <div><strong>Intake Validated:</strong> {finalContext.patient?.validated ? 'Yes' : 'Needs Review'}</div>
                <div><strong>CPT Assigned:</strong> <span className="badge badge-success">{finalContext.cpt?.primaryCpt?.code || 'N/A'}</span> ({finalContext.cpt?.primaryCpt?.description || 'Procedure'})</div>
                <div><strong>Estimated Costs:</strong> ${Number(finalContext.costs?.totalCost || 0).toLocaleString()} (Net Profit: ${Number(finalContext.costs?.netProfit || 0).toLocaleString()})</div>
                <div><strong>Predicted Duration:</strong> {finalContext.orTime?.predictedDurationMinutes || 0} mins (Turnover: {finalContext.orTime?.turnoverTimeMinutes ?? 20} mins)</div>
                <div><strong>Staff Readiness:</strong> {finalContext.staff?.availabilityConfirmed ? 'Confirmed' : 'Gaps Detected'}</div>
                <div><strong>OR Slot &amp; Optimization:</strong> {finalContext.schedule?.feasibleSlots?.[0]?.orRoom || 'Unassigned'} · {finalContext.optimization?.utilizationPercent ?? 0}% Utilization</div>
                <div><strong>Expected Reimbursement:</strong> ${Number(finalContext.billing?.expectedReimbursement || 0).toLocaleString()} ({finalContext.billing?.payerName || selectedPayerObj?.name || 'Standard'})</div>
              </div>

              {finalContext.warnings?.length > 0 && (
                <div style={{ border: '1px solid rgba(245, 158, 11, 0.2)', backgroundColor: 'rgba(245, 158, 11, 0.05)', borderRadius: '8px', padding: '10px 14px' }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-orange)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <AlertTriangle size={14} /> Warnings / Audit Triggers
                  </span>
                  <ul style={{ paddingLeft: '18px', margin: '4px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                    {finalContext.warnings.map((w, idx) => <li key={idx}>{w}</li>)}
                  </ul>
                </div>
              )}

              {/* Human Approval Gate */}
              <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', padding: '14px', marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', backgroundColor: 'var(--bg-card)' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldCheck size={16} style={{ color: approved ? 'var(--color-green)' : 'var(--color-blue)' }} />
                  Human Approval Gate
                </span>
                <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', margin: '0' }}>
                  {approved
                    ? 'Clinical/billing transaction approved and committed successfully.'
                    : 'Analyze CPT and cost projections and click Approve below to commit.'}
                </p>
                {!approved ? (
                  <button className="btn-primary" onClick={handleApprove} disabled={isCommitting} style={{ width: '100%', height: '36px' }}>
                    {isCommitting ? 'Committing Transaction...' : 'Approve & Commit Transaction'}
                  </button>
                ) : (
                  <div style={{ textAlign: 'center', color: 'var(--color-green)', fontWeight: '700', fontSize: '0.8rem', padding: '6px', border: '1px solid var(--color-green)', borderRadius: '6px', backgroundColor: 'rgba(16, 185, 129, 0.05)' }}>
                    ✓ Transaction Committed Successfully
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

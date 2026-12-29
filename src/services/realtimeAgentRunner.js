import { AgentOrchestrator } from '../agents/AgentOrchestrator.js';
import { extractSurgeryCptCodes, normalizeDateStr } from '../agents/agentHelpers.js';
import { deidentifyTextForAI, maskMRN } from '../utils/phiMasking.js';
import { NOTIFICATION_CATEGORIES } from './notificationCenterService.js';

const SEVERITY_PRIORITY = {
  critical: 0,
  warning: 1,
  info: 2,
  success: 3
};

const COMPLETED_STATUSES = new Set(['completed', 'billed', 'posted', 'closed', 'performed']);

const fmtMoney = (n) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function isCancelledStatus(row = {}) {
  const status = String(row?.status || '').trim().toLowerCase();
  return status === 'cancelled' || status === 'canceled' || Boolean(row?.cancelled_at);
}

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function resolveSurgeryRow(rawRow = {}, systemContext = {}) {
  const surgeries = Array.isArray(systemContext?.surgeries) ? systemContext.surgeries : [];
  const rowId = rawRow?.id ?? rawRow?.surgery_id ?? null;
  const fromContext = rowId != null
    ? surgeries.find((s) => String(s.id) === String(rowId)) || null
    : null;
  return fromContext ? { ...fromContext, ...rawRow } : { ...rawRow };
}

function resolvePatientContext(row = {}, systemContext = {}) {
  const patients = Array.isArray(systemContext?.patients) ? systemContext.patients : [];
  const patientId = row.patient_id ?? row.patients?.id ?? null;
  const rawMrn = row.patient_mrn || row.mrn || row.patients?.mrn || '';

  let matched = null;
  if (patientId != null) {
    matched = patients.find((p) => String(p.id) === String(patientId)) || null;
  }
  if (!matched && rawMrn) {
    matched = patients.find((p) => String(p.mrn || '').trim() === String(rawMrn).trim()) || null;
  }

  return {
    id: matched?.id ?? patientId ?? undefined,
    mrn: matched?.mrn || rawMrn || undefined,
    name: matched?.name || row.patients?.name || row.patient_name || undefined,
    hp_cleared: row.hp_cleared ?? matched?.hp_cleared ?? undefined,
    labs_cleared: row.labs_cleared ?? matched?.labs_cleared ?? undefined,
    prior_auth_status: row.prior_auth_status ?? matched?.prior_auth_status ?? undefined,
    payer_id: row.primary_payer_id ?? row.payer_id ?? matched?.payer_id ?? undefined,
    payerName: row.payers?.name ?? row.insurance_provider ?? matched?.insurance_provider ?? undefined,
    payer_type: row.payer_type ?? matched?.payer_type ?? matched?.insurance_type ?? undefined
  };
}

function formatSafeCaseLabel(row = {}, fallbackId = null) {
  const id = row?.id ?? row?.surgery_id ?? fallbackId;
  const rawMrn = row?.patient_mrn || row?.mrn || row?.patients?.mrn || '';
  const masked = rawMrn ? maskMRN(rawMrn, false) : '';
  const caseNum = row?.case_number ? String(row.case_number).trim() : '';

  if (caseNum && masked) return `${caseNum} (MRN ${masked})`;
  if (caseNum) return caseNum;
  if (id != null && masked) return `Case #${id} (MRN ${masked})`;
  if (id != null) return `Case #${id}`;
  if (masked) return `MRN ${masked}`;
  return 'Facility Case';
}

function collectKnownPatientNames(row = {}, patientCtx = {}, contextJson = {}) {
  const candidates = [
    row?.patient_name,
    row?.patients?.name,
    patientCtx?.name,
    contextJson?.patient?.name
  ];
  return Array.from(
    new Set(
      candidates
        .map((v) => String(v || '').trim())
        .filter((v) => v && v.toLowerCase() !== 'unknown patient' && v.length >= 2)
    )
  );
}

function sanitizeAlertText(text, knownPatientNames = [], safeCaseLabel = 'Case') {
  let out = String(text || '').trim();
  for (const name of knownPatientNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), safeCaseLabel);
  }
  return deidentifyTextForAI(out);
}

function resolveFacilityId(row = {}, systemContext = {}) {
  return row?.facility_id || systemContext?.facilityId || systemContext?.activeFacility?.id || null;
}

/**
 * Deterministically maps an incoming database change event (or PORTFOLIO_SCAN)
 * into a dependency-valid task array for AgentOrchestrator.
 */
export function determineTasksForRealtimeEvent(eventPayload = {}, systemContext = {}) {
  const table = String(eventPayload?.table || '').trim();
  const eventType = String(eventPayload?.eventType || eventPayload?.type || '').trim().toUpperCase();
  const newRow = eventPayload?.new || eventPayload?.record || {};
  const today = getTodayIsoDate();
  const facilityId = resolveFacilityId(newRow, systemContext);

  if (table === 'PORTFOLIO_SCAN' || eventType === 'PORTFOLIO_SCAN') {
    const targetDate = normalizeDateStr(eventPayload?.date || newRow?.date || today) || today;
    return [
      { agent: 'staff', action: 'scan_upcoming_staffing', dependsOn: [], date: targetDate },
      { agent: 'optimization', action: 'scan_backfill_capacity', dependsOn: [], date: targetDate },
      { agent: 'billing', action: 'scan_prebill_readiness', dependsOn: [], facilityId, date: targetDate }
    ];
  }

  if (table === 'surgeries') {
    if (eventType === 'DELETE' && !eventPayload?.new) {
      return [];
    }

    const row = resolveSurgeryRow(newRow, systemContext);
    const surgeryId = row.id ?? null;
    const targetDate = normalizeDateStr(row.date || today) || today;
    const cptList = extractSurgeryCptCodes(row);
    const primaryCpt = cptList[0] || '';
    const statusLower = String(row.status || '').trim().toLowerCase();
    const payerId = row.primary_payer_id ?? row.payer_id ?? null;
    const payerName = row.payers?.name ?? row.insurance_provider ?? null;
    const durationMinutes = Number(row.duration_minutes || row.durationMinutes || 60);

    if (isCancelledStatus(row)) {
      return [
        {
          agent: 'scheduling',
          action: 'find_backfill_slots',
          dependsOn: [],
          date: targetDate,
          durationMinutes,
          operatingRoomId: row.operating_room_id || null,
          orRoom: row.or_room || null,
          surgeryRefId: surgeryId
        },
        {
          agent: 'optimization',
          action: 'recommend_backfill_candidates',
          dependsOn: ['scheduling'],
          date: targetDate,
          surgeryRefId: surgeryId
        }
      ];
    }

    if (COMPLETED_STATUSES.has(statusLower)) {
      return [
        {
          agent: 'cost',
          action: 'audit_completed_case_margin',
          dependsOn: [],
          surgeryId,
          orRoom: row.or_room || null,
          cptCode: primaryCpt ? { code: primaryCpt } : undefined,
          input: {
            cptCode: primaryCpt || undefined,
            durationMinutes,
            orRoom: row.or_room || undefined,
            suppliesCost: row.supplies_cost ?? undefined,
            implantCost: row.implants_cost ?? undefined,
            grossCharge: row.billed_amount ?? undefined,
            expectedRevenue: row.expected_reimbursement ?? undefined
          }
        },
        {
          agent: 'billing',
          action: 'scrub_completed_case',
          dependsOn: ['cost'],
          surgeryId,
          facilityId,
          date: targetDate,
          cptCodes: cptList,
          payerId,
          payerName,
          billedAmount: row.billed_amount ?? undefined,
          hp_cleared: row.hp_cleared ?? undefined,
          labs_cleared: row.labs_cleared ?? undefined,
          prior_auth_status: row.prior_auth_status ?? undefined
        }
      ];
    }

    // Scheduled / Pending / In-Progress full 7-agent readiness pipeline
    const patientCtx = resolvePatientContext(row, systemContext);
    const rawProcDesc = row.procedure_name || row.procedure || cptList.join(', ') || 'Outpatient Surgical Procedure';
    const procedureDesc = deidentifyTextForAI(String(rawProcDesc));
    const surgeonInput = row.surgeon_id || row.doctor_name || row.doctor || null;
    const startTime = row.start_time || row.startTime || undefined;

    return [
      {
        agent: 'patient',
        action: 'validate_intake_and_clearance',
        dependsOn: [],
        surgeryId,
        date: targetDate,
        patient: patientCtx,
        procedure: {
          description: procedureDesc,
          date: targetDate,
          cptCodes: cptList
        }
      },
      {
        agent: 'cpt',
        action: 'verify_cpt_coding',
        dependsOn: ['patient'],
        surgeon: surgeonInput,
        cptCodes: cptList.length > 0 ? cptList : undefined,
        procedure: {
          description: procedureDesc,
          date: targetDate,
          cptCodes: cptList
        }
      },
      {
        agent: 'cost',
        action: 'estimate_case_margin',
        dependsOn: ['cpt'],
        orRoom: row.or_room || null,
        input: {
          cptCode: primaryCpt || undefined,
          durationMinutes,
          orRoom: row.or_room || undefined,
          suppliesCost: row.supplies_cost ?? undefined,
          implantCost: row.implants_cost ?? undefined,
          grossCharge: row.billed_amount ?? undefined,
          expectedRevenue: row.expected_reimbursement ?? undefined
        }
      },
      {
        agent: 'orTime',
        action: 'predict_or_duration',
        dependsOn: ['cpt'],
        surgeon: surgeonInput,
        cptCode: primaryCpt ? { code: primaryCpt } : undefined
      },
      {
        agent: 'staff',
        action: 'verify_staffing_coverage',
        dependsOn: ['cpt'],
        date: targetDate,
        startTime,
        durationMinutes,
        surgeon: surgeonInput
      },
      {
        agent: 'scheduling',
        action: 'check_schedule_conflicts',
        dependsOn: ['orTime', 'staff'],
        date: targetDate,
        startTime,
        durationMinutes,
        orRoom: row.or_room || null,
        operatingRoomId: row.operating_room_id || null,
        surgeon: surgeonInput
      },
      {
        agent: 'billing',
        action: 'verify_prebill_readiness',
        dependsOn: ['cost'],
        surgeryRefId: surgeryId,
        facilityId,
        date: targetDate,
        cptCodes: cptList,
        payerId,
        payerName,
        billedAmount: row.billed_amount ?? undefined,
        hp_cleared: row.hp_cleared ?? undefined,
        labs_cleared: row.labs_cleared ?? undefined,
        prior_auth_status: row.prior_auth_status ?? undefined
      }
    ];
  }

  if (table === 'claims' || table === 'edi_835_claim_payments') {
    const claimId = newRow.claim_id ?? (table === 'claims' ? newRow.id : null) ?? null;
    const surgeryId = newRow.surgery_id ?? null;
    const dos = normalizeDateStr(newRow.service_date || newRow.remittance_date || today) || today;

    return [
      {
        agent: 'billing',
        action: table === 'edi_835_claim_payments' ? 'reconcile_835_payment' : 'scrub_claim',
        dependsOn: [],
        claimId,
        surgeryId,
        facilityId,
        date: dos,
        payerId: newRow.payer_id || null,
        billedAmount: newRow.total_gross_charge ?? newRow.billed_amount ?? undefined
      }
    ];
  }

  if (table === 'sis_sync_batches') {
    const surgeries = Array.isArray(systemContext?.surgeries) ? systemContext.surgeries : [];
    const batchId = newRow.id ?? newRow.batch_id ?? null;
    const syncedSurgeries = surgeries.filter((s) =>
      (batchId != null && String(s.sis_batch_id || s.sync_batch_id || '') === String(batchId)) ||
      String(s.claim_status || '').toUpperCase() === 'READY_TO_BILL' ||
      String(s.claim_status || '').toUpperCase() === 'DENIED'
    );
    const sampleSurgery = syncedSurgeries[0] || surgeries[0] || null;
    const sampleCpts = sampleSurgery ? extractSurgeryCptCodes(sampleSurgery) : [];

    return [
      {
        agent: 'optimization',
        action: 'post_sync_capacity_scan',
        dependsOn: [],
        date: today
      },
      {
        agent: 'billing',
        action: 'post_sync_billing_scan',
        dependsOn: [],
        facilityId,
        date: normalizeDateStr(sampleSurgery?.date || today) || today,
        cptCodes: sampleCpts,
        payerId: sampleSurgery?.primary_payer_id || sampleSurgery?.payer_id || null,
        billedAmount: sampleSurgery?.billed_amount ?? undefined,
        hp_cleared: sampleSurgery?.hp_cleared ?? undefined,
        labs_cleared: sampleSurgery?.labs_cleared ?? undefined,
        prior_auth_status: sampleSurgery?.prior_auth_status ?? undefined
      }
    ];
  }

  if (table === 'staff_shifts' || table === 'staff_time_off') {
    const targetDate = normalizeDateStr(newRow.shift_date || newRow.start_date || today) || today;
    const surgeries = Array.isArray(systemContext?.surgeries) ? systemContext.surgeries : [];
    const matchingSurgery = surgeries.find(
      (s) => !isCancelledStatus(s) && normalizeDateStr(s.date) === targetDate
    ) || null;

    return [
      {
        agent: 'staff',
        action: 'check_roster_coverage',
        dependsOn: [],
        date: targetDate,
        startTime: matchingSurgery?.start_time || undefined,
        durationMinutes: matchingSurgery?.duration_minutes || 60,
        surgeon: matchingSurgery ? (matchingSurgery.surgeon_id || matchingSurgery.doctor_name || null) : null
      }
    ];
  }

  return [];
}

function buildAlertsFromContext({
  eventPayload = {},
  tasks = [],
  contextJson = {},
  systemContext = {},
  ranAt
}) {
  const table = String(eventPayload?.table || 'PORTFOLIO_SCAN').trim() || 'PORTFOLIO_SCAN';
  const rawRow = eventPayload?.new || eventPayload?.record || {};
  const row = table === 'surgeries' ? resolveSurgeryRow(rawRow, systemContext) : rawRow;
  const patientCtx = table === 'surgeries' ? resolvePatientContext(row, systemContext) : {};
  const surgeryId = row?.id ?? row?.surgery_id ?? contextJson?.billing?.surgeryId ?? null;
  const claimId = row?.claim_id ?? (table === 'claims' ? row?.id : null) ?? contextJson?.billing?.claimId ?? null;
  const safeCaseLabel = formatSafeCaseLabel(row, surgeryId);
  const knownNames = collectKnownPatientNames(row, patientCtx, contextJson);
  const agentPipeline = Array.from(
    new Set(
      (contextJson?.agentHistory || [])
        .filter((h) => h.status === 'completed')
        .map((h) => h.agentName)
        .concat(tasks.map((t) => t.agent))
    )
  );

  const alerts = [];
  const makeAlert = (fields) => ({
    id: fields.id,
    category: fields.category,
    severity: fields.severity,
    title: sanitizeAlertText(fields.title, knownNames, safeCaseLabel),
    message: sanitizeAlertText(fields.message, knownNames, safeCaseLabel),
    count: fields.count ?? 1,
    amount: round2(fields.amount ?? 0),
    targetTab: fields.targetTab,
    actionLabel: fields.actionLabel,
    agentPipeline,
    surgeryId,
    createdAt: ranAt
  });

  // 1. Backfill / Optimization Alerts (especially cancelled cases & sis_sync_batches & portfolio scan)
  const opt = contextJson?.optimization || {};
  const sched = contextJson?.schedule || {};
  const isCancelledEvent = table === 'surgeries' && isCancelledStatus(row);
  if (isCancelledEvent || (opt.scheduledCases && opt.scheduledCases.length > 0 && (table === 'PORTFOLIO_SCAN' || table === 'sis_sync_batches'))) {
    const backfillCandidates = Array.isArray(opt.scheduledCases) ? opt.scheduledCases : [];
    const openSlots = Number(sched.totalOpenSlotsFound ?? sched.feasibleSlots?.length ?? 0);
    const estProfit = round2(opt.totalEstimatedProfit ?? opt.totalProfit ?? 0);

    if (isCancelledEvent || backfillCandidates.length > 0 || openSlots > 0) {
      alerts.push(
        makeAlert({
          id: `rt-agent-backfill-${surgeryId || sched.targetDate || 'portfolio'}`,
          category: NOTIFICATION_CATEGORIES.SYSTEM_SYNC,
          severity: isCancelledEvent ? 'warning' : 'info',
          title: isCancelledEvent
            ? `OR Backfill Opportunity (${safeCaseLabel})`
            : `OR Capacity Backfill Recommendations`,
          message: backfillCandidates.length > 0
            ? `${backfillCandidates.length} standby/waitlist candidate${backfillCandidates.length === 1 ? '' : 's'} matched across ${openSlots || opt.numberOfORs || 1} OR slot(s) (${fmtMoney(estProfit)} projected contribution).`
            : `Cancelled slot detected on ${sched.targetDate || row.date || 'schedule'}; ${openSlots} open OR gap(s) available for waitlist backfill.`,
          count: backfillCandidates.length || openSlots || 1,
          amount: estProfit,
          targetTab: 'cancellations',
          actionLabel: 'Review Backfill Candidates'
        })
      );
    }
  }

  // 2. Billing / Pre-Bill Scrub & Clearance Alerts
  const billing = contextJson?.billing || {};
  if (billing && Object.keys(billing).length > 0) {
    const clearances = billing.clearances || {};
    const authStatus = String(clearances.prior_auth_status || '').toUpperCase();
    const isBlocked =
      billing.paymentStatus === 'scrub_blocked' ||
      Number(billing.fatalErrorsCount || 0) > 0 ||
      clearances.hp_cleared === false ||
      clearances.labs_cleared === false ||
      ['DENIED', 'REJECTED'].includes(authStatus);
    const hasPendingReview =
      Number(billing.warningsCount || 0) > 0 ||
      ['PENDING', 'REQUIRED', 'MISSING'].includes(authStatus);

    const billingCat = table === 'edi_835_claim_payments'
      ? NOTIFICATION_CATEGORIES.CLAIMS_835
      : NOTIFICATION_CATEGORIES.BILLING_AR;
    const targetBillingTab = table === 'edi_835_claim_payments' ? 'edi_835_remittance' : 'claims_model';
    const expectedAmt = round2(billing.expectedReimbursement || billing.billedAmount || 0);

    if (isBlocked) {
      const reasons = [];
      if (clearances.hp_cleared === false) reasons.push('H&P not cleared');
      if (clearances.labs_cleared === false) reasons.push('Labs not cleared');
      if (['DENIED', 'REJECTED'].includes(authStatus)) reasons.push(`Prior Auth ${authStatus}`);
      if (Number(billing.fatalErrorsCount || 0) > 0) reasons.push(`${billing.fatalErrorsCount} scrub error(s)`);
      if (reasons.length === 0) reasons.push('Missing coding or required claim fields');

      alerts.push(
        makeAlert({
          id: `rt-agent-billing-block-${surgeryId || claimId || table}`,
          category: billingCat,
          severity: 'critical',
          title: `Pre-Bill / Clearance Blocked (${safeCaseLabel})`,
          message: `${reasons.join('; ')}. ${expectedAmt > 0 ? `${fmtMoney(expectedAmt)} expected reimbursement held.` : 'Resolve before claim submission.'}`,
          count: Math.max(1, Number(billing.fatalErrorsCount || 0) || reasons.length),
          amount: expectedAmt,
          targetTab: targetBillingTab,
          actionLabel: 'Inspect Claim Readiness'
        })
      );
    } else if (hasPendingReview) {
      alerts.push(
        makeAlert({
          id: `rt-agent-billing-warn-${surgeryId || claimId || table}`,
          category: billingCat,
          severity: 'warning',
          title: `Billing Readiness Review (${safeCaseLabel})`,
          message: authStatus && ['PENDING', 'REQUIRED', 'MISSING'].includes(authStatus)
            ? `Prior authorization is ${authStatus}; ${fmtMoney(expectedAmt)} expected reimbursement pending approval.`
            : `${billing.warningsCount} billing scrub warning(s) flagged on ${safeCaseLabel}.`,
          count: Math.max(1, Number(billing.warningsCount || 0)),
          amount: expectedAmt,
          targetTab: targetBillingTab,
          actionLabel: 'Review Claim Queue'
        })
      );
    } else if ((table === 'claims' || table === 'edi_835_claim_payments') && billing.paymentStatus === 'ready_for_submission') {
      alerts.push(
        makeAlert({
          id: `rt-agent-billing-pass-${claimId || surgeryId || table}`,
          category: billingCat,
          severity: 'success',
          title: table === 'edi_835_claim_payments'
            ? `835 Remittance Reconciled (${safeCaseLabel})`
            : `Claim Scrub Passed (${safeCaseLabel})`,
          message: `${fmtMoney(expectedAmt)} allowable validated with zero fatal scrub errors.`,
          count: 1,
          amount: expectedAmt,
          targetTab: targetBillingTab,
          actionLabel: table === 'edi_835_claim_payments' ? 'Open 835 Remittance' : 'Open Claims Queue'
        })
      );
    }
  }

  // 3. Cost / Margin Alert
  const costs = contextJson?.costs || {};
  if (typeof costs.netProfit === 'number' && costs.netProfit < 0) {
    const loss = Math.abs(round2(costs.netProfit));
    alerts.push(
      makeAlert({
        id: `rt-agent-margin-${surgeryId || costs.cptCode || 'case'}`,
        category: NOTIFICATION_CATEGORIES.BILLING_AR,
        severity: 'warning',
        title: `Negative Projected Margin (${safeCaseLabel})`,
        message: `Estimated case cost (${fmtMoney(costs.totalCost)}) exceeds expected reimbursement (${fmtMoney(costs.expectedRevenue)}) by ${fmtMoney(loss)}.`,
        count: 1,
        amount: loss,
        targetTab: 'case_ledger',
        actionLabel: 'Inspect Case Margin'
      })
    );
  }

  // 4. Staff Roster / Shift / Credential Gap Alert
  const staff = contextJson?.staff || {};
  if (staff && Object.keys(staff).length > 0) {
    const gaps = Array.isArray(staff.coverageGaps) ? staff.coverageGaps : [];
    const shiftConflicts = Array.isArray(staff.shiftConflicts) ? staff.shiftConflicts : [];
    const credIssues = Array.isArray(staff.credentialIssues) ? staff.credentialIssues : [];
    const timeOffConflicts = Array.isArray(staff.timeOffConflicts) ? staff.timeOffConflicts : [];
    const hasStaffIssue = staff.availabilityConfirmed === false || gaps.length > 0 || credIssues.length > 0 || shiftConflicts.length > 0;

    if (hasStaffIssue) {
      const details = [
        gaps.length > 0 ? `Missing roles: ${gaps.join(', ')}` : null,
        credIssues.length > 0 ? `${credIssues.length} credential alert(s)` : null,
        shiftConflicts.length > 0 ? `${shiftConflicts.length} shift conflict(s)` : null,
        timeOffConflicts.length > 0 ? `${timeOffConflicts.length} time-off conflict(s)` : null
      ].filter(Boolean);

      alerts.push(
        makeAlert({
          id: `rt-agent-staff-${surgeryId || staff.targetDate || 'roster'}`,
          category: NOTIFICATION_CATEGORIES.SYSTEM_SYNC,
          severity: (gaps.length > 0 || credIssues.length > 0) ? 'critical' : 'warning',
          title: `Staff Coverage / Roster Gap${staff.targetDate ? ` (${staff.targetDate})` : ''}`,
          message: details.join(' · ') || 'Staff availability check requires coordinator review.',
          count: Math.max(1, gaps.length + credIssues.length + shiftConflicts.length),
          amount: 0,
          targetTab: 'staff_manage',
          actionLabel: 'Review Staff Roster'
        })
      );
    }
  }

  // 5. Scheduling Conflict Alert
  if (sched.conflictsDetected && Array.isArray(sched.conflicts) && sched.conflicts.length > 0) {
    const conflictMsg = sched.conflicts.slice(0, 2).map((c) => c.message).join(' ');
    alerts.push(
      makeAlert({
        id: `rt-agent-schedule-${surgeryId || sched.targetDate || 'or'}`,
        category: NOTIFICATION_CATEGORIES.SYSTEM_SYNC,
        severity: 'critical',
        title: `OR Scheduling Conflict (${safeCaseLabel})`,
        message: conflictMsg,
        count: sched.conflicts.length,
        amount: 0,
        targetTab: 'caselog_scheduling',
        actionLabel: 'Resolve Schedule Conflict'
      })
    );
  }

  // 6. Patient Duplicate Booking Check (ignoring self-match)
  const dup = contextJson?.patient?.duplicateCheck;
  if (dup?.possibleDuplicate && Array.isArray(dup.matchingSurgeryIds)) {
    const otherMatches = surgeryId != null
      ? dup.matchingSurgeryIds.filter((mid) => String(mid) !== String(surgeryId))
      : dup.matchingSurgeryIds;

    if (otherMatches.length > 0) {
      alerts.push(
        makeAlert({
          id: `rt-agent-duplicate-${surgeryId || 'intake'}`,
          category: NOTIFICATION_CATEGORIES.DATA_QUALITY,
          severity: 'warning',
          title: `Potential Duplicate Booking (${safeCaseLabel})`,
          message: `${safeCaseLabel} matches active case(s) ${otherMatches.slice(0, 3).map((id) => `#${id}`).join(', ')} on the schedule.`,
          count: otherMatches.length,
          amount: 0,
          targetTab: 'caselog_scheduling',
          actionLabel: 'Verify Schedule'
        })
      );
    }
  }

  return alerts;
}

/**
 * Executes AgentOrchestrator pipeline for a single realtime DB event without direct DB mutations
 * or patient PHI leakage.
 */
export async function runRealtimeAgentEvent(eventPayload = {}, systemContext = {}) {
  const ranAt = new Date().toISOString();
  const eventTable = String(eventPayload?.table || 'PORTFOLIO_SCAN').trim() || 'PORTFOLIO_SCAN';
  const tasks = determineTasksForRealtimeEvent(eventPayload, systemContext);

  if (tasks.length === 0) {
    return {
      alerts: [],
      contextJson: null,
      warnings: [],
      ranAt,
      eventTable
    };
  }

  const requestId = `RT-${eventTable}-${Date.now()}`;
  const orchestrator = new AgentOrchestrator(requestId, 'realtime_event');
  const contextJson = await orchestrator.executePipeline(tasks, systemContext);

  const alerts = buildAlertsFromContext({
    eventPayload,
    tasks,
    contextJson,
    systemContext,
    ranAt
  });

  return {
    alerts,
    contextJson,
    warnings: Array.isArray(contextJson?.warnings) ? contextJson.warnings : [],
    ranAt,
    eventTable
  };
}

function scorePriorityCase(s) {
  let score = 0;
  const claimSt = String(s?.claim_status || '').toUpperCase();
  if (claimSt === 'DENIED') score += 100;
  if (s?.hp_cleared === false || s?.labs_cleared === false) score += 80;
  if (['DENIED', 'REJECTED', 'PENDING', 'REQUIRED', 'MISSING'].includes(String(s?.prior_auth_status || '').toUpperCase())) {
    score += 60;
  }
  if (claimSt === 'READY_TO_BILL' || claimSt === 'ON_HOLD') score += 50;
  if (Number(s?.expected_reimbursement || 0) > 0 && Number(s?.total_cost || 0) > Number(s?.expected_reimbursement || 0)) {
    score += 40;
  }
  return score;
}

/**
 * Bounded portfolio readiness scan across active upcoming, unbilled/denied, and cancelled cases.
 * Runs in small bounded batches with zero N+1 API storms.
 */
export async function runFacilityReadinessScan(systemContext = {}) {
  const ranAt = new Date().toISOString();
  const surgeries = Array.isArray(systemContext?.surgeries) ? systemContext.surgeries : [];

  const eventsToRun = [
    { table: 'PORTFOLIO_SCAN', eventType: 'PORTFOLIO_SCAN', new: { date: getTodayIsoDate() } }
  ];

  const cancelledCases = surgeries.filter((s) => isCancelledStatus(s));
  const seenCancelDates = new Set();
  for (const c of cancelledCases) {
    const d = normalizeDateStr(c.date) || 'unknown';
    if (seenCancelDates.has(d)) continue;
    seenCancelDates.add(d);
    eventsToRun.push({ table: 'surgeries', eventType: 'UPDATE', new: c, readinessOnly: true });
    if (seenCancelDates.size >= 2) break;
  }

  const activeCandidates = surgeries
    .filter((s) => !isCancelledStatus(s))
    .map((s) => ({ surgery: s, score: scorePriorityCase(s) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  for (const item of activeCandidates) {
    eventsToRun.push({
      table: 'surgeries',
      eventType: 'UPDATE',
      new: item.surgery,
      readinessOnly: true
    });
  }

  const alertsById = new Map();
  const allWarnings = [];
  const BATCH_SIZE = 2;

  for (let i = 0; i < eventsToRun.length; i += BATCH_SIZE) {
    const batch = eventsToRun.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map((ev) => runRealtimeAgentEvent(ev, systemContext).catch((err) => ({
        alerts: [],
        warnings: [err?.message || String(err)]
      })))
    );

    for (const res of results) {
      for (const w of res.warnings || []) {
        if (w && !allWarnings.includes(w)) allWarnings.push(w);
      }
      for (const alert of res.alerts || []) {
        if (alert?.id) alertsById.set(alert.id, alert);
      }
    }
  }

  const alerts = Array.from(alertsById.values()).sort(
    (a, b) => (SEVERITY_PRIORITY[a.severity] ?? 9) - (SEVERITY_PRIORITY[b.severity] ?? 9)
  );

  return {
    alerts,
    scannedCount: eventsToRun.length,
    warnings: allWarnings,
    ranAt
  };
}

/**
 * Creates a debounced, duplicate-safe realtime controller that converts Supabase DB events
 * into live NotificationCenter alerts via AgentOrchestrator.
 */
export function createRealtimeAgentController({
  getSystemContext,
  onAlerts,
  debounceMs = 1200
} = {}) {
  let disposed = false;
  let timerId = null;
  let isFlushing = false;
  const pendingEvents = new Map();
  const seenSignatures = new Map();
  const latestTimestamps = new Map();
  const alertStore = new Map();

  const getSortedAlerts = () =>
    Array.from(alertStore.values()).sort(
      (a, b) => (SEVERITY_PRIORITY[a.severity] ?? 9) - (SEVERITY_PRIORITY[b.severity] ?? 9)
    );

  const emitAlerts = (meta = {}) => {
    if (disposed || typeof onAlerts !== 'function') return;
    onAlerts(getSortedAlerts(), meta);
  };

  const buildEventKey = (ev = {}) => {
    const table = String(ev.table || 'unknown').trim();
    const row = ev.new || ev.old || {};
    const recordId = row.id ?? row.claim_id ?? row.surgery_id ?? row.shift_date ?? row.start_date ?? 'singleton';
    return `${table}:${recordId}`;
  };

  const buildSignature = (ev = {}) => {
    const row = ev.new || ev.old || {};
    return JSON.stringify([
      ev.table || '',
      ev.eventType || '',
      row.id ?? null,
      row.status ?? null,
      row.date ?? null,
      row.start_time ?? null,
      row.duration_minutes ?? null,
      row.surgeon_id ?? null,
      row.operating_room_id ?? null,
      row.cpt_codes ?? null,
      row.claim_status ?? null,
      row.payment_status ?? null,
      row.hp_cleared ?? null,
      row.labs_cleared ?? null,
      row.prior_auth_status ?? null,
      row.updated_at ?? null
    ]);
  };

  async function flush() {
    if (disposed || isFlushing || pendingEvents.size === 0) return getSortedAlerts();

    if (timerId) {
      clearTimeout(timerId);
      timerId = null;
    }

    isFlushing = true;
    const batch = Array.from(pendingEvents.values());
    pendingEvents.clear();

    try {
      const systemContext = typeof getSystemContext === 'function'
        ? (await getSystemContext()) || {}
        : {};

      for (const ev of batch) {
        if (disposed) break;
        const res = await runRealtimeAgentEvent(ev, systemContext);
        for (const alert of res.alerts || []) {
          if (alert?.id) alertStore.set(alert.id, alert);
        }
      }

      const sorted = getSortedAlerts();
      emitAlerts({ ranAt: new Date().toISOString(), processedCount: batch.length });
      return sorted;
    } finally {
      isFlushing = false;
      if (!disposed && pendingEvents.size > 0) {
        scheduleFlush();
      }
    }
  }

  function scheduleFlush() {
    if (disposed) return;
    if (timerId) clearTimeout(timerId);
    timerId = setTimeout(() => {
      timerId = null;
      flush().catch((err) => {
        console.warn('realtimeAgentController flush warning:', err?.message || err);
      });
    }, Math.max(0, Number(debounceMs) || 0));
  }

  function enqueueEvent(eventPayload) {
    if (disposed || !eventPayload || !eventPayload.table) return false;
    const key = buildEventKey(eventPayload);
    const ts = eventPayload.commitTimestamp ? Date.parse(eventPayload.commitTimestamp) : NaN;

    if (!Number.isNaN(ts)) {
      const prevTs = latestTimestamps.get(key);
      if (prevTs !== undefined && ts < prevTs) {
        return false; // Out-of-order stale event
      }
      latestTimestamps.set(key, ts);
    }

    const sig = buildSignature(eventPayload);
    if (seenSignatures.get(key) === sig) {
      return false; // Duplicate burst noise
    }
    seenSignatures.set(key, sig);

    pendingEvents.set(key, eventPayload);
    scheduleFlush();
    return true;
  }

  async function triggerScan() {
    if (disposed) return [];
    const systemContext = typeof getSystemContext === 'function'
      ? (await getSystemContext()) || {}
      : {};
    const res = await runFacilityReadinessScan(systemContext);
    for (const alert of res.alerts || []) {
      if (alert?.id) alertStore.set(alert.id, alert);
    }
    const sorted = getSortedAlerts();
    emitAlerts({ ranAt: res.ranAt, scannedCount: res.scannedCount });
    return sorted;
  }

  function clearAlerts() {
    alertStore.clear();
    emitAlerts({ cleared: true });
  }

  function dispose() {
    disposed = true;
    if (timerId) {
      clearTimeout(timerId);
      timerId = null;
    }
    pendingEvents.clear();
  }

  return {
    enqueueEvent,
    flush,
    triggerScan,
    getAlerts: getSortedAlerts,
    clearAlerts,
    dispose
  };
}

// Wave 4 Report Providers (PR-131..PR-141):
// Covers remaining CAPTURED-data operational, compliance, and SIS data-integrity inventory items
// without duplicating existing engines or fabricating uncaptured upstream fields.
import { kpi, table, chart } from '../dataset/reportDocument.js';
import * as F from '../dataset/caseFields.js';
import { groupBy, pct, sumMetric, val } from './context.js';
import { r2, cols, usdText } from './common.js';
import { orUtilization } from './performance.js';
import { proForma } from './finance.js';

const performed = (ctx) => ctx.inScope.filter((r) => r.f.lifecycle.include);
const caseMinutes = (r) => F.actualMinutes(r.s) ?? F.scheduledMinutes(r.s);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// PR-131 (D16): Facility Productivity — AVAILABLE
export function facilityProductivity(ctx) {
  const P = performed(ctx);
  const or = orUtilization(ctx);
  const days = new Set(P.map((r) => r.dos).filter(Boolean)).size;
  const rows = groupBy(P, (r) => (F.operatingRoom(r.s) ? `OR ${F.operatingRoom(r.s)}` : 'Unassigned OR')).map(([room, rr]) => {
    const occMin = rr.reduce((a, r) => a + (caseMinutes(r) ?? 0) + (F.turnoverMinutes(r.s) ?? 0), 0);
    const hrs = occMin / 60;
    const rev = sumMetric(rr, 'recognizedRevenue').value;
    const cm = sumMetric(rr, 'contributionMargin').value;
    const roomDays = new Set(rr.map((r) => r.dos).filter(Boolean)).size;
    return {
      room,
      cases: rr.length,
      operating_days: roomDays,
      cases_per_day: roomDays ? r2(rr.length / roomDays) : null,
      occupied_hours: r2(hrs),
      rev_per_or_hour: hrs > 0 && rev !== null ? r2(rev / hrs) : null,
      cm_per_or_hour: hrs > 0 && cm !== null ? r2(cm / hrs) : null,
    };
  }).sort((a, b) => b.cases - a.cases);
  const totHrs = rows.reduce((a, r) => a + (r.occupied_hours || 0), 0);
  const totRev = sumMetric(P, 'recognizedRevenue').value;
  const t = table(
    'byRoom',
    'Facility productivity by operating room',
    cols(
      'room|Room',
      'cases|Cases|integer|sum',
      'operating_days|Active days|integer',
      'cases_per_day|Cases / day|number',
      'occupied_hours|Occupied hours|number|sum',
      'rev_per_or_hour|Revenue / OR hr|currency',
      'cm_per_or_hour|Contribution / OR hr|currency'
    ),
    rows
  );
  return {
    kpis: [
      kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('casesPerDay', 'Cases per operating day', days ? r2(P.length / days) : null, 'number', days ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('occupiedHours', 'Occupied OR hours', r2(totHrs), 'number', 'ACTUAL'),
      kpi('revPerOrHour', 'Revenue / OR hour', totHrs > 0 && totRev !== null ? r2(totRev / totHrs) : null, 'currency', totHrs > 0 && totRev !== null ? 'EXPECTED' : 'UNAVAILABLE'),
    ],
    sections: [chart('byRoomChart', 'Cases per operating room', 'bar', rows.map((x) => x.room), [{ name: 'Cases', values: rows.map((x) => x.cases) }]), t],
    assumptions: or.assumptions || [],
    executiveSummary: [`${P.length} performed cases across ${days} operating day(s) (${r2(totHrs)} occupied OR hours).`],
    missingData: [],
  };
}

// PR-132 (D19): Operating Room Bottleneck Analysis — AVAILABLE
export function orBottleneckAnalysis(ctx) {
  const P = performed(ctx);
  const rows = groupBy(P, (r) => {
    const rm = F.operatingRoom(r.s) ? `OR ${F.operatingRoom(r.s)}` : 'Unassigned OR';
    const d = r.dos ? new Date(`${r.dos}T12:00:00Z`) : null;
    const dow = d && !Number.isNaN(d.getTime()) ? WEEKDAYS[d.getUTCDay()] : 'Unknown';
    return `${rm}||${dow}`;
  }).map(([k, rr]) => {
    const [room, day_of_week] = k.split('||');
    const surgMin = rr.reduce((a, r) => a + (caseMinutes(r) ?? 0), 0);
    const turnVals = rr.map((r) => F.turnoverMinutes(r.s)).filter((v) => v !== null);
    const turnMin = turnVals.reduce((a, b) => a + b, 0);
    return {
      room,
      day_of_week,
      cases: rr.length,
      surgical_hours: r2(surgMin / 60),
      avg_turnover_min: turnVals.length ? r2(turnMin / turnVals.length) : null,
      total_occupied_hours: r2((surgMin + turnMin) / 60),
    };
  }).sort((a, b) => b.total_occupied_hours - a.total_occupied_hours);
  const peak = rows[0] || null;
  const t = table(
    'bottlenecks',
    'OR workload & bottleneck distribution (Room × Day of Week)',
    cols(
      'room|Room',
      'day_of_week|Day',
      'cases|Cases|integer|sum',
      'surgical_hours|Surgical hrs|number|sum',
      'avg_turnover_min|Avg turnover (min)|number',
      'total_occupied_hours|Occupied hrs|number|sum'
    ),
    rows
  );
  return {
    kpis: [
      kpi('slotsAnalyzed', 'Room × Day slots', rows.length, 'integer', 'ACTUAL'),
      kpi('peakHours', 'Peak slot occupied hrs', peak ? peak.total_occupied_hours : null, 'number', peak ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('totalCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
    ],
    sections: [t],
    executiveSummary: [peak ? `Highest-load slot: ${peak.room} on ${peak.day_of_week} (${peak.cases} cases, ${peak.total_occupied_hours} occupied hrs).` : 'No performed cases in period for bottleneck analysis.'],
    missingData: [],
  };
}

// PR-133 (D10): Surgical Schedule Delays — PARTIALLY_AVAILABLE (requires actual_start_time)
export function surgicalScheduleDelays(ctx) {
  const P = performed(ctx);
  const toMins = (t) => {
    const s = String(t || '').trim();
    const m = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2]);
    const mer = m[3] ? m[3].toUpperCase() : null;
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  };
  const evaluated = P.map((r) => {
    const sch = toMins(r.s?.start_time);
    const act = toMins(r.s?.actual_start_time);
    return { r, delay: sch !== null && act !== null ? act - sch : null };
  }).filter((x) => x.delay !== null);

  const delayed5 = evaluated.filter((x) => x.delay > 5);
  const delayed15 = evaluated.filter((x) => x.delay > 15);
  const avgDelay = evaluated.length ? r2(evaluated.reduce((a, x) => a + x.delay, 0) / evaluated.length) : null;
  const rows = groupBy(evaluated, (x) => (F.operatingRoom(x.r.s) ? `OR ${F.operatingRoom(x.r.s)}` : 'Unassigned OR')).map(([room, xx]) => ({
    room,
    evaluated_cases: xx.length,
    delayed_over_5m: xx.filter((x) => x.delay > 5).length,
    delayed_over_15m: xx.filter((x) => x.delay > 15).length,
    avg_delay_min: r2(xx.reduce((a, x) => a + x.delay, 0) / xx.length),
  }));
  const t = table('byRoom', 'Schedule start variance by OR', cols('room|Room', 'evaluated_cases|Evaluated cases|integer|sum', 'delayed_over_5m|Delayed >5m|integer|sum', 'delayed_over_15m|Delayed >15m|integer|sum', 'avg_delay_min|Avg delay (min)|number'), rows);
  return {
    kpis: [
      kpi('evaluatedCases', 'Cases with actual start', evaluated.length, 'integer', 'ACTUAL'),
      kpi('delayedOver5m', 'Delayed >5 min', evaluated.length ? delayed5.length : null, 'integer', evaluated.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('delayedOver15m', 'Delayed >15 min', evaluated.length ? delayed15.length : null, 'integer', evaluated.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('avgDelayMin', 'Avg start variance (min)', avgDelay, 'minutes', avgDelay !== null ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [t],
    executiveSummary: [evaluated.length ? `${delayed5.length} of ${evaluated.length} cases started >5 min after scheduled time (avg ${avgDelay} min).` : 'Schedule delay metrics unavailable: actual_start_time is not populated on surgeries.'],
    missingData: evaluated.length === 0 ? [{ metric: 'actual_start_time', reason: 'Actual wheels-in / start timestamps are not populated on surgeries.' }] : [],
    completeness: evaluated.length === 0 ? 'UNAVAILABLE' : 'COMPLETE',
  };
}

// PR-134 (D15): Staffing Utilization — PARTIALLY_AVAILABLE (room staffing windows vs occupied hours; nurse roster hours external)
export function staffingUtilization(ctx) {
  const or = orUtilization(ctx);
  const byRoomSec = (or.sections || []).find((s) => s.id === 'byRoom');
  const rows = (byRoomSec?.rows || []).map((r) => ({
    room: r.room,
    staffed_hours: r.available_minutes !== null && r.available_minutes !== undefined ? r2(r.available_minutes / 60) : null,
    occupied_hours: r2((r.occupied_minutes ?? 0) / 60),
    utilization_pct: r.utilization_pct ?? null,
    cases: r.cases ?? 0,
  }));
  const availKpi = or.kpis?.find((k) => k.id === 'availableMinutes');
  const totAvailMin = availKpi?.value ?? null;
  const totOccMin = or.kpis?.find((k) => k.id === 'occupiedMinutes')?.value ?? 0;
  const totStaffed = totAvailMin !== null ? r2(totAvailMin / 60) : null;
  const totOcc = r2(totOccMin / 60);
  const availBasis = availKpi?.basis || 'ACTUAL';
  return {
    kpis: [
      kpi('staffedHours', 'Staffed room hours', totStaffed, 'number', totStaffed !== null ? availBasis : 'UNAVAILABLE'),
      kpi('occupiedHours', 'Occupied OR hours', totOcc, 'number', 'ACTUAL'),
      kpi('staffedUtilPct', 'Room staffing utilization %', totStaffed > 0 ? pct(totOccMin, totAvailMin) : null, 'percent', totStaffed > 0 ? availBasis : 'UNAVAILABLE'),
    ],
    sections: [table('byRoom', 'Staffed room window utilization', cols('room|Room', 'cases|Cases|integer|sum', 'staffed_hours|Staffed hrs|number|sum', 'occupied_hours|Occupied hrs|number|sum', 'utilization_pct|Utilization %|percent'), rows)],
    assumptions: or.assumptions || [],
    executiveSummary: [totStaffed ? `Occupied ${totOcc} of ${totStaffed} staffed room hours (${pct(totOccMin, totAvailMin)}%).` : 'Staffed room windows not configured; showing occupied OR hours only.'],
    missingData: [{ metric: 'Staffing roster / payroll hours', reason: 'Measured from room_staffing_windows; individual RN/tech shift hours are external.' }],
    completeness: 'PARTIAL',
  };
}

// PR-135 (D17): Capacity Forecasting — PARTIALLY_AVAILABLE
export function capacityForecasting(ctx) {
  const P = performed(ctx);
  const futureScheduled = ctx.all.filter((r) => !r.f.lifecycle.include && String(r.s?.status || '').toLowerCase() === 'scheduled' && r.dos && r.dos > ctx.asOf);
  const histMin = P.reduce((a, r) => a + (caseMinutes(r) ?? 0), 0);
  const futMin = futureScheduled.reduce((a, r) => a + (caseMinutes(r) ?? 0), 0);
  const rows = [
    { horizon: 'Performed in period (ACTUAL)', cases: P.length, surgical_hours: r2(histMin / 60), basis: 'ACTUAL' },
    { horizon: `Future scheduled (> ${ctx.asOf}, PROJECTED)`, cases: futureScheduled.length, surgical_hours: r2(futMin / 60), basis: 'PROJECTED' },
  ];
  return {
    kpis: [
      kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('futureScheduledCases', 'Future scheduled cases', futureScheduled.length, 'integer', 'PROJECTED'),
      kpi('futureScheduledHours', 'Future scheduled OR hrs', r2(futMin / 60), 'number', 'PROJECTED'),
    ],
    sections: [table('capacity', 'Actual vs future scheduled OR capacity', cols('horizon|Horizon', 'cases|Cases|integer', 'surgical_hours|Scheduled/Actual hrs|number', 'basis|Basis'), rows)],
    executiveSummary: [`${futureScheduled.length} future scheduled cases (${r2(futMin / 60)} OR hrs) on books after ${ctx.asOf}.`],
    missingData: [{ metric: 'Target block capacity & expansion assumptions', reason: 'Future capacity reflects currently booked surgeries only.' }],
    completeness: 'PARTIAL',
  };
}

// PR-136 (H20): Strategic Expansion Scenario Analysis — REQUIRES_ADDITIONAL_DATA
export function strategicExpansionScenario(ctx) {
  const pf = proForma(ctx);
  const annualSec = (pf.sections || []).find((s) => s.id === 'annual');
  const yr1 = annualSec?.rows?.[1] || annualSec?.rows?.[0] || null;
  const baseRev = yr1?.revenue ?? null;
  const baseEbitda = yr1?.ebitda ?? null;
  const yr1DirectCost = yr1?.directCost ?? yr1?.direct_cost ?? null;
  const cmRatio = yr1 && yr1.revenue > 0 && yr1DirectCost !== null && yr1DirectCost !== undefined
    ? (yr1.revenue - yr1DirectCost) / yr1.revenue
    : null;
  const ebitdaPlus10 = baseEbitda !== null
    ? r2(cmRatio !== null && baseRev !== null ? baseEbitda + (baseRev * 0.1 * cmRatio) : baseEbitda * 1.1)
    : null;
  const ebitdaPlus20 = baseEbitda !== null
    ? r2(cmRatio !== null && baseRev !== null ? baseEbitda + (baseRev * 0.2 * cmRatio) : baseEbitda * 1.2)
    : null;
  const rows = baseRev !== null ? [
    { scenario: 'Baseline (Year 1 Pro Forma)', volume_lift_pct: 0, projected_revenue: r2(baseRev), projected_ebitda: baseEbitda !== null ? r2(baseEbitda) : null, basis: 'PROJECTED' },
    { scenario: 'Expansion +10% Case Volume', volume_lift_pct: 10, projected_revenue: r2(baseRev * 1.1), projected_ebitda: ebitdaPlus10, basis: 'PROJECTED' },
    { scenario: 'Expansion +20% Case Volume (+1 OR)', volume_lift_pct: 20, projected_revenue: r2(baseRev * 1.2), projected_ebitda: ebitdaPlus20, basis: 'PROJECTED' },
  ] : [];
  return {
    kpis: [
      kpi('baseRevenue', 'Year 1 baseline revenue', baseRev, 'currency', baseRev !== null ? 'PROJECTED' : 'UNAVAILABLE'),
      kpi('plus20Revenue', '+20% expansion revenue', baseRev !== null ? r2(baseRev * 1.2) : null, 'currency', baseRev !== null ? 'PROJECTED' : 'UNAVAILABLE'),
    ],
    sections: [table('scenarios', 'Strategic expansion scenarios (PROJECTED)', cols('scenario|Scenario', 'volume_lift_pct|Volume lift %|percent', 'projected_revenue|Projected revenue|currency', 'projected_ebitda|Projected EBITDA|currency', 'basis|Basis'), rows)],
    executiveSummary: [baseRev !== null ? `Modeled +10% and +20% expansion scenarios from approved Year 1 Pro Forma baseline (${usdText(baseRev)}).` : 'Expansion scenarios unavailable: configure proForma assumptions and OpEx in Financial Inputs Center.'],
    missingData: pf.missingData || [],
    completeness: baseRev !== null ? 'PARTIAL' : 'UNAVAILABLE',
  };
}

// PR-137 (I9): Compliance-Related Reporting — PARTIALLY_AVAILABLE
export function complianceReporting(ctx) {
  const P = performed(ctx);
  const C = ctx.inScope.filter((r) => r.f.lifecycle.reason === 'CANCELLED');
  const hp = P.filter((r) => r.s?.hp_cleared === true).length;
  const labs = P.filter((r) => r.s?.labs_cleared === true).length;
  const cancelWithReason = C.filter((r) => Boolean(r.s?.cancellation_reason || r.s?.cancel_reason)).length;
  const rows = [
    { control: 'Pre-op H&P clearance recorded', compliant: hp, total: P.length, rate_pct: pct(hp, P.length) },
    { control: 'Pre-op Labs clearance recorded', compliant: labs, total: P.length, rate_pct: pct(labs, P.length) },
    { control: 'Cancelled cases with documented reason', compliant: cancelWithReason, total: C.length, rate_pct: pct(cancelWithReason, C.length) },
  ];
  return {
    kpis: [
      kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('hpCompliancePct', 'H&P compliance %', pct(hp, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
      kpi('labsCompliancePct', 'Labs compliance %', pct(labs, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [table('controls', 'Internal clinical & scheduling compliance controls', cols('control|Control', 'compliant|Compliant|integer', 'total|Applicable|integer', 'rate_pct|Compliance %|percent'), rows)],
    executiveSummary: [`Evaluated 3 internal compliance controls across ${P.length} performed and ${C.length} cancelled cases.`],
    missingData: [{ metric: 'External QAPI / AAAHC / OSHA / HIPAA logs', reason: 'External regulatory incident & accreditation logs are not captured in surgeries.' }],
    completeness: 'PARTIAL',
  };
}

// PR-138 (J4): Extraction Completeness — AVAILABLE
const isMissingVal = (v) => v === null || v === undefined || String(v).trim() === '' || v === F.UNKNOWN;
export function extractionCompleteness(ctx) {
  const all = ctx.all;
  const fields = [
    ['Date of service (date)', (r) => Boolean(r.dos)],
    ['Operating room (or_room)', (r) => Boolean(F.operatingRoom(r.s))],
    ['Surgeon mapped', (r) => !isMissingVal(F.surgeonName(r.s))],
    ['Insurance payer mapped', (r) => !isMissingVal(F.payerName(r.s))],
    ['CPT codes present', (r) => F.cptCodes(r.s).length > 0],
    ['Gross charges (billed_amount)', (r) => val(r.f.grossCharges) !== null],
    ['Expected reimbursement', (r) => val(r.f.expectedReimbursement) !== null],
    ['Case duration (minutes)', (r) => caseMinutes(r) !== null],
  ];
  const rows = fields.map(([field, fn]) => {
    const ok = all.filter(fn).length;
    return { field, populated: ok, missing: all.length - ok, total: all.length, completeness_pct: pct(ok, all.length) ?? 0 };
  });
  const overall = rows.length ? r2(rows.reduce((a, r) => a + r.completeness_pct, 0) / rows.length) : null;
  return {
    kpis: [
      kpi('totalCases', 'Extracted cases', all.length, 'integer', 'ACTUAL'),
      kpi('overallCompletenessPct', 'Extraction completeness %', overall, 'percent', overall !== null ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [table('fields', 'SIS extraction field-level completeness', cols('field|Field', 'populated|Populated|integer', 'missing|Missing|integer', 'total|Total|integer', 'completeness_pct|Completeness %|percent'), rows)],
    executiveSummary: [`Average extraction completeness is ${overall ?? 'unavailable'}% across ${fields.length} canonical fields (${all.length} cases).`],
    missingData: [],
  };
}

// PR-139 (J5): Missing Records — AVAILABLE
export function missingRecordsReport(ctx) {
  const P = performed(ctx);
  const missingCore = P.filter((r) => !F.operatingRoom(r.s) || F.cptCodes(r.s).length === 0 || isMissingVal(F.payerName(r.s)) || isMissingVal(F.surgeonName(r.s)) || val(r.f.grossCharges) === null);
  const rows = missingCore.slice(0, 100).map((r) => ({
    case_id: F.caseId(r.s),
    date: r.dos,
    missing_fields: [
      !F.operatingRoom(r.s) ? 'or_room' : null,
      F.cptCodes(r.s).length === 0 ? 'cpt_codes' : null,
      isMissingVal(F.payerName(r.s)) ? 'payer' : null,
      isMissingVal(F.surgeonName(r.s)) ? 'surgeon' : null,
      val(r.f.grossCharges) === null ? 'billed_amount' : null,
    ].filter(Boolean).join(', '),
  }));
  const t = table('missing', 'Performed cases missing core extracted fields', cols('case_id|Case ID', 'date|DOS', 'missing_fields|Missing fields'), rows);
  t.detail = true;
  return {
    kpis: [
      kpi('performedCases', 'Performed cases', P.length, 'integer', 'ACTUAL'),
      kpi('casesMissingFields', 'Cases with missing fields', missingCore.length, 'integer', 'ACTUAL'),
      kpi('completePct', 'Core record completeness %', pct(P.length - missingCore.length, P.length), 'percent', P.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [t],
    executiveSummary: [`${missingCore.length} of ${P.length} performed cases are missing one or more core extracted fields.`],
    missingData: [],
  };
}

// PR-140 (J6): Duplicate Records — AVAILABLE
export function duplicateRecordsReport(ctx) {
  const seenSig = new Map();
  const dupRows = [];
  for (const r of ctx.all) {
    const sig = `${r.dos || ''}|${F.surgeonName(r.s)}|${F.cptCodes(r.s)[0] || ''}|${val(r.f.grossCharges) ?? ''}|${F.operatingRoom(r.s) || ''}`;
    if (seenSig.has(sig)) {
      dupRows.push({
        case_id: F.caseId(r.s),
        duplicate_of: seenSig.get(sig),
        date: r.dos,
        surgeon: F.surgeonName(r.s),
        primary_cpt: F.cptCodes(r.s)[0] || 'None',
        billed_amount: val(r.f.grossCharges),
      });
    } else {
      seenSig.set(sig, F.caseId(r.s));
    }
  }
  const t = table('duplicates', 'Potential duplicate surgical case signatures', cols('case_id|Case ID', 'duplicate_of|Matches Case ID', 'date|DOS', 'surgeon|Surgeon', 'primary_cpt|Primary CPT', 'billed_amount|Gross charges|currency'), dupRows.slice(0, 100));
  t.detail = true;
  return {
    kpis: [
      kpi('totalCases', 'Cases scanned', ctx.all.length, 'integer', 'ACTUAL'),
      kpi('duplicateCandidates', 'Potential duplicate rows', dupRows.length, 'integer', 'ACTUAL'),
      kpi('uniqueRatePct', 'Unique signature rate %', pct(ctx.all.length - dupRows.length, ctx.all.length), 'percent', ctx.all.length ? 'ACTUAL' : 'UNAVAILABLE'),
    ],
    sections: [t],
    executiveSummary: [`Scanned ${ctx.all.length} cases; found ${dupRows.length} potential duplicate signature(s) (same DOS, surgeon, primary CPT, OR, and charge).`],
    missingData: [],
  };
}

// PR-141 (J1, J2, J3, J14, J15, J17, J22): SIS Extraction & Sync Audit — PARTIALLY_AVAILABLE
export function sisExtractionAudit(ctx) {
  const byMonth = groupBy(ctx.all.filter((r) => r.dos), (r) => r.dos.slice(0, 7)).map(([month, rr]) => ({
    month,
    imported_cases: rr.length,
    performed: rr.filter((r) => r.f.lifecycle.include).length,
    cancelled: rr.filter((r) => r.f.lifecycle.reason === 'CANCELLED').length,
  })).sort((a, b) => a.month.localeCompare(b.month));
  const t = table('byMonth', 'Imported SIS case volume by month', cols('month|Month', 'imported_cases|Imported cases|integer|sum', 'performed|Performed|integer|sum', 'cancelled|Cancelled / excluded|integer|sum'), byMonth);
  return {
    kpis: [
      kpi('importedCases', 'Imported cases in facility', ctx.all.length, 'integer', 'ACTUAL'),
      kpi('monthsCovered', 'Months synchronized', byMonth.length, 'integer', 'ACTUAL'),
    ],
    sections: [t],
    executiveSummary: [`${ctx.all.length} synchronized surgical cases across ${byMonth.length} month(s).`],
    missingData: [{ metric: 'sis_sync_batches job log', reason: 'Batch-level extraction job telemetry (sis_sync_batches / sis_provenance_ledger) is not attached to case-only report context.' }],
    completeness: 'PARTIAL',
  };
}

// Shared Migration 187 SQL Dataset Loader (Phase 4D Step 1).
// Queries the RLS-enforced views (vw_case_financials_base, vw_ar_aging_base,
// vw_or_utilization_base, vw_surgeon_allocation_base, vw_dq_integrity_checks) with
// facility isolation, date bounds, and server-side pagination. Fails closed on error:
// never silently falls back to mock data or browser defaults.

export const ALLOWED_REPORTING_VIEWS = new Set([
  'vw_case_financials_base',
  'vw_ar_aging_base',
  'vw_or_utilization_base',
  'vw_surgeon_allocation_base',
  'vw_dq_integrity_checks',
]);

/** Unique row key per view within a facility; keeps paging stable. The surgeon view is aggregated and has no surgery_id. */
const viewRowKey = (viewName) => (viewName === 'vw_surgeon_allocation_base' ? 'surgeon_id' : 'surgery_id');

/** Maps a vw_case_financials_base SQL row into the canonical shape expected by financialMetricEngine. */
export function mapSqlBaseRowToEngineCase(r) {
  const raw = r.raw_json || {};
  return {
    ...raw,
    id: r.surgery_id ?? raw.id,
    facility_id: r.facility_id ?? raw.facility_id,
    surgeon_id: r.surgeon_id ?? raw.surgeon_id,
    date: r.dos ?? raw.date,
    status: r.status_lc ?? raw.status,
    is_probono: Boolean(r.is_probono ?? raw.is_probono),
    doctor_name: r.surgeon_name ?? raw.doctor_name,
    payer: r.payer_name ?? raw.payer,
    specialty: r.specialty ?? raw.specialty,
    or_room: r.or_room ?? raw.or_room,
    claim_status: r.claim_status ?? raw.claim_status,
    payment_status: r.payment_status ?? raw.payment_status,
    remittance_date: r.remittance_date ?? raw.remittance_date,
    billed_amount: r.gross_charges ?? raw.billed_amount,
    expected_reimbursement: r.expected_reimbursement ?? raw.expected_reimbursement,
    insurance_paid: r.insurance_paid ?? raw.insurance_paid,
    patient_paid: r.patient_paid ?? raw.patient_paid,
    insurance_pending: r.recorded_insurance_pending ?? raw.insurance_pending,
    patient_balance: r.recorded_patient_balance ?? raw.patient_balance,
    implants_cost: r.implants_cost ?? raw.implants_cost,
    supplies_cost: r.supplies_cost ?? raw.supplies_cost,
    duration_minutes: r.scheduled_minutes ?? raw.duration_minutes,
    actual_duration_minutes: r.actual_minutes ?? raw.actual_duration_minutes,
    turnover_time: r.turnover_minutes ?? raw.turnover_time,
    _sqlProvenance: {
      view: 'vw_case_financials_base',
      facilityTimezone: r.facility_timezone,
      revenueBasis: r.revenue_basis,
      refunds: r.refunds,
      recoupments: r.recoupments,
    },
  };
}

/**
 * Fetches all rows from a Migration 187 view with facility isolation and pagination.
 * Fails closed: throws/returns { ok: false, error } on query failure; never returns mock data.
 */
export async function fetchReportingView(client, viewName, {
  facilityId,
  startDate = null,
  endDate = null,
  pageSize = 1000,
  dateColumn = 'dos',
} = {}) {
  if (!ALLOWED_REPORTING_VIEWS.has(viewName)) {
    return { ok: false, reason: 'INVALID_VIEW', error: `Unknown reporting view: ${viewName}`, rows: [] };
  }
  if (!facilityId) {
    return { ok: false, reason: 'FACILITY_REQUIRED', error: 'facilityId is required for reporting queries.', rows: [] };
  }
  if (!client || typeof client.from !== 'function') {
    return { ok: false, reason: 'NO_DATABASE_CLIENT', error: 'Database client unavailable.', rows: [] };
  }

  const allRows = [];
  let from = 0;
  while (true) {
    let q = client.from(viewName).select('*').eq('facility_id', facilityId);
    if (startDate && dateColumn) q = q.gte(dateColumn, startDate);
    if (endDate && dateColumn) q = q.lte(dateColumn, endDate);
    if (typeof q.order === 'function') {
      if (dateColumn) q = q.order(dateColumn, { ascending: true });
      q = q.order(viewRowKey(viewName), { ascending: true });
    }
    if (typeof q.range === 'function') q = q.range(from, from + pageSize - 1);

    const { data, error } = await q;
    if (error) {
      return { ok: false, reason: 'QUERY_FAILED', view: viewName, error: error.message || String(error), rows: [] };
    }
    const batch = Array.isArray(data) ? data : [];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return {
    ok: true,
    view: viewName,
    facilityId,
    count: allRows.length,
    rows: viewName === 'vw_case_financials_base' ? allRows.map(mapSqlBaseRowToEngineCase) : allRows,
  };
}

/**
 * Loads all 5 Migration 187 reporting views for an authorized facility in parallel.
 * Fails closed if any view query fails (never falls back to mock data).
 */
export async function loadFacilityReportingBundle(client, { facilityId, startDate = null, endDate = null } = {}) {
  const specs = [
    ['cases', 'vw_case_financials_base', 'dos'],
    ['arAging', 'vw_ar_aging_base', 'dos'],
    ['orUtilization', 'vw_or_utilization_base', 'dos'],
    ['surgeonAllocation', 'vw_surgeon_allocation_base', null],
    ['dqIntegrity', 'vw_dq_integrity_checks', 'dos'],
  ];
  const results = await Promise.all(
    specs.map(([, view, dateColumn]) => fetchReportingView(client, view, { facilityId, startDate, endDate, dateColumn }))
  );
  const failed = results.find((r) => !r.ok);
  if (failed) {
    return { ok: false, reason: failed.reason, error: failed.error, view: failed.view, views: {} };
  }
  const views = Object.fromEntries(specs.map(([key], idx) => [key, results[idx].rows]));
  return {
    ok: true,
    facilityId,
    counts: Object.fromEntries(specs.map(([key], idx) => [key, results[idx].count])),
    views,
  };
}

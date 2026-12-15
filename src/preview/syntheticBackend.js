// SYNTHETIC PREVIEW ONLY. In-memory stand-in for the Supabase RPCs the Report Center calls, used by the
// isolated preview (vite.preview.config.js aliases src/lib/supabase.js to this file). It holds only
// generated synthetic data, never contacts a network, and refuses to load in a production build.
// Rules mirror migrations 181/183/184 (role levels, author cannot approve, facility membership) so the
// screens behave as they will against the real database; the real rules are enforced in SQL only.
import { SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { reportCases, syntheticBlocks } from '../../tests/reporting/_fixtures.mjs';
import { canRoleAccess } from '../reporting/reportAccess.js';
import { getReportRegistry } from '../reporting/registry/reportRegistry.js';
import { INPUT_BY_KEY, canEditDomain, canApproveDomain } from '../reporting/inputs/catalog.js';

if (import.meta.env?.PROD) throw new Error('Synthetic preview backend must never be bundled into a production build.');

export const FACILITIES = [
  { id: SEED.FAC_A, name: 'Synthetic ASC North (synthetic)', timezone: 'America/New_York' },
  { id: SEED.FAC_B, name: 'Synthetic ASC South (synthetic)', timezone: 'America/Phoenix' },
];
export const USERS = [
  { id: 'syn-finance', name: 'Fiona Finance (synthetic)', role: 'finance', facilities: [SEED.FAC_A] },
  { id: 'syn-cfo', name: 'Carl CFO (synthetic)', role: 'cfo', facilities: [SEED.FAC_A] },
  { id: 'syn-admin', name: 'Ada Facility Admin (synthetic)', role: 'facility_admin', facilities: [SEED.FAC_A] },
  { id: 'syn-scheduler', name: 'Sam Scheduler (synthetic)', role: 'scheduler', facilities: [SEED.FAC_A] },
  { id: 'syn-director', name: 'Dana Clinical Director (synthetic)', role: 'clinical_director', facilities: [SEED.FAC_A] },
  { id: 'syn-viewer', name: 'Vic Viewer (synthetic)', role: 'viewer', facilities: [SEED.FAC_A] },
  { id: 'syn-adminB', name: 'Bo Admin, South only (synthetic)', role: 'facility_admin', facilities: [SEED.FAC_B] },
];
let current = USERS[1];
export const setPreviewUser = (id) => { current = USERS.find((u) => u.id === id) || current; };
export const previewUser = () => current;
const member = (fac) => current.facilities.includes(fac);

// The shared fixture pays every PAID claim in full, so PR-11 would have nothing to show. Here every 12th
// PAID claim is short-paid by 10% of the insurer's payment (exact reductions kept for the test).
export const SHORT_PAID = new Map();
let paidSeen = 0;
export const CASES = reportCases().map((c) => {
  if (c.claim_status !== 'PAID' || !(c.insurance_paid > 0) || (paidSeen++) % 12 !== 0) return c;
  const paid = Math.round(c.insurance_paid * 90) / 100;
  SHORT_PAID.set(c.id, Math.round((c.insurance_paid - paid) * 100) / 100);
  return { ...c, insurance_paid: paid };
});
export const casesFor = (fac) => (member(fac) ? CASES.filter((c) => c.facility_id === fac) : []);

// ---- financial / operational input store (183/184 semantics) --------------------------------------
let seq = 0;
const now = () => new Date().toISOString();
const inputs = [];
const events = [];
const ev = (fac, action, row, details = {}) => events.unshift({ id: `ev${++seq}`, facility_id: fac, action, actor_role: current.role,
  input_id: row?.id, lineage_id: row?.lineage_id, created_at: now(), details: { key: row?.input_key, label: row?.label || undefined, ...details } });
function seedRow(fac, key, value, extra = {}) {
  const id = `in${++seq}`;
  const r = { id, lineage_id: id, version: 1, facility_id: fac, input_key: key, value_numeric: Array.isArray(value) ? null : value,
    value_json: Array.isArray(value) ? value : null, unit: INPUT_BY_KEY[key].unit, currency: 'USD', effective_date: '2025-01-01',
    classification: INPUT_BY_KEY[key].assumptionOnly ? 'ASSUMPTION' : 'ACTUAL', source: 'GENERAL_LEDGER', source_reference: 'Synthetic preview seed',
    status: 'APPROVED', created_by: 'syn-finance', modified_by: 'syn-finance', approved_by: 'syn-cfo', approved_at: '2025-01-02T12:00:00Z',
    created_at: '2025-01-01T12:00:00Z', label: null, ...extra };
  inputs.push(r);
  return r;
}
(function seed() {
  const A = SEED.FAC_A;
  const a = { classification: 'ASSUMPTION', source: 'BOARD_APPROVED_PLAN' };
  for (let y = 2025; y <= 2026; y += 1) for (let m = 1; m <= 12; m += 1) {
    const ms = `${y}-${String(m).padStart(2, '0')}`;
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const p = { period_start: `${ms}-01`, period_end: end, effective_date: `${ms}-01` };
    seedRow(A, 'OPEX_PAYROLL', 250000, p); seedRow(A, 'OPEX_RENT', 60000, p); seedRow(A, 'OPEX_ADMINISTRATIVE', 50000, p);
    seedRow(A, 'OPEX_EQUIPMENT', 30000, p); seedRow(A, 'OPEX_UTILITIES', 20000, p);
    seedRow(A, 'BUDGET_RECOGNIZED_REVENUE', 1200000, { ...p, source: 'BUDGET_MODULE' }); seedRow(A, 'BUDGET_DIRECT_CLINICAL_COST', 300000, { ...p, source: 'BUDGET_MODULE' });
    seedRow(A, 'BUDGET_OPERATING_EXPENSES', 400000, { ...p, source: 'BUDGET_MODULE' });
    seedRow(A, 'DEBT_INTEREST_EXPENSE', 9000, { ...p, source: 'LOAN_AGREEMENT' });
  }
  seedRow(A, 'CASH_BANK_BALANCE', 650000, { label: 'Operating', source: 'BANK_STATEMENT', effective_date: '2026-12-01' });
  seedRow(A, 'CASH_BANK_BALANCE', 100000, { label: 'Payroll', source: 'BANK_STATEMENT', effective_date: '2026-12-01' });
  seedRow(A, 'CASH_WEEKLY_DISBURSEMENTS', 95000, a);
  seedRow(A, 'COLLECTION_INSURANCE_CURVE', [0.12, 0.1, 0.09, 0.08, 0.07, 0.06, 0.05, 0.04, 0.04, 0.03, 0.03, 0.02, 0.02], a);
  seedRow(A, 'COLLECTION_PATIENT_CURVE', Array(13).fill(0.02), a);
  seedRow(A, 'COLLECTION_SCHEDULED_CASE_LAG_WEEKS', 5, a);
  seedRow(A, 'DEBT_OUTSTANDING', 1800000, { label: 'Synthetic bank loan', source: 'LOAN_AGREEMENT', effective_date: '2026-12-01' });
  [6, 5, 5, 4, 4].forEach((g, i) => seedRow(A, 'FORECAST_REVENUE_GROWTH_PCT', g, { ...a, forecast_year: i + 1 }));
  [3, 3, 3, 3, 3].forEach((g, i) => seedRow(A, 'FORECAST_OPEX_GROWTH_PCT', g, { ...a, forecast_year: i + 1 }));
  [250000, 150000, 150000, 400000, 150000].forEach((g, i) => seedRow(A, 'CAPEX_PLANNED', g, { ...a, forecast_year: i + 1 }));
  seedRow(A, 'FORECAST_WORKING_CAPITAL_PCT', 12, a); seedRow(A, 'TAX_RATE_PCT', 25, a);
  seedRow(A, 'VALUATION_DISCOUNT_RATE_PCT', 10, a); seedRow(A, 'VALUATION_DISCOUNT_RATE_PCT', 15, { ...a, label: 'high' });
  seedRow(A, 'VALUATION_TERMINAL_GROWTH_PCT', 2.5, a);
  seedRow(A, 'VALUATION_EXIT_MULTIPLE', 6, a); seedRow(A, 'VALUATION_EXIT_MULTIPLE', 8, { ...a, label: 'high' });
  seedRow(A, 'VALUATION_SCENARIO_ADJUSTMENT_PCT', -2, { ...a, label: 'CONSERVATIVE' });
  seedRow(A, 'VALUATION_SCENARIO_ADJUSTMENT_PCT', 1.5, { ...a, label: 'OPTIMISTIC' });
  seedRow(A, 'OPS_TURNOVER_MINUTES', 25, { ...a, label: '*', created_by: 'syn-scheduler', approved_by: 'syn-director' });
  // Two items waiting for approval, to demonstrate the workflow.
  seedRow(A, 'OPEX_INSURANCE', 18000, { period_start: '2026-12-01', period_end: '2026-12-31', effective_date: '2026-12-01', status: 'PENDING_APPROVAL', approved_by: null, approved_at: null });
  seedRow(A, 'OPS_PLANNED_ROOM_HOURS_PER_DAY', 10, { ...a, status: 'PENDING_APPROVAL', created_by: 'syn-scheduler', modified_by: 'syn-scheduler', approved_by: null, approved_at: null });
}());

const domainOf = (key) => INPUT_BY_KEY[key]?.domain || 'FINANCIAL';
const canRead = (key) => domainOf(key) === 'OPERATIONAL' || canRoleAccess(current.role, { accessLevel: 'FINANCIAL' });
const fail = (reason) => ({ ok: false, reason });

const RPC = {
  fn_fin_inputs_list: ({ p_facility_id }) => (member(p_facility_id) ? inputs.filter((r) => r.facility_id === p_facility_id && canRead(r.input_key)) : null),
  fn_fin_input_history: ({ p_facility_id }) => (member(p_facility_id) ? events.filter((e) => e.facility_id === p_facility_id && canRead(e.details.key)) : null),
  fn_fin_inputs_effective: ({ p_facility_id, p_as_of }) => {
    if (!member(p_facility_id)) return null;
    const t = p_as_of || now();
    return inputs.filter((r) => r.facility_id === p_facility_id && canRead(r.input_key) && r.approved_at && r.approved_at <= t
      && (r.status === 'APPROVED' || (r.status === 'SUPERSEDED' && r.superseded_at > t))).map((r) => ({ ...r, status: 'APPROVED' }));
  },
  fn_fin_input_save: ({ p_facility_id, p_input: i }) => {
    if (!member(p_facility_id)) return fail('NOT_A_FACILITY_MEMBER');
    if (!INPUT_BY_KEY[i.input_key]) return fail('UNKNOWN_INPUT_KEY');
    if (!canEditDomain(current.role, domainOf(i.input_key))) return fail(domainOf(i.input_key) === 'OPERATIONAL' ? 'OPS_EDITOR_ROLE_REQUIRED' : 'FINANCE_EDITOR_ROLE_REQUIRED');
    if (INPUT_BY_KEY[i.input_key].assumptionOnly && i.classification === 'ACTUAL') return fail('FORECAST_MUST_BE_ASSUMPTION');
    const prev = i.supersedes_id ? inputs.find((r) => r.id === i.supersedes_id) : null;
    const id = `in${++seq}`;
    const r = { ...i, id, lineage_id: prev?.lineage_id || id, version: prev ? prev.version + 1 : 1, supersedes_id: prev?.id || null, facility_id: p_facility_id,
      value_numeric: i.value_numeric === '' || i.value_numeric === undefined ? null : Number(i.value_numeric), unit: INPUT_BY_KEY[i.input_key].unit,
      status: 'DRAFT', created_by: current.id, modified_by: current.id, created_at: now(), approved_by: null, approved_at: null };
    inputs.push(r); ev(p_facility_id, 'SAVE', r);
    return { ok: true, id };
  },
  fn_fin_input_submit: ({ p_input_id }) => {
    const r = inputs.find((x) => x.id === p_input_id);
    if (!r || !member(r.facility_id)) return fail('NOT_FOUND');
    if (!canEditDomain(current.role, domainOf(r.input_key))) return fail('FINANCE_EDITOR_ROLE_REQUIRED');
    if (r.status !== 'DRAFT') return fail('INVALID_STATE');
    r.status = 'PENDING_APPROVAL'; ev(r.facility_id, 'SUBMIT', r);
    return { ok: true };
  },
  fn_fin_input_review: ({ p_input_id, p_decision, p_reason }) => {
    const r = inputs.find((x) => x.id === p_input_id);
    if (!r || !member(r.facility_id)) return fail('NOT_FOUND');
    if (!canApproveDomain(current.role, domainOf(r.input_key))) return fail(domainOf(r.input_key) === 'OPERATIONAL' ? 'OPS_APPROVER_ROLE_REQUIRED' : 'FINANCE_APPROVER_ROLE_REQUIRED');
    if (r.created_by === current.id || r.modified_by === current.id) { ev(r.facility_id, 'DENIED', r, { reason: 'AUTHOR_CANNOT_APPROVE' }); return fail('AUTHOR_CANNOT_APPROVE'); }
    if (r.status !== 'PENDING_APPROVAL') return fail('INVALID_STATE');
    if (p_decision === 'REJECT') {
      if (!p_reason) return fail('REJECTION_REASON_REQUIRED');
      r.status = 'REJECTED'; r.review_reason = p_reason; ev(r.facility_id, 'REJECT', r, { reason: p_reason });
      return { ok: true };
    }
    inputs.filter((x) => x.lineage_id === r.lineage_id && x.status === 'APPROVED').forEach((x) => { x.status = 'SUPERSEDED'; x.superseded_at = now(); ev(x.facility_id, 'SUPERSEDE', x); });
    r.status = 'APPROVED'; r.approved_by = current.id; r.approved_at = now(); ev(r.facility_id, 'APPROVE', r);
    return { ok: true };
  },
  fn_fin_input_import: ({ p_facility_id, p_file_name, p_rows }) => {
    if (!member(p_facility_id)) return fail('NOT_A_FACILITY_MEMBER');
    const results = (p_rows || []).map((i) => RPC.fn_fin_input_save({ p_facility_id, p_input: i }));
    const bad = results.find((x) => !x.ok);
    if (bad) return { ok: false, reason: bad.reason, detail: `${p_file_name}: ${bad.reason}` };
    ev(p_facility_id, 'IMPORT', null, { file: p_file_name, rows: results.length });
    return { ok: true, inserted: results.length, skipped: 0 };
  },
  fn_ops_schedule: ({ p_facility_id, p_start, p_end }) => {
    if (!member(p_facility_id)) return { ok: false, reason: 'NOT_A_FACILITY_MEMBER' };
    const fc = CASES.filter((c) => c.facility_id === p_facility_id);
    const rooms = [...new Set(fc.map((c) => String(c.or_room)))].sort();
    const room_days = [];
    for (let t = Date.parse(p_start); t <= Date.parse(p_end); t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      rooms.forEach((room) => room_days.push({ room, date, available_minutes: 600, source: 'STAFFING_WINDOW' })); // synthetic cases run seven days a week
    }
    const blocks = syntheticBlocks(fc.map((c) => ({ ...c, facility_id: SEED.FAC_A })), p_start, p_end)
      .map((b) => ({ ...b, released_minutes: 0, closed: false }));
    return { ok: true, start: p_start, end: p_end, generated_at: now(), rooms: rooms.map((r) => ({ room: r })), room_days, blocks };
  },
  // ---- export authorization (178 semantics; patient-identifying columns are always refused here) ----
  fn_authorize_export: ({ p_facility_id, p_export_type }) => (member(p_facility_id)
    ? { allowed: true, phi_allowed: false, role: current.role, export_type: p_export_type }
    : { allowed: false, phi_allowed: false, reason: 'NOT_A_FACILITY_MEMBER' }),
  // ---- report center (181 semantics) ----
  fn_authorize_report: ({ p_facility_id, p_report_id, p_include_phi }) => {
    const def = getReportRegistry().find((r) => r.reportId === p_report_id);
    if (!def) return { allowed: false, phi_allowed: false, reason: 'UNKNOWN_REPORT' };
    if (!member(p_facility_id)) return { allowed: false, phi_allowed: false, reason: 'NOT_A_FACILITY_MEMBER' };
    if (!canRoleAccess(current.role, def)) return { allowed: false, phi_allowed: false, role: current.role, reason: 'ROLE_NOT_PERMITTED' };
    return { allowed: true, phi_allowed: false, role: current.role, report_id: p_report_id, access_level: def.accessLevel, include_phi: Boolean(p_include_phi) && false };
  },
  fn_record_report_run: (p) => {
    const run = { execution_id: `run${++seq}`, execution_code: `SYN-${seq}`, report_id: p.p_report_id, report_version: p.p_report_version,
      calculation_version: p.p_calculation_version, export_format: p.p_export_format, status: p.p_succeeded ? 'SUCCEEDED' : 'FAILED',
      data_quality_status: p.p_completeness, period_start: p.p_period_start, period_end: p.p_period_end, dataset_as_of: p.p_as_of,
      row_count: p.p_row_count, phi_included: false, generated_by: current.name, error_message: p.p_error, file_name: p.p_file_name,
      byte_size: p.p_byte_size, content_checksum_sha256: p.p_content_sha256, created_at: now(), facility_id: p.p_facility_id };
    runs.unshift(run);
    return { recorded: true, execution_id: run.execution_id };
  },
  fn_list_report_runs: ({ p_facility_id, p_limit }) => (member(p_facility_id) ? runs.filter((r) => r.facility_id === p_facility_id
    && canRoleAccess(current.role, getReportRegistry().find((d) => d.reportId === r.report_id) || { accessLevel: 'OPERATIONAL' })).slice(0, p_limit || 50) : null),
};
const runs = [];

export const supabase = {
  async rpc(name, args) {
    const fn = RPC[name];
    if (!fn) return { data: null, error: { message: `Not available in synthetic preview: ${name}` } };
    const data = fn(args || {});
    return data === null ? { data: null, error: { message: 'permission denied (synthetic preview)' } } : { data, error: null };
  },
};
export const db = { async logExportAuditEvent(e) { auditLog.unshift({ ...e, at: now(), user: current.name }); return { ok: true }; } };
export const auditLog = [];
export default supabase;

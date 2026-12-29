// Client for the facility financial input store (migration 183). Every operation is an RPC; the
// database decides who may read, edit, approve or import. The browser keeps no financial inputs.
import { toReportConfig } from './toReportConfig.js';

let injected = null;
/** Tests inject a fake Supabase client; the app uses the shared one. */
export function setFinancialInputClient(c) { injected = c; }
async function client() {
  if (injected) return injected;
  const mod = await import('../../lib/supabase.js');
  return mod.supabase || mod.default || null;
}

async function rpc(name, args) {
  const c = await client();
  if (!c?.rpc) return { ok: false, reason: 'BACKEND_UNAVAILABLE' };
  try {
    const { data, error } = await c.rpc(name, args);
    if (error) return { ok: false, reason: 'RPC_ERROR', detail: error.message };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, reason: 'RPC_ERROR', detail: String(e?.message || e) };
  }
}
const unwrap = (r) => (r.ok ? (r.data && typeof r.data === 'object' && 'ok' in r.data ? r.data : { ok: true, data: r.data }) : r);

export const listInputs = async (facilityId) => {
  const r = await rpc('fn_fin_inputs_list', { p_facility_id: facilityId });
  return r.ok ? { ok: true, rows: r.data || [] } : r;
};
export const inputHistory = async (facilityId, lineageId = null) => {
  const r = await rpc('fn_fin_input_history', { p_facility_id: facilityId, p_lineage_id: lineageId });
  return r.ok ? { ok: true, events: r.data || [] } : r;
};
export const saveInput = async (facilityId, input) => unwrap(await rpc('fn_fin_input_save', { p_facility_id: facilityId, p_input: input }));
export const submitInput = async (id) => unwrap(await rpc('fn_fin_input_submit', { p_input_id: id }));
export const reviewInput = async (id, decision, reason = null) => unwrap(await rpc('fn_fin_input_review', { p_input_id: id, p_decision: decision, p_reason: reason }));
export const importInputs = async (facilityId, { fileName, sha256, mapping, rows }) => unwrap(await rpc('fn_fin_input_import', {
  p_facility_id: facilityId, p_file_name: fileName, p_file_sha256: sha256, p_mapping: mapping, p_rows: rows,
}));

/**
 * Report config from the inputs approved as of `asOfTimestamp` (default now). When the store is
 * unreachable the config is empty, so financial lines report UNAVAILABLE rather than stale values.
 */
export async function loadReportConfig(facilityId, { asOf, asOfTimestamp = null } = {}) {
  if (!facilityId) return { ok: false, reason: 'NO_FACILITY', config: {}, lineage: [] };
  const args = { p_facility_id: facilityId };
  if (asOfTimestamp) args.p_as_of = asOfTimestamp;
  const r = await rpc('fn_fin_inputs_effective', args);
  if (!r.ok) return { ...r, config: {}, lineage: [] };
  return { ok: true, ...toReportConfig(r.data || [], { asOf }) };
}

export function describeInputError(reason) {
  return ({
    BACKEND_UNAVAILABLE: 'The secure financial input store is currently unavailable.',
    NO_FACILITY: 'Select an active facility before viewing or saving financial inputs.',
    RPC_ERROR: 'Could not reach the secure financial input store. Please retry.',
    FINANCE_EDITOR_ROLE_REQUIRED: 'Only finance, CFO or administrator roles can enter financial inputs.',
    FINANCE_APPROVER_ROLE_REQUIRED: 'Only CFO or administrator roles can approve financial inputs.',
    AUTHOR_CANNOT_APPROVE: 'An input must be approved by someone other than its author.',
    FORWARD_LOOKING_INPUT_MUST_BE_ASSUMPTION: 'Forecast and valuation inputs must be classified as ASSUMPTION.',
    OPEN_VERSION_EXISTS: 'A newer draft or pending version of this input already exists.',
    PERIOD_MUST_BE_ONE_CALENDAR_MONTH: 'Monthly inputs must cover exactly one calendar month.',
    GL_ACCOUNT_REQUIRED: '"Other" operating expenses need a general ledger account.',
    SOURCE_REQUIRED: 'Choose the source of this figure.',
    CLASSIFICATION_REQUIRED: 'Classify the figure as ACTUAL or ASSUMPTION.',
    REJECTION_REASON_REQUIRED: 'Give a reason for the rejection.',
  })[reason] || `Request refused (${reason || 'unknown'}).`;
}

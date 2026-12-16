// Field accessors over public.surgeries rows (snake_case) as loaded by the app, tolerant of the
// column variants found in the codebase. Missing values return null; nothing is invented.

const str = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
const numOrNull = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export const caseId = (s) => (s?.id ?? s?.surgery_id ?? null);
export const dateOfService = (s) => str(s?.date ?? s?.dos)?.slice(0, 10) ?? null;
export const facilityId = (s) => str(s?.facility_id);
export const surgeonName = (s) => str(s?.doctor_name) ?? str(s?.surgeon_name);
export const specialty = (s) => str(s?.specialty) ?? str(s?.specialty_code);
export const payerName = (s) => str(s?.payer_name) ?? str(s?.payer) ?? str(s?.insurance_provider) ?? str(s?.insurance);
export const payerClass = (s) => str(s?.payer_type) ?? str(s?.payer_category);
export const procedureName = (s) => str(s?.procedure_name);
export const operatingRoom = (s) => {
  const v = s?.or_room ?? s?.operating_room_id ?? s?.operating_room ?? null;
  return v === null || v === undefined || v === '' ? null : String(v);
};
export const caseStatus = (s) => str(s?.status);
export const claimStatus = (s) => (str(s?.claim_status)?.toUpperCase() ?? null);
export const paymentStatusField = (s) => (str(s?.payment_status)?.toUpperCase() ?? null);
export const scheduledMinutes = (s) => numOrNull(s?.duration_minutes) ?? numOrNull(s?.scheduled_duration_minutes);
export const actualMinutes = (s) => numOrNull(s?.actual_duration_minutes);
export const turnoverMinutes = (s) => numOrNull(s?.turnover_time);
export const remittanceDate = (s) => str(s?.remittance_date)?.slice(0, 10) ?? null;
export const implantCost = (s) => numOrNull(s?.implants_cost);
export const supplyCost = (s) => numOrNull(s?.supplies_cost);

/** CPT codes as an ordered, de-duplicated array; accepts text[] or a comma/semicolon list. */
export function cptCodes(s) {
  const raw = s?.cpt_codes ?? s?.cpt_code ?? s?.primary_cpt ?? null;
  if (raw === null || raw === undefined) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,;|]/);
  const out = [];
  list.map((c) => String(c).trim()).filter(Boolean).forEach((c) => { if (!out.includes(c)) out.push(c); });
  return out;
}

/**
 * Surgeons attributed to the case with shares. Uses case_surgeons rows when present
 * ({ surgeon_name | name, attribution_percentage | share }), otherwise the single surgeon.
 */
export function attributedSurgeons(s) {
  const rows = Array.isArray(s?.case_surgeons) ? s.case_surgeons.filter(Boolean) : [];
  if (rows.length) {
    return rows.map((r) => ({
      surgeonId: r.surgeon_id ?? r.surgeonId ?? r.surgeon_name ?? r.name,
      name: str(r.surgeon_name) ?? str(r.name) ?? 'Unattributed',
      share: numOrNull(r.attribution_percentage) ?? numOrNull(r.share),
    }));
  }
  const name = surgeonName(s);
  return [{ surgeonId: s?.surgeon_id ?? name ?? 'Unattributed', name: name ?? 'Unattributed', share: 1 }];
}

export const UNKNOWN = 'Not recorded';

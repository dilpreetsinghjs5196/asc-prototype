// Authoritative operational settings for reports (migration 184). Actual schedules come from the
// facility's OR / staffing / closure / block tables via fn_ops_schedule; planning assumptions come
// from approved OPERATIONAL inputs. Nothing operational is kept in the browser.
let injected = null;
export function setOperationalClient(c) { injected = c; }
async function client() {
  if (injected) return injected;
  const mod = await import('../../lib/supabase.js');
  return mod.supabase || mod.default || null;
}

/**
 * fn_ops_schedule result -> report config fragment.
 *   roomAvailability: { [room]: { [date]: minutes | null } }   null = no staffing window (unavailable)
 *   blockSchedule:    [{ date, room, surgeon, minutes }]       minutes net of released time; closed days excluded
 */
export function toOperationalConfig(schedule) {
  if (!schedule?.ok) return {};
  const roomAvailability = {};
  (schedule.room_days || []).forEach((d) => {
    (roomAvailability[String(d.room)] ||= {})[String(d.date).slice(0, 10)] = d.available_minutes === null || d.available_minutes === undefined ? null : Number(d.available_minutes);
  });
  const blockSchedule = (schedule.blocks || []).filter((b) => !b.closed).map((b) => ({
    date: String(b.date).slice(0, 10), room: String(b.room), surgeon: b.surgeon,
    surgeonId: b.surgeon_id ?? b.surgeonId ?? null,
    specialty: b.specialty ?? b.specialty_code ?? null,
    minutes: Math.max(0, Number(b.minutes) - Number(b.released_minutes || 0)), releasedMinutes: Number(b.released_minutes || 0),
  })).filter((b) => b.minutes > 0);
  return {
    roomAvailability, blockSchedule,
    operationalSource: { kind: 'FACILITY_SCHEDULE', start: schedule.start, end: schedule.end, generatedAt: schedule.generated_at, rooms: (schedule.rooms || []).length },
  };
}

export async function loadOperationalConfig(facilityId, period) {
  const c = await client();
  if (!facilityId || !c?.rpc) return { ok: false, reason: 'BACKEND_UNAVAILABLE', config: {} };
  try {
    const { data, error } = await c.rpc('fn_ops_schedule', { p_facility_id: facilityId, p_start: period.start, p_end: period.end });
    if (error) return { ok: false, reason: 'RPC_ERROR', detail: error.message, config: {} };
    if (!data?.ok) return { ok: false, reason: data?.reason || 'UNAVAILABLE', config: {} };
    return { ok: true, config: toOperationalConfig(data) };
  } catch (e) {
    return { ok: false, reason: 'RPC_ERROR', detail: String(e?.message || e), config: {} };
  }
}

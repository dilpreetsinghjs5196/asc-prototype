// Implant scans must never invent traceability data or report a failed save as saved.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.VITE_SUPABASE_ANON_KEY = 'synthetic-test-key';

// Fake PostgREST: no network access. Each test sets the handler.
let handler;
const requests = [];
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url || input));
  const table = url.pathname.split('/').pop();
  const body = init.body ? JSON.parse(init.body) : null;
  requests.push({ table, method: init.method || 'GET', body });
  const { status = 200, json = null } = handler(table, body) || {};
  return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
};

const { caseImplantUsageService: service, createScanDraft, buildScanPayload } =
  await import('../src/lib/caseImplantUsageService.js');

const FACILITY = 'f0000000-0000-4000-8000-0000000000a1';
const draftFor = (code, extra = {}) =>
  ({ ...createScanDraft(service.parseUdiBarcode(code), code, 7), ...extra });
const complete = { device_name: 'Tibial Tray', lot_number: 'L1', sourcing_channel: 'BILL_ONLY' };

test('a scan draft contains only what the barcode held', () => {
  const draft = draftFor('(01)00888888123475');
  assert.equal(draft.udi_di, '00888888123475');
  for (const field of ['device_name', 'manufacturer', 'catalog_number', 'lot_number', 'serial_number',
    'expiration_date', 'sourcing_channel', 'unit_cost', 'charge_amount']) {
    assert.equal(draft[field], '', `${field} must be blank`);
  }
});

test('lot or serial, name and sourcing are required; blanks become null', () => {
  assert.throws(() => buildScanPayload(draftFor('X', { ...complete, device_name: ' ' })), /device name/);
  assert.throws(() => buildScanPayload(draftFor('X', { ...complete, lot_number: ' ' })), /lot or serial/);
  assert.throws(() => buildScanPayload(draftFor('X', { ...complete, sourcing_channel: '' })), /sourced/);
  assert.throws(() => buildScanPayload(draftFor('X', { ...complete, unit_cost: '-1' })), /Unit cost/);
  const payload = buildScanPayload(draftFor('X', complete));
  assert.equal(payload.serial_number, null);
  assert.equal(payload.expiration_date, null);
  assert.equal(payload.unit_cost, null);
});

test('GS1 expiry day 00 is the last day of the month, and impossible dates are left blank', () => {
  assert.equal(service.parseUdiBarcode('(01)00888888123475(17)280200').expiration_date, '2028-02-29');
  assert.equal(service.parseUdiBarcode('(01)00888888123475(17)281399').expiration_date, null);
});

test('a rejected save throws, and the device does not appear afterwards', async () => {
  handler = () => ({ status: 400, json: { message: 'permission denied' } });
  const payload = { ...buildScanPayload(draftFor('X', complete)), facility_id: FACILITY };
  await assert.rejects(service.recordImplantUsage(payload), /permission denied/);
  handler = () => ({ json: [] });
  assert.deepEqual(await service.getCaseDevices(7), []);
});

test('reads never substitute sample implants when the database is empty or failing', async () => {
  handler = () => ({ json: [] });
  assert.deepEqual(await service.getCaseDevices(1042), []);
  handler = () => ({ status: 500, json: { message: 'database down' } });
  await assert.rejects(service.getCaseDevices(1042), /database down/);
});

test('a save omits generated columns, keeps cost unknown, and reports scan log failure', async () => {
  requests.length = 0;
  handler = (table, body) => {
    if (table === 'case_devices') return { status: 201, json: body };
    if (table === 'case_implant_scans') return { status: 400, json: { message: 'scan log refused' } };
    return { json: { success: true } };
  };
  const payload = { ...buildScanPayload(draftFor('X', complete)), facility_id: FACILITY };
  const saved = await service.recordImplantUsage(payload);
  const row = requests.find((r) => r.table === 'case_devices' && r.method === 'POST').body;
  assert.ok(!('total_cost' in row) && !('total_charge' in row) && !('raw_scan_payload' in row));
  assert.equal(row.verified_acquisition_cost, null);
  assert.equal(row.lot_number, 'L1');
  assert.match(saved.warnings[0], /scan log refused/);
});

test('recall search, correction and lock failures throw instead of using sample data', async () => {
  handler = () => ({ status: 400, json: { message: 'search broke' } });
  await assert.rejects(service.searchRecalledCases({ facilityId: FACILITY, lotNumber: 'LOT-7712B' }), /search broke/);
  await assert.rejects(service.closeCaseImplantDocumentation(7), /search broke/);
  await assert.rejects(service.unlockCaseImplantDocumentation(7, null, 'valid reason'), /search broke/);
  await assert.rejects(service.getDeviceAmendments('x'), /search broke/);
  await assert.rejects(service.submitDeviceAmendment('x', {
    fieldName: 'lot_number', newValue: 'L2', reasonCode: 'INCORRECT_LOT_SERIAL', justification: 'long enough text'
  }), /search broke/);
  handler = () => ({ status: 404, json: { code: 'PGRST202', message: 'not found' } });
  await assert.rejects(service.closeCaseImplantDocumentation(7), /migration 195/);
  handler = () => ({ json: [] });
  assert.deepEqual(await service.searchRecalledCases({ facilityId: FACILITY, lotNumber: 'LOT-7712B' }), []);
});

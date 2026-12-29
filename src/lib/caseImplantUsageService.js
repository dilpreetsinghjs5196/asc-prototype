import { supabase, db } from './supabase.js';
import { ENV } from './env.js';

/**
 * ==============================================================================
 * MODULE: caseImplantUsageService.js
 * PHASE: 59 - Case Implant Usage
 * DESCRIPTION: Authoritative client-side service layer for recording actual
 *              intra-operative medical device consumption, UDI DI/PI decoding,
 *              granular quantity balancing, clinical waste attribution,
 *              two-person post-closure amendments, and recall traceability.
 * ==============================================================================
 */

export const SOURCING_CHANNELS = Object.freeze([
  'FACILITY_OWNED',
  'VENDOR_CONSIGNMENT',
  'BILL_ONLY',
  'EMERGENCY_COURIER',
  'LOANER_TRAY'
]);

export const SOURCING_CHANNEL_METADATA = Object.freeze({
  FACILITY_OWNED: {
    label: 'Facility Owned',
    description: 'Procured and owned in ASC perpetual inventory prior to procedure.',
    badgeClass: 'badge-owned'
  },
  VENDOR_CONSIGNMENT: {
    label: 'Vendor Consignment',
    description: 'On-site vendor stock; ownership and invoice triggered upon implantation.',
    badgeClass: 'badge-consignment'
  },
  BILL_ONLY: {
    label: 'Bill-Only (PO Needed)',
    description: 'Brought into OR by vendor representative; requires immediate post-op PO creation.',
    badgeClass: 'badge-bill-only'
  },
  EMERGENCY_COURIER: {
    label: 'Emergency Courier',
    description: 'Direct courier delivery from local hospital or distributor depot during case.',
    badgeClass: 'badge-courier'
  },
  LOANER_TRAY: {
    label: 'Loaner Tray / Set',
    description: 'Loaned instrument/implant set sterilized and verified for specialized construct.',
    badgeClass: 'badge-loaner'
  }
});

export const WASTE_REASONS = Object.freeze([
  'DROPPED_ON_FIELD',
  'CONTAMINATED_OPENED_NOT_USED',
  'SIZING_TRIAL_DISCARD',
  'DEFECTIVE_OUT_OF_PACKAGE',
  'EXPIRED_ON_FIELD',
  'PACKAGING_BREACH',
  'SURGEON_CHANGE_OF_MIND',
  'OTHER_WASTE'
]);

export const WASTE_REASON_METADATA = Object.freeze({
  DROPPED_ON_FIELD: {
    label: 'Dropped on Sterile Floor',
    defaultLiability: 'FACILITY_EXPENSE',
    requiresNotes: false
  },
  CONTAMINATED_OPENED_NOT_USED: {
    label: 'Contaminated (Opened & Unused)',
    defaultLiability: 'FACILITY_EXPENSE',
    requiresNotes: false
  },
  SIZING_TRIAL_DISCARD: {
    label: 'Sizing Trial / Mismatch',
    defaultLiability: 'FACILITY_EXPENSE',
    requiresNotes: false
  },
  DEFECTIVE_OUT_OF_PACKAGE: {
    label: 'Defective Out of Package',
    defaultLiability: 'VENDOR_REPLACEMENT_CREDIT',
    requiresNotes: true
  },
  EXPIRED_ON_FIELD: {
    label: 'Expired on Field',
    defaultLiability: 'FACILITY_EXPENSE',
    requiresNotes: true
  },
  PACKAGING_BREACH: {
    label: 'Sterile Packaging Breach',
    defaultLiability: 'VENDOR_REPLACEMENT_CREDIT',
    requiresNotes: true
  },
  SURGEON_CHANGE_OF_MIND: {
    label: 'Intra-Op Technique Change',
    defaultLiability: 'FACILITY_EXPENSE',
    requiresNotes: false
  },
  OTHER_WASTE: {
    label: 'Other Operational Waste',
    defaultLiability: 'FACILITY_EXPENSE',
    requiresNotes: true
  }
});

export const WASTE_LIABILITIES = Object.freeze([
  'FACILITY_EXPENSE',
  'VENDOR_REPLACEMENT_CREDIT',
  'CONSIGNMENT_EXEMPT',
  'PATIENT_SAFETY_WRITE_OFF'
]);

export const AMENDMENT_REASON_CODES = Object.freeze([
  'TRANSCRIPTION_ERROR',
  'INCORRECT_LOT_SERIAL',
  'VENDOR_INVOICE_DISCREPANCY',
  'UNRECORDED_WASTE_DISPOSITION',
  'SUBSTITUTION_MISALIGNMENT',
  'POST_OP_IMPLANT_EXCHANGE',
  'REGULATORY_RECALL_CORRECTION',
  'OTHER_AMENDMENT'
]);

export const UNITS_OF_MEASURE = Object.freeze([
  'EA',
  'PACK',
  'SET',
  'KIT',
  'BOX',
  'VIAL'
]);

// ==============================================================================
// BASELINE TEST FIXTURES (OFFLINE / HARNESS SUPPORT)
// ==============================================================================

const NAPLES_FACILITY_ID = '00000000-0000-0000-0000-000000000002';
const DEFAULT_SURGERY_ID = 1042;

export const BASELINE_CASE_DEVICES = [
  {
    id: '00000000-0000-0000-0059-000000000001',
    facility_id: NAPLES_FACILITY_ID,
    surgery_id: DEFAULT_SURGERY_ID,
    device_name: 'Triathlon CR Femoral Component Size 4 Left',
    hcpcs_code: 'C1776',
    hcpcs_c_code: 'C1776',
    manufacturer: 'Stryker Orthopaedics',
    model_number: '5520-F-401',
    catalog_number: '5520-F-401',
    serial_number: 'SN-24K8912',
    lot_number: 'LOT-9821A',
    quantity: 1,
    quantity_opened: 1,
    quantity_implanted: 1,
    quantity_wasted: 0,
    quantity_returned: 0,
    unit_cost: 1450.00,
    verified_acquisition_cost: 1450.00,
    charge_amount: 4200.00,
    total_cost: 1450.00,
    total_charge: 4200.00,
    unit_of_measure: 'EA',
    package_size: 1,
    udi: '(01)00888888123451(17)281031(10)LOT-9821A(21)SN-24K8912',
    udi_di: '00888888123451',
    udi_pi: '(17)281031(10)LOT-9821A(21)SN-24K8912',
    udi_issuing_agency: 'GS1',
    expiration_date: '2028-10-31',
    sourcing_channel: 'VENDOR_CONSIGNMENT',
    usage_status: 'IMPLANTED',
    duration_classification: 'PERMANENT',
    is_closed: false,
    amendment_version: 0,
    created_at: new Date(Date.now() - 3600000).toISOString()
  },
  {
    id: '00000000-0000-0000-0059-000000000002',
    facility_id: NAPLES_FACILITY_ID,
    surgery_id: DEFAULT_SURGERY_ID,
    device_name: 'Triathlon Universal Tibial Baseplate Tray Size 3',
    hcpcs_code: 'C1776',
    hcpcs_c_code: 'C1776',
    manufacturer: 'Stryker Orthopaedics',
    model_number: '5510-T-301',
    catalog_number: '5510-T-301',
    serial_number: 'SN-24L0041',
    lot_number: 'LOT-7712B',
    quantity: 1,
    quantity_opened: 1,
    quantity_implanted: 1,
    quantity_wasted: 0,
    quantity_returned: 0,
    unit_cost: 1120.00,
    verified_acquisition_cost: 1120.00,
    charge_amount: 3100.00,
    total_cost: 1120.00,
    total_charge: 3100.00,
    unit_of_measure: 'EA',
    package_size: 1,
    udi: '(01)00888888123468(17)280915(10)LOT-7712B(21)SN-24L0041',
    udi_di: '00888888123468',
    udi_pi: '(17)280915(10)LOT-7712B(21)SN-24L0041',
    udi_issuing_agency: 'GS1',
    expiration_date: '2028-09-15',
    sourcing_channel: 'FACILITY_OWNED',
    usage_status: 'IMPLANTED',
    duration_classification: 'PERMANENT',
    is_closed: false,
    amendment_version: 0,
    created_at: new Date(Date.now() - 3000000).toISOString()
  },
  {
    id: '00000000-0000-0000-0059-000000000003',
    facility_id: NAPLES_FACILITY_ID,
    surgery_id: DEFAULT_SURGERY_ID,
    device_name: 'Triathlon X3 Polyethylene Tibial Insert 9mm',
    hcpcs_code: 'C1776',
    hcpcs_c_code: 'C1776',
    manufacturer: 'Stryker Orthopaedics',
    model_number: '5532-X-901',
    catalog_number: '5532-X-901',
    serial_number: null,
    lot_number: 'LOT-3321C',
    quantity: 1,
    quantity_opened: 1,
    quantity_implanted: 0,
    quantity_wasted: 1,
    quantity_returned: 0,
    unit_cost: 480.00,
    verified_acquisition_cost: 480.00,
    charge_amount: 0.00,
    total_cost: 0.00,
    total_charge: 0.00,
    unit_of_measure: 'EA',
    package_size: 1,
    udi: '(01)00888888123475(17)280420(10)LOT-3321C',
    udi_di: '00888888123475',
    udi_pi: '(17)280420(10)LOT-3321C',
    udi_issuing_agency: 'GS1',
    expiration_date: '2028-04-20',
    waste_reason: 'DROPPED_ON_FIELD',
    waste_liability: 'FACILITY_EXPENSE',
    waste_notes: 'Dropped during transfer to sterile table; discarded in surgical scrap.',
    sourcing_channel: 'FACILITY_OWNED',
    usage_status: 'CONTAMINATED_WASTED',
    duration_classification: 'PERMANENT',
    is_closed: false,
    amendment_version: 0,
    created_at: new Date(Date.now() - 2400000).toISOString()
  }
];

export const BASELINE_AMENDMENTS = [
  {
    id: '00000000-0000-0000-0059-000000000101',
    facility_id: NAPLES_FACILITY_ID,
    case_device_id: '00000000-0000-0000-0059-000000000001',
    surgery_id: DEFAULT_SURGERY_ID,
    amendment_sequence: 1,
    field_name: 'serial_number',
    old_value: 'SN-24K8910',
    new_value: 'SN-24K8912',
    reason_code: 'INCORRECT_LOT_SERIAL',
    justification_text: 'Circulating nurse transcribed incorrect final digit from vendor box sticker; corrected to match sterile implant peel-off sticker.',
    cost_delta: 0.00,
    charge_delta: 0.00,
    approval_status: 'APPROVED',
    amended_at: new Date(Date.now() - 1200000).toISOString()
  }
];

// In-memory fallback caches
let memoryCaseDevices = [...BASELINE_CASE_DEVICES];
let memoryAmendments = [...BASELINE_AMENDMENTS];

// The in-memory sample data is only for running without a database. When a database is
// configured, a failed read or save must surface as an error, never as sample data.
const isDatabaseConfigured = () => Boolean(ENV.supabaseUrl && ENV.supabaseAnonKey);

async function callRpc(name, params) {
  if (db.ensureAuthSession) await db.ensureAuthSession();
  const { data, error } = await supabase.rpc(name, params);
  if (error) {
    // PGRST202: the function (or this version of it) is not in the database.
    throw new Error(error.code === 'PGRST202'
      ? 'The database is missing a required update (migration 195).'
      : error.message);
  }
  return data;
}

// Writable public.case_devices columns. total_cost and total_charge are generated by the
// database, which rejects any write that includes them.
const CASE_DEVICE_COLUMNS = Object.freeze([
  'id', 'facility_id', 'surgery_id', 'procedure_id', 'device_name', 'hcpcs_code', 'hcpcs_c_code',
  'manufacturer', 'model_number', 'catalog_number', 'serial_number', 'lot_number', 'expiration_date',
  'udi', 'udi_di', 'udi_pi', 'udi_issuing_agency', 'serial_tracking_required', 'lot_tracking_required',
  'quantity', 'quantity_opened', 'quantity_implanted', 'quantity_wasted', 'quantity_returned',
  'unit_of_measure', 'package_size', 'unit_cost', 'verified_acquisition_cost', 'cost_source_id',
  'charge_amount', 'invoice_number', 'invoice_line_cost', 'cost_hierarchy_tier', 'po_number',
  'receiving_line_id', 'sku_id', 'vendor_id', 'contract_id', 'preference_card_item_id',
  'preference_snapshot_id', 'sourcing_channel', 'usage_status', 'duration_classification',
  'waste_reason', 'waste_liability', 'waste_notes', 'is_substitution', 'original_planned_sku_id',
  'substitution_reason', 'is_closed', 'closed_at', 'closed_by', 'amendment_version', 'notes',
  'updated_at'
]);

export function toCaseDeviceRow(record) {
  return Object.fromEntries(
    CASE_DEVICE_COLUMNS.filter((column) => record[column] !== undefined).map((column) => [column, record[column]])
  );
}

// GS1 dates are YYMMDD; day 00 means the last day of that month.
function parseGs1Date(yymmdd) {
  const yy = parseInt(yymmdd.substring(0, 2), 10);
  const month = parseInt(yymmdd.substring(2, 4), 10);
  const year = yy >= 50 ? 1900 + yy : 2000 + yy;
  if (month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = parseInt(yymmdd.substring(4, 6), 10) || lastDay;
  if (day > lastDay) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Builds the confirmation form for a scan. Holds only what the barcode contained;
 * everything else is blank for the user to enter.
 */
export function createScanDraft(parsed, rawCode, surgeryId) {
  return {
    id: crypto.randomUUID(),
    surgery_id: surgeryId,
    raw_scan_payload: rawCode,
    symbology: parsed.symbology,
    udi_di: parsed.udi_di || '',
    udi_pi: parsed.udi_pi || '',
    device_name: '',
    manufacturer: '',
    catalog_number: parsed.catalog_number || '',
    lot_number: parsed.lot_number || '',
    serial_number: parsed.serial_number || '',
    expiration_date: parsed.expiration_date || '',
    sourcing_channel: '',
    unit_cost: '',
    charge_amount: ''
  };
}

/**
 * Validates a confirmed scan and returns the usage payload. Blank optional fields
 * are stored as null ("not recorded").
 */
export function buildScanPayload(draft) {
  const text = (value) => String(value ?? '').trim() || null;
  const amount = (value, label) => {
    if (text(value) === null) return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be zero or more.`);
    return number;
  };
  const payload = {
    id: draft.id,
    surgery_id: draft.surgery_id,
    raw_scan_payload: draft.raw_scan_payload,
    symbology: draft.symbology,
    udi_issuing_agency: String(draft.symbology).startsWith('HIBC') ? 'HIBCC' : (draft.udi_di ? 'GS1' : 'MANUAL_OVERRIDE'),
    udi_di: text(draft.udi_di),
    udi_pi: text(draft.udi_pi),
    device_name: text(draft.device_name),
    manufacturer: text(draft.manufacturer),
    catalog_number: text(draft.catalog_number),
    lot_number: text(draft.lot_number),
    serial_number: text(draft.serial_number),
    expiration_date: text(draft.expiration_date),
    sourcing_channel: text(draft.sourcing_channel),
    unit_cost: amount(draft.unit_cost, 'Unit cost'),
    charge_amount: amount(draft.charge_amount, 'Charge')
  };
  if (!payload.device_name) throw new Error('Enter the device name from the package label.');
  if (!payload.lot_number && !payload.serial_number) {
    throw new Error('Enter the lot or serial number from the package label. It is needed to trace recalls.');
  }
  if (!payload.sourcing_channel) throw new Error('Select how the device was sourced.');
  return payload;
}

export const caseImplantUsageService = {
  /**
   * Validates mathematical balance: Opened = Implanted + Wasted + Returned
   * @param {number} opened
   * @param {number} implanted
   * @param {number} wasted
   * @param {number} returned
   * @returns {{ isValid: boolean, error: string | null }}
   */
  validateQuantityBalance(opened, implanted, wasted, returned) {
    const o = Number(opened) || 0;
    const i = Number(implanted) || 0;
    const w = Number(wasted) || 0;
    const r = Number(returned) || 0;

    if (o < 0 || i < 0 || w < 0 || r < 0) {
      return { isValid: false, error: 'Quantities cannot be negative.' };
    }
    if (i + w + r !== o) {
      return {
        isValid: false,
        error: `Mathematical imbalance: Opened (${o}) must equal Implanted (${i}) + Wasted (${w}) + Returned (${r}). Sum is ${i + w + r}.`
      };
    }
    return { isValid: true, error: null };
  },

  /**
   * Parses raw barcode optical string according to FDA UDI standards (GS1-128 / HIBCC).
   * @param {string} rawBarcode
   * @returns {{
   *   symbology: string,
   *   udi_di: string | null,
   *   lot_number: string | null,
   *   serial_number: string | null,
   *   expiration_date: string | null,
   *   udi_pi: string | null,
   *   parse_success: boolean,
   *   error_details: string | null
   * }}
   */
  parseUdiBarcode(rawBarcode) {
    if (!rawBarcode || typeof rawBarcode !== 'string' || !rawBarcode.trim()) {
      return {
        symbology: 'MANUAL_ENTRY',
        udi_di: null,
        lot_number: null,
        serial_number: null,
        expiration_date: null,
        udi_pi: null,
        parse_success: false,
        error_details: 'Empty or invalid barcode string.'
      };
    }

    const clean = rawBarcode.trim();

    // 1. GS1 Application Identifier (AI) Parser
    if (clean.includes('(')) {
      let udi_di = null;
      let expiration_date = null;
      let lot_number = null;
      let serial_number = null;

      const gtinMatch = clean.match(/\(01\)(\d{14})/);
      if (gtinMatch) udi_di = gtinMatch[1];

      const expMatch = clean.match(/\(17\)(\d{6})/);
      if (expMatch) {
        const rawDate = expMatch[1];
        expiration_date = parseGs1Date(rawDate);
      }

      const lotMatch = clean.match(/\(10\)([^()]+)/);
      if (lotMatch) lot_number = lotMatch[1];

      const snMatch = clean.match(/\(21\)([^()]+)/);
      if (snMatch) serial_number = snMatch[1];

      const piParts = [];
      if (expMatch) piParts.push(`(17)${expMatch[1]}`);
      if (lot_number) piParts.push(`(10)${lot_number}`);
      if (serial_number) piParts.push(`(21)${serial_number}`);

      return {
        symbology: clean.length > 80 ? 'GS1_DATAMATRIX' : 'GS1_128',
        udi_di,
        lot_number,
        serial_number,
        expiration_date,
        udi_pi: piParts.length > 0 ? piParts.join('') : null,
        parse_success: !!(udi_di || lot_number || serial_number),
        error_details: null
      };
    }

    // 2. Unparenthesized GS1 format (01 + 14 digits)
    if (clean.startsWith('01') && clean.length >= 16) {
      const udi_di = clean.substring(2, 16);
      let remaining = clean.substring(16);
      let expiration_date = null;
      let lot_number = null;
      let serial_number = null;

      if (remaining.startsWith('17') && remaining.length >= 8) {
        const rawDate = remaining.substring(2, 8);
        expiration_date = parseGs1Date(rawDate);
        remaining = remaining.substring(8);
      }

      if (remaining.startsWith('10')) {
        lot_number = remaining.substring(2);
      } else if (remaining.startsWith('21')) {
        serial_number = remaining.substring(2);
      }

      return {
        symbology: 'GS1_128',
        udi_di,
        lot_number,
        serial_number,
        expiration_date,
        udi_pi: remaining || null,
        parse_success: true,
        error_details: null
      };
    }

    // 2. HIBCC (Health Industry Business Communications Council)
    // Starts with '+' followed by Labeler Code and Product Code
    if (clean.startsWith('+')) {
      const isSecondary = clean.startsWith('+$') || clean.includes('/$$');
      return {
        symbology: clean.length > 25 ? 'HIBC_DATAMATRIX' : 'HIBC_CODE39',
        udi_di: isSecondary ? null : clean.substring(1, 16),
        lot_number: clean.includes('LOT') ? clean.match(/LOT[A-Za-z0-9\-_]+/)?.[0] : null,
        serial_number: clean.includes('SN') ? clean.match(/SN[A-Za-z0-9\-_]+/)?.[0] : null,
        expiration_date: null,
        udi_pi: clean,
        parse_success: true,
        error_details: null
      };
    }

    // 3. Fallback / Catalog Number Search
    return {
      symbology: 'CODE128',
      udi_di: null,
      lot_number: null,
      serial_number: null,
      expiration_date: null,
      udi_pi: null,
      catalog_number: clean,
      parse_success: false,
      error_details: 'Unrecognized barcode format; catalog number fallback enabled.'
    };
  },

  /**
   * Fetches all documented case devices for a surgery encounter.
   * @param {number|string} surgeryId
   * @returns {Promise<Array<Object>>}
   */
  async getCaseDevices(surgeryId) {
    if (!surgeryId) return [];
    if (!isDatabaseConfigured()) {
      return memoryCaseDevices.filter((d) => Number(d.surgery_id) === Number(surgeryId));
    }

    if (db.ensureAuthSession) await db.ensureAuthSession();
    const { data, error } = await supabase
      .from('case_devices')
      .select('*')
      .eq('surgery_id', Number(surgeryId))
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  },

  /**
   * Fetches a single device row by ID.
   * @param {string} deviceId
   * @returns {Promise<Object|null>}
   */
  async getCaseDeviceById(deviceId) {
    if (!deviceId) return null;
    if (!isDatabaseConfigured()) {
      return memoryCaseDevices.find((d) => d.id === deviceId) || null;
    }

    if (db.ensureAuthSession) await db.ensureAuthSession();
    const { data, error } = await supabase
      .from('case_devices')
      .select('*')
      .eq('id', deviceId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  },

  /**
   * Computes the clinical usage and financial balance summary for a case.
   * @param {number|string} surgeryId
   * @returns {Promise<Object>}
   */
  async getCaseUsageSummary(surgeryId) {
    const devices = await this.getCaseDevices(surgeryId);
    let totalOpened = 0;
    let totalImplanted = 0;
    let totalWasted = 0;
    let totalReturned = 0;
    let totalCost = 0.00;
    let totalCharges = 0.00;
    let totalWasteCost = 0.00;
    let isClosed = false;

    devices.forEach((d) => {
      const opened = Number(d.quantity_opened !== undefined ? d.quantity_opened : d.quantity || 1);
      const implanted = Number(d.quantity_implanted !== undefined ? d.quantity_implanted : d.quantity || 1);
      const wasted = Number(d.quantity_wasted || 0);
      const returned = Number(d.quantity_returned || 0);
      const unitCost = Number(d.verified_acquisition_cost || d.unit_cost || 0);
      const charge = Number(d.unit_charge || d.charge_amount || 0);

      totalOpened += opened;
      totalImplanted += implanted;
      totalWasted += wasted;
      totalReturned += returned;

      totalCost += (implanted * unitCost);
      totalWasteCost += (wasted * unitCost);
      totalCharges += (implanted * charge);

      if (d.is_closed) isClosed = true;
    });

    return {
      surgeryId: Number(surgeryId),
      deviceCount: devices.length,
      quantityOpened: totalOpened,
      quantityImplanted: totalImplanted,
      quantityWasted: totalWasted,
      quantityReturned: totalReturned,
      totalImplantedCost: Number(totalCost.toFixed(2)),
      totalDeviceCharges: Number(totalCharges.toFixed(2)),
      totalWasteCost: Number(totalWasteCost.toFixed(2)),
      isClosed: isClosed
    };
  },

  /**
   * Records a new or updated implant consumption row with strict validation.
   * @param {Object} payload
   * @returns {Promise<Object>}
   */
  async recordImplantUsage(payload) {
    if (!payload || !payload.surgery_id || !payload.device_name) {
      throw new Error('VALIDATION ERROR: Surgery ID and Device Name are mandatory.');
    }

    const opened = payload.quantity_opened !== undefined ? Number(payload.quantity_opened) : 1;
    const implanted = payload.quantity_implanted !== undefined ? Number(payload.quantity_implanted) : 1;
    const wasted = payload.quantity_wasted !== undefined ? Number(payload.quantity_wasted) : 0;
    const returned = payload.quantity_returned !== undefined ? Number(payload.quantity_returned) : 0;

    // Invariant check
    const balanceCheck = this.validateQuantityBalance(opened, implanted, wasted, returned);
    if (!balanceCheck.isValid) {
      throw new Error(balanceCheck.error);
    }

    // Waste validation
    if (wasted > 0 && !payload.waste_reason) {
      throw new Error('VALIDATION ERROR: Waste reason is mandatory when wasted quantity > 0.');
    }

    const unitCost = Number(payload.unit_cost || payload.verified_acquisition_cost || 0.00);
    // unit_cost cannot be null in the database, so a null verified cost marks "not recorded".
    const costRecorded = unitCost > 0 || (payload.verified_acquisition_cost ?? payload.unit_cost ?? null) !== null;
    const charge = Number(payload.charge_amount || payload.unit_charge || 0.00);

    const activeFac = payload.facility_id || db.getActiveFacility?.()?.id ||
      (isDatabaseConfigured() ? null : NAPLES_FACILITY_ID);
    if (!activeFac) throw new Error('Select a facility before recording an implant.');
    const hcpcs = payload.hcpcs_c_code || payload.hcpcs_code || null;

    const deviceRecord = {
      ...payload,
      id: payload.id || crypto.randomUUID(),
      facility_id: activeFac,
      surgery_id: Number(payload.surgery_id),
      device_name: payload.device_name.trim(),
      hcpcs_code: hcpcs,
      hcpcs_c_code: hcpcs,
      quantity: implanted > 0 ? implanted : opened,
      quantity_opened: opened,
      quantity_implanted: implanted,
      quantity_wasted: wasted,
      quantity_returned: returned,
      unit_cost: unitCost,
      verified_acquisition_cost: costRecorded ? unitCost : null,
      charge_amount: charge,
      total_cost: Number((implanted * unitCost).toFixed(2)),
      total_charge: Number((implanted * charge).toFixed(2)),
      unit_of_measure: payload.unit_of_measure || 'EA',
      package_size: Number(payload.package_size || 1),
      sourcing_channel: payload.sourcing_channel || 'FACILITY_OWNED',
      usage_status: implanted > 0 ? 'IMPLANTED' : (wasted > 0 ? 'CONTAMINATED_WASTED' : 'DEFECTIVE_RETURNED'),
      is_closed: !!payload.is_closed,
      updated_at: new Date().toISOString()
    };

    if (isDatabaseConfigured()) {
      if (db.ensureAuthSession) await db.ensureAuthSession();
      const { data, error } = await supabase
        .from('case_devices')
        .upsert(toCaseDeviceRow(deviceRecord))
        .select()
        .single();
      if (error) throw new Error(error.message);
      if (!data) throw new Error('The database did not confirm the save.');

      // The device is saved from here on. Follow-up failures are returned as warnings so
      // the user does not enter the same implant again.
      const warnings = [];
      if (payload.raw_scan_payload) {
        try {
          const { error: scanError } = await supabase.from('case_implant_scans').insert({
            facility_id: activeFac,
            surgery_id: Number(payload.surgery_id),
            case_device_id: data.id,
            raw_scan_payload: payload.raw_scan_payload,
            symbology: payload.symbology || 'GS1_128',
            parsed_udi_di: payload.udi_di || null,
            parsed_lot_number: payload.lot_number || null,
            parsed_serial_number: payload.serial_number || null,
            parsed_expiration_date: payload.expiration_date || null
          });
          if (scanError) throw new Error(scanError.message);
        } catch (e) {
          warnings.push(`the barcode scan log was not saved (${e.message})`);
        }
      }
      if (db.reconcileCaseDeviceTotals) {
        try {
          await db.reconcileCaseDeviceTotals(payload.surgery_id);
        } catch (e) {
          warnings.push(`the case implant total was not refreshed (${e.message})`);
        }
      }
      return warnings.length > 0 ? { ...data, warnings } : data;
    }

    // In-memory storage (no database configured)
    const idx = memoryCaseDevices.findIndex((d) => d.id === deviceRecord.id);
    if (idx >= 0) {
      memoryCaseDevices[idx] = deviceRecord;
    } else {
      memoryCaseDevices.push(deviceRecord);
    }
    return deviceRecord;
  },

  /**
   * Logs clinical waste or damage on an existing case device.
   * @param {string} deviceId
   * @param {{ wasteQty: number, wasteReason: string, wasteLiability?: string, notes?: string }} wasteData
   * @returns {Promise<Object>}
   */
  async logDeviceWaste(deviceId, wasteData) {
    if (!deviceId) throw new Error('Device ID is required.');
    if (!wasteData.wasteReason) {
      throw new Error('Clinical waste reason is mandatory.');
    }

    const device = await this.getCaseDeviceById(deviceId);
    if (!device) throw new Error(`Device #${deviceId} not found.`);

    const wasteQty = Number(wasteData.wasteQty || 1);
    const newWasted = Number(device.quantity_wasted || 0) + wasteQty;
    const newImplanted = Math.max(0, Number(device.quantity_opened || 1) - newWasted - Number(device.quantity_returned || 0));

    const patch = {
      quantity_wasted: newWasted,
      quantity_implanted: newImplanted,
      waste_reason: wasteData.wasteReason,
      waste_liability: wasteData.wasteLiability || 'FACILITY_EXPENSE',
      waste_notes: wasteData.notes || device.waste_notes || null,
      usage_status: newImplanted === 0 ? 'CONTAMINATED_WASTED' : 'IMPLANTED'
    };

    return this.recordImplantUsage({ ...device, ...patch });
  },

  /**
   * Closes intra-operative implant documentation, locking the case against direct edits.
   * @param {number|string} surgeryId
   * @param {string} nurseUserId
   * @returns {Promise<{ success: boolean, surgeryId: number, closedAt: string }>}
   */
  async closeCaseImplantDocumentation(surgeryId, nurseUserId) {
    if (!surgeryId) throw new Error('Surgery ID is required.');
    const closedAt = new Date().toISOString();

    if (isDatabaseConfigured()) {
      await callRpc('fn_set_case_implant_lock', { p_surgery_id: Number(surgeryId), p_closed: true, p_reason: null });
      return { success: true, surgeryId: Number(surgeryId), closedAt };
    }

    // Update in-memory
    memoryCaseDevices.forEach((d) => {
      if (Number(d.surgery_id) === Number(surgeryId)) {
        d.is_closed = true;
        d.closed_at = closedAt;
        d.closed_by = nurseUserId || null;
      }
    });

    return {
      success: true,
      surgeryId: Number(surgeryId),
      closedAt: closedAt
    };
  },

  /**
   * Unlocks closed implant documentation for an authorized administrator or CFO.
   * @param {number|string} surgeryId
   * @param {string} adminUserId
   * @param {string} reason
   * @returns {Promise<{ success: boolean, surgeryId: number }>}
   */
  async unlockCaseImplantDocumentation(surgeryId, adminUserId, reason) {
    if (!surgeryId) throw new Error('Surgery ID is required.');
    if (!reason || !reason.trim()) throw new Error('Unlock justification is mandatory.');

    if (isDatabaseConfigured()) {
      await callRpc('fn_set_case_implant_lock', {
        p_surgery_id: Number(surgeryId), p_closed: false, p_reason: reason.trim()
      });
      return { success: true, surgeryId: Number(surgeryId) };
    }

    memoryCaseDevices.forEach((d) => {
      if (Number(d.surgery_id) === Number(surgeryId)) {
        d.is_closed = false;
        d.closed_at = null;
        d.closed_by = null;
      }
    });

    return { success: true, surgeryId: Number(surgeryId) };
  },

  /**
   * Submits a formal post-closure amendment with mandatory justification.
   * @param {string} deviceId
   * @param {{ fieldName: string, newValue: any, reasonCode: string, justification: string, actorId: string }} amendmentData
   * @returns {Promise<Object>}
   */
  async submitDeviceAmendment(deviceId, amendmentData) {
    if (!deviceId) throw new Error('Device ID is required.');
    if (!amendmentData.reasonCode || !amendmentData.justification) {
      throw new Error('VALIDATION ERROR: Reason code and justification text (>= 10 chars) are mandatory.');
    }
    if (amendmentData.justification.trim().length < 10) {
      throw new Error('VALIDATION ERROR: Justification text must be at least 10 characters.');
    }

    if (isDatabaseConfigured()) {
      // The database records the signed-in user as the actor.
      return callRpc('fn_amend_case_device', {
        p_case_device_id: deviceId,
        p_field_name: amendmentData.fieldName,
        p_new_value: String(amendmentData.newValue),
        p_reason_code: amendmentData.reasonCode,
        p_justification: amendmentData.justification.trim(),
        p_actor_id: null
      });
    }

    // In-memory fallback
    const dev = await this.getCaseDeviceById(deviceId);
    const oldVal = dev ? dev[amendmentData.fieldName] : null;
    const amendmentRecord = {
      id: `00000000-0000-0000-0059-${Date.now().toString(16).padStart(12, '0')}`,
      facility_id: dev?.facility_id || NAPLES_FACILITY_ID,
      case_device_id: deviceId,
      surgery_id: dev?.surgery_id || DEFAULT_SURGERY_ID,
      amendment_sequence: memoryAmendments.filter((a) => a.case_device_id === deviceId).length + 1,
      field_name: amendmentData.fieldName,
      old_value: String(oldVal),
      new_value: String(amendmentData.newValue),
      reason_code: amendmentData.reasonCode,
      justification_text: amendmentData.justification.trim(),
      cost_delta: 0.00,
      charge_delta: 0.00,
      approval_status: 'APPROVED',
      amended_at: new Date().toISOString()
    };

    memoryAmendments.push(amendmentRecord);
    if (dev) {
      dev[amendmentData.fieldName] = amendmentData.newValue;
      dev.amendment_version = (dev.amendment_version || 0) + 1;
    }

    return {
      success: true,
      amendment_id: amendmentRecord.id,
      sequence: amendmentRecord.amendment_sequence,
      field_name: amendmentData.fieldName,
      old_value: amendmentRecord.old_value,
      new_value: amendmentRecord.new_value
    };
  },

  /**
   * Retrieves amendment history for a device.
   * @param {string} deviceId
   * @returns {Promise<Array<Object>>}
   */
  async getDeviceAmendments(deviceId) {
    if (!deviceId) return [];
    if (isDatabaseConfigured()) {
      if (db.ensureAuthSession) await db.ensureAuthSession();
      const { data, error } = await supabase
        .from('case_device_amendments')
        .select('*')
        .eq('case_device_id', deviceId)
        .order('amendment_sequence', { ascending: true });
      if (error) throw new Error(error.message);
      return data || [];
    }
    return memoryAmendments.filter((a) => a.case_device_id === deviceId);
  },

  /**
   * High-performance instant recall backward query returning patient rosters.
   * @param {{ facilityId?: string, skuId?: string, catalogNumber?: string, lotNumber?: string, serialNumber?: string }} params
   * @returns {Promise<Array<Object>>}
   */
  async searchRecalledCases(params = {}) {
    // Never fall back to sample data here: a recall search must be complete or fail visibly.
    if (isDatabaseConfigured()) {
      const facilityId = params.facilityId || db.getActiveFacility?.()?.id;
      if (!facilityId) throw new Error('Select a facility before searching.');
      const data = await callRpc('fn_search_implant_recalls', {
        p_facility_id: facilityId,
        p_sku_id: params.skuId || null,
        p_catalog_number: params.catalogNumber || null,
        p_lot_number: params.lotNumber || null,
        p_serial_number: params.serialNumber || null
      });
      if (!Array.isArray(data)) throw new Error('The database returned no search result.');
      return data;
    }

    // In-memory fallback
    return memoryCaseDevices
      .filter((d) => {
        if (d.quantity_implanted <= 0) return false;
        if (params.skuId && d.sku_id !== params.skuId) return false;
        if (params.catalogNumber && !(d.catalog_number || d.model_number || '').toLowerCase().includes(params.catalogNumber.toLowerCase())) return false;
        if (params.lotNumber && d.lot_number !== params.lotNumber) return false;
        if (params.serialNumber && d.serial_number !== params.serialNumber) return false;
        return true;
      })
      .map((d) => ({
        case_device_id: d.id,
        surgery_id: d.surgery_id,
        surgery_date: '2026-10-28',
        patient_id: 8821,
        patient_name: 'Patient #8821 (Doe, John)',
        surgeon_name: 'Dr. Malinoski',
        device_name: d.device_name,
        manufacturer: d.manufacturer,
        model_number: d.model_number,
        lot_number: d.lot_number,
        serial_number: d.serial_number,
        quantity_implanted: d.quantity_implanted,
        sourcing_channel: d.sourcing_channel,
        usage_status: d.usage_status
      }));
  }
};

// Wire delegates onto db object for global app convenience
if (db && typeof db === 'object') {
  db.caseImplantUsageService = caseImplantUsageService;
  db.getCaseUsageSummary = (...args) => caseImplantUsageService.getCaseUsageSummary(...args);
  db.recordImplantUsage = (...args) => caseImplantUsageService.recordImplantUsage(...args);
  db.logDeviceWaste = (...args) => caseImplantUsageService.logDeviceWaste(...args);
  db.closeCaseImplantDocumentation = (...args) => caseImplantUsageService.closeCaseImplantDocumentation(...args);
  db.submitDeviceAmendment = (...args) => caseImplantUsageService.submitDeviceAmendment(...args);
  db.searchRecalledCases = (...args) => caseImplantUsageService.searchRecalledCases(...args);
}

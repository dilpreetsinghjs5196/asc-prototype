import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTERNAL_INTEGRATION_STATUS,
  parseEdi835RemittanceBatch,
  parseQapiClinicalBatch,
} from '../../src/reporting/inputs/externalImportParsers.js';

const FAC_A = 'f0000000-0000-4000-8000-0000000000a1';
const FAC_B = 'f0000000-0000-4000-8000-0000000000b2';

test('parseEdi835RemittanceBatch validates fields, enforces facility isolation, and prevents duplicates', () => {
  const res = parseEdi835RemittanceBatch({
    facilityId: FAC_A,
    sourceBatchId: '835-SYN-001',
    rows: [
      { claim_id: 'C-100', payer_name: 'Aetna', remittance_date: '2026-11-15', allowed_amount: 1200.5, paid_amount: 1000, carc_codes: ['CO-45'] },
      { claim_id: 'C-100', payer_name: 'Aetna', remittance_date: '2026-11-15', allowed_amount: 1200.5, paid_amount: 1000, carc_codes: ['CO-45'] }, // dup
      { facility_id: FAC_B, claim_id: 'C-200', payer_name: 'BCBS', remittance_date: '2026-11-15', allowed_amount: 900, paid_amount: 900 }, // cross-facility
      { claim_id: '', payer_name: 'Medicare', remittance_date: 'bad', allowed_amount: 'NaN', paid_amount: 0 }, // invalid
    ],
  });
  assert.equal(res.integrationStatus, EXTERNAL_INTEGRATION_STATUS);
  assert.equal(res.acceptedCount, 1);
  assert.equal(res.rejectedCount, 3);
  assert.deepEqual(res.rejected.map((r) => r.reason), [
    'DUPLICATE_REMITTANCE_LINE',
    'CROSS_FACILITY_ROW_REJECTED',
    'INVALID_OR_MISSING_REQUIRED_FIELDS',
  ]);
});

test('parseQapiClinicalBatch validates QAPI event types, facility isolation, and duplicate prevention', () => {
  const res = parseQapiClinicalBatch({
    facilityId: FAC_A,
    sourceBatchId: 'QAPI-SYN-001',
    rows: [
      { event_type: 'SSI', event_date: '2026-11-10', case_ref: 'CASE-1' },
      { event_type: 'SSI', event_date: '2026-11-10', case_ref: 'CASE-1' }, // dup
      { facility_id: FAC_B, event_type: 'COMPLICATION', event_date: '2026-11-10' }, // cross-facility
      { event_type: 'UNKNOWN_EVENT', event_date: '2026-11-10' }, // invalid
    ],
  });
  assert.equal(res.integrationStatus, EXTERNAL_INTEGRATION_STATUS);
  assert.equal(res.acceptedCount, 1);
  assert.equal(res.rejectedCount, 3);
});

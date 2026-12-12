// Unit tests for the secure export pipeline (synthetic rows only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeCsvCell, buildCsv, isPhiHeader, secureCsvExport, secureLegacyCsvExport, unquoteLegacyCell,
} from '../src/utils/secureExport.js';
import { assertSqlExportAllowed, isPhiRestrictedTable } from '../src/utils/sqlExporter.js';

const headers = ['Account #', 'Patient Name', 'MRN', 'Current Balance'];
const rows = [['ACC-1', 'Synthetic Patient One', 'SYN-0001', 120.5], ['ACC-2', '=HYPERLINK("http://x")', 'SYN-0002', -5]];
const capture = () => { const out = {}; return { out, download: (name, csv) => { out.name = name; out.csv = csv; } }; };
const okAudit = async () => ({ id: 'audit-1' });

test('formula injection is neutralised and cells are RFC 4180 quoted', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A9)'), `"'=SUM(A1:A9)"`);
  assert.equal(sanitizeCsvCell('+1'), `"'+1"`);
  assert.equal(sanitizeCsvCell('-cmd'), `"'-cmd"`);
  assert.equal(sanitizeCsvCell('@x'), `"'@x"`);
  assert.equal(sanitizeCsvCell(-5), '"-5"', 'real negative numbers are not altered');
  assert.equal(sanitizeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(buildCsv(['a'], [['b']]), '"a"\r\n"b"');
});

test('PHI header detection', () => {
  for (const h of ['Patient Name', 'MRN', 'Patient MRN', 'DOB', 'Guarantor', 'Clinical Notes']) assert.ok(isPhiHeader(h), h);
  for (const h of ['Account #', 'Current Balance', 'CPT Code(s)', 'Surgeon']) assert.ok(!isPhiHeader(h), h);
});

test('PHI columns are removed by default even when the server allows PHI (deployment flag off)', async () => {
  const { out, download } = capture();
  const r = await secureCsvExport({
    fileName: 'f.csv', headers, rows, exportType: 'csv', tableName: 't', facilityId: 'fac-a',
    deps: { authorize: async () => ({ allowed: true, phi_allowed: true, role: 'biller' }), audit: okAudit, phiExportsEnabled: false, download },
  });
  assert.equal(r.ok, true);
  assert.equal(r.phiIncluded, false);
  assert.deepEqual(r.removedColumns, ['Patient Name', 'MRN']);
  assert.ok(!out.csv.includes('Synthetic Patient One') && !out.csv.includes('SYN-0001'));
});

test('PHI is included only when the server allows it AND the deployment flag is on', async () => {
  const { out, download } = capture();
  const r = await secureCsvExport({
    fileName: 'f.csv', headers, rows, exportType: 'csv', tableName: 't', facilityId: 'fac-a',
    deps: { authorize: async () => ({ allowed: true, phi_allowed: true, role: 'biller' }), audit: okAudit, phiExportsEnabled: true, download },
  });
  assert.equal(r.phiIncluded, true);
  assert.ok(out.csv.includes('Synthetic Patient One'));
  assert.ok(out.csv.includes(`"'=HYPERLINK`), 'formula still neutralised');

  const viewer = capture();
  const r2 = await secureCsvExport({
    fileName: 'f.csv', headers, rows, exportType: 'csv', tableName: 't', facilityId: 'fac-a',
    deps: { authorize: async () => ({ allowed: true, phi_allowed: false, role: 'viewer' }), audit: okAudit, phiExportsEnabled: true, download: viewer.download },
  });
  assert.equal(r2.phiIncluded, false);
  assert.ok(!viewer.out.csv.includes('SYN-0001'));
});

test('denied, unauthenticated, missing facility, authorization errors and audit failures produce no file', async () => {
  const cases = [
    { deps: { authorize: async () => ({ allowed: false, reason: 'NOT_A_FACILITY_MEMBER' }) }, reason: 'NOT_A_FACILITY_MEMBER' },
    { deps: { authorize: async () => { throw new Error('network'); } }, reason: 'AUTHORIZATION_ERROR' },
    { deps: { authorize: async () => ({ allowed: true, phi_allowed: false }), audit: async () => null }, reason: 'AUDIT_FAILED' },
    { deps: { authorize: async () => ({ allowed: true, phi_allowed: false }), audit: async () => { throw new Error('x'); } }, reason: 'AUDIT_FAILED' },
    { facilityId: null, deps: {}, reason: 'FACILITY_REQUIRED' },
  ];
  for (const c of cases) {
    let downloaded = false;
    const r = await secureCsvExport({
      fileName: 'f.csv', headers, rows, exportType: 'csv', tableName: 't',
      facilityId: 'facilityId' in c ? c.facilityId : 'fac-a',
      deps: { audit: okAudit, phiExportsEnabled: true, ...c.deps, download: () => { downloaded = true; } },
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, c.reason);
    assert.equal(downloaded, false);
  }
});

test('audit event records row count, removed columns and authorizing role', async () => {
  let event;
  await secureCsvExport({
    fileName: 'f.csv', headers, rows, exportType: 'csv', tableName: 'rcm_patient_balances', facilityId: 'fac-a', filters: { aging: '90+' },
    deps: { authorize: async () => ({ allowed: true, phi_allowed: false, role: 'viewer' }), audit: async (e) => { event = e; return { id: 1 }; }, phiExportsEnabled: false, download: () => {} },
  });
  assert.equal(event.recordCount, 2);
  assert.equal(event.tableName, 'rcm_patient_balances');
  assert.deepEqual(event.filterMetadata.removed_columns, ['Patient Name', 'MRN']);
  assert.equal(event.filterMetadata.authorized_role, 'viewer');
  assert.equal(event.filterMetadata.aging, '90+');
});

test('legacy adapter unquotes pre-quoted cells before re-sanitising', async () => {
  assert.equal(unquoteLegacyCell('"a ""b"""'), 'a "b"');
  const { out, download } = capture();
  const r = await secureLegacyCsvExport({
    fileName: 'f.csv', headers: ['Claim #', 'Patient Name'], rows: [['"CLM-1"', '"Synthetic Patient"']], tableName: 'claims', facilityId: 'fac-a',
    deps: { authorize: async () => ({ allowed: true, phi_allowed: false }), audit: okAudit, phiExportsEnabled: false, download },
  });
  assert.equal(r.ok, true);
  assert.equal(out.csv, '"Claim #"\r\n"CLM-1"');
});

test('SQL export is disabled by default and requires a server-confirmed admin role', async () => {
  await assert.rejects(() => assertSqlExportAllowed('fac-a', {}), /disabled/i);
  await assert.rejects(() => assertSqlExportAllowed('fac-a', { enabled: true, authorize: async () => ({ allowed: true, role: 'viewer' }) }), /ADMIN_ROLE_REQUIRED/);
  await assert.rejects(() => assertSqlExportAllowed('fac-a', { enabled: true, authorize: async () => ({ allowed: false, reason: 'NOT_A_FACILITY_MEMBER' }) }), /NOT_A_FACILITY_MEMBER/);
  const ok = await assertSqlExportAllowed('fac-a', { enabled: true, authorize: async () => ({ allowed: true, role: 'facility_admin' }) });
  assert.equal(ok.role, 'facility_admin');
});

test('SQL dump excludes direct and indirect identifier tables', () => {
  for (const t of ['patients', 'surgeries', 'claims', 'audit_logs', 'surgery_financial_snapshots', 'case_staff_assignments', 'agent_tasks', 'staff_credentials', 'patient_notes_phi']) {
    assert.ok(isPhiRestrictedTable(t), t);
  }
  for (const t of ['cpt_codes', 'operating_rooms', 'payers']) assert.ok(!isPhiRestrictedTable(t), t);
});

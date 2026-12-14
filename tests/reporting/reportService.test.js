import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { exportReport, sha256Hex, describeReportDenial } from '../../src/reporting/reportService.js';
import { generateReport } from '../../src/reporting/generateReport.js';
import { parseCsv } from './_helpers.mjs';
import { FACILITY, AS_OF, reportCases } from './_fixtures.mjs';

const CASES = reportCases({ total: 400 });
const doc = (id = 'PR-03') => generateReport(id, { cases: CASES, facility: FACILITY, asOf: AS_OF, period: { type: 'MONTHLY', anchorDate: '2026-11-15' }, synthetic: true });

function harness({ allowed = true, phi = true, env = true, audit = true, record = true } = {}) {
  const log = { calls: [], downloads: [], runs: [], audits: [] };
  return {
    log,
    deps: {
      authorizeReport: async (a) => { log.calls.push(['181', a]); return allowed ? { allowed: true, phi_allowed: phi, role: 'biller' } : { allowed: false, reason: 'ROLE_NOT_PERMITTED' }; },
      authorizeExport: async (a) => { log.calls.push(['178', a]); return { allowed: true, phi_allowed: phi, role: 'biller' }; },
      audit: async (e) => { log.audits.push(e); return audit ? { ok: true } : null; },
      recordRun: async (r) => { log.runs.push(r); return record ? { recorded: true, execution_id: 'x' } : { recorded: false, reason: 'ROLE_NOT_PERMITTED' }; },
      phiExportsEnabled: async () => env,
      download: (name, bytes) => log.downloads.push({ name, bytes }),
    },
  };
}

test('denied by server authorization: nothing generated, audited, recorded or downloaded', async () => {
  const h = harness({ allowed: false });
  const r = await exportReport({ doc: doc(), format: 'PDF', facilityId: FACILITY.id, deps: h.deps });
  assert.deepEqual([r.ok, r.reason], [false, 'ROLE_NOT_PERMITTED']);
  assert.equal(h.log.downloads.length + h.log.audits.length + h.log.runs.length, 0);
  assert.match(describeReportDenial(r.reason), /role/);
});

test('PDF: audit, then run history with SHA-256 of the exact bytes, then download', async () => {
  const h = harness();
  const r = await exportReport({ doc: doc(), format: 'PDF', facilityId: FACILITY.id, deps: h.deps });
  assert.equal(r.ok, true);
  const bytes = h.log.downloads[0].bytes;
  assert.equal(r.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(h.log.runs[0].sha256, r.sha256);
  assert.equal(h.log.runs[0].succeeded, true);
  assert.equal(h.log.runs[0].phiIncluded, false, 'PHI not requested');
  assert.ok(h.log.downloads[0].name.startsWith('SYNTHETIC_'));
});

test('audit or history failure: fail closed, no file', async () => {
  for (const o of [{ audit: false }, { record: false }]) {
    const h = harness(o);
    const r = await exportReport({ doc: doc(), format: 'XLSX', facilityId: FACILITY.id, deps: h.deps });
    assert.equal(r.ok, false);
    assert.equal(h.log.downloads.length, 0);
  }
});

test('PHI requires request + server permission + deployment flag', async () => {
  for (const [o, expected] of [[{}, true], [{ phi: false }, false], [{ env: false }, false]]) {
    const h = harness(o);
    const r = await exportReport({ doc: doc(), format: 'CSV', facilityId: FACILITY.id, requestPhi: true, deps: h.deps });
    assert.equal(r.ok, true);
    assert.equal(h.log.downloads[0].bytes.charCodeAt(0), 0xfeff, 'CSV starts with a UTF-8 BOM for Excel');
    assert.equal(r.sha256, createHash('sha256').update(h.log.downloads[0].bytes).digest('hex'), 'hash covers the bytes saved');
    const header = parseCsv(h.log.downloads[0].bytes)[0];
    assert.equal(header.includes('case_id'), expected, JSON.stringify(o));
    assert.ok(h.log.calls.some(([k]) => k === '178'), 'CSV also authorized by migration 178');
  }
  const agg = harness();
  await exportReport({ doc: doc('PR-02'), format: 'PDF', facilityId: FACILITY.id, requestPhi: true, deps: agg.deps });
  assert.equal(agg.log.calls[0][1].includePhi, false, 'aggregate report never asks for PHI');
});

test('generation failure is recorded as FAILED, nothing downloaded', async () => {
  const h = harness();
  const bad = doc();
  bad.sections = [{ type: 'table', id: 'x', title: 'x', columns: null, rows: [] }];
  const r = await exportReport({ doc: bad, format: 'PDF', facilityId: FACILITY.id, deps: h.deps });
  assert.equal(r.reason, 'GENERATION_FAILED');
  assert.equal(h.log.runs[0].succeeded, false);
  assert.equal(h.log.downloads.length, 0);
});

test('print returns escaped HTML after audit; sha256Hex matches node', async () => {
  const h = harness();
  const r = await exportReport({ doc: doc(), format: 'PRINT', facilityId: FACILITY.id, deps: h.deps });
  assert.ok(r.html.includes('<thead>'));
  assert.equal(await sha256Hex('abc'), createHash('sha256').update('abc').digest('hex'));
  assert.equal((await exportReport({ doc: doc(), format: 'DOCX', facilityId: FACILITY.id, deps: h.deps })).reason, 'INVALID_FORMAT');
});

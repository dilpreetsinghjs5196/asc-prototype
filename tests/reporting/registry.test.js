import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getReportRegistry, getPriorityReports, getReportById, registrySummary, IMPLEMENTATION_STATUSES, VALIDATION_STATUSES,
} from '../../src/reporting/registry/reportRegistry.js';
import { PRIORITY_REPORTS, LOCALLY_VALIDATED_REPORTS } from '../../src/reporting/registry/priorityReports.js';
import { REPORT_CATEGORIES, ROLE_ACCESS } from '../../src/reporting/registry/categories.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('registry covers exactly the 188 audited reports with unique IDs', () => {
  const reg = getReportRegistry();
  assert.equal(reg.length, 188);
  assert.equal(new Set(reg.map((r) => r.reportId)).size, 188);
  assert.equal(new Set(reg.map((r) => r.inventoryId)).size, 188);
  const csvIds = fs.readFileSync(path.join(ROOT, 'docs/reporting-audit/REPORT_INVENTORY.csv'), 'utf8')
    .split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split(',')[0]);
  assert.deepEqual([...csvIds].sort(), reg.map((r) => r.inventoryId).sort());
});

test('every entry carries the required registry fields and valid statuses', () => {
  const categories = new Set(REPORT_CATEGORIES.map((c) => c.id));
  for (const r of getReportRegistry()) {
    for (const k of ['reportId', 'name', 'category', 'description', 'requiredPermissions', 'sourceData', 'periods', 'filters',
      'methodology', 'datasetProvider', 'summaryMetrics', 'tables', 'charts', 'exportFormats', 'dataAvailability',
      'implementationStatus', 'validationStatus', 'reportVersion', 'calculationVersion']) {
      assert.ok(k in r, `${r.reportId} missing ${k}`);
    }
    assert.ok(categories.has(r.category), `${r.reportId} bad category ${r.category}`);
    assert.ok(IMPLEMENTATION_STATUSES.includes(r.implementationStatus));
    assert.ok(VALIDATION_STATUSES.includes(r.validationStatus));
  }
});

test('141 priority templates map onto existing inventory IDs, one each', () => {
  const pr = getPriorityReports();
  assert.equal(pr.length, 141);
  assert.equal(new Set(PRIORITY_REPORTS.map((p) => p.inventoryId)).size, 141);
  for (const p of PRIORITY_REPORTS) {
    assert.ok(getReportById(p.inventoryId), `${p.id} inventory ${p.inventoryId} missing`);
    assert.ok(p.methodology && p.summaryMetrics.length && p.dataRequirements.length, `${p.id} incomplete definition`);
  }
});

test('reports without a shared-engine template are never presented as operational or exportable', () => {
  for (const r of getReportRegistry().filter((x) => !x.datasetProvider)) {
    assert.notEqual(r.implementationStatus, 'AVAILABLE', r.reportId);
    assert.equal(r.validationStatus, 'NOT_VALIDATED', r.reportId);
    assert.deepEqual(r.exportFormats, [], r.reportId);
  }
  assert.ok(registrySummary().byImplementation.AVAILABLE <= 141);
});

test('validation status comes only from the local validation ledger; never staging/production from code', () => {
  for (const r of getPriorityReports()) {
    assert.equal(r.validationStatus, LOCALLY_VALIDATED_REPORTS.has(r.reportId) ? 'LOCALLY_VALIDATED' : 'NOT_VALIDATED');
  }
  assert.ok(getReportRegistry().every((r) => !['STAGING_VALIDATED', 'PRODUCTION_VERIFIED'].includes(r.validationStatus)));
});

test('reports depending on uncaptured data are not marked AVAILABLE', () => {
  for (const p of PRIORITY_REPORTS) {
    const notCaptured = p.dataRequirements.some((d) => d.status === 'NOT_CAPTURED');
    if (notCaptured) assert.notEqual(p.implementationStatus, 'AVAILABLE', `${p.id} depends on uncaptured data`);
  }
});

test('ROLE_ACCESS covers every facility_memberships role defined in migration 001', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/001_multi_tenancy_core.sql'), 'utf8');
  const table = sql.slice(sql.indexOf('CREATE TABLE IF NOT EXISTS public.facility_memberships'));
  const list = table.slice(table.indexOf('role IN ('), table.indexOf(')', table.indexOf('role IN (')));
  const roles = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(roles.length >= 14);
  for (const role of roles) assert.ok(ROLE_ACCESS[role], `role ${role} has no report access mapping`);
});

test('docs/reporting-phase2/REPORT_REGISTRY.json is in sync with the code registry', () => {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/reporting-phase2/REPORT_REGISTRY.json'), 'utf8'));
  assert.deepEqual(json, JSON.parse(JSON.stringify(getReportRegistry())));
});

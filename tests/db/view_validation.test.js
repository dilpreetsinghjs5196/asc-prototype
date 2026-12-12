// Reporting-view validation against the canonical engine on real PostgreSQL (PGlite). Synthetic data only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations } from './pgHarness.mjs';
import { seedSynthetic, runViewValidation } from './viewValidation.mjs';

let out;
let seed;
before(async () => {
  const db = await createDb();
  await applyAllMigrations(db);
  seed = await seedSynthetic(db);
  out = await runViewValidation(db, { surgeonIds: seed.surgeonIds });
});

test('synthetic fixture seeds without errors', () => {
  assert.deepEqual(seed.seedErrors, []);
});

test('every reporting view in the migration chain executes', () => {
  const failing = out.results.filter((r) => !r.executes).map((r) => `${r.view}: ${r.error}`);
  assert.deepEqual(failing, []);
  assert.ok(out.results.length >= 183);
});

test('surgeon performance view diverges from the engine (future cases counted) — must not feed live dashboards', () => {
  const r = out.results.find((x) => x.view === 'v_surgeon_performance_summary');
  assert.equal(r.status, 'FAIL_RECONCILIATION');
  assert.match(r.notes, /future Scheduled cases/);
});

test('AR aging view matches engine balances after bucket mapping', () => {
  const r = out.results.find((x) => x.view === 'vw_rcm_ar_aging_summary');
  assert.equal(r.status, 'PASS_WITH_CONDITIONS');
});

test('legacy compat view is a raw passthrough of case columns', () => {
  assert.equal(out.results.find((x) => x.view === 'v_legacy_surgeries_compat').status, 'PASS_RAW_PASSTHROUGH');
});

test('engine reference totals for the fixture', () => {
  assert.equal(out.engineTotals.caseCount, 4);
  assert.equal(out.engineTotals.totals.recognizedRevenue.value, 11500);
  assert.equal(out.engineTotals.totals.contributionMargin.value, 4600);
});

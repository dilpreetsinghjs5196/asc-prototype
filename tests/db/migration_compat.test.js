// Migration compatibility for the 033/123 reconciliation and 176/177 (real PostgreSQL via PGlite).
// Synthetic schema only; no production data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createDb, applyAllMigrations, MIGRATIONS_DIR } from './pgHarness.mjs';

const ORIGINAL_REV = '3b29c71'; // commit before the reconciliation (original 033/123 bodies)
const original = (f) => execFileSync('git', ['show', `${ORIGINAL_REV}:supabase/migrations/${f}`], { encoding: 'utf8' });
const current = (f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
const F033 = '033_consolidated_implant_phases_54_to_57.sql';
const F123 = '123_import_validation_pipeline.sql';
const F176 = '176_reporting_security_tenant_hardening.sql';
const F177 = '177_import_pipeline_status_width.sql';

const tryExec = async (db, sql) => {
  try { await db.exec(sql); return null; } catch (e) { try { await db.exec('ROLLBACK'); } catch { /* none */ } return String(e.message); }
};
const statusWidth = async (db) => (await db.query(`SELECT character_maximum_length n FROM information_schema.columns
  WHERE table_schema='public' AND table_name='import_pipeline_batches' AND column_name='status'`)).rows[0]?.n ?? null;

test('fresh install: every migration applies with zero failures', async () => {
  const db = await createDb();
  const r = await applyAllMigrations(db);
  assert.deepEqual(r.failed, [], JSON.stringify(r.failed, null, 2));
  for (const f of [F033, F123, F176, F177]) assert.ok(r.applied.includes(f), f);
  assert.equal(await statusWidth(db), 32);
  const seeded = await db.query(`SELECT status FROM public.import_pipeline_batches WHERE batch_code='PIPE_20261125_001'`);
  assert.equal(seeded.rows[0]?.status, 'COMPLETED_WITH_EXCEPTIONS');
});

test('original 033/123 reproduce the defects (regression evidence)', async () => {
  const db = await createDb();
  await applyAllMigrations(db, { only: (f) => f < '033' });
  assert.match(await tryExec(db, original(F033)) || '', /already exists/);
  const db2 = await createDb();
  await applyAllMigrations(db2, { only: (f) => f < '123' });
  assert.match(await tryExec(db2, original(F123)) || '', /too long|value too long/i);
});

test('upgrade from deployed-like state (033/123 never applied) to reconciled 033/123 + 176 + 177', async () => {
  const db = await createDb();
  const r = await applyAllMigrations(db, { only: (f) => f !== F033 && f !== F123 && f !== F176 && f !== F177 });
  assert.deepEqual(r.failed, [], 'later migrations must not depend on 033/123 having applied');
  const before = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'`)).rows[0].n;
  for (const f of [F033, F123, F176, F177]) assert.equal(await tryExec(db, current(f)), null, f);
  assert.equal(await statusWidth(db), 32);
  const after = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'
      AND (qual ILIKE '%current_facility_id%' OR with_check ILIKE '%current_facility_id%')`)).rows[0].n;
  assert.equal(after, 0);
  assert.ok(before > 0);
});

test('reconciled 033 and 177 are idempotent on a fully migrated database', async () => {
  const db = await createDb();
  await applyAllMigrations(db, { only: (f) => f !== F176 });
  const count = async () => (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'`)).rows[0].n;
  const n0 = await count();
  assert.equal(await tryExec(db, current(F033)), null);
  assert.equal(await count(), n0, '033 re-run must not add or drop policies');
  assert.equal(await tryExec(db, current(F177)), null);
  assert.equal(await tryExec(db, current(F177)), null);
  assert.equal(await statusWidth(db), 32);
});

test('177 widens a column left at VARCHAR(24) and its down migration is a safe no-op', async () => {
  const db = await createDb();
  await db.exec(`CREATE TABLE public.import_pipeline_batches (id int, status VARCHAR(24));`);
  assert.equal(await tryExec(db, current(F177)), null);
  assert.equal(await statusWidth(db), 32);
  assert.equal(await tryExec(db, current('177_import_pipeline_status_width_down.sql')), null);
  assert.equal(await statusWidth(db), 32);
});

// Phase 1C: original 123 has no BEGIN/COMMIT. Run statement-by-statement (psql -f / SQL editor),
// everything before the seed commits at VARCHAR(24) and only the seed fails. A retry of the
// reconciled 123 must then succeed, and 177 must leave the column at 32.
test('partial non-transactional 123 state: reconciled 123 retry succeeds, then 177 is a no-op', async () => {
  const db = await createDb();
  await applyAllMigrations(db, { only: (f) => f < '123' });
  const orig = original(F123);
  const cut = orig.indexOf('INSERT INTO public.import_pipeline_batches (');
  assert.ok(cut > 0);
  assert.equal(await tryExec(db, orig.slice(0, cut)), null, 'objects before the seed apply');
  assert.equal(await statusWidth(db), 24, 'partial state left at VARCHAR(24)');
  assert.match(await tryExec(db, orig.slice(cut)), /too long/, 'original seed still fails');
  assert.equal(await tryExec(db, current(F123)), null, 'reconciled 123 retry succeeds on the partial state');
  assert.equal(await statusWidth(db), 32);
  assert.equal(await tryExec(db, current(F177)), null);
  assert.equal(await statusWidth(db), 32);
  const seeded = await db.query(`SELECT status FROM public.import_pipeline_batches WHERE batch_code='PIPE_20261125_001'`);
  assert.equal(seeded.rows[0]?.status, 'COMPLETED_WITH_EXCEPTIONS');
});

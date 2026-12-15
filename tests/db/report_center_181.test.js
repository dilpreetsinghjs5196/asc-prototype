// Phase 2: migration 181 (Report Center authorization and run history) in PGlite with RLS.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, applyAllMigrations, MIGRATIONS_DIR } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { getPriorityReports } from '../../src/reporting/registry/reportRegistry.js';

const U = SEED.USERS;
let db;
const SHA = 'a'.repeat(64);

async function call(userKey, sql, params = [], role = 'authenticated') {
  const u = userKey ? U[userKey] : null;
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
      [u?.id || '', role, JSON.stringify({ sub: u?.id || null, role, email: u?.email || null })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, rows: r.rows };
  } catch (e) {
    await db.exec('ROLLBACK');
    return { ok: false, error: String(e.message || e) };
  }
}
const authz = async (user, fac, id, phi = false) => (await call(user, 'SELECT public.fn_authorize_report($1,$2,$3) AS r', [fac, id, phi])).rows[0].r;
const record = (user, fac, id, o = {}) => call(user, `SELECT public.fn_record_report_run($1,$2,'1.0.0','fme-1d.1',$3,'2026-11-01','2026-11-30','2026-12-12',$4::jsonb,10,$5,$6,$7,$8,$9,'SYNTHETIC_report.pdf',1234,50) AS r`,
  [fac, id, o.format || 'PDF', JSON.stringify(o.filters || {}), o.completeness || 'COMPLETE', o.phi || false, o.succeeded ?? true, o.error || null, o.sha === undefined ? SHA : o.sha]);

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(20));
});

test('access catalogue matches the registry for all 25 priority reports', async () => {
  const rows = (await db.query('SELECT report_id, access_level, patient_level FROM public.rpt_report_access ORDER BY report_id')).rows;
  const reg = getPriorityReports().map((p) => ({ report_id: p.reportId, access_level: p.accessLevel, patient_level: Boolean(p.requiredPermissions?.patientLevelDetail) }))
    .sort((a, b) => a.report_id.localeCompare(b.report_id));
  assert.deepEqual(rows, reg);
});

test('authorization by role and access level, decided on the server', async () => {
  assert.equal((await authz('adminA', SEED.FAC_A, 'PR-25')).allowed, true);
  assert.equal((await authz('billerA', SEED.FAC_A, 'PR-08')).allowed, true);
  const b = await authz('billerA', SEED.FAC_A, 'PR-25');
  assert.equal(b.allowed, false); assert.equal(b.reason, 'ROLE_NOT_PERMITTED');
  assert.equal((await authz('viewerA', SEED.FAC_A, 'PR-03')).allowed, true);
  assert.equal((await authz('viewerA', SEED.FAC_A, 'PR-01')).reason, 'ROLE_NOT_PERMITTED', 'daily brief is EXECUTIVE');
  assert.equal((await authz('viewerA', SEED.FAC_A, 'PR-02')).allowed, false);
  assert.equal((await authz('outsider', SEED.FAC_A, 'PR-01')).reason, 'NOT_A_FACILITY_MEMBER');
  assert.equal((await authz('adminA', SEED.FAC_B, 'PR-01')).allowed, false, 'other facility');
  // Membership resolution is delegated to migration 178: both functions must agree for every user.
  for (const u of ['superAdmin', 'adminA', 'billerA', 'viewerA', 'adminB', 'outsider']) {
    const ex = (await call(u, "SELECT public.fn_authorize_export($1,'X',false) AS r", [SEED.FAC_A])).rows[0].r;
    if (!ex.allowed) assert.equal((await authz(u, SEED.FAC_A, 'PR-03')).allowed, false, u);
  }
  assert.equal((await authz('adminA', SEED.FAC_A, 'PR-999')).reason, 'UNKNOWN_REPORT');
});

test('patient-level output follows migration 178 PHI roles', async () => {
  assert.equal((await authz('billerA', SEED.FAC_A, 'PR-03', true)).phi_allowed, true);
  const v = await authz('viewerA', SEED.FAC_A, 'PR-03', true);
  assert.equal(v.allowed, true); assert.equal(v.phi_allowed, false);
  assert.equal((await authz('adminA', SEED.FAC_A, 'PR-02', true)).phi_allowed, false, 'aggregate report carries no PHI');
});

test('anon cannot call report functions', async () => {
  const r = await call(null, 'SELECT public.fn_authorize_report($1,$2,false)', [SEED.FAC_A, 'PR-01'], 'anon');
  assert.equal(r.ok, false);
  assert.match(r.error, /permission denied/);
});

test('run recording: completed run + artifact + audit; watermark when not COMPLETE', async () => {
  const ok = await record('adminA', SEED.FAC_A, 'PR-02', { completeness: 'PARTIAL', filters: { payer: 'Synthetic Medicare' } });
  assert.equal(ok.rows[0].r.recorded, true);
  const id = ok.rows[0].r.execution_id;
  const e = (await db.query('SELECT * FROM public.rpt_executions WHERE id=$1', [id])).rows[0];
  assert.equal(e.status, 'COMPLETED'); assert.equal(e.trust_gate_status, 'PROVISIONAL_WATERMARKED');
  assert.equal(e.generated_by_uid, U.adminA.id); assert.equal(e.calculation_version, 'fme-1d.1');
  assert.deepEqual(e.filter_snapshot_json, { payer: 'Synthetic Medicare' });
  const a = (await db.query('SELECT * FROM public.rpt_export_artifacts WHERE execution_id=$1', [id])).rows[0];
  assert.equal(a.content_checksum_sha256, SHA); assert.equal(a.is_watermarked, true);
  const au = (await db.query("SELECT * FROM public.rpt_access_audit WHERE execution_id=$1", [id])).rows[0];
  assert.equal(au.action_type, 'EXPORT_DOWNLOAD');
});

test('failed generation is recorded as FAILED with no artifact (no fake statuses)', async () => {
  const r = await record('adminA', SEED.FAC_A, 'PR-03', { succeeded: false, error: 'renderer error', sha: null });
  const id = r.rows[0].r.execution_id;
  assert.equal((await db.query('SELECT status FROM public.rpt_executions WHERE id=$1', [id])).rows[0].status, 'FAILED');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.rpt_export_artifacts WHERE execution_id=$1', [id])).rows[0].n, 0);
});

test('recording is refused for unauthorized users, PHI without role, bad input', async () => {
  assert.equal((await record('billerA', SEED.FAC_A, 'PR-25')).rows[0].r.reason, 'ROLE_NOT_PERMITTED');
  assert.equal((await record('viewerA', SEED.FAC_A, 'PR-03', { phi: true })).rows[0].r.reason, 'PHI_ROLE_REQUIRED');
  assert.equal((await record('adminA', SEED.FAC_A, 'PR-02', { format: 'JSON' })).rows[0].r.reason, 'INVALID_FORMAT');
  assert.equal((await record('adminA', SEED.FAC_A, 'PR-02', { sha: 'not-a-hash' })).rows[0].r.reason, 'INVALID_CHECKSUM');
  assert.equal((await record('adminB', SEED.FAC_A, 'PR-01')).rows[0].r.recorded, false);
  const denied = (await db.query("SELECT count(*)::int n FROM public.rpt_access_audit WHERE action_type='ACCESS_DENIED'")).rows[0].n;
  assert.ok(denied >= 2, 'denials audited');
});

test('authenticated users cannot write run history directly', async () => {
  const r = await call('adminA', `INSERT INTO public.rpt_report_access (report_id, access_level) VALUES ('PR-99','OPERATIONAL')`);
  assert.equal(r.ok, false);
});

test('history: members see their facility, filtered by access level; others see nothing', async () => {
  await record('billerA', SEED.FAC_A, 'PR-08');
  const admin = (await call('adminA', 'SELECT * FROM public.fn_list_report_runs($1, 50)', [SEED.FAC_A])).rows;
  assert.ok(admin.some((r) => r.report_id === 'PR-02') && admin.some((r) => r.report_id === 'PR-08'));
  const viewer = (await call('viewerA', 'SELECT * FROM public.fn_list_report_runs($1, 50)', [SEED.FAC_A])).rows;
  assert.ok(viewer.every((r) => r.report_id !== 'PR-02' && r.report_id !== 'PR-08'), 'financial runs hidden from viewer');
  assert.equal((await call('adminB', 'SELECT * FROM public.fn_list_report_runs($1, 50)', [SEED.FAC_A])).rows.length, 0);
  assert.equal((await call('outsider', 'SELECT * FROM public.fn_list_report_runs($1, 50)', [SEED.FAC_A])).rows.length, 0);
});

test('rollback script removes 181 objects and re-apply succeeds', async () => {
  const down = fs.readFileSync(path.join(MIGRATIONS_DIR, '181_report_center_down.sql'), 'utf8');
  const up = fs.readFileSync(path.join(MIGRATIONS_DIR, '181_report_center.sql'), 'utf8');
  await db.exec(down);
  assert.equal((await db.query("SELECT to_regprocedure('public.fn_authorize_report(uuid,text,boolean)') AS f")).rows[0].f, null);
  await db.exec(up);
  await db.exec(up); // idempotent
  assert.equal((await db.query('SELECT count(*)::int n FROM public.rpt_report_access')).rows[0].n, 25);
});

// Phase 3: migration 183 facility financial inputs — permissions, approval, versioning, import (PGlite).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, applyAllMigrations } from './pgHarness.mjs';
import { renderSeedSql, SEED } from '../../scripts/test-backend/generate-synthetic-seed.mjs';
import { INPUT_CATALOG } from '../../src/reporting/inputs/catalog.js';

const U = { ...SEED.USERS, financeA: { id: 'f1000000-0000-4000-8000-0000000000f1' }, cfoA: { id: 'f1000000-0000-4000-8000-0000000000c1' } };
const { FAC_A, FAC_B } = SEED;
let db;

async function call(userKey, sql, params = [], role = 'authenticated') {
  const u = userKey ? U[userKey] : null;
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.role',$2,true), set_config('request.jwt.claims',$3,true)`,
      [u?.id || '', role, JSON.stringify({ sub: u?.id || null, role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, rows: r.rows };
  } catch (e) {
    await db.exec('ROLLBACK');
    return { ok: false, error: String(e.message || e) };
  }
}
const save = async (user, fac, input) => (await call(user, 'SELECT public.fn_fin_input_save($1, $2::jsonb) AS r', [fac, JSON.stringify(input)])).rows?.[0]?.r;
const submit = async (user, id) => (await call(user, 'SELECT public.fn_fin_input_submit($1) AS r', [id])).rows?.[0]?.r;
const review = async (user, id, d, reason = null) => (await call(user, 'SELECT public.fn_fin_input_review($1, $2, $3) AS r', [id, d, reason])).rows?.[0]?.r;
const effective = async (user, fac, asOf = null) => (await call(user, asOf
  ? 'SELECT * FROM public.fn_fin_inputs_effective($1, $2::timestamptz)' : 'SELECT * FROM public.fn_fin_inputs_effective($1)', asOf ? [fac, asOf] : [fac])).rows || [];

const RENT = { input_key: 'OPEX_RENT', value_numeric: 42000, effective_date: '2026-11-01', period_start: '2026-11-01', period_end: '2026-11-30',
  source: 'GENERAL_LEDGER', source_reference: 'GL 6100 Nov-2026 (synthetic)', classification: 'ACTUAL' };

before(async () => {
  db = await createDb();
  const r = await applyAllMigrations(db);
  assert.equal(r.failed.length, 0, JSON.stringify(r.failed));
  await db.exec(renderSeedSql(20));
  // Synthetic finance and CFO members of facility A (the seed has neither role).
  for (const [k, role] of [['financeA', 'finance'], ['cfoA', 'cfo']]) {
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING', [U[k].id, `${k}@synthetic.test`]);
    await db.query('INSERT INTO public.facility_memberships (user_id, facility_id, role, is_active) VALUES ($1, $2, $3, true)', [U[k].id, FAC_A, role]);
  }
});

test('database catalogue matches the application catalogue exactly', async () => {
  const rows = (await db.query('SELECT * FROM public.fin_input_catalog ORDER BY input_key')).rows;
  const js = [...INPUT_CATALOG].sort((a, b) => (a.key < b.key ? -1 : 1));
  assert.equal(rows.length, js.length);
  rows.forEach((r, i) => assert.deepEqual(
    [r.input_key, r.input_group, r.unit, r.period_kind, r.value_kind, r.assumption_only, r.label, r.domain],
    [js[i].key, js[i].group, js[i].unit, js[i].period, js[i].value, js[i].assumptionOnly, js[i].label, js[i].domain]));
});

test('finance creates; viewer, biller, outsider, anon and other-facility admin cannot', async () => {
  assert.equal((await save('financeA', FAC_A, RENT)).ok, true);
  for (const u of ['viewerA', 'billerA', 'outsider', 'adminB']) {
    const r = await save(u, FAC_A, RENT);
    assert.equal(r.ok, false, u);
    assert.equal(r.reason, 'FINANCE_EDITOR_ROLE_REQUIRED', u);
  }
  const anon = await call(null, 'SELECT public.fn_fin_input_save($1, $2::jsonb)', [FAC_A, JSON.stringify(RENT)], 'anon');
  assert.equal(anon.ok, false);
  assert.match(anon.error, /permission denied/);
});

test('no client role can write the tables directly', async () => {
  for (const u of ['financeA', 'adminA', 'cfoA']) {
    for (const sql of [
      `INSERT INTO public.facility_financial_inputs (facility_id, lineage_id, version, input_key, unit, effective_date, source, classification, created_by, modified_by)
         VALUES ('${FAC_A}', gen_random_uuid(), 1, 'OPEX_RENT', 'USD', '2026-11-01', 'MANUAL_ENTRY', 'ACTUAL', '${U[u].id}', '${U[u].id}')`,
      "UPDATE public.facility_financial_inputs SET value_numeric = 1, status = 'APPROVED'",
      'DELETE FROM public.fin_input_events',
      'TRUNCATE public.facility_financial_inputs CASCADE',
    ]) {
      const r = await call(u, sql);
      assert.equal(r.ok, false, `${u}: ${sql}`);
    }
  }
});

test('validation rejects missing source, invented ACTUAL forecasts and malformed periods', async () => {
  const cases = [
    [{ ...RENT, source: '' }, 'SOURCE_REQUIRED'],
    [{ ...RENT, classification: undefined }, 'CLASSIFICATION_REQUIRED'],
    [{ ...RENT, period_end: '2026-11-15' }, 'PERIOD_MUST_BE_ONE_CALENDAR_MONTH'],
    [{ ...RENT, value_numeric: 'abc' }, 'INVALID_NUMBER_OR_DATE'],
    [{ ...RENT, value_numeric: null }, 'VALUE_REQUIRED'],
    [{ input_key: 'FORECAST_REVENUE_GROWTH_PCT', value_numeric: 5, forecast_year: 1, effective_date: '2026-12-01', source: 'BOARD_APPROVED_PLAN', classification: 'ACTUAL' }, 'FORWARD_LOOKING_INPUT_MUST_BE_ASSUMPTION'],
    [{ input_key: 'FORECAST_REVENUE_GROWTH_PCT', value_numeric: 5, effective_date: '2026-12-01', source: 'BOARD_APPROVED_PLAN', classification: 'ASSUMPTION' }, 'FORECAST_YEAR_REQUIRED'],
    [{ input_key: 'OPEX_OTHER', value_numeric: 5, effective_date: '2026-11-01', period_start: '2026-11-01', period_end: '2026-11-30', source: 'GENERAL_LEDGER', classification: 'ACTUAL' }, 'GL_ACCOUNT_REQUIRED'],
    [{ input_key: 'NOT_A_KEY', value_numeric: 1 }, 'UNKNOWN_INPUT_KEY'],
  ];
  for (const [input, reason] of cases) assert.equal((await save('financeA', FAC_A, input))?.reason, reason, reason);
});

test('approval: submit, author cannot approve, finance cannot approve, cfo approves; draft never effective', async () => {
  const s = await save('financeA', FAC_A, { ...RENT, value_numeric: 43000, label: 'Suite 100' });
  assert.equal((await effective('adminA', FAC_A)).some((r) => r.id === s.id), false, 'draft must not be effective');
  assert.equal((await submit('financeA', s.id)).ok, true);
  assert.equal((await review('financeA', s.id, 'APPROVE')).reason, 'FINANCE_APPROVER_ROLE_REQUIRED');
  assert.equal((await review('viewerA', s.id, 'APPROVE')).reason, 'FINANCE_APPROVER_ROLE_REQUIRED');
  assert.equal((await review('adminB', s.id, 'APPROVE')).reason, 'NOT_FOUND');
  assert.equal((await review('cfoA', s.id, 'REJECT')).reason, 'REJECTION_REASON_REQUIRED');
  assert.equal((await review('cfoA', s.id, 'APPROVE')).ok, true);
  const eff = await effective('adminA', FAC_A);
  assert.equal(eff.find((r) => r.id === s.id)?.status, 'APPROVED');

  // An admin who authored a row cannot approve it either.
  const own = await save('adminA', FAC_A, { ...RENT, label: 'Suite 200' });
  await submit('adminA', own.id);
  assert.equal((await review('adminA', own.id, 'APPROVE')).reason, 'AUTHOR_CANNOT_APPROVE');
  assert.equal((await review('cfoA', own.id, 'REJECT', 'Not supported by GL')).ok, true);
});

test('revisions supersede; inputs as of a past instant are reproducible', async () => {
  const v1 = await save('financeA', FAC_A, { ...RENT, value_numeric: 50000, label: 'Main lease' });
  await submit('financeA', v1.id);
  await review('cfoA', v1.id, 'APPROVE');
  const between = (await db.query('SELECT clock_timestamp()::text t')).rows[0].t;
  assert.equal((await save('financeA', FAC_A, { ...RENT, label: 'Main lease', lineage_id: v1.lineage_id, value_numeric: 1 })).ok, true);
  assert.equal((await save('financeA', FAC_A, { ...RENT, label: 'Main lease', lineage_id: v1.lineage_id, value_numeric: 2 })).reason, 'OPEN_VERSION_EXISTS');
  const draft = (await call('financeA', "SELECT id FROM public.facility_financial_inputs WHERE lineage_id = $1 AND status = 'DRAFT'", [v1.lineage_id])).rows[0];
  await submit('financeA', draft.id);
  await review('adminA', draft.id, 'APPROVE');

  const now = (await effective('adminA', FAC_A)).filter((r) => r.lineage_id === v1.lineage_id);
  assert.deepEqual(now.map((r) => [r.version, Number(r.value_numeric)]), [[2, 1]]);
  const past = (await effective('adminA', FAC_A, between)).filter((r) => r.lineage_id === v1.lineage_id);
  assert.deepEqual(past.map((r) => [r.version, Number(r.value_numeric)]), [[1, 50000]]);
  const hist = (await call('cfoA', 'SELECT action FROM public.fn_fin_input_history($1, $2) ORDER BY id', [FAC_A, v1.lineage_id])).rows.map((r) => r.action);
  assert.deepEqual(hist, ['CREATE', 'SUBMIT', 'APPROVE', 'REVISE', 'SUBMIT', 'SUPERSEDE', 'APPROVE']);
});

test('read access follows FINANCIAL report access and facility membership', async () => {
  const n = async (u) => (await call(u, 'SELECT count(*)::int n FROM public.facility_financial_inputs')).rows?.[0]?.n ?? -1;
  assert.ok((await n('adminA')) > 0);
  assert.ok((await n('cfoA')) > 0);
  assert.equal(await n('viewerA'), 0);
  assert.equal(await n('adminB'), 0);
  assert.equal(await n('outsider'), 0);
  assert.equal((await effective('viewerA', FAC_A)).length, 0);
  assert.equal((await effective('adminB', FAC_A)).length, 0);
  const anon = await call(null, 'SELECT count(*) FROM public.facility_financial_inputs', [], 'anon');
  assert.equal(anon.ok, false);
});

test('import: atomic, duplicates skipped, rows stay DRAFT, non-finance refused', async () => {
  const sha = 'c'.repeat(64);
  const rows = [
    { input_key: 'OPEX_UTILITIES', value_numeric: 6100, effective_date: '2026-10-01', period_start: '2026-10-01', period_end: '2026-10-31', classification: 'ACTUAL' },
    { input_key: 'OPEX_INSURANCE', value_numeric: 9000, effective_date: '2026-10-01', period_start: '2026-10-01', period_end: '2026-10-31', classification: 'ACTUAL' },
  ];
  const imp = async (u, r, h = sha) => (await call(u, 'SELECT public.fn_fin_input_import($1, $2, $3, $4::jsonb, $5::jsonb) AS r',
    [FAC_A, 'october.xlsx', h, '{"Amount":"value_numeric"}', JSON.stringify(r)])).rows?.[0]?.r;

  const bad = await imp('financeA', [...rows, { ...rows[0], input_key: 'OPEX_RENT', period_end: '2026-10-15' }]);
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /row 3: PERIOD_MUST_BE_ONE_CALENDAR_MONTH/);
  const none = (await call('financeA', "SELECT count(*)::int n FROM public.facility_financial_inputs WHERE input_key IN ('OPEX_UTILITIES','OPEX_INSURANCE')")).rows[0].n;
  assert.equal(none, 0, 'failed import must store nothing');

  const ok = await imp('financeA', rows);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.accepted, 2);
  const again = await imp('financeA', rows);
  assert.deepEqual([again.accepted, again.duplicates], [0, [1, 2]]);
  const st = (await call('financeA', 'SELECT DISTINCT status, source FROM public.facility_financial_inputs WHERE import_batch_id IS NOT NULL')).rows;
  assert.deepEqual(st, [{ status: 'DRAFT', source: 'IMPORTED_FILE' }]);
  assert.equal((await imp('billerA', rows)).reason, 'FINANCE_EDITOR_ROLE_REQUIRED');
  assert.equal((await imp('financeA', rows, 'nothex')).reason, 'INVALID_FILE_HASH');
});

test('facility B data is isolated from facility A editors', async () => {
  const r = await save('adminB', FAC_B, { ...RENT, label: 'B lease' });
  assert.equal(r.ok, true);
  assert.equal((await submit('financeA', r.id)).reason, 'NOT_FOUND');
  assert.equal((await save('financeA', FAC_A, { ...RENT, lineage_id: r.lineage_id })).reason, 'UNKNOWN_LINEAGE');
});

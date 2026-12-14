#!/usr/bin/env node
// Post-setup smoke test against a RUNNING synthetic backend (local or approved staging):
// Auth sign-in per role, PostgREST + RLS isolation, RPC payment posting/authorization,
// anonymous denial and Edge Function reachability. Run verify-isolation.mjs first.
// Usage: node scripts/test-backend/smoke-rest.mjs [envFile=.env.test.local]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const envFile = path.resolve(ROOT, process.argv[2] || '.env.test.local');
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const URL_ = env.VITE_SUPABASE_URL.replace(/\/+$/, '');
const KEY = env.VITE_SUPABASE_ANON_KEY;
const PW = process.env.ASC_SYNTHETIC_PASSWORD || 'LocalSynthetic-ChangeMe-2026';
const FAC_A = 'f0000000-0000-4000-8000-0000000000a1';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  - ' + detail : ''}`); };
const h = (t) => ({ apikey: KEY, 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) });
async function signIn(email) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: 'POST', headers: h(), body: JSON.stringify({ email, password: PW }) });
  return r.ok ? (await r.json()).access_token : null;
}
const rest = (t, q) => fetch(`${URL_}/rest/v1/${q}`, { headers: h(t) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const rpc = (t, fn, args) => fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h(t), body: JSON.stringify(args) })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

const tok = {};
for (const u of ['admin.a', 'biller.a', 'viewer.a', 'admin.b', 'outsider']) {
  tok[u] = await signIn(`${u}@synthetic.test`);
  check(`auth: ${u} signs in`, Boolean(tok[u]));
}
const facsA = await rest(tok['admin.a'], 'surgeries?select=facility_id&limit=1000');
check('rls: admin.a sees only facility A', facsA.status === 200 && facsA.body.length > 0 && facsA.body.every((r) => r.facility_id === FAC_A));
const out = await rest(tok.outsider, 'surgeries?select=id&limit=1');
check('rls: outsider sees no cases', out.status === 200 && out.body.length === 0);
const anon = await rest(null, 'surgeries?select=id&limit=1');
check('anon: no case rows', anon.status !== 200 || anon.body.length === 0, `HTTP ${anon.status}`);

const cs = await rest(tok['biller.a'], `surgeries?select=id,insurance_paid&facility_id=eq.${FAC_A}&status=eq.Completed&cancelled_at=is.null&limit=1`);
const caseId = cs.body?.[0]?.id;
const key = `smoke-${Date.now()}`;
const p = await rpc(tok['biller.a'], 'fn_post_case_payment', { p_surgery_id: caseId, p_kind: 'PATIENT', p_amount: 1.23, p_payment_date: new Date().toISOString().slice(0, 10), p_reference: key, p_idempotency_key: key });
check('rpc: biller posts payment on completed case', p.status === 200 && p.body?.ok === true, JSON.stringify(p.body).slice(0, 120));
const d = await rpc(tok['biller.a'], 'fn_post_case_payment', { p_surgery_id: caseId, p_kind: 'PATIENT', p_amount: 1.23, p_payment_date: new Date().toISOString().slice(0, 10), p_reference: key, p_idempotency_key: key });
check('rpc: duplicate submission not re-posted', d.body?.duplicate === true);
const v = await rpc(tok['viewer.a'], 'fn_post_case_payment', { p_surgery_id: caseId, p_kind: 'PATIENT', p_amount: 1, p_payment_date: '2026-12-01', p_reference: 'v', p_idempotency_key: `v-${key}` });
check('rpc: viewer denied', v.status >= 400);
const b = await rpc(tok['admin.b'], 'fn_post_case_payment', { p_surgery_id: caseId, p_kind: 'PATIENT', p_amount: 1, p_payment_date: '2026-12-01', p_reference: 'b', p_idempotency_key: `b-${key}` });
check('rpc: other facility denied', b.status >= 400);
const an = await rpc(null, 'fn_post_case_payment', { p_surgery_id: caseId, p_kind: 'PATIENT', p_amount: 1, p_payment_date: '2026-12-01', p_reference: 'a', p_idempotency_key: `a-${key}` });
check('rpc: anon denied', an.status >= 400);
const ex = await rpc(tok['viewer.a'], 'fn_authorize_export', { p_facility_id: FAC_A, p_format: 'csv', p_contains_phi: true });
check('export: viewer PHI refused', ex.status === 200 && ex.body?.phi_allowed === false, JSON.stringify(ex.body).slice(0, 120));
const fn = await fetch(`${URL_}/functions/v1/gemini-proxy`, { method: 'OPTIONS', headers: h(tok['admin.a']) }).catch(() => ({ status: 0 }));
check('edge: gemini-proxy reachable', fn.status > 0 && fn.status < 500, `HTTP ${fn.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);

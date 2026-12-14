#!/usr/bin/env node
// Refuses to proceed unless the target is an isolated synthetic test backend.
// Usage: node scripts/test-backend/verify-isolation.mjs [envFile=.env.test.local]
// Checks: (1) ASC_TEST_BACKEND_DATA=synthetic; (2) URL is localhost, or a staging URL listed in
// ASC_STAGING_ALLOWED_URLS; (3) URL differs from the application's production URL in .env;
// (4) if reachable, the backend contains the synthetic marker facility and no other facilities.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const parse = (f) => (fs.existsSync(f) ? Object.fromEntries(fs.readFileSync(f, 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]])) : {});
const fail = (msg) => { console.error(`REFUSED: ${msg}`); process.exit(3); };

const envFile = path.resolve(ROOT, process.argv[2] || '.env.test.local');
const env = { ...parse(envFile), ...process.env };
const prod = parse(path.join(ROOT, '.env')).VITE_SUPABASE_URL || '';
const url = (env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
if (!url) fail(`VITE_SUPABASE_URL missing in ${path.basename(envFile)}`);
if (env.ASC_TEST_BACKEND_DATA !== 'synthetic') fail('ASC_TEST_BACKEND_DATA must be "synthetic"');
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);
const allowed = (env.ASC_STAGING_ALLOWED_URLS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
if (!local && !allowed.includes(url)) fail(`${url} is neither localhost nor listed in ASC_STAGING_ALLOWED_URLS`);
if (prod && prod.replace(/\/+$/, '') === url) fail('target URL equals the application URL in .env (production)');

if (env.VITE_SUPABASE_ANON_KEY && !process.argv.includes('--offline')) {
  try {
    const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'super.admin@synthetic.test', password: env.ASC_SYNTHETIC_PASSWORD || 'LocalSynthetic-ChangeMe-2026' }),
    });
    if (!r.ok) fail(`synthetic super admin cannot sign in (HTTP ${r.status}); not the synthetic backend`);
    const { access_token: t } = await r.json();
    const f = await fetch(`${url}/rest/v1/facilities?select=id,name`, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${t}` } });
    const rows = f.ok ? await f.json() : [];
    if (!rows.length || rows.some((x) => !/^Synthetic /.test(x.name))) fail('backend contains non-synthetic facilities');
  } catch (e) {
    fail(`backend unreachable at ${url} (${e.message}); start it first or pass --offline`);
  }
}
console.log(`OK: isolated synthetic target ${url}${local ? ' (local)' : ' (approved staging)'}`);

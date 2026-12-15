import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_ACCESS } from '../../src/reporting/registry/categories.js';
import { canRoleAccess } from '../../src/reporting/reportAccess.js';
import { getReportById } from '../../src/reporting/registry/reportRegistry.js';
import { validateEnvironment } from '../../src/lib/env.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/181_report_center.sql'), 'utf8');

test('client role map equals the server role map in migration 181', () => {
  const body = sql.slice(sql.indexOf('fn_report_role_levels(p_role TEXT)'), sql.indexOf('$$;', sql.indexOf('fn_report_role_levels(p_role TEXT)')));
  const server = {};
  for (const m of body.matchAll(/WHEN p_role IN \(([^)]+)\) THEN ARRAY\[([^\]]+)\]/g)) {
    const levels = [...m[2].matchAll(/'([A-Z]+)'/g)].map((x) => x[1]);
    for (const r of m[1].matchAll(/'([a-z_]+)'/g)) server[r[1]] = levels;
  }
  assert.deepEqual(server, ROLE_ACCESS);
});

test('canRoleAccess follows access levels; unknown role sees nothing', () => {
  assert.equal(canRoleAccess('cfo', getReportById('PR-25')), true);
  assert.equal(canRoleAccess('biller', getReportById('PR-25')), false);
  assert.equal(canRoleAccess('viewer', getReportById('PR-03')), true);
  assert.equal(canRoleAccess('hacker', getReportById('PR-03')), false);
});

test('Report Center is disabled in production unless explicitly enabled', () => {
  const base = { VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' };
  assert.equal(validateEnvironment({ ...base, VITE_APP_ENV: 'production' }).enableReportCenter, false);
  assert.equal(validateEnvironment({ ...base, VITE_APP_ENV: 'production', VITE_ENABLE_REPORT_CENTER: 'true' }).enableReportCenter, true);
  assert.equal(validateEnvironment({ ...base }).enableReportCenter, true);
  assert.equal(validateEnvironment({ ...base, VITE_ENABLE_REPORT_CENTER: 'false' }).enableReportCenter, false);
});

test('no Report Center code sends data to external services', () => {
  const files = ['src/components/ReportCenterView.jsx', 'src/reporting/reportService.js', ...fs.readdirSync(path.join(ROOT, 'src/reporting/export')).map((f) => `src/reporting/export/${f}`)];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|mailto:|openai|anthropic|storage\.from\(/i.test(src), f);
  }
});

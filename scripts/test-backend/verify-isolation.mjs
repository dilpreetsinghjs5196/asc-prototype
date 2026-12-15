#!/usr/bin/env node
// Refuses to proceed unless the target is an isolated synthetic test or hosted staging backend.
// Usage: node scripts/test-backend/verify-isolation.mjs [envFile=.env.staging.local] [--offline]
import path from 'node:path';
import { assertIsolatedSyntheticTarget, failTarget } from './guard-target.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const offline = process.argv.includes('--offline');
const { env, url, anonKey, isLocal } = assertIsolatedSyntheticTarget(args[0] || '.env.staging.local');

if (anonKey && !offline) {
  try {
    const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'super.admin@synthetic.test',
        password: env.ASC_SYNTHETIC_PASSWORD || 'LocalSynthetic-ChangeMe-2026',
      }),
    });
    if (!r.ok) failTarget(`synthetic super admin cannot sign in (HTTP ${r.status}); not the synthetic backend`);
    const { access_token: t } = await r.json();
    const f = await fetch(`${url}/rest/v1/facilities?select=id,name`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${t}` },
    });
    const rows = f.ok ? await f.json() : [];
    if (!rows.length || rows.some((x) => !/^Synthetic /.test(x.name))) {
      failTarget('backend contains non-synthetic facilities');
    }
  } catch (e) {
    failTarget(`backend unreachable at ${url} (${e.message}); check target or pass --offline`);
  }
}

console.log(`OK: isolated synthetic target ${url}${isLocal ? ' (local)' : ' (approved hosted staging)'}`);

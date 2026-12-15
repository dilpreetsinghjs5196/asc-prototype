import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import viteConfig from '../vite.config.js';

const PROD_URL = 'https://isutllqthmakvwgduaos.supabase.co';

function runGuard({ mode, isPreview, env = {} }) {
  const envDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-guard-'));
  try {
    const vars = { VITE_SUPABASE_URL: PROD_URL, VITE_SUPABASE_ANON_KEY: 'test-anon-key', ...env };
    fs.writeFileSync(path.join(envDir, '.env'), Object.entries(vars).map(([k, v]) => `${k}=${v}`).join('\n'));
    const config = viteConfig({ mode, command: 'serve', isPreview });
    const guard = config.plugins.flat().find((p) => p?.name === 'asc-dev-env-guard');
    guard.configResolved({ command: 'serve', envDir });
  } finally {
    fs.rmSync(envDir, { recursive: true, force: true });
  }
}

test('vite preview of a production build may target production Supabase', () => {
  assert.doesNotThrow(() => runGuard({ mode: 'production', isPreview: true }));
});

test('vite dev server stays blocked from production Supabase in every mode', () => {
  for (const mode of ['development', 'staging', 'production']) {
    assert.throws(() => runGuard({ mode, isPreview: false }), /blocked from connecting to production/);
  }
});

test('vite preview in non-production modes stays blocked from production Supabase', () => {
  for (const mode of ['development', 'staging']) {
    assert.throws(() => runGuard({ mode, isPreview: true }), /blocked from connecting to production/);
  }
});

test('production preview still validates production configuration', () => {
  assert.throws(
    () => runGuard({ mode: 'production', isPreview: true, env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54321' } }),
    /cannot target a localhost/
  );
});

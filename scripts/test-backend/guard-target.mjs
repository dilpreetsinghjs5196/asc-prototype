#!/usr/bin/env node
// Shared target-verification guard for all ASCANALYST test/staging scripts.
// Refuses to proceed unless the target is an isolated synthetic test/staging backend
// and NEVER production or legacy-dev Supabase.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const BLOCKED_PRODUCTION_REFS = ['isutllqthmakvwgduaos'];
const BLOCKED_LEGACY_DEV_REFS = ['xeqbfrxoozaltcxvitfa'];

export function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(filePath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]])
  );
}

export function failTarget(msg) {
  console.error(`REFUSED: ${msg}`);
  process.exit(3);
}

/**
 * Validates that the target envFile points to an isolated synthetic backend
 * (either localhost or an explicitly approved hosted staging URL in ASC_STAGING_ALLOWED_URLS).
 */
export function assertIsolatedSyntheticTarget(envFileArg = '.env.staging.local') {
  const envFile = path.resolve(ROOT, envFileArg);
  if (!fs.existsSync(envFile)) {
    failTarget(`environment file not found: ${path.basename(envFile)} (copy from .env.staging.example or .env.test.example)`);
  }

  const env = { ...parseEnvFile(envFile), ...process.env };
  const prodEnv = parseEnvFile(path.join(ROOT, '.env'));
  const localEnv = parseEnvFile(path.join(ROOT, '.env.local'));
  const prodUrl = (prodEnv.VITE_SUPABASE_URL || localEnv.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');

  const url = (env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!url) failTarget(`VITE_SUPABASE_URL missing in ${path.basename(envFile)}`);

  for (const ref of BLOCKED_PRODUCTION_REFS) {
    if (url.includes(ref) || (env.SUPABASE_DB_URL || '').includes(ref) || (env.SUPABASE_PROJECT_REF || '') === ref) {
      failTarget(`target references production Supabase project (${ref})`);
    }
  }
  for (const ref of BLOCKED_LEGACY_DEV_REFS) {
    if (url.includes(ref) || (env.SUPABASE_DB_URL || '').includes(ref) || (env.SUPABASE_PROJECT_REF || '') === ref) {
      failTarget(`target references blocked legacy-dev Supabase project (${ref})`);
    }
  }

  if (prodUrl && prodUrl === url) {
    failTarget('target URL equals the production application URL in .env/.env.local');
  }

  if (env.ASC_TEST_BACKEND_DATA !== 'synthetic') {
    failTarget('ASC_TEST_BACKEND_DATA must be "synthetic"');
  }

  const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);
  const allowed = (env.ASC_STAGING_ALLOWED_URLS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (!isLocal && !allowed.includes(url)) {
    failTarget(`${url} is neither localhost nor listed in ASC_STAGING_ALLOWED_URLS`);
  }

  return {
    envFile,
    env,
    url,
    anonKey: env.VITE_SUPABASE_ANON_KEY || '',
    isLocal,
    isHostedStaging: !isLocal,
  };
}

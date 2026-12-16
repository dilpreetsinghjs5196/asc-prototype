#!/usr/bin/env node
// Docker-free hosted staging preparation & verification script.
// 1. Generates deterministic synthetic seed (no PHI).
// 2. Stages ordered forward migrations (excluding *_down.sql) into .supabase-test/supabase/.
// 3. Verifies target isolation (refuses production & unapproved URLs).
// 4. Unless --prepare-only is passed, runs REST/RLS/RPC smoke tests against the hosted staging project.
//
// Usage:
//   node scripts/test-backend/verify-hosted-staging.mjs --prepare-only
//   node scripts/test-backend/verify-hosted-staging.mjs [.env.staging.local]
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { assertIsolatedSyntheticTarget, ROOT } from './guard-target.mjs';

const args = process.argv.slice(2);
const prepareOnly = args.includes('--prepare-only');
const envArg = args.find((a) => !a.startsWith('--')) || '.env.staging.local';

function runNode(relScript, scriptArgs = []) {
  execFileSync(process.execPath, [path.join(ROOT, relScript), ...scriptArgs], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

runNode('scripts/test-backend/generate-synthetic-seed.mjs');
runNode('scripts/test-backend/stage-cli-workdir.mjs');

if (prepareOnly) {
  console.log('OK: Docker-free staging bundle prepared in .supabase-test/supabase/ (migrations + synthetic seed + functions).');
  process.exit(0);
}

const { envFile, url } = assertIsolatedSyntheticTarget(envArg);
console.log(`Verifying approved hosted staging target: ${url}`);
runNode('scripts/test-backend/verify-isolation.mjs', [envFile]);
runNode('scripts/test-backend/smoke-rest.mjs', [envFile]);

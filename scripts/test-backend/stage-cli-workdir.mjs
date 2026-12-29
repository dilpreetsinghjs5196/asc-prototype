#!/usr/bin/env node
// Stage a Supabase-CLI-compatible copy of the schema in .supabase-test/ (git-ignored).
// Why: supabase/migrations holds *_down.sql rollback files and two files share version "002",
// which the CLI rejects (versions must be unique; down files would run as migrations).
// The staged copy uses the same order as tests/db/pgHarness.mjs (proven by the PGlite suites):
// schema_setup.sql bootstrap, then up-migrations in localeCompare order, versioned 1..N.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'supabase', 'migrations');
const OUT = path.join(ROOT, '.supabase-test', 'supabase');
fs.rmSync(path.join(OUT, 'migrations'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'migrations'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'functions'), { recursive: true });

const ups = fs.readdirSync(SRC).filter((f) => f.endsWith('.sql') && !f.endsWith('_down.sql')).sort((a, b) => a.localeCompare(b, 'en'));
const files = [];
const boot = path.join(ROOT, 'schema_setup.sql');
if (fs.existsSync(boot)) files.push(['schema_setup.sql', boot]);
// Legacy dashboard-created columns that production has but no migration creates (finding VF-DB-01).
// Required on a FRESH database for 002/015/041/050; test backend only.
files.push(['000_prod_parity_bootstrap.sql', path.join(ROOT, 'tests', 'db', 'prod_parity_bootstrap.sql')]);
for (const f of ups) files.push([f, path.join(SRC, f)]);
files.forEach(([name, src], i) => {
  const version = String(20260101000000 + i + 1);
  fs.copyFileSync(src, path.join(OUT, 'migrations', `${version}_${name.replace(/^\d+_/, '').replace(/\.sql$/, '')}.sql`));
});
fs.copyFileSync(path.join(ROOT, 'supabase', 'config.toml'), path.join(OUT, 'config.toml'));
fs.copyFileSync(path.join(ROOT, 'supabase', 'seed', 'synthetic_seed.sql'), path.join(OUT, 'seed.sql'));
for (const fn of ['gemini-proxy', 'ingest-sis-staging']) {
  const fnPath = path.join(ROOT, 'supabase', 'functions', fn);
  if (fs.existsSync(fnPath)) {
    fs.cpSync(fnPath, path.join(OUT, 'functions', fn), { recursive: true });
  }
}
const hasProdStagingMigration = ups.some((f) => f.startsWith('196_sis_staging_pipeline'));
const ext = path.join(ROOT, 'chrome-extension', 'ASCANALYST-SIS-Unified-Extractor-v6.5-Desktop-Hotfix', 'backend');
if (!hasProdStagingMigration && fs.existsSync(path.join(ext, 'ingest-sis-staging'))) {
  fs.cpSync(path.join(ext, 'ingest-sis-staging'), path.join(OUT, 'functions', 'ingest-sis-staging'), { recursive: true });
  const v = String(20260101000000 + files.length + 1);
  fs.copyFileSync(path.join(ext, 'staging.sql'), path.join(OUT, 'migrations', `${v}_sis_staging_extension.sql`));
}
console.log(`staged ${files.length} migrations + seed + functions into ${path.relative(ROOT, OUT)}`);

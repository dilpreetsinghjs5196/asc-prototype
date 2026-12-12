// Real PostgreSQL (PGlite / WASM) harness for executing ASCANALYST migrations locally.
// Minimal Supabase shim: auth schema, auth.uid()/jwt()/role(), anon/authenticated/service_role roles.
// Synthetic data only. Never connects to any remote database.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const MIGRATIONS_DIR = process.env.ASC_MIGRATIONS_DIR || path.join(REPO_ROOT, 'supabase', 'migrations');

// Default privileges mirror hosted Supabase (public objects granted to anon/authenticated/service_role)
// so tests reproduce real production exposure rather than an artificially locked-down DB.
export const SUPABASE_SHIM = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$f$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
$f$ SELECT NULLIF(current_setting('request.jwt.claim.role', true), '') $f$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
$f$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
CREATE OR REPLACE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS
$f$ SELECT auth.jwt()->>'email' $f$;
GRANT USAGE ON SCHEMA public, auth, extensions TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
GRANT SELECT ON auth.users TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
`;

export function listUpMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && !f.endsWith('_down.sql'))
    .sort((a, b) => a.localeCompare(b, 'en'));
}

export async function createDb() {
  const db = new PGlite({ extensions: { pgcrypto, uuid_ossp, btree_gist, pg_trgm } });
  await db.exec(SUPABASE_SHIM);
  return db;
}

/** Apply schema_setup.sql bootstrap + every up migration. Returns { applied, failed }. */
export async function applyAllMigrations(db, { stopOnError = false, only = null, log = false } = {}) {
  const applied = [];
  const failed = [];
  const run = async (label, sql) => {
    try {
      await db.exec(sql);
      applied.push(label);
      if (log) console.log('ok  ', label);
      return true;
    } catch (e) {
      try { await db.exec('ROLLBACK'); } catch { /* not in a tx */ }
      failed.push({ file: label, error: String(e.message).slice(0, 300) });
      if (log) console.log('FAIL', label, String(e.message).slice(0, 200));
      return false;
    }
  };
  const boot = path.join(REPO_ROOT, 'schema_setup.sql');
  if (fs.existsSync(boot)) await run('schema_setup.sql', fs.readFileSync(boot, 'utf8'));
  await run('prod_parity_bootstrap.sql', fs.readFileSync(path.join(__dirname, 'prod_parity_bootstrap.sql'), 'utf8'));
  for (const f of listUpMigrations()) {
    if (only && !only(f)) continue;
    const ok = await run(f, fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
    if (!ok && stopOnError) break;
  }
  return { applied, failed };
}

/**
 * Run fn(tx) impersonating a Supabase role/user. Always rolled back.
 * Returns { ok, value } or { ok:false, error }.
 */
export async function asUser(db, { role = 'authenticated', userId = null, email = null }, fn) {
  const claims = JSON.stringify({ sub: userId, role, email });
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true),
                           set_config('request.jwt.claim.role', $2, true),
                           set_config('request.jwt.claims', $3, true)`, [userId || '', role, claims]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const value = await fn(db);
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  } finally {
    await db.exec('ROLLBACK');
  }
}

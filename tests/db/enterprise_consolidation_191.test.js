import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIG_UP = fs.readFileSync(path.resolve('supabase/migrations/191_enterprise_multi_facility_consolidation.sql'), 'utf8');
const MIG_DOWN = fs.readFileSync(path.resolve('supabase/migrations/191_enterprise_multi_facility_consolidation_down.sql'), 'utf8');

async function setupDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', TRUE), '')::UUID;
    $$ LANGUAGE sql STABLE;
    CREATE TABLE public.organizations (id UUID PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE public.facilities (id UUID PRIMARY KEY, organization_id UUID REFERENCES public.organizations(id), name TEXT NOT NULL);
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    INSERT INTO auth.users VALUES
      ('11111111-1111-4111-8111-111111111111', 'cfo@org1.test'),
      ('22222222-2222-4222-8222-222222222222', 'cfo@org2.test');
    INSERT INTO public.organizations VALUES
      ('aaaa1111-1111-4111-8111-111111111111', 'Org One'),
      ('bbbb2222-2222-4222-8222-222222222222', 'Org Two');
    INSERT INTO public.facilities VALUES
      ('f1111111-1111-4111-8111-111111111111', 'aaaa1111-1111-4111-8111-111111111111', 'Org1 Fac1'),
      ('f2222222-2222-4222-8222-222222222222', 'bbbb2222-2222-4222-8222-222222222222', 'Org2 Fac1');
  `);
  await db.exec(MIG_UP);
  await db.exec(`
    INSERT INTO public.organization_memberships (organization_id, user_id, org_role) VALUES
      ('aaaa1111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111', 'org_cfo');
    INSERT INTO public.enterprise_feature_flags (organization_id, consolidated_reporting_enabled) VALUES
      ('aaaa1111-1111-4111-8111-111111111111', FALSE);
  `);
  return db;
}

test('Migration 191 enforces cross-org isolation, disabled-by-default H11, and clean rollback', async () => {
  const db = await setupDb();

  // Anon cannot read or execute
  await assert.rejects(async () => {
    await db.exec("SET LOCAL ROLE anon; SELECT * FROM public.organization_memberships;");
  });

  // Org1 CFO can authorize H10 for Org1 facility, but H11 is disabled by default
  await db.exec("SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', FALSE);");
  const okH10 = await db.query("SELECT public.fn_authorize_enterprise_report('aaaa1111-1111-4111-8111-111111111111', ARRAY['f1111111-1111-4111-8111-111111111111']::UUID[], 'H10') AS res");
  assert.equal(okH10.rows[0].res.authorized, true);

  await assert.rejects(async () => {
    await db.query("SELECT public.fn_authorize_enterprise_report('aaaa1111-1111-4111-8111-111111111111', ARRAY['f1111111-1111-4111-8111-111111111111']::UUID[], 'H11')");
  }, /FEATURE_DISABLED/);

  // Cross-org facility rejected
  await assert.rejects(async () => {
    await db.query("SELECT public.fn_authorize_enterprise_report('aaaa1111-1111-4111-8111-111111111111', ARRAY['f2222222-2222-4222-8222-222222222222']::UUID[], 'H10')");
  }, /CROSS_ORGANIZATION_VIOLATION/);

  // Org2 CFO cannot authorize Org1
  await db.exec("SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', FALSE);");
  await assert.rejects(async () => {
    await db.query("SELECT public.fn_authorize_enterprise_report('aaaa1111-1111-4111-8111-111111111111', ARRAY['f1111111-1111-4111-8111-111111111111']::UUID[], 'H10')");
  }, /FORBIDDEN/);

  // Clean down migration
  await db.exec("RESET ROLE;");
  await db.exec(MIG_DOWN);
  const check = await db.query("SELECT to_regclass('public.organization_memberships') AS t");
  assert.equal(check.rows[0].t, null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = (f) => fs.readFileSync(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8');
const ME = '00000000-0000-0000-0000-000000000001';
const OTHER = '00000000-0000-0000-0000-000000000002';
const ORG_A = '00000000-0000-0000-0000-00000000000a';
const ORG_B = '00000000-0000-0000-0000-00000000000b';

test('193 lets members read their own organization only, without policy recursion', async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '${ME}'::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE public.organizations (id uuid PRIMARY KEY);
    CREATE TABLE public.facilities (id uuid PRIMARY KEY);`);
  const m191 = sql('191_enterprise_multi_facility_consolidation.sql');
  await db.exec(m191.slice(0, m191.indexOf('CREATE OR REPLACE FUNCTION')));
  await db.exec(`
    INSERT INTO auth.users VALUES ('${ME}'), ('${OTHER}');
    INSERT INTO public.organizations VALUES ('${ORG_A}'), ('${ORG_B}');
    INSERT INTO public.organization_memberships (organization_id, user_id, org_role) VALUES
      ('${ORG_A}', '${ME}', 'org_cfo'), ('${ORG_A}', '${OTHER}', 'org_analyst'), ('${ORG_B}', '${OTHER}', 'org_owner');
    INSERT INTO public.enterprise_feature_flags (organization_id) VALUES ('${ORG_A}'), ('${ORG_B}');`);
  const read = async (table) => {
    await db.exec('SET ROLE authenticated');
    try { return (await db.query(`SELECT organization_id FROM public.${table}`)).rows.map((r) => r.organization_id); } finally { await db.exec('RESET ROLE'); }
  };
  await assert.rejects(read('organization_memberships'), /infinite recursion/);

  const m193 = sql('193_fix_org_membership_policy_recursion.sql');
  await db.exec(m193);
  await db.exec(m193); // safe to re-run
  assert.deepEqual(await read('organization_memberships'), [ORG_A, ORG_A]);
  assert.deepEqual(await read('enterprise_feature_flags'), [ORG_A]);

  await db.exec(`UPDATE public.organization_memberships SET is_active = FALSE WHERE user_id = '${ME}'`);
  assert.deepEqual(await read('organization_memberships'), []);
  await db.close();
});

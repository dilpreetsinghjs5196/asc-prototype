import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasToolPermission } from '../src/services/aiAnalystService.js';
import { extractFacilitySnapshot } from '../src/services/moduleAnalysis/analysisHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Non-Destructive Backend Hardening & Data Truth Fixes', () => {
  it('Migration 173 exists, is strictly non-destructive, and hardens RLS and triggers', () => {
    const upSql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '173_backend_rls_and_function_hardening.sql'),
      'utf8'
    );
    const downSql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '173_backend_rls_and_function_hardening_down.sql'),
      'utf8'
    );

    const sqlBody = upSql.replace(/--.*$/gm, '');
    assert.equal(/\bDELETE\s+FROM\b/i.test(sqlBody), false, 'Must not contain DELETE FROM');
    assert.equal(/\bTRUNCATE\b/i.test(sqlBody), false, 'Must not contain TRUNCATE');
    assert.equal(/\bDROP\s+TABLE\b/i.test(sqlBody), false, 'Must not contain DROP TABLE');
    assert.match(upSql, /p_facility_id IS NULL OR fm\.facility_id = p_facility_id/);
    assert.match(upSql, /NEW\.version := COALESCE\(OLD\.version, 1\) \+ 1/);
    assert.match(upSql, /SET search_path = public/);
    assert.match(upSql, /DROP POLICY IF EXISTS "claims_facility_isolation" ON public\.claims/);
    assert.match(upSql, /REVOKE EXECUTE ON FUNCTION public\.fn_get_public_tables\(\) FROM anon/);
    assert.ok(downSql.includes('CREATE OR REPLACE FUNCTION public.user_has_facility_role'));
  });

  it('hasToolPermission evaluates non-admin roles without ReferenceError', () => {
    assert.equal(hasToolPermission('biller', 'getPayerIntelligenceSummary'), true);
    assert.equal(hasToolPermission('viewer', 'getSurgeonFinancialScorecard'), false);
    assert.equal(hasToolPermission('guest', 'ai:chat'), false);
  });

  it('extractFacilitySnapshot excludes negative-margin standby candidates from positive backfill capacity', () => {
    const snap = extractFacilitySnapshot({
      surgeries: [],
      waitlist: [
        { id: 1, margin: 2200 },
        { id: 2, margin: -2668 }
      ]
    });
    assert.equal(snap.waitlistMargin, 2200);
  });

  it('supabase.js gates ensureAuthSession, strips gemini_api_key on insert, and sanitizes .or() searches', () => {
    const supaSrc = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'supabase.js'), 'utf8');
    assert.match(supaSrc, /async ensureAuthSession\(\)\s*\{\s*if \(!ENV\.enableDemoAuth\) return;/);
    assert.match(supaSrc, /function sanitizePostgrestSearch\(value\)/);
    assert.equal(supaSrc.includes('.insert([updates])'), false, 'updateSettings must not insert uncleaned updates');
    assert.match(supaSrc, /const deidentifiedDoc = deidentifyTextForAI\(docText\)/);
  });
});

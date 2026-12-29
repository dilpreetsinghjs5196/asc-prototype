import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasToolPermission } from '../src/services/aiAnalystService.js';
import { extractFacilitySnapshot } from '../src/services/moduleAnalysis/analysisHelpers.js';
import { isMissingColumnError, isMissingRelationError } from '../src/lib/supabase.js';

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
    // Without demo auth the function must return before it can reach the demo sign-in.
    const authFn = supaSrc.slice(supaSrc.indexOf('async ensureAuthSession()'), supaSrc.indexOf("console.warn('ensureAuthSession fallback:'"));
    assert.match(authFn, /if \(!ENV\.enableDemoAuth\) \{(?:(?!signInWithPassword)[\s\S])*?\n {8}return;\s*\}[\s\S]*signInWithPassword/);
    assert.match(supaSrc, /function sanitizePostgrestSearch\(value\)/);
    assert.equal(supaSrc.includes('.insert([updates])'), false, 'updateSettings must not insert uncleaned updates');
    assert.match(supaSrc, /const deidentifiedDoc = deidentifyTextForAI\(docText\)/);
  });

  it('isMissingColumnError and isMissingRelationError classify Postgres and PostgREST schema errors without conflating them', () => {
    // Missing column cases (42703, PGRST204, message signatures)
    assert.equal(isMissingColumnError({ code: '42703', message: 'column "insurance_paid" does not exist' }), true);
    assert.equal(isMissingColumnError({ code: 'PGRST204', message: "Could not find the 'claim_status' column of 'surgeries' in the schema cache" }), true);
    assert.equal(isMissingColumnError({ message: 'column surgeries.remittance_date does not exist' }), true);
    assert.equal(isMissingColumnError({ code: '42P01', message: 'relation "public.rcm_payment_batches" does not exist' }), false);
    assert.equal(isMissingColumnError({ code: '42501', message: 'new row violates row-level security policy' }), false);
    assert.equal(isMissingColumnError(null), false);

    // Missing relation cases (42P01, PGRST205, must return false on column errors)
    assert.equal(isMissingRelationError({ code: '42P01', message: 'relation "public.rcm_payment_batches" does not exist' }), true);
    assert.equal(isMissingRelationError({ code: 'PGRST205', message: "Could not find the table 'public.edi_835_remittance_batches' in the schema cache" }), true);
    assert.equal(isMissingRelationError({ code: '42703', message: 'column "insurance_paid" does not exist' }), false);
    assert.equal(isMissingRelationError({ code: 'PGRST204', message: "Could not find the 'claim_status' column of 'surgeries' in the schema cache" }), false);
    assert.equal(isMissingRelationError({ message: "Could not find the 'patient_balance' column in the schema cache" }), false);
    assert.equal(isMissingRelationError(null), false);
  });

  it('supabase.js exposes RCM sync methods, 42703 column fallback retry, 42501 RLS wrapping, and 42P01/PGRST205 safe fallbacks', () => {
    const supaSrc = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'supabase.js'), 'utf8');

    // Required Migration 174 & RCM persistence methods
    assert.match(supaSrc, /async updateSurgeryBillingAndPayment\(surgeryId, billingPatch = \{\}(?:, options = \{\})?\)/);
    assert.match(supaSrc, /async postRcmPaymentTransaction\(tx = \{\}\)/);
    assert.match(supaSrc, /async upsertRcmPatientBalance\(balance = \{\}\)/);
    assert.match(supaSrc, /async importEdi835Batch\(batchPayload = \{\}\)/);

    // 42703 / PGRST204 column fallback retry engine
    assert.match(supaSrc, /(?:export )?async function executeWriteWithColumnFallback\(tableName, initialPayload, writeFn, fallbackColumns = MIGRATION_174_BILLING_COLUMNS/);
    assert.match(supaSrc, /if \(!isMissingColumnError\(result\.error\)\) return result;/);
    assert.match(supaSrc, /delete currentPayload\[missingCol\]/);
    assert.match(supaSrc, /presentFallbackCols\.forEach\(\(col\) => \{[\s\S]*?delete currentPayload\[col\];/);

    // 42501 RLS administrator error wrapping
    assert.match(supaSrc, /function isRlsPermissionError\(error\)/);
    assert.match(supaSrc, /code === '42501'/);
    assert.match(supaSrc, /function wrapSurgeryRlsError\(error\)/);
    assert.match(supaSrc, /requires an administrator role \(super_admin, org_admin, or facility_admin\)/);
    assert.match(supaSrc, /if \(isRlsPermissionError\(error\)\) throw wrapSurgeryRlsError\(error\)/);

    // 42P01 / PGRST205 missing relation safe fallbacks
    assert.match(supaSrc, /error\.code === '42P01' \|\| error\.code === 'PGRST205'/);
    assert.match(supaSrc, /if \(isMissingTableError\(result\.error\)\)[\s\S]*?return \{ data: null, error: null, missingTable: true \}/);
    assert.match(supaSrc, /if \(missingTable\) return null;/);
    assert.match(supaSrc, /if \(isMissingTableError\(error\)\)[\s\S]*?return \[\];/);
  });
});

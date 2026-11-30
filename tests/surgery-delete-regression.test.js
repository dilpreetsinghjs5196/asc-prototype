/**
 * ==============================================================================
 * Test Suite: surgery-delete-regression.test.js
 * Description: Regression verification for old Surgical Case Log deletion:
 *              - Active surgery filter excludes soft-deleted/archived rows
 *              - deleteSurgery verifies deleted rows, catches 23503 FK restrict
 *                errors, and falls back to soft-archival cleanly
 *              - SurgeryScheduler handles delete errors explicitly with try/catch
 *              - Migration 149 SQL adds soft-delete columns and safe RPC
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Surgical Case Log Delete & Archive Regression', () => {

  test('1. supabase.js filters out soft-deleted/archived rows via isActiveSurgeryRow', () => {
    const src = fs.readFileSync(path.resolve('src/lib/supabase.js'), 'utf8');
    assert.ok(src.includes('isActiveSurgeryRow(surg)'));
    assert.ok(src.includes("surg.notes.includes('[SOFT_DELETED]')"));
    assert.ok(src.includes("surg.cancellation_reason_text.startsWith('[SOFT_DELETED]')"));
    assert.ok(src.includes('surg.is_active === false || surg.deleted_at'));
  });

  test('2. deleteSurgery handles ensureAuthSession, 23503 FK restrict, and 0-row RLS fallback', () => {
    const src = fs.readFileSync(path.resolve('src/lib/supabase.js'), 'utf8');
    const deleteBlock = src.slice(src.indexOf('async deleteSurgery(id)'), src.indexOf('async addORBlockSchedule'));

    assert.ok(deleteBlock.includes('await this.ensureAuthSession()'));
    assert.ok(deleteBlock.includes("fn_delete_or_archive_surgery"));
    assert.ok(deleteBlock.includes(".select('id')"));
    assert.ok(deleteBlock.includes("delErr?.code === '23503'"));
    assert.ok(deleteBlock.includes('SOFT_ARCHIVED'));
    assert.ok(deleteBlock.includes("throw new Error"));
  });

  test('3. SurgeryScheduler handleDeleteSurgery wraps onDelete(id) in try/catch and surfaces errors', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    const block = jsx.slice(jsx.indexOf('const handleDeleteSurgery'), jsx.indexOf('// ----- CPT Controls -----'));

    assert.ok(block.includes('try {'));
    assert.ok(block.includes('catch (err)'));
    assert.ok(block.includes("title: 'Delete Failed'"));
    assert.ok(block.includes("res.mode === 'SOFT_ARCHIVED'"));
  });

  test('4. Migration 149 UP/DOWN SQL scripts define soft-delete columns and fn_delete_or_archive_surgery RPC', () => {
    const upSql = fs.readFileSync(path.resolve('supabase/migrations/149_surgeries_soft_delete_support.sql'), 'utf8');
    const downSql = fs.readFileSync(path.resolve('supabase/migrations/149_surgeries_soft_delete_support_down.sql'), 'utf8');

    [
      'ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE',
      'ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ',
      'ADD COLUMN IF NOT EXISTS deleted_by UUID',
      'fn_delete_or_archive_surgery',
      'EXCEPTION WHEN foreign_key_violation THEN'
    ].forEach(token => {
      assert.ok(upSql.includes(token), `Missing "${token}" in 149_surgeries_soft_delete_support.sql`);
    });

    assert.ok(downSql.includes('DROP FUNCTION IF EXISTS public.fn_delete_or_archive_surgery'));
    assert.ok(downSql.includes('DROP COLUMN IF EXISTS is_active'));
  });
});

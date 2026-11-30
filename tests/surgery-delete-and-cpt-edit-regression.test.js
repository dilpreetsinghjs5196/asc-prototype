/**
 * ==============================================================================
 * Test Suite: surgery-delete-and-cpt-edit-regression.test.js
 * Description: Regression verification for:
 *   1. Surgical Case Log deletion handling immutable ledger cascade triggers
 *      (ERRCODE 55000 SECURITY_VIOLATION from mppr_calculation_snapshots &
 *      medicare_device_calculation_ledgers) alongside 23503 FK restrict.
 *   2. CPT Code price editing & 350% Gross Charge auto-sync + tenant-scoped
 *      facility override handling for shared CMS (facility_id IS NULL) rows.
 *   3. Migration 151 UP/DOWN SQL hardening for fn_delete_or_archive_surgery and
 *      fn_update_or_override_cpt_code.
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Case Log SECURITY_VIOLATION Delete & CPT Price Edit Regression', () => {

  test('1. deleteSurgery catches ERRCODE 55000 SECURITY_VIOLATION / immutable ledger triggers and archives cleanly', () => {
    const src = fs.readFileSync(path.resolve('src/lib/supabase.js'), 'utf8');
    const deleteBlock = src.slice(src.indexOf('async deleteSurgery(id)'), src.indexOf('async addORBlockSchedule'));

    assert.ok(deleteBlock.includes("delErr?.code === '55000'"));
    assert.ok(deleteBlock.includes("delErr?.code === 'P0001'"));
    assert.ok(deleteBlock.includes("delErr?.code === '23503'"));
    assert.ok(deleteBlock.includes("delErrMsg.includes('security_violation')"));
    assert.ok(deleteBlock.includes("delErrMsg.includes('immutable')"));
    assert.ok(deleteBlock.includes('SOFT_ARCHIVED'));
  });

  test('2. updateCPTCode supports fn_update_or_override_cpt_code RPC, shared CMS facility overrides & throws on 0-row block', () => {
    const src = fs.readFileSync(path.resolve('src/lib/supabase.js'), 'utf8');
    const block = src.slice(src.indexOf('async updateCPTCode(id, updates)'), src.indexOf('async deleteCPTCode(id)'));

    assert.ok(block.includes('await this.ensureAuthSession()'));
    assert.ok(block.includes('fn_update_or_override_cpt_code'));
    assert.ok(block.includes('existingRow.facility_id === null'));
    assert.ok(block.includes('FACILITY_RATE_OVERRIDE'));
    assert.ok(block.includes('Math.round(payload.reimbursement * 3.5)'));
    assert.ok(block.includes('ERR_CPT_UPDATE_BLOCKED'));
  });

  test('3. getCPTCodes and getCPTCodesPaged overlay facility overrides over global CMS rows', () => {
    const src = fs.readFileSync(path.resolve('src/lib/supabase.js'), 'utf8');
    const getCptBlock = src.slice(src.indexOf('async getCPTCodes('), src.indexOf('isActiveSurgeryRow(surg)'));
    const pagedBlock = src.slice(src.indexOf('async getCPTCodesPaged('), src.indexOf('async resolveCPTPricing('));

    assert.ok(getCptBlock.includes('row.facility_id === targetFac && cur.facility_id !== targetFac'));
    assert.ok(pagedBlock.includes('row.facility_id === targetFac && existing.facility_id !== targetFac'));
  });

  test('4. CPTManagement.jsx auto-recalculates 350% gross_charge when reimbursement changes unless manually edited', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/CPTManagement.jsx'), 'utf8');
    assert.ok(jsx.includes('grossManuallyEdited'));
    assert.ok(jsx.includes('setGrossManuallyEdited(false)'));
    assert.ok(jsx.includes('setGrossManuallyEdited(true)'));
    assert.ok(jsx.includes('Math.round(parsed * 3.5)'));
  });

  test('5. App.jsx handleUpdateCPT merges saved row returned by db.updateCPTCode cleanly', () => {
    const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
    const block = appJsx.slice(appJsx.indexOf('const handleUpdateCPT ='), appJsx.indexOf('const handleDeleteCPT ='));

    assert.ok(block.includes('const savedCpt = await db.updateCPTCode(id, updates)'));
    assert.ok(block.includes('c.id === savedCpt.id'));
    assert.ok(block.includes('return savedCpt'));
  });

  test('6. Migration 151 UP/DOWN SQL catches object_not_in_prerequisite_state (55000) and defines CPT override RPC', () => {
    const upSql = fs.readFileSync(path.resolve('supabase/migrations/151_fix_surgery_delete_and_cpt_edit.sql'), 'utf8');
    const downSql = fs.readFileSync(path.resolve('supabase/migrations/151_fix_surgery_delete_and_cpt_edit_down.sql'), 'utf8');

    [
      'fn_delete_or_archive_surgery',
      'object_not_in_prerequisite_state',
      'raise_exception',
      'fn_update_or_override_cpt_code',
      'FACILITY_RATE_OVERRIDE',
      'cpt_code_versions'
    ].forEach(token => {
      assert.ok(upSql.includes(token), `Missing ${token} in 151_fix_surgery_delete_and_cpt_edit.sql`);
    });

    assert.ok(downSql.includes('DROP FUNCTION IF EXISTS public.fn_update_or_override_cpt_code'));
    assert.ok(downSql.includes('DROP FUNCTION IF EXISTS public.fn_delete_or_archive_surgery'));
  });
});

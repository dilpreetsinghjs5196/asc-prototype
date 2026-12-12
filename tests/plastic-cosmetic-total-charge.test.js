/**
 * ==============================================================================
 * Test Suite: plastic-cosmetic-total-charge.test.js
 * Description: Regression verification for Plastic/Cosmetic Total Charge
 *              visibility, expected_reimbursement persistence, and Monthly
 *              Case Logs fallback calculation.
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Plastic / Cosmetic Total Charge & Fee Override Regression', () => {

  test('1. Selecting a plastic/cosmetic surgeon defaults paymentModel to Cosmetic_Fixed cleanly', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    assert.ok(jsx.includes('pickedIsCosmetic'));
    assert.ok(jsx.includes("paymentModel: 'Cosmetic_Fixed', applyFixedCosmeticFee: true"));
  });

  test('2. handleSubmit uses useCosmeticOverride for reimbursementSum, patientBillTotal, and saved cosmetic_facility_fee', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    const submitBlock = jsx.slice(jsx.indexOf('const useCosmeticOverride = Boolean('), jsx.indexOf('const surgeryData = {'));
    const saveBlock = jsx.slice(jsx.indexOf('const surgeryData = {'), jsx.indexOf('or_room:'));

    assert.ok(submitBlock.includes("formData.paymentModel === 'Cosmetic_Fixed'"));
    // Phase 1B: commit 1962989 replaced the implicit heuristic (cosmetic surgeon + no CPT + fee > 0)
    // with an explicit "Apply fixed cosmetic fee" checkbox. Requirement now: the override applies
    // only on explicit intent (checkbox, Cosmetic_Fixed model, or Self_Pay with a fee) and the old
    // implicit surgeon-based trigger must not silently return.
    assert.ok(submitBlock.includes('formData.applyFixedCosmeticFee ||'));
    assert.ok(submitBlock.includes("(formData.paymentModel === 'Self_Pay' && parseFloat(formData.cosmeticFacilityFee || 0) > 0)"));
    assert.ok(!submitBlock.includes('isCosmeticSurgeon && formData.selectedCptCodes.length === 0'));
    assert.ok(submitBlock.includes('if (useCosmeticOverride)'));
    assert.ok(saveBlock.includes('cosmetic_facility_fee: useCosmeticOverride ? parseFloat(formData.cosmeticFacilityFee || 0) : 0'));
  });

  test('3. calculateSurgeryFinancials falls back to cosmetic_facility_fee when expected_reimbursement is 0', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    const fnBlock = jsx.slice(jsx.indexOf('const calculateSurgeryFinancials ='), jsx.indexOf('const surgeriesByMonth ='));

    assert.ok(fnBlock.includes('const cosmeticFeeFallback = parseFloat(surgery.cosmetic_facility_fee || 0);'));
    assert.ok(fnBlock.includes('cosmeticFeeFallback > 0 ? cosmeticFeeFallback : grossFromCpts'));
  });

  test('4. Financial Projection / Cosmetic Fee Breakdown renders for cosmetic/self-pay overrides even with 0 CPTs', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    const projBlock = jsx.slice(jsx.indexOf('{/* Financial Projection Box */}'), jsx.indexOf('Save Changes'));

    assert.ok(projBlock.includes('useCosmeticSummary'));
    assert.ok(projBlock.includes('Total Fees Paid by User:'));
    assert.ok(projBlock.includes('Facility Fee:'));
  });

  test('5. calculateSurgeryFinancials prevents double write-off clamping to $0 when Full Total or Gross-to-Net write-off exists', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    const fnBlock = jsx.slice(jsx.indexOf('const calculateSurgeryFinancials ='), jsx.indexOf('const surgeriesByMonth ='));
    const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');

    assert.ok(fnBlock.includes('persistedFullTotal'));
    assert.ok(fnBlock.includes('rawExpected <= writeOff'));
    assert.ok(fnBlock.includes('grossFromCpts > writeOff ? (grossFromCpts - writeOff) : rawExpected'));
    assert.ok(appJsx.includes('cosmetic_facility_fee: surg.cosmetic_facility_fee'));
    assert.ok(appJsx.includes('cpt_expenses: surg.cpt_expenses'));
  });
});

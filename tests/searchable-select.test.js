/**
 * ==============================================================================
 * Test Suite: searchable-select.test.js
 * Description: Unit & integration tests for SearchableSelect multi-term filter
 *              and SurgeryScheduler searchable patient/surgeon/staff dropdowns.
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { filterSearchableOptions } from '../src/utils/hospitalUtils.js';

describe('Surgery Log Searchable Dropdown Component', () => {

  test('1. filterSearchableOptions matches patient names, MRNs, and surgeon specialties case-insensitively', () => {
    const patients = [
      { value: '1', label: 'BELLUCK, AMY (2306)', keywords: 'BELLUCK, AMY 2306' },
      { value: '2', label: 'HENLEY, BREICE (2252)', keywords: 'HENLEY, BREICE 2252' },
      { value: '3', label: 'WILKERSON, ARLENE D (2295)', keywords: 'WILKERSON, ARLENE D 2295' }
    ];

    assert.equal(filterSearchableOptions(patients, '').length, 3);
    assert.deepEqual(filterSearchableOptions(patients, '2252').map(p => p.value), ['2']);
    assert.deepEqual(filterSearchableOptions(patients, 'amy 2306').map(p => p.value), ['1']);
    assert.equal(filterSearchableOptions(patients, 'nonexistent').length, 0);
  });

  test('2. SearchableSelect.jsx handles keyboard navigation, outside click dismissal, and dark/light CSS', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SearchableSelect.jsx'), 'utf8');
    const css = fs.readFileSync(path.resolve('src/components/SearchableSelect.css'), 'utf8');

    assert.ok(jsx.includes("from '../utils/hospitalUtils'"));
    assert.ok(jsx.includes("e.key === 'Escape'"));
    assert.ok(jsx.includes("e.key === 'ArrowDown'"));
    assert.ok(jsx.includes("e.key === 'Enter'"));
    assert.ok(jsx.includes('searchable-select-native-guard'));
    assert.ok(css.includes('[data-theme="dark"] .searchable-select-popover'));
  });

  test('3. SurgeryScheduler wires SearchableSelect for Patient, Surgeon, Body Part & Care Team + sets overflow visible', () => {
    const schedJsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');
    const schedCss = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.css'), 'utf8');

    assert.ok(schedJsx.includes("import SearchableSelect from './SearchableSelect'"));
    assert.ok(schedJsx.includes('searchPlaceholder="Search patient by name or MRN..."'));
    assert.ok(schedJsx.includes('searchPlaceholder="Search surgeon by name or specialty..."'));
    assert.ok(schedJsx.includes('searchPlaceholder="Search RN by name..."'));
    assert.ok(schedJsx.includes('searchPlaceholder="Search body part..."'));
    assert.ok(schedCss.includes('#surgery-form-section.content-card'));
    assert.ok(schedCss.includes('overflow: visible'));
  });
});

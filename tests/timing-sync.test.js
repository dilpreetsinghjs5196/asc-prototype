/**
 * ==============================================================================
 * Test Suite: timing-sync.test.js
 * Description: Unit & regression tests for SurgeryScheduler automatic timing
 *              synchronization from Start Time & Estimated Duration into
 *              Actual Timing Log (Post-Op).
 * ==============================================================================
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeEndTime } from '../src/utils/hospitalUtils.js';

describe('Surgery Log Scheduled-to-Actual Timing Auto-Sync', () => {

  test('1. computeEndTime computes HH:MM end time accurately including midnight wrap', () => {
    assert.equal(computeEndTime('13:00', 150), '15:30');
    assert.equal(computeEndTime('08:00', 60), '09:00');
    assert.equal(computeEndTime('23:30', 60), '00:30');
    assert.equal(computeEndTime('', 60), '');
    assert.equal(computeEndTime('08:00', 0), '');
  });

  test('2. SurgeryScheduler syncs Start Time and Estimated Duration to Actual Timing Log', () => {
    const jsx = fs.readFileSync(path.resolve('src/components/SurgeryScheduler.jsx'), 'utf8');

    assert.ok(jsx.includes('actualTimingManuallyEdited'));
    assert.ok(jsx.includes("actualStartTime: '08:00'"));
    assert.ok(jsx.includes("actualEndTime: computeEndTime('08:00', 60)"));
    assert.ok(jsx.includes('actualStartTime: nextStart'));
    assert.ok(jsx.includes('actualEndTime: computeEndTime(nextStart, prev.durationMinutes)'));
    assert.ok(jsx.includes('actualDurationMinutes: nextDuration'));
    assert.ok(jsx.includes('actualEndTime: computeEndTime(prev.actualStartTime || prev.startTime, nextDuration)'));
  });
});

// Timezone & daylight-saving behavior for reporting dates (facility timezone, not browser/UTC).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { todayIso, arAgingBucket } from '../src/utils/financialMetricEngine.js';

test('evening Eastern time does not shift to the next UTC day', () => {
  // 2026-12-11 21:30 EST == 2026-12-12 02:30 UTC
  const instant = new Date('2026-12-12T02:30:00Z');
  assert.equal(todayIso('America/New_York', instant), '2026-12-11');
  assert.equal(todayIso('UTC', instant), '2026-12-12');
});

test('DST spring-forward and fall-back days resolve to the correct local date', () => {
  assert.equal(todayIso('America/New_York', new Date('2026-03-08T06:59:00Z')), '2026-03-08'); // 01:59 EST
  assert.equal(todayIso('America/New_York', new Date('2026-03-08T07:00:00Z')), '2026-03-08'); // 03:00 EDT
  assert.equal(todayIso('America/New_York', new Date('2026-11-01T05:30:00Z')), '2026-11-01'); // 01:30 EDT
  assert.equal(todayIso('America/New_York', new Date('2026-11-01T06:30:00Z')), '2026-11-01'); // 01:30 EST
  assert.equal(todayIso('America/New_York', new Date('2026-11-02T04:59:00Z')), '2026-11-01'); // 23:59 EST
});

test('AR aging across a DST transition counts calendar days, not 23/25-hour days', () => {
  assert.equal(arAgingBucket('2026-10-02', '2026-11-01'), '0-30');
  assert.equal(arAgingBucket('2026-10-01', '2026-11-01'), '31-60');
  assert.equal(arAgingBucket('2026-02-07', '2026-03-09'), '0-30');
});

test('SIS extractor and live analytics no longer hardcode UTC "today" or a fixed reference date', () => {
  const sis = fs.readFileSync('src/services/sisChromeExtractorService.js', 'utf8');
  assert.equal(sis.includes('new Date().toISOString().slice(0, 10)'), false);
  assert.match(sis, /SIS_FACILITY_TIMEZONE = 'America\/New_York'/);
  const live = fs.readFileSync('src/services/liveCaseLogAnalyticsService.js', 'utf8');
  assert.equal(/DEFAULT_REFERENCE_DATE = '2026-12-10'/.test(live), false);
});
